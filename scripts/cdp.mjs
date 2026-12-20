// A small Chrome DevTools Protocol driver for the verification script. No dependencies.
// Launches headless Chrome on a throwaway profile, connects over WebSocket and
// exposes the few operations the checks need: evaluate, click, type, keys,
// screenshots, network and console logs, and downloads.

import { spawn } from 'node:child_process';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

export const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function launchChrome({ profileDir, width = 1440, height = 900, downloadDir, chrome = CHROME }) {
  await mkdir(profileDir, { recursive: true });
  const args = [
    '--headless=new',
    // macOS gives the page either a classic scrollbar, which takes about 15 px of the
    // layout width, or an overlay one that takes none, depending on the pointing devices
    // connected at launch. Hidden scrollbars keep the layout as wide as the viewport in
    // every run, as it was in the records committed before this flag.
    '--hide-scrollbars',
    '--mute-audio',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    '--disable-default-apps',
    '--no-pings',
    '--metrics-recording-only',
    '--password-store=basic',
    // Any request to a host other than the local test server fails at name resolution,
    // so a stray remote request can never succeed quietly.
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    `--user-data-dir=${profileDir}`,
    '--remote-debugging-port=0',
    `--window-size=${width},${height}`,
    'about:blank',
  ];
  // stderr is left uncollected on purpose: a pipe that nobody drains can block Chrome.
  const child = spawn(chrome, args, { stdio: ['ignore', 'ignore', 'ignore'] });

  let portFile = null;
  for (let i = 0; i < 100; i += 1) {
    if (await exists(`${profileDir}/DevToolsActivePort`)) {
      portFile = await readFile(`${profileDir}/DevToolsActivePort`, 'utf8');
      break;
    }
    await delay(150);
  }
  if (!portFile) {
    child.kill('SIGKILL');
    throw new Error('Chrome did not open a DevTools port within 15 seconds.');
  }
  const [port, path] = portFile.split('\n').map((line) => line.trim());
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  await new Promise((resolveOpen, rejectOpen) => {
    ws.addEventListener('open', resolveOpen, { once: true });
    ws.addEventListener('error', () => rejectOpen(new Error('Could not connect to the Chrome DevTools socket.')), { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();
  ws.addEventListener('message', (event) => {
    const data = JSON.parse(event.data);
    if (data.id !== undefined) {
      const entry = pending.get(data.id);
      if (!entry) return;
      pending.delete(data.id);
      if (data.error) entry.reject(new Error(`${entry.method}: ${data.error.message}`));
      else entry.resolve(data.result);
      return;
    }
    for (const handler of listeners.get(data.method) ?? []) handler(data.params, data.sessionId);
  });

  function send(method, params = {}, sessionId) {
    const id = nextId;
    nextId += 1;
    return new Promise((resolveSend, rejectSend) => {
      pending.set(id, { resolve: resolveSend, reject: rejectSend, method });
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }

  function on(method, handler) {
    if (!listeners.has(method)) listeners.set(method, []);
    listeners.get(method).push(handler);
  }

  // Everything the page and its workers report, kept together for the checks.
  const activity = { requests: [], failed: [], badResponses: [], consoleErrors: [], exceptions: [], logErrors: [], sessions: new Map() };

  function recordSessionEvents(method, params, sessionId) {
    if (method === 'Network.requestWillBeSent') {
      activity.requests.push({ url: params.request.url, type: params.type, method: params.request.method, sessionId });
    } else if (method === 'Network.loadingFailed') {
      if (!params.canceled) activity.failed.push({ url: '', error: params.errorText, type: params.type, sessionId });
    } else if (method === 'Network.responseReceived' && params.response.status >= 400) {
      activity.badResponses.push({ status: params.response.status, url: params.response.url, sessionId });
    } else if (method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(params.type)) {
      activity.consoleErrors.push({ text: params.args.map((arg) => arg.value ?? arg.description ?? '').join(' ').slice(0, 500), sessionId });
    } else if (method === 'Runtime.exceptionThrown') {
      activity.exceptions.push({ text: (params.exceptionDetails.exception?.description ?? params.exceptionDetails.text ?? '').slice(0, 500), sessionId });
    } else if (method === 'Log.entryAdded' && params.entry.level === 'error') {
      activity.logErrors.push({ text: String(params.entry.text ?? '').slice(0, 500), url: params.entry.url ?? '', sessionId });
    }
  }
  for (const event of ['Network.requestWillBeSent', 'Network.loadingFailed', 'Network.responseReceived', 'Runtime.consoleAPICalled', 'Runtime.exceptionThrown', 'Log.entryAdded']) {
    on(event, (params, sessionId) => recordSessionEvents(event, params, sessionId));
  }
  // The browser's own view of downloads, by guid.
  const downloads = new Map();
  activity.downloads = downloads;
  on('Browser.downloadWillBegin', (params) => {
    downloads.set(params.guid, { name: params.suggestedName ?? '', url: String(params.url ?? '').slice(0, 40), state: 'begun' });
  });
  on('Browser.downloadProgress', (params) => {
    const entry = downloads.get(params.guid) ?? { name: '', url: '', state: '' };
    entry.state = params.state;
    entry.receivedBytes = params.receivedBytes;
    downloads.set(params.guid, entry);
  });

  async function newPage() {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    activity.sessions.set(sessionId, 'page');
    const page = {
      targetId,
      sessionId,
      send: (method, params) => send(method, params, sessionId),
      on: (method, handler) => on(method, (params, sid) => {
        if (sid === sessionId) handler(params);
      }),
      async navigate(url, { timeout = 20000 } = {}) {
        // Page.loadEventFired carries no frame id, so the wait is not filtered by frame.
        const loaded = new Promise((done) => {
          const timer = setTimeout(done, timeout);
          page.on('Page.loadEventFired', () => {
            clearTimeout(timer);
            done();
          });
        });
        await page.send('Page.enable');
        await page.send('Page.navigate', { url });
        await loaded;
      },
      async evaluate(expression) {
        const result = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
        if (result.exceptionDetails) {
          throw new Error(`Page error: ${result.exceptionDetails.exception?.description ?? result.exceptionDetails.text}`);
        }
        return result.result.value;
      },
      async waitFor(expression, { timeout = 20000, interval = 100 } = {}) {
        const deadline = Date.now() + timeout;
        let lastError = null;
        while (Date.now() < deadline) {
          try {
            if (await page.evaluate(expression)) return true;
          } catch (error) {
            lastError = error;
          }
          await delay(interval);
        }
        throw new Error(`Timed out waiting for: ${expression}${lastError ? ` (last error: ${lastError.message})` : ''}`);
      },
      async click(selector) {
        const clicked = await page.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.scrollIntoView({ block: 'center' }); el.focus(); el.click(); return true; })()`);
        if (!clicked) throw new Error(`No element matches ${selector}`);
      },
      async focus(selector) {
        const ok = await page.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.focus(); return document.activeElement === el; })()`);
        if (!ok) throw new Error(`Could not focus ${selector}`);
      },
      async type(selector, text) {
        await page.focus(selector);
        await page.send('Input.insertText', { text });
      },
      async press(key, modifiers = 0) {
        const map = { Tab: 9, Enter: 13, Escape: 27, ArrowRight: 39, ArrowLeft: 37, ArrowDown: 40, ArrowUp: 38, Space: 32 };
        const code = map[key] ?? 0;
        const codeName = key === 'Space' ? 'Space' : key;
        // A browser activates a button on a key event that carries its character.
        const text = key === 'Enter' ? '\r' : key === 'Space' ? ' ' : undefined;
        const base = { key, code: codeName, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, modifiers };
        await page.send('Input.dispatchKeyEvent', { ...base, type: text ? 'keyDown' : 'rawKeyDown', ...(text ? { text, unmodifiedText: text } : {}) });
        await page.send('Input.dispatchKeyEvent', { ...base, type: 'keyUp' });
      },
      async setViewport(viewportWidth, viewportHeight) {
        await page.send('Emulation.setDeviceMetricsOverride', { width: viewportWidth, height: viewportHeight, deviceScaleFactor: 1, mobile: false });
      },
      async screenshot(filePath, { fullPage = false } = {}) {
        let clip;
        if (fullPage) {
          const metrics = await page.send('Page.getLayoutMetrics');
          const size = metrics.cssContentSize ?? metrics.contentSize;
          clip = { x: 0, y: 0, width: Math.ceil(size.width), height: Math.min(Math.ceil(size.height), 4000), scale: 1 };
        }
        const { data } = await page.send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip, captureBeyondViewport: true } : {}) });
        await writeFile(filePath, Buffer.from(data, 'base64'));
      },
      async text(selector) {
        return page.evaluate(`(document.querySelector(${JSON.stringify(selector)})?.textContent ?? '').trim()`);
      },
      async count(selector) {
        return page.evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
      },
      async exists(selector) {
        return page.evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
      },
    };
    const { frameTree } = await page.send('Page.getFrameTree');
    page.mainFrameId = frameTree.frame.id;
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('Network.enable');
    await page.send('Log.enable');

    // Workers load the model, so their requests and errors must be visible to the checks.
    page.on('Target.attachedToTarget', (params) => {
      activity.sessions.set(params.sessionId, params.targetInfo?.type ?? 'unknown');
      Promise.allSettled([send('Runtime.enable', {}, params.sessionId), send('Network.enable', {}, params.sessionId)]).then(() => undefined);
    });
    await page.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
    page.activity = activity;
    page.workerSessions = () => [...activity.sessions.entries()].filter(([, kind]) => kind !== 'page').map(([id, kind]) => ({ id, kind }));
    return page;
  }

  async function close() {
    try {
      await Promise.race([send('Browser.close'), delay(3000)]);
    } catch {
      // Chrome may already be gone.
    }
    try {
      ws.close();
    } catch {
      // Already closed.
    }
    if (child.exitCode === null) child.kill('SIGKILL');
  }

  if (downloadDir) {
    await mkdir(downloadDir, { recursive: true });
    await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir, eventsEnabled: true });
  }

  return { send, on, newPage, close, activity, pid: child.pid, alive: () => child.exitCode === null };
}
