#!/usr/bin/env node
// Headless Chrome verification for LinkBack. No dependencies.
//
//   node scripts/browser-check.mjs
//
// Serves the repository, drives a real headless Chrome on a throwaway profile and
// checks the behaviour a user would rely on. On this machine it should be started
// through the shared browser lock. The throwaway profile and download folder are
// removed when the script ends, whether it passed or failed.
//
// Writes assets/screenshots/*.png, validation/fixture-results.json and
// validation/browser-check-results.json. Exits with code 1 when any check fails.

import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { COVERAGE_THRESHOLDS } from '../src/analyze-coverage.js';
import { GROUND } from '../src/analyze-grounding.js';
import { FIXTURE_CATEGORIES, SCENARIOS, VALIDATION_FIXTURES } from '../src/practice-scenarios.js';
import { launchChrome } from './cdp.mjs';
import { startServer } from './serve.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WORK = process.env.LINKBACK_CHECK_WORK ?? join(ROOT, '.check-tmp');
const PROFILE = join(WORK, 'profile');
const DOWNLOADS = join(WORK, 'downloads');
const SHOTS = join(ROOT, 'assets', 'screenshots');
const SCENARIO = SCENARIOS[0];
const RESULTS = [];
const INFO = {};

function check(name, pass, detail = '') {
  const entry = { name, pass: Boolean(pass), detail: String(detail) };
  RESULTS.push(entry);
  console.log(`${entry.pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  return entry.pass;
}

const getState = (page) => page.evaluate('window.LinkBack.getState()');
const waitReport = (page, historyLength, timeout = 120000) =>
  page.waitFor(`(() => { const s = window.LinkBack.getState(); return !s.busy && s.historyLength >= ${historyLength} && Boolean(s.report); })()`, { timeout, interval: 150 });

async function textEventually(page, selector, pattern, timeout = 10000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (pattern.test(await page.text(selector))) return true;
    await delay(150);
  }
  return false;
}

// Each screen fades in over 220 ms. A screen is photographed only once that animation
// has finished and the screen is measured to be at rest, so the screenshot can never be
// a half-faded frame. A screen that does not settle makes the check fail.
async function settleScreen(page, selector) {
  await page.evaluate('document.fonts.ready.then(() => true)');
  await page.evaluate('for (const animation of document.getAnimations()) animation.finish()');
  await page.waitFor(`(() => { const style = getComputedStyle(document.querySelector(${JSON.stringify(selector)})); return style.opacity === '1' && style.transform === 'none'; })()`, { timeout: 5000, interval: 50 });
}

async function clearField(page, selector) {
  await page.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); el.focus(); return true; })()`);
}

async function appendFeedback(page, text) {
  await page.evaluate("(() => { const t = document.querySelector('#feedback'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()");
  await page.send('Input.insertText', { text });
}

async function tabUntil(page, selector, max = 25) {
  for (let i = 0; i < max; i += 1) {
    if (await page.evaluate(`Boolean(document.activeElement && document.activeElement.matches(${JSON.stringify(selector)}))`)) return true;
    await page.press('Tab');
  }
  return false;
}

// Vendor paths from either log shape: the static server records `path`, the browser records `url`.
function vendorPaths(requests) {
  const paths = requests.map((request) => request.path ?? String(request.url ?? '').replace(/^[a-z]+:\/\/[^/]+/i, ''));
  return [...new Set(paths.filter((path) => path.includes('/vendor/')))].sort();
}

function foreignRequests(activity, origin) {
  return activity.requests.filter((request) => !request.url.startsWith(origin) && !/^(?:blob:|data:|about:)/.test(request.url));
}

// The JSON export's hiding rule, checked against the report it was built from. An
// issue the student has neither covered nor revealed is named only by its position.
function coverageExportHolds(exported, reportCoverage, revealed) {
  if (!exported || exported.issues.length !== reportCoverage.issues.length) return false;
  return exported.issues.every((issue, index) => {
    const source = reportCoverage.issues[index];
    if (issue.id !== `issue-${index + 1}`) return false;
    if (source.status !== 'covered' && !revealed.includes(source.id)) return issue.label === null && issue.bestMatch === null;
    return issue.label === source.label && issue.bestMatch !== null && issue.bestMatch.sentenceNumber === source.best.sentenceNumber && Array.isArray(issue.bestMatch.keyTerms);
  });
}

// Injected before a document loads. It holds the messages the page sends to its model
// worker until the check releases them, and counts their replies, so a running
// analysis can be interrupted at a known point instead of by timing.
const MODEL_GATE = `(() => {
  const forward = Worker.prototype.postMessage;
  const held = [];
  const gate = { types: new Set(), replies: 0 };
  gate.hold = (...types) => { for (const type of types) gate.types.add(type); };
  gate.waiting = () => held.length;
  gate.release = () => {
    gate.types.clear();
    const pending = held.splice(0);
    for (const send of pending) send();
    return pending.length;
  };
  gate.failNextLoad = (message) => {
    gate.nextLoadError = String(message);
  };
  Worker.prototype.postMessage = function (message, ...rest) {
    if (!message || !gate.types.has(message.type)) return forward.call(this, message, ...rest);
    held.push(() => {
      if (message.type === 'load' && gate.nextLoadError) {
        const errorMessage = gate.nextLoadError;
        gate.nextLoadError = null;
        gate.replies += 1;
        this.dispatchEvent(new MessageEvent('message', { data: { id: message.id, type: 'error', message: errorMessage } }));
        return;
      }
      this.addEventListener('message', function onReply(event) {
        if (event.data && event.data.id === message.id) {
          gate.replies += 1;
          this.removeEventListener('message', onReply);
        }
      });
      forward.call(this, message, ...rest);
    });
    return undefined;
  };
  window.__modelGate = gate;
  return true;
})()`;

// Injected before a document loads. The first two workers the page creates fail to start
// the way a real one does when its script cannot be loaded: the page can post to them,
// they never answer, and the error event arrives on a later tick. Every worker after
// that is the browser's real Worker, so a later attempt loads the real model. The
// stand-in counts the workers it was asked for and which failed ones were terminated.
const WORKER_STANDIN = `(() => {
  const RealWorker = window.Worker;
  const standin = { failures: 2, created: 0, real: 0, failed: [] };
  const detail = 'The worker script could not be started (stand-in for this check).';
  window.__workerStandin = standin;
  window.Worker = class {
    constructor(url, options) {
      standin.created += 1;
      if (standin.failures === 0) {
        standin.real += 1;
        return new RealWorker(url, options);
      }
      standin.failures -= 1;
      const failed = { terminated: 0, onmessage: null, onerror: null, postMessage() {}, terminate() { failed.terminated += 1; } };
      standin.failed.push(failed);
      setTimeout(() => { if (failed.onerror) failed.onerror({ message: detail }); }, 0);
      return failed;
    }
  };
  return true;
})()`;

// The desk as the student sees it, plus the export the page would build right now.
const DESK_STATE = `(() => ({
  feedback: document.querySelector('#feedback').value,
  analyzeDisabled: document.querySelector('#analyze-button').disabled,
  analyzeLabel: document.querySelector('#analyze-button').textContent,
  ariaBusy: document.querySelector('#analyze-button').getAttribute('aria-busy'),
  reportHidden: document.querySelector('#report').hidden,
  reviseHidden: document.querySelector('#revise-panel').hidden,
  fallbackHidden: document.querySelector('#fallback-row').hidden,
  modelState: document.querySelector('#model-state').textContent,
  exportJson: window.LinkBack.exportText('json'),
  state: window.LinkBack.getState(),
}))()`;

async function consoleClean(chrome, label) {
  const { consoleErrors, exceptions, logErrors, badResponses, failed } = chrome.activity;
  const ok = consoleErrors.length + exceptions.length + logErrors.length + badResponses.length + failed.length === 0;
  const detail = [
    ...consoleErrors.map((e) => `console: ${e.text}`),
    ...exceptions.map((e) => `exception: ${e.text}`),
    ...logErrors.map((e) => `log: ${e.text}`),
    ...badResponses.map((e) => `HTTP ${e.status} ${e.url}`),
    ...failed.map((e) => `failed: ${e.error}`),
  ].join(' | ');
  return check(`no console errors, failed loads or HTTP errors (${label})`, ok, detail || 'none reported');
}

// Page-side contrast helpers, injected once per document. They read the design
// tokens directly, so they do not depend on which elements the current report shows.
const CONTRAST_HELPERS = `
  window.__luminance = (hex) => {
    const clean = hex.trim().replace('#', '');
    const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
    const parts = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
    return 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2];
  };
  window.__token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  window.__pairContrast = (fgName, bgName) => {
    const a = window.__luminance(window.__token(fgName));
    const b = window.__luminance(window.__token(bgName));
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  };
`;

async function installContrastHelpers(page) {
  await page.evaluate(`(() => { ${CONTRAST_HELPERS} return typeof window.__pairContrast === 'function'; })()`);
}

async function startLatenessProbe(page) {
  await page.evaluate(`(() => {
    window.__lateness = { max: 0, ticks: 0, stop: false };
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      const late = now - last - 16;
      if (late > window.__lateness.max) window.__lateness.max = late;
      window.__lateness.ticks += 1;
      last = now;
      if (!window.__lateness.stop) setTimeout(tick, 16);
    };
    setTimeout(tick, 16);
    return true;
  })()`);
}

async function readLateness(page) {
  return page.evaluate('(() => { window.__lateness.stop = true; return window.__lateness; })()');
}

async function guidedFlow(page, url, { label, expectEngine = 'minilm-wasm' } = {}) {
  await page.navigate(url);
  await page.waitFor('Boolean(window.LinkBack)', { timeout: 15000 });
  await page.click('[data-action="start-guided"]');
  await page.waitFor('!document.querySelector("#screen-desk").hidden', { timeout: 10000 });
  await page.click('[data-action="load-sample"]');
  await page.waitFor('!document.querySelector("#analyze-button").disabled', { timeout: 10000 });
  const startedAt = Date.now();
  await page.click('#analyze-button');
  await waitReport(page, 1);
  return { ms: Date.now() - startedAt, state: await getState(page) };
}

// Each section runs on its own, so one failure is reported and the rest still run.
async function runSection(title, fn) {
  try {
    await fn();
  } catch (error) {
    check(`section "${title}" ran to its end`, false, error.message);
  }
}

async function main() {
  await rm(WORK, { recursive: true, force: true });
  await mkdir(DOWNLOADS, { recursive: true });
  await mkdir(SHOTS, { recursive: true });
  const server = await startServer({ root: ROOT });
  const origin = server.origin;
  const chrome = await launchChrome({ profileDir: PROFILE, width: 1440, height: 900, downloadDir: DOWNLOADS });
  let exitCode = 0;
  let prefixed = null;
  // Values that more than one section reads.
  let state = null;
  let third = null;
  let hiddenIds = [];
  let markdown = null;
  let jsonText = null;
  let json = null;
  let rows = [];
  let agreement = {};

  try {
    const page = await chrome.newPage();
    await page.setViewport(1440, 900);

    await runSection('1. Static shell', async () => {
    // 1. Static shell
    const t0 = Date.now();
    await page.navigate(`${server.url}/`);
    await page.waitFor('Boolean(window.LinkBack)', { timeout: 15000 });
    INFO.shellReadyMs = Date.now() - t0;
    await installContrastHelpers(page);
    const title = await page.text('#start-title');
    check('start screen title is the product name', title === 'LinkBack', title);
    const structure = await page.evaluate(`(() => { const h = document.querySelector('#start-title'); return { before: h.previousElementSibling ? h.previousElementSibling.tagName : null, after: h.nextElementSibling ? h.nextElementSibling.className : null, textTransform: getComputedStyle(h).textTransform }; })()`);
    check('title stands alone, with no eyebrow above it and no tagline below it', structure.before === null && structure.after === 'start-actions' && structure.textTransform === 'none', JSON.stringify(structure));
    check('one primary and one secondary action on the start screen', (await page.count('[data-action="start-guided"]')) === 1 && (await page.count('[data-action="start-own"]')) === 1);
    const privacy = await page.text('#privacy-note');
    check('privacy note states that analysis runs in the browser', /runs in your browser/i.test(privacy) && /never sent to an inference server/i.test(privacy), privacy.slice(0, 80));
    check(
      'all practice artifacts are listed after the primary action, not as a grid',
      (await page.count('.practice-list .practice-item')) === SCENARIOS.length &&
        (await page.evaluate(`document.querySelector('.practice').compareDocumentPosition(document.querySelector('.start-actions')) & Node.DOCUMENT_POSITION_PRECEDING`) !== 0),
      `${await page.count('.practice-list .practice-item')} scenarios`,
    );
    const vendorBefore = vendorPaths(server.requests);
    check('static shell renders before any model file is requested', vendorBefore.length === 0 && chrome.activity.sessions.size === 1, `vendor requests so far: ${vendorBefore.length}`);
    await settleScreen(page, '#screen-start');
    await page.screenshot(join(SHOTS, 'start-1440.png'));
    });

    await runSection('2. Guided flow with a cold model', async () => {
    // 2. Guided flow, cold model
    await page.click('[data-action="start-guided"]');
    await page.waitFor('!document.querySelector("#screen-desk").hidden', { timeout: 10000 });
    const sentences = await page.count('#artifact-sentences .sentence');
    check('artifact reader shows every sentence with a number', sentences === 8 && (await page.text('#artifact-sentences .sentence:nth-child(1) .sentence-number')) === '1' && (await page.text('#artifact-sentences .sentence:nth-child(8) .sentence-number')) === '8', `${sentences} sentences`);
    check('reading measure is shown with the artifact', /8 sentences/.test(await page.text('#reading-measure')) && /fictional/.test(await page.text('#artifact-persona')));
    check('model stays unloaded until analysis is requested', vendorPaths(server.requests).length === 0, `${vendorPaths(server.requests).length} vendor requests`);
    check('analysis is disabled before enough feedback is written', await page.evaluate('document.querySelector("#analyze-button").disabled'));
    await page.type('#feedback', 'Too short');
    check('analysis stays disabled for very short feedback', await page.evaluate('document.querySelector("#analyze-button").disabled') && (await page.text('#analyze-hint')).length > 0);
    await page.click('[data-action="load-sample"]');
    const sampleBanner = await page.text('#sample-banner');
    check('the sample draft is visibly labeled as a sample', /Sample draft, not your writing/.test(sampleBanner) && (await page.evaluate('document.querySelector("#sample-banner").hidden')) === false, sampleBanner.slice(0, 50));
    check('analysis is enabled once the feedback is long enough', !(await page.evaluate('document.querySelector("#analyze-button").disabled')));

    await startLatenessProbe(page);
    const analyzeStarted = Date.now();
    await page.click('#analyze-button');
    let progressSeen = null;
    for (let i = 0; i < 80; i += 1) {
      await delay(100);
      const row = await page.evaluate('(() => ({ hidden: document.querySelector("#progress-row").hidden, label: document.querySelector("#progress-label").textContent, state: document.querySelector("#model-state").textContent }))()');
      if (!row.hidden && row.label) {
        progressSeen = row;
        break;
      }
      if (!(await getState(page)).busy) break;
    }
    INFO.firstAnalysisMs = Date.now() - analyzeStarted;
    check('model download progress is visible while the first analysis runs', Boolean(progressSeen), progressSeen ? `${progressSeen.label} ${progressSeen.state}`.slice(0, 90) : 'no progress shown');
    await waitReport(page, 1, 180000);
    INFO.firstAnalysisMs = Date.now() - analyzeStarted;
    const lateness = await readLateness(page);
    INFO.maxMainThreadLatenessMs = Math.round(lateness.max);
    INFO.timerTicksDuringAnalysis = lateness.ticks;
    check('the page stays responsive while the model loads and runs (inference in a worker)', lateness.max < 250 && lateness.ticks > 10, `longest main-thread stall ${Math.round(lateness.max)} ms over ${lateness.ticks} timer ticks`);
    state = await getState(page);
    check('first analysis uses the local model', state.engine === 'minilm-wasm', `${state.engine}, ${INFO.firstAnalysisMs} ms including download`);
    check('download progress is hidden once the model is ready', await page.evaluate('document.querySelector("#progress-row").hidden'), 'progress row hidden after the first report');
    const vendor = vendorPaths(server.requests);
    const modelFiles = ['config.json', 'onnx/model_quantized.onnx', 'tokenizer.json', 'tokenizer_config.json', 'special_tokens_map.json'].map((f) => `/vendor/models/all-MiniLM-L6-v2/${f}`);
    const runtimeFiles = ['/vendor/onnxruntime-web-1.31.0-dev.20260914-8d85527a0/ort-wasm-simd-threaded.asyncify.mjs', '/vendor/onnxruntime-web-1.31.0-dev.20260914-8d85527a0/ort-wasm-simd-threaded.asyncify.wasm', '/vendor/transformers-4.3.2/transformers.min.js'];
    check('every model and runtime file was served from this site', [...modelFiles, ...runtimeFiles].every((path) => vendor.includes(path)), `${vendor.length} vendor files`);
    check('worker session was attached and observed', chrome.activity.sessions.size >= 2, `${chrome.activity.sessions.size} sessions`);
    });


    await runSection('3. Evidence report', async () => {
    // 3. Evidence report
    const chipCount = await page.count('#chips .chip');
    check('one evidence card per feedback sentence', chipCount === state.report.sentences.length && chipCount === 6, `${chipCount} cards for ${state.report.sentences.length} sentences`);
    const signalsPerChip = await page.evaluate('[...document.querySelectorAll("#chips .chip")].map((c) => c.querySelectorAll(".signal").length)');
    check('each card carries the three signals plus tone', signalsPerChip.every((n) => n >= 4), signalsPerChip.join(','));
    check('every score is shown next to its sentence pair', await page.evaluate('[...document.querySelectorAll("#chips .chip")].every((c, i) => c.textContent.includes("to sentence " + window.LinkBack.getState().report.sentences[i].anchor.number))'));
    const uncertainty = await page.text('#uncertainty-note');
    check('an uncertainty note is always visible in the report', /does not prove/i.test(uncertainty), uncertainty.slice(0, 70));
    await page.click('#chips li:nth-child(3) .chip');
    state = await getState(page);
    third = state.report.sentences[2];
    const anchored = await page.evaluate('(() => { const el = document.querySelector("#artifact-sentences .sentence.is-anchored"); return el ? Number(el.dataset.index) : null; })()');
    check('selecting a card highlights the matching artifact sentence', anchored === third.anchor.index, `card 3 anchors sentence ${third.anchor.number + 0}, highlighted index ${anchored}`);
    const pairText = await page.text('#pair');
    check('the selected pair shows both sentences and the similarity value', pairText.includes(third.similarity.toFixed(2)) && pairText.includes(third.text.slice(0, 20)) && pairText.includes(third.anchor.text.slice(0, 20)), `similarity ${third.similarity.toFixed(2)}`);
    // Roving tab stop: the selected card is the only evidence card that Tab reaches.
    const tabStops = () => page.evaluate('[...document.querySelectorAll("#chips .chip")].filter((card) => card.tabIndex === 0).map((card) => Number(card.dataset.sentence))');
    const stopsAfterClick = await tabStops();
    check('selecting a card leaves it as the only tab stop among the evidence cards', stopsAfterClick.length === 1 && stopsAfterClick[0] === third.number, `tab stops: cards ${stopsAfterClick.join(', ')}`);
    await page.focus('#analyze-button');
    const enteredCards = await tabUntil(page, '#chips .chip', 6);
    const enteredCard = await page.evaluate('Number(document.activeElement.dataset.sentence)');
    check('Tab enters the evidence cards at the selected card', enteredCards && enteredCard === third.number, enteredCards ? `Tab reached card ${enteredCard}` : 'Tab never reached a card');
    await page.focus(`#chips .chip[data-sentence="${third.number}"]`);
    await page.press('Tab', 8);
    const afterShiftTab = await page.evaluate('document.activeElement.classList.contains("chip") ? "card " + document.activeElement.dataset.sentence : document.activeElement.id || document.activeElement.tagName');
    check('Shift and Tab leave the evidence cards from the selected card', !afterShiftTab.startsWith('card'), `focus moved to ${afterShiftTab}`);
    await page.focus('#chips li:nth-child(1) .chip');
    await page.press('ArrowDown');
    check('arrow keys move between evidence cards', await page.evaluate('document.activeElement === document.querySelectorAll("#chips .chip")[1]'));
    const stopsAfterArrow = await tabStops();
    check('arrow keys move the single tab stop to the card that has focus', stopsAfterArrow.length === 1 && stopsAfterArrow[0] === 2, `tab stops: cards ${stopsAfterArrow.join(', ')}`);
    check('dimensions are reported separately, with no overall grade', (await page.count('#dimensions .dimension')) === 5 && /of 6/.test(await page.text('#dimensions')), (await page.text('#dimensions')).slice(0, 90));
    // Scroll to the top first, so the sticky artifact panel is captured where it sits at rest.
    await page.evaluate('window.scrollTo(0, 0)');
    await delay(300);
    await page.screenshot(join(SHOTS, 'report-1440.png'), { fullPage: true });
    });


    await runSection('4. Hidden issues', async () => {
    // 4. Hidden issues
    const issueCount = await page.count('#issues .issue');
    check('hidden issue grid lists every expert issue', issueCount === 5, `${issueCount} issues`);
    const labels = SCENARIO.issues.map((issue) => issue.label);
    const issueTextBefore = await page.text('#issues');
    hiddenIds = state.report.coverage.issues.filter((issue) => issue.status !== 'covered').map((issue) => issue.id);
    const leaked = state.report.coverage.issues.filter((issue) => issue.status !== 'covered' && issueTextBefore.includes(issue.label));
    check('hidden issues do not reveal their label before the student asks', hiddenIds.length > 0 && leaked.length === 0, `${hiddenIds.length} hidden, ${leaked.length} labels visible`);
    // The export follows the same rule before anything is revealed.
    const exportBeforeReveal = JSON.parse((await page.evaluate('window.LinkBack.exportText("json")')).text);
    const exportTextBeforeReveal = JSON.stringify(exportBeforeReveal.coverage);
    const descriptiveIds = SCENARIO.issues.map((issue) => issue.id);
    const hiddenLabels = SCENARIO.issues.filter((_, index) => state.report.coverage.issues[index].status !== 'covered').map((issue) => issue.label);
    check(
      'JSON export withholds every issue that is not covered or revealed, naming it only by its position',
      coverageExportHolds(exportBeforeReveal.coverage, state.report.coverage, state.revealed) && descriptiveIds.concat(hiddenLabels).every((text) => !exportTextBeforeReveal.includes(text)),
      `${exportBeforeReveal.coverage.issues.filter((issue) => issue.label === null).length} of ${issueCount} issues exported by position only`,
    );
    const firstHiddenSelector = hiddenIds.length ? `#issues .issue[data-issue="${hiddenIds[0]}"] [data-action="issue-question"]` : null;
    if (firstHiddenSelector) {
      await page.click(firstHiddenSelector);
      const issueText = await page.text(`#issues .issue[data-issue="${hiddenIds[0]}"]`);
      const probe = SCENARIOS[0].issues.find((issue) => issue.id === hiddenIds[0]).probe;
      check('a hidden issue shows its question on request and keeps its label hidden', issueText.includes(probe) && !issueText.includes(SCENARIOS[0].issues.find((issue) => issue.id === hiddenIds[0]).label), probe.slice(0, 60));
      await page.click(`#issues .issue[data-issue="${hiddenIds[0]}"] [data-action="issue-reveal"]`);
      const revealedText = await page.text(`#issues .issue[data-issue="${hiddenIds[0]}"]`);
      check('the expert note appears only after a deliberate reveal action', revealedText.includes(SCENARIOS[0].issues.find((issue) => issue.id === hiddenIds[0]).note.slice(0, 30)) && (await getState(page)).revealed.includes(hiddenIds[0]));
    }
    check('attention list is present and does not name hidden issues', (await page.count('#attention li')) >= 1 && !(await page.text('#attention')).includes('No control group'), (await page.text('#attention li')).slice(0, 80));
    });


    await runSection('5. Revision loop and determinism', async () => {
    // 5. Revision loop and determinism
    await page.click('[data-action="revise"]');
    const questionCount = await page.text('#question-count');
    const questionText = await page.text('#question-text');
    check('revision asks one targeted question at a time', /^Question 1 of \d+$/.test(questionCount) && questionText.endsWith('?'), `${questionCount}: ${questionText.slice(0, 60)}`);
    await appendFeedback(page, ' Sentence 2 says fertilizer was added to every tray, so add one tray without it to use as a control group. Sentence 4 says the results "proves that the fertilizer causes taller plants", but that is too strong; change it to say the fertilizer was linked to faster growth. The tallest plant at 31 cm is not enough evidence in sentence 5, so report the average height for each tray. Sentence 7 claims fertilizer "always gives the best results"; narrow this to bean plants in your three trays.');
    await page.click('#analyze-button');
    await waitReport(page, 2, 60000);
    state = await getState(page);
    check('a second analysis after revision produces a comparison', (await page.evaluate('document.querySelector("#delta").hidden')) === false && state.historyLength === 2, `history ${state.historyLength}`);
    const deltaRows = await page.count('#delta .delta-row');
    check('the comparison lists each dimension on its own', deltaRows === state.report.dimensions.length, `${deltaRows} rows`);
    const deltaText = await page.text('#delta');
    check('the comparison reports what improved and what is still open', /What improved:/.test(deltaText) && /Still to work on:/.test(deltaText), deltaText.slice(0, 100));
    const beforeRepeat = JSON.stringify(state.report);
    const repeatStarted = Date.now();
    await page.click('#analyze-button');
    await waitReport(page, 3, 60000);
    const afterRepeat = JSON.stringify((await getState(page)).report);
    check('repeating an analysis on unchanged text gives an identical report', beforeRepeat === afterRepeat, `history ${(await getState(page)).historyLength}`);
    INFO.repeatAnalysisMs = Date.now() - repeatStarted;
    });


    await runSection('6. Export', async () => {
    // 6. Export
    markdown = await page.evaluate('window.LinkBack.exportText("markdown")');
    jsonText = await page.evaluate('window.LinkBack.exportText("json")');
    json = JSON.parse(jsonText.text);
    check('Markdown export contains the report sections and the uncertainty statement', /# LinkBack evidence report/.test(markdown.text) && /## Your feedback/.test(markdown.text) && /## Sentence by sentence/.test(markdown.text) && /coaching signals, not grades/.test(markdown.text), `${markdown.text.length} characters, ${markdown.name}`);
    check('JSON export has the report schema and every sentence', json.schema === 'linkback-report/1' && json.sentences.length === state.report.sentences.length && json.revision !== null, `${json.sentences.length} sentences, revision rows ${json.revision ? json.revision.rows.length : 0}`);
    check(
      'JSON export shows a covered or revealed issue and keeps every other issue to its position',
      coverageExportHolds(json.coverage, state.report.coverage, state.revealed) && json.coverage.issues.some((issue) => issue.label !== null),
      `${json.coverage.issues.filter((issue) => issue.label !== null).length} of ${json.coverage.issues.length} issues shown`,
    );
    await page.click('[data-action="export-markdown"]');
    await page.click('[data-action="export-json"]');
    let files = [];
    for (let i = 0; i < 50; i += 1) {
      await delay(200);
      files = (await readdir(DOWNLOADS)).filter((name) => !name.endsWith('.crdownload'));
      if (files.some((f) => f.endsWith('.md')) && files.some((f) => f.endsWith('.json'))) break;
    }
    const mdFile = files.find((f) => f.endsWith('.md'));
    const jsonFile = files.find((f) => f.endsWith('.json'));
    const mdDisk = mdFile ? await readFile(join(DOWNLOADS, mdFile), 'utf8') : '';
    const jsonDisk = jsonFile ? await readFile(join(DOWNLOADS, jsonFile), 'utf8') : '';
    // Each export carries its own generation time, so that one line is set aside before comparing.
    const stableMarkdown = (text) => text.replace(/^Generated: .*$/m, 'Generated: <time>');
    const stableJson = (text) => { const parsed = JSON.parse(text); delete parsed.generatedAt; return JSON.stringify(parsed); };
    check(
      'real downloads of the Markdown and JSON reports match the exported text',
      Boolean(mdFile) && Boolean(jsonFile) && stableMarkdown(mdDisk) === stableMarkdown(markdown.text) && stableJson(jsonDisk) === stableJson(jsonText.text),
      `${mdFile}, ${jsonFile}`,
    );

    await consoleClean(chrome, 'guided flow');
    });


    await runSection('7. Network', async () => {
    // 7. Network
    const foreign = foreignRequests(chrome.activity, origin);
    check('no request left the local origin', foreign.length === 0, foreign.map((f) => f.url).join(', ') || `${chrome.activity.requests.length} requests, all local`);
    const methods = [...new Set(chrome.activity.requests.map((r) => r.method))];
    check('the app only reads files, it never posts text anywhere', methods.every((m) => m === 'GET' || m === 'HEAD'), methods.join(','));
    INFO.requestCount = chrome.activity.requests.length;
    INFO.vendorBytesServed = server.requests.filter((r) => r.path.startsWith('/vendor/')).length;
    });


    await runSection('8. Widths and screenshots', async () => {
    // 8. Widths and screenshots
    for (const width of [820, 390]) {
      await page.setViewport(width, 900);
      await delay(300);
      const overflow = await page.evaluate('({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth })');
      check(`no horizontal overflow at ${width}px`, overflow.scroll <= overflow.inner + 1, `scrollWidth ${overflow.scroll}, viewport ${overflow.inner}`);
      if (width === 390) {
        const order = await page.evaluate('(() => ["#screen-desk .panel-artifact", "#screen-desk .panel-editor", "#screen-desk .panel-report"].map((s) => document.querySelector(s).getBoundingClientRect().top))()');
        check('phone layout stacks artifact, editor and report in that order', order[0] < order[1] && order[1] < order[2], order.map(Math.round).join(' < '));
      }
      await page.evaluate('window.scrollTo(0, 0)');
      await delay(300);
      await page.screenshot(join(SHOTS, `report-${width}.png`), { fullPage: true });
    }    await page.setViewport(1440, 900);
    await delay(200);
    });


    await runSection('9. Accessibility', async () => {
    // 9. Accessibility
    const PAIRS = {
      'ink on paper': ['--ink', '--paper'],
      'muted text on panel': ['--ink-muted', '--panel'],
      'evidence on its tint': ['--evidence', '--evidence-soft'],
      'attention on its tint': ['--attention', '--attention-soft'],
      'alert on its tint': ['--alert', '--alert-soft'],
      'covered on its tint': ['--covered', '--covered-soft'],
      'primary button text': ['--paper', '--ink'],
    };
    const ratios = await page.evaluate(`(() => Object.fromEntries(Object.entries(${JSON.stringify(PAIRS)}).map(([name, pair]) => [name, Number(window.__pairContrast(pair[0], pair[1]).toFixed(2))])))()`);
    check('text and background colour pairs meet WCAG AA in normal mode', Object.values(ratios).every((r) => r >= 4.5), Object.entries(ratios).map(([k, v]) => `${k} ${v}`).join(', '));
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-contrast', value: 'more' }] });
    await delay(200);
    const highRatios = await page.evaluate(`(() => Object.fromEntries(Object.entries(${JSON.stringify(PAIRS)}).map(([name, pair]) => [name, Number(window.__pairContrast(pair[0], pair[1]).toFixed(2))])))()`);
    check('text contrast stays readable in high-contrast mode', Object.values(highRatios).every((r) => r >= 7), Object.entries(highRatios).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', '));
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-contrast', value: '' }] });
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await delay(200);
    const motion = await page.evaluate('(() => ({ transition: getComputedStyle(document.querySelector("#artifact-sentences .sentence")).transitionDuration, animation: getComputedStyle(document.querySelector(".screen:not([hidden])")).animationName }))()');
    check('reduced-motion setting disables transitions and animations', motion.transition === '0s' && motion.animation === 'none', JSON.stringify(motion));
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: '' }] });
    });


    await runSection('10. Keyboard-only journey', async () => {
    // 10. Keyboard-only journey on a fresh page
    const keys = await chrome.newPage();
    await keys.setViewport(1440, 900);
    await keys.navigate(`${server.url}/`);
    await keys.waitFor('Boolean(window.LinkBack)', { timeout: 15000 });
    await keys.click('body');
    const reachedPrimary = await tabUntil(keys, '[data-action="start-guided"]');
    await keys.press('Enter');
    await keys.waitFor('!document.querySelector("#screen-desk").hidden', { timeout: 10000 });
    check('keyboard only: the guided practice can be started', reachedPrimary, 'Tab to the primary action, then Enter');
    const reachedSample = await tabUntil(keys, '[data-action="load-sample"]', 8);
    await keys.press('Enter');
    const reachedAnalyze = await tabUntil(keys, '#analyze-button', 6);
    await keys.press('Enter');
    await waitReport(keys, 1, 120000);
    check('keyboard only: the sample loads and analysis runs', reachedSample && reachedAnalyze && (await getState(keys)).historyLength === 1);
    const focusedChip = await tabUntil(keys, '#chips .chip', 6);
    await keys.press('Enter');
    const pressedChip = await keys.evaluate('document.querySelector("#chips .chip").getAttribute("aria-pressed")');
    check('keyboard only: an evidence card can be selected', focusedChip && pressedChip === 'true');
    const reachedReveal = await tabUntil(keys, '[data-action="issue-question"]', 10);
    await keys.press('Enter');
    check('keyboard only: a hidden issue question can be requested', reachedReveal && (await keys.count('.issue .question')) >= 1);
    check('keyboard only: focus stays on the issue card after the report is redrawn', await keys.evaluate('Boolean(document.activeElement && document.activeElement.classList.contains("issue"))'), 'focus is not lost to the top of the page');
    const reachedExport = await tabUntil(keys, '[data-action="export-json"]', 20);
    const focusAfterTabs = await keys.evaluate('document.activeElement ? document.activeElement.tagName + " " + (document.activeElement.dataset.action || "") + " " + (document.activeElement.textContent || "").trim().slice(0, 40) : "none"');
    // Count the handler's own invocations, so a missing file can be told from a missing activation.
    await keys.evaluate('(() => { window.__exportClicks = 0; window.__exportActivation = []; document.addEventListener("click", (event) => { if (event.target.closest && event.target.closest("[data-action=export-json]")) { window.__exportClicks += 1; window.__exportActivation.push(navigator.userActivation ? navigator.userActivation.isActive : null); } }, true); return true; })()');
    const completedBefore = [...chrome.activity.downloads.values()].filter((d) => d.state === 'completed').length;
    if (reachedExport) await keys.press('Enter');
    const exportClicks = await keys.evaluate('window.__exportClicks');
    const exportActivation = await keys.evaluate('JSON.stringify(window.__exportActivation)');
    // Two exports in the same minute receive the same file name, so files are not counted.
    // The browser's own completed downloads are counted, and the file on disk is read back.
    let completedAfter = completedBefore;
    for (let i = 0; i < 50; i += 1) {
      await delay(200);
      completedAfter = [...chrome.activity.downloads.values()].filter((d) => d.state === 'completed').length;
      if (completedAfter > completedBefore) break;
    }
    check('keyboard only: Enter activates the export control', reachedExport && exportClicks >= 1, `focus ended on: ${focusAfterTabs}; handler ran ${exportClicks} time(s), user activation ${exportActivation}`);
    const keyboardJsonFile = (await readdir(DOWNLOADS)).find((name) => name.endsWith('.json'));
    const keyboardReportOnDisk = keyboardJsonFile ? JSON.parse(await readFile(join(DOWNLOADS, keyboardJsonFile), 'utf8')) : null;
    check(
      'keyboard-only export writes a file in headless Chrome',
      completedAfter > completedBefore && keyboardReportOnDisk !== null && keyboardReportOnDisk.feedback.sentenceCount === 6 && keyboardReportOnDisk.revision === null,
      `${completedBefore} completed downloads before, ${completedAfter} after; the file on disk now holds the keyboard page report with ${keyboardReportOnDisk ? keyboardReportOnDisk.feedback.sentenceCount : 'no'} sentences`,
    );
    const outline = await keys.evaluate('(() => { const el = document.activeElement; const s = getComputedStyle(el); return { style: s.outlineStyle, width: s.outlineWidth }; })()');
    check('keyboard focus is visibly outlined', outline.style !== 'none' && parseFloat(outline.width) >= 2, JSON.stringify(outline));
    await consoleClean(chrome, 'keyboard journey');
    });


    await runSection('11. Restart during a running analysis', async () => {
    // 11. A report is on screen, a second analysis is running, and the student chooses Start over.
    const stale = await chrome.newPage();
    await stale.setViewport(1440, 900);
    await stale.send('Page.addScriptToEvaluateOnNewDocument', { source: MODEL_GATE });
    await stale.navigate(`${server.url}/`);
    await stale.waitFor('Boolean(window.LinkBack && window.__modelGate)', { timeout: 15000 });
    await stale.click('[data-action="start-guided"]');
    await stale.waitFor('!document.querySelector("#screen-desk").hidden', { timeout: 10000 });
    await stale.click('[data-action="load-sample"]');
    await stale.click('#analyze-button');
    await waitReport(stale, 1, 120000);
    await stale.evaluate('window.__modelGate.hold("embed")');
    await appendFeedback(stale, ' The conclusion is wrong.');
    await stale.click('#analyze-button');
    await stale.waitFor('window.__modelGate.waiting() === 1', { timeout: 20000 });
    const running = await getState(stale);
    check('a second analysis is running when Start over is chosen', running.busy && running.historyLength === 1, `busy ${running.busy}, history ${running.historyLength}`);

    await stale.click('[data-action="restart"]');
    const cleared = await stale.evaluate(DESK_STATE);
    check(
      'Start over clears the desk at once while an analysis is still running',
      cleared.feedback === '' && cleared.analyzeDisabled && cleared.analyzeLabel === 'Analyze my feedback' && cleared.ariaBusy === 'false' && cleared.reportHidden && cleared.reviseHidden && !cleared.state.busy && cleared.state.historyLength === 0 && cleared.state.report === null && cleared.state.revealed.length === 0 && cleared.exportJson === null,
      `editor ${cleared.feedback.length} characters, button "${cleared.analyzeLabel}", history ${cleared.state.historyLength}`,
    );

    await stale.evaluate('window.__modelGate.release()');
    await stale.waitFor('window.__modelGate.replies >= 1', { timeout: 60000 });
    await delay(300);
    const afterReply = await stale.evaluate(DESK_STATE);
    check(
      'the analysis that was running is dropped when its result arrives, so the desk stays empty',
      afterReply.state.historyLength === 0 && afterReply.state.report === null && afterReply.reportHidden && !afterReply.state.busy && afterReply.exportJson === null && afterReply.state.model.ready,
      `history ${afterReply.state.historyLength}, report ${afterReply.reportHidden ? 'hidden' : 'shown'}`,
    );

    const secondText = 'Sentence 5 gives only the tallest plant, so report the average height for each tray.';
    await stale.type('#feedback', secondText);
    await stale.click('#analyze-button');
    await waitReport(stale, 1, 60000);
    const second = await getState(stale);
    const secondExport = JSON.parse((await stale.evaluate('window.LinkBack.exportText("json")')).text);
    check(
      'the next analysis after Start over is a first check, with nothing to compare against',
      second.historyLength === 1 && (await stale.evaluate('document.querySelector("#delta").hidden')) && secondExport.revision === null && secondExport.feedback.text === secondText && secondExport.sentences.length === 1,
      `history ${second.historyLength}, comparison ${secondExport.revision === null ? 'none' : `check ${secondExport.revision.checkNumber}`}`,
    );

    await appendFeedback(stale, ' The conclusion overstates what one windowsill can show.');
    await stale.click('#analyze-button');
    await waitReport(stale, 2, 60000);
    const thirdExport = JSON.parse((await stale.evaluate('window.LinkBack.exportText("json")')).text);
    const beforeValues = second.report.dimensions.map((dimension) => (dimension.value === null ? null : Number(dimension.value.toFixed(4))));
    check(
      'a comparison made after Start over starts from the new first check',
      (await stale.evaluate('document.querySelector("#delta").hidden')) === false && /Check 2 compared with check 1/.test(await stale.text('#delta')) && thirdExport.revision !== null && thirdExport.revision.checkNumber === 2 && JSON.stringify(thirdExport.revision.rows.map((row) => (row.before ? row.before.value : null))) === JSON.stringify(beforeValues),
      thirdExport.revision ? `check ${thirdExport.revision.checkNumber}, compared against ${JSON.stringify(beforeValues)}` : 'no comparison',
    );

    // Leaving the desk while the first analysis is still loading the model, then coming back.
    const left = await chrome.newPage();
    await left.setViewport(1440, 900);
    await left.send('Page.addScriptToEvaluateOnNewDocument', { source: MODEL_GATE });
    await left.navigate(`${server.url}/`);
    await left.waitFor('Boolean(window.LinkBack && window.__modelGate)', { timeout: 15000 });
    await left.evaluate('window.__modelGate.hold("load")');
    await left.click('[data-action="start-guided"]');
    await left.waitFor('!document.querySelector("#screen-desk").hidden', { timeout: 10000 });
    await left.click('[data-action="load-sample"]');
    await left.click('#analyze-button');
    await left.waitFor('window.__modelGate.waiting() === 1', { timeout: 20000 });
    await left.click('.brand[data-action="home"]');
    await left.waitFor('!document.querySelector("#screen-start").hidden', { timeout: 5000 });
    await left.click('[data-action="start-guided"]');
    await left.waitFor('!document.querySelector("#screen-desk").hidden', { timeout: 10000 });
    const returned = await left.evaluate(DESK_STATE);
    check(
      'leaving during the first analysis and coming back shows an empty desk, with the model still loading',
      returned.feedback === '' && returned.reportHidden && returned.state.historyLength === 0 && !returned.state.busy && returned.state.model.loading && returned.state.model.loadError === null && returned.fallbackHidden,
      `history ${returned.state.historyLength}, model loading ${returned.state.model.loading}, load error ${returned.state.model.loadError}`,
    );
    const returnedText = 'Good job! The conclusion is wrong, and sentence 4 claims more than one windowsill can show.';
    await left.type('#feedback', returnedText);
    await left.waitFor('!document.querySelector("#analyze-button").disabled', { timeout: 5000 });
    await left.click('#analyze-button');
    await left.evaluate('window.__modelGate.release()');
    await waitReport(left, 1, 120000);
    const afterReturn = await getState(left);
    const afterReturnExport = JSON.parse((await left.evaluate('window.LinkBack.exportText("json")')).text);
    check(
      'the model download that was already running is reused, and only the new analysis reaches the desk',
      afterReturn.historyLength === 1 && afterReturn.engine === 'minilm-wasm' && afterReturn.model.ready && afterReturn.model.loadError === null && afterReturnExport.feedback.text === returnedText && afterReturnExport.revision === null && (await left.evaluate('document.querySelector("#fallback-row").hidden')),
      `history ${afterReturn.historyLength}, engine ${afterReturn.engine}, model ready ${afterReturn.model.ready}`,
    );

    // Start over while the first model load is held, then let that background load succeed.
    const background = await chrome.newPage();
    await background.setViewport(1440, 900);
    await background.send('Page.addScriptToEvaluateOnNewDocument', { source: MODEL_GATE });
    await background.navigate(`${server.url}/`);
    await background.waitFor('Boolean(window.LinkBack && window.__modelGate)', { timeout: 15000 });
    await background.evaluate('window.__modelGate.hold("load")');
    await background.click('[data-action="start-guided"]');
    await background.waitFor('!document.querySelector("#screen-desk").hidden', { timeout: 10000 });
    await background.click('[data-action="load-sample"]');
    await background.click('#analyze-button');
    await background.waitFor('window.__modelGate.waiting() === 1', { timeout: 20000 });
    await background.click('[data-action="restart"]');
    const loadingAfterRestart = await background.evaluate(DESK_STATE);
    check(
      'after Start over during the first download, the status line says the download is still running',
      /Downloading the model and runtime from this site\./.test(loadingAfterRestart.modelState) && loadingAfterRestart.state.model.loading && loadingAfterRestart.fallbackHidden,
      `status: ${loadingAfterRestart.modelState}`,
    );
    await background.evaluate('window.__modelGate.release()');
    const readyUpdated = await textEventually(background, '#model-state', /^Model ready\./, 12000);
    const backgroundAfter = await background.evaluate(DESK_STATE);
    check(
      'after Start over during the first download, a finished background load updates the model status',
      readyUpdated && backgroundAfter.state.model.ready && backgroundAfter.state.model.loadError === null && backgroundAfter.state.historyLength === 0 && backgroundAfter.reportHidden && !backgroundAfter.state.busy && backgroundAfter.fallbackHidden,
      `status: ${backgroundAfter.modelState}`,
    );

    // The same interrupted first load, this time failing after the desk has been cleared.
    const failedBackground = await chrome.newPage();
    await failedBackground.setViewport(1440, 900);
    await failedBackground.send('Page.addScriptToEvaluateOnNewDocument', { source: MODEL_GATE });
    await failedBackground.navigate(`${server.url}/`);
    await failedBackground.waitFor('Boolean(window.LinkBack && window.__modelGate)', { timeout: 15000 });
    await failedBackground.evaluate('window.__modelGate.hold("load")');
    await failedBackground.click('[data-action="start-guided"]');
    await failedBackground.waitFor('!document.querySelector("#screen-desk").hidden', { timeout: 10000 });
    await failedBackground.click('[data-action="load-sample"]');
    await failedBackground.click('#analyze-button');
    await failedBackground.waitFor('window.__modelGate.waiting() === 1', { timeout: 20000 });
    await failedBackground.click('[data-action="restart"]');
    await failedBackground.evaluate('window.__modelGate.failNextLoad("Workers are disabled for this test."); window.__modelGate.release()');
    const failureUpdated = await textEventually(failedBackground, '#model-state', /The model could not load:/, 12000);
    const failureAfter = await failedBackground.evaluate(DESK_STATE);
    check(
      'after Start over during the first download, a failed background load updates the model status and offers rule-only analysis',
      failureUpdated && !failureAfter.fallbackHidden && failureAfter.state.model.loadError === 'Workers are disabled for this test.' && failureAfter.state.historyLength === 0 && failureAfter.reportHidden && !failureAfter.state.busy,
      `status: ${failureAfter.modelState}`,
    );
    check('the failed-load message does not double its final full stop', !failureAfter.modelState.includes('..'), failureAfter.modelState);
    await consoleClean(chrome, 'restart during a running analysis');
    });


    await runSection('12. Own artifact mode', async () => {
    // 12. Own artifact mode
    const own = await chrome.newPage();
    await own.setViewport(1440, 900);
    await own.navigate(`${server.url}/`);
    await own.waitFor('Boolean(window.LinkBack)', { timeout: 15000 });
    await own.click('[data-action="start-own"]');
    await own.waitFor('!document.querySelector("#screen-own").hidden', { timeout: 5000 });
    await own.click('#own-form button[type="submit"]');
    check('an empty artifact is refused with a message', !(await own.evaluate('document.querySelector("#own-error").hidden')));
    await own.type('#own-artifact', 'z'.repeat(12001));
    await own.click('#own-form button[type="submit"]');
    const tooLong = await own.text('#own-error');
    check('an artifact over the limit is refused without being cut', /12,001/.test(tooLong) && /Nothing was cut/.test(tooLong), tooLong.slice(0, 90));
    await clearField(own, '#own-artifact');
    await own.type('#own-artifact', 'The bridge was built from popsicle sticks. We tested it with forty grams of weight. It held without bending. Next time we would test it to failure and compare three designs.');
    await own.click('#own-form button[type="submit"]');
    await own.waitFor('!document.querySelector("#screen-desk").hidden', { timeout: 5000 });
    check('own-artifact desk hides the sample shortcut', await own.evaluate('document.querySelector("#sample-button").hidden'));
    await own.type('#feedback', 'Good job! The third sentence is unclear. You should say which design held the most weight.');
    await own.click('#analyze-button');
    await waitReport(own, 1, 60000);
    const ownState = await getState(own);
    check('own artifact reports evidence and quality only, with no invented issue bank', ownState.mode === 'own' && ownState.report.coverage === null && ownState.report.dimensions.length === 4 && /never invents one/.test(await own.text('#issues')), `engine ${ownState.engine}`);
    check('a fabricated artifact cannot produce a coverage grid', (await own.count('#issues .issue')) === 0);
    });


    await runSection('13. Rule-only fallback and worker start retry', async () => {
    // 13. Rule-only fallback when the worker cannot start
    const fallback = await chrome.newPage();
    await fallback.setViewport(1440, 900);
    await fallback.send('Page.addScriptToEvaluateOnNewDocument', { source: "window.Worker = class { constructor() { throw new Error('Workers are disabled for this test'); } };" });
    await fallback.navigate(`${server.url}/`);
    await fallback.waitFor('Boolean(window.LinkBack)', { timeout: 15000 });
    await fallback.click('[data-action="start-guided"]');
    await fallback.click('[data-action="load-sample"]');
    await fallback.click('#analyze-button');
    await fallback.waitFor('!document.querySelector("#fallback-row").hidden', { timeout: 20000 });
    const errorMessage = await fallback.text('#model-state');
    check('a failed model load is reported honestly with two ways forward', /could not load/.test(errorMessage) && /rule-only analysis/.test(errorMessage), errorMessage.slice(0, 90));
    await fallback.click('[data-action="use-rules"]');
    await waitReport(fallback, 1, 30000);
    const fallbackState = await getState(fallback);
    check('rule-only analysis is labeled and never claims a strong link', fallbackState.engine === 'rules-only' && fallbackState.report.sentences.every((s) => s.label !== 'strong') && /Rule-only analysis is on/.test(await fallback.text('#model-state')), fallbackState.report.sentences.map((s) => s.label).join(','));
    await consoleClean(chrome, 'own artifact and fallback');

    // The worker fails to start, which reaches the page as an error event. The student then
    // presses the main button again rather than one of the two buttons it offers.
    const retry = await chrome.newPage();
    await retry.setViewport(1440, 900);
    await retry.send('Page.addScriptToEvaluateOnNewDocument', { source: WORKER_STANDIN });
    await retry.navigate(`${server.url}/`);
    await retry.waitFor('Boolean(window.LinkBack && window.__workerStandin)', { timeout: 15000 });
    await retry.click('[data-action="start-guided"]');
    await retry.waitFor('!document.querySelector("#screen-desk").hidden', { timeout: 10000 });
    await retry.click('[data-action="load-sample"]');
    await retry.click('#analyze-button');
    await retry.waitFor('!document.querySelector("#fallback-row").hidden', { timeout: 20000 });
    const standin = () => retry.evaluate('(() => { const s = window.__workerStandin; return { created: s.created, real: s.real, terminated: s.failed.map((worker) => worker.terminated) }; })()');
    const firstFailure = await retry.evaluate(DESK_STATE);
    check(
      'a worker that fails to start is reported with two ways forward, and the main button can be pressed again',
      /The model could not load: The model worker failed to start: The worker script could not be started \(stand-in for this check\)\. You can try again, or continue with rule-only analysis/.test(firstFailure.modelState) && !firstFailure.fallbackHidden && !firstFailure.state.busy && firstFailure.state.model.ready === false && firstFailure.analyzeLabel === 'Analyze my feedback' && !firstFailure.analyzeDisabled,
      firstFailure.modelState.slice(0, 96),
    );

    const retryStarted = Date.now();
    await retry.click('#analyze-button');
    let retrySettled = false;
    for (let i = 0; i < 60; i += 1) {
      await delay(100);
      if (!(await getState(retry)).busy) {
        retrySettled = true;
        break;
      }
    }
    INFO.workerStartRetryMs = Date.now() - retryStarted;
    const secondFailure = await retry.evaluate(DESK_STATE);
    const afterRetry = await standin();
    check(
      'after a failed start, the main button starts a new worker and reports a second failure instead of waiting',
      retrySettled && secondFailure.analyzeLabel === 'Analyze my feedback' && secondFailure.ariaBusy === 'false' && !secondFailure.analyzeDisabled && secondFailure.reportHidden && !secondFailure.fallbackHidden && /The model worker failed to start:/.test(secondFailure.modelState) && secondFailure.state.model.ready === false && secondFailure.state.model.loading === false && secondFailure.state.model.loadError !== null && afterRetry.created === 2 && afterRetry.real === 0 && afterRetry.terminated.join(',') === '1,1',
      `${retrySettled ? `desk free after ${INFO.workerStartRetryMs} ms` : `desk still busy after ${INFO.workerStartRetryMs} ms`}, ${afterRetry.created} workers created, terminated ${afterRetry.terminated.join(', ')}`,
    );

    await retry.click('[data-action="restart"]');
    const afterRestart = await retry.evaluate(DESK_STATE);
    check(
      'Start over after a failed worker start shows the failure and its two buttons, not a download that is not running',
      afterRestart.feedback === '' && afterRestart.analyzeDisabled && !afterRestart.state.busy && !afterRestart.fallbackHidden && /The model could not load: The model worker failed to start:/.test(afterRestart.modelState) && afterRestart.state.model.ready === false && afterRestart.state.model.loading === false && afterRestart.state.model.loadError !== null,
      `status: ${afterRestart.modelState.slice(0, 96)}`,
    );

    await retry.click('[data-action="load-sample"]');
    await retry.click('#analyze-button');
    await waitReport(retry, 1, 120000);
    const recovered = await getState(retry);
    const afterRecovery = await standin();
    check(
      'the analysis after two failed starts creates the real worker, loads the model and produces a report',
      recovered.historyLength === 1 && recovered.engine === 'minilm-wasm' && recovered.model.ready && recovered.model.loadError === null && (await retry.evaluate('document.querySelector("#fallback-row").hidden')) && afterRecovery.created === 3 && afterRecovery.real === 1,
      `${afterRecovery.created} workers created, ${afterRecovery.real} of them real, engine ${recovered.engine}`,
    );
    await consoleClean(chrome, 'worker start retry');
    });


    await runSection('14. Hosting under a path prefix', async () => {
    // 14. Hosting under a path prefix, warm browser cache
    prefixed = await startServer({ root: ROOT, prefix: 'linkback' });
    const sub = await chrome.newPage();
    await sub.setViewport(1440, 900);
    const warmStarted = Date.now();
    const warm = await guidedFlow(sub, `${prefixed.url}/`, { label: 'prefix' });
    check('the site works when hosted under a path prefix', warm.state.engine === 'minilm-wasm' && warm.state.report.sentences.length === 6, `${prefixed.url}`);
    INFO.warmAnalysisMs = warm.ms;
    INFO.prefixVendorRequests = vendorPaths(prefixed.requests).filter((p) => p.startsWith('/linkback/vendor/')).length;
    check('under the prefix, model files load from the prefixed path', INFO.prefixVendorRequests >= 5, `${INFO.prefixVendorRequests} vendor requests under /linkback`);
    await consoleClean(chrome, 'path prefix');
    });


    await runSection('14b. Additional practice scenarios', async () => {
    // Verify the remaining two practice scenarios (civics-essay and bug-report) end-to-end
    // in the real browser, along with the feedback placeholder and input-time sample banner dismissal.
    for (const scenarioId of ['civics-essay', 'bug-report']) {
      const target = SCENARIOS.find((item) => item.id === scenarioId);
      await page.click('.brand[data-action="home"]');
      await page.waitFor('!document.querySelector("#screen-start").hidden', { timeout: 5000 });
      await page.click(`[data-scenario="${scenarioId}"]`);
      await page.waitFor('!document.querySelector("#screen-desk").hidden', { timeout: 10000 });
      const editorMeta = await page.evaluate('({ title: document.querySelector("#desk-title").textContent, sentences: document.querySelectorAll("#artifact-sentences .sentence").length, placeholder: document.querySelector("#feedback").placeholder, hasReminder: Boolean(document.querySelector(".reminder")) })');
      check(
        `practice scenario "${scenarioId}" opens with its title, 8 sentences and placeholder prompt`,
        editorMeta.title === target.title && editorMeta.sentences === 8 && /speaking to the author/i.test(editorMeta.placeholder) && !editorMeta.hasReminder,
        JSON.stringify(editorMeta),
      );
      await page.click('[data-action="load-sample"]');
      const bannerBefore = await page.evaluate('document.querySelector("#sample-banner").hidden');
      await appendFeedback(page, ' ');
      const bannerAfterInput = await page.evaluate('document.querySelector("#sample-banner").hidden');
      check(
        `sample banner hides immediately on input in "${scenarioId}"`,
        bannerBefore === false && bannerAfterInput === true,
        `before=${bannerBefore}, afterInput=${bannerAfterInput}`,
      );
      await page.click('[data-action="load-sample"]');
      await page.click('#analyze-button');
      await waitReport(page, 1, 60000);
      const scenarioState = await getState(page);
      const issueCount = await page.count('#issues .issue');
      const extraCheck =
        scenarioId === 'civics-essay'
          ? scenarioState.report.sentences.filter((s) => s.notes.some((n) => n.code === 'vague-praise')).length >= 3
          : scenarioState.report.sentences.length === 5;
      check(
        `practice scenario "${scenarioId}" runs local model analysis and reports 5 hidden issues`,
        scenarioState.scenarioId === scenarioId && scenarioState.engine === 'minilm-wasm' && scenarioState.report.sentences.length === 5 && issueCount === 5 && extraCheck,
        `engine=${scenarioState.engine}, sentences=${scenarioState.report.sentences.length}, issues=${issueCount}`,
      );
    }
    await consoleClean(chrome, 'additional practice scenarios');
    });


    await runSection('15. Methods screen', async () => {
    // 15. Methods screen and validation summary
    await page.click('[data-action="methods"]');
    await page.waitFor('!document.querySelector("#screen-methods").hidden', { timeout: 5000 });
    const methodsText = await page.text('#screen-methods');
    check('methods screen states model, licenses, limits and privacy boundary', /all-MiniLM-L6-v2/.test(methodsText) && /Apache-2.0/.test(methodsText) && /No classroom trial/.test(methodsText) && /writes nothing to localStorage or sessionStorage/.test(methodsText));
    INFO.methodsDiagram = {};
    const measureDiagram = async (width) => {
      await page.setViewport(width, 900);
      await delay(250);
      const geometry = await page.evaluate(`(() => {
        const svg = [...document.querySelectorAll('.diagram svg')].find((node) => getComputedStyle(node).display !== 'none');
        const padding = 2;
        // Text is drawn at its authored size times the scale of the diagram.
        const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
        const smallestText = Math.min(...[...svg.querySelectorAll('text')].map((text) => parseFloat(getComputedStyle(text).fontSize) * scale));
        const spills = [...svg.querySelectorAll('.diagram-box')].flatMap((box, boxIndex) => {
          const rect = box.querySelector('rect').getBBox();
          return [...box.querySelectorAll('text')].map((text) => {
            const b = text.getBBox();
            return { box: boxIndex, text: text.textContent.replace(/\\s+/g, ' ').trim(), x: b.x, y: b.y, right: b.x + b.width, bottom: b.y + b.height };
          }).filter((b) => b.x < rect.x + padding || b.right > rect.x + rect.width - padding || b.y < rect.y + padding || b.bottom > rect.y + rect.height - padding)
            .map((b) => \`box \${b.box}: \${b.text.slice(0, 42)}\`);
        });
        const texts = [...svg.querySelectorAll('.diagram-box text')].map((text, index) => {
          const b = text.getBBox();
          return { index, label: text.textContent.replace(/\\s+/g, ' ').trim().slice(0, 34), x: b.x, y: b.y, right: b.x + b.width, bottom: b.y + b.height };
        });
        const overlaps = [];
        for (let a = 0; a < texts.length; a += 1) {
          for (let b = a + 1; b < texts.length; b += 1) {
            const x = Math.min(texts[a].right, texts[b].right) - Math.max(texts[a].x, texts[b].x);
            const y = Math.min(texts[a].bottom, texts[b].bottom) - Math.max(texts[a].y, texts[b].y);
            if (x > 0.5 && y > 0.5) overlaps.push(\`\${texts[a].label} / \${texts[b].label}\`);
          }
        }
        const overflow = { scroll: document.documentElement.scrollWidth, inner: window.innerWidth };
        return { drawn: svg.getAttribute('class'), smallestText, spills, overlaps, overflow };
      })()`);
      INFO.methodsDiagram[width] = { drawn: geometry.drawn, smallestTextPx: Number(geometry.smallestText.toFixed(2)) };
      check(`methods diagram text stays inside its boxes with no overlap at ${width}px`, geometry.spills.length === 0 && geometry.overlaps.length === 0, `spills ${JSON.stringify(geometry.spills)}, overlaps ${JSON.stringify(geometry.overlaps)}`);
      check(`methods screen has no horizontal overflow at ${width}px`, geometry.overflow.scroll <= geometry.overflow.inner + 1, `scrollWidth ${geometry.overflow.scroll}, viewport ${geometry.overflow.inner}`);
      if (width >= 609) {
        check(`methods diagram text is at least 12 px tall at ${width}px`, geometry.smallestText >= 12, `${geometry.drawn} diagram, smallest text ${geometry.smallestText.toFixed(2)} px`);
      }
    };
    for (const width of [1440, 1024, 390]) await measureDiagram(width);
    await page.setViewport(1440, 900);
    await delay(250);
    await page.screenshot(join(SHOTS, 'methods-1440.png'), { fullPage: true });
    // The screenshot is taken where it always was, after the same three widths. The narrower
    // widths are measured afterwards. 821 px is the first width that draws the desktop diagram.
    for (const width of [821, 800, 768, 609]) await measureDiagram(width);
    await page.setViewport(1440, 900);
    await delay(250);
    });


    await runSection('16. Fixture validation with the real model', async () => {
    // 16. Fixture validation with the real model
    rows = await page.evaluate('window.LinkBack.runFixtures()');
    const dimensionOf = { label: 'grounding', specificity: 'specificity', nextStep: 'nextStep', tone: 'tone' };
    agreement = {};
    for (const key of ['label', 'specificity', 'nextStep', 'tone']) {
      const disagreements = rows.filter((row) => row.actual[key] !== row.expected[key]).map((row) => ({ id: row.id, category: row.category, expected: row.expected[key], actual: row.actual[key], similarity: row.similarity, scoreWithBoost: row.scoreWithBoost, anchor: row.anchor }));
      agreement[dimensionOf[key]] = { agree: rows.length - disagreements.length, total: rows.length, disagreements };
    }
    INFO.fixtureAgreement = Object.fromEntries(Object.entries(agreement).map(([k, v]) => [k, `${v.agree}/${v.total}`]));
    check('rule-based signals agree with every expected fixture label', ['specificity', 'nextStep', 'tone'].every((k) => agreement[k].agree === agreement[k].total), Object.entries(agreement).map(([k, v]) => `${k} ${v.agree}/${v.total}`).join(', '));
    check('every vague-praise and unanchored fixture is labeled as having no clear link', rows.filter((row) => ['praise', 'unanchored', 'harsh'].includes(row.category)).every((row) => row.actual.label === 'weak'), rows.filter((row) => ['praise', 'unanchored', 'harsh'].includes(row.category)).map((row) => `${row.id}:${row.similarity.toFixed(2)}`).join(' '));
    check('every strong fixture is tied to the artifact', rows.filter((row) => row.category === 'strong').every((row) => row.actual.label !== 'weak'), rows.filter((row) => row.category === 'strong').map((row) => `${row.id}:${row.similarity.toFixed(2)}->${row.anchor}`).join(' '));
    const validation = {
      schema: 'linkback-validation/1',
      generatedAt: new Date().toISOString(),
      engine: 'all-MiniLM-L6-v2 (quantized) running in this browser',
      engineId: 'minilm-wasm',
      fixtureCount: rows.length,
      thresholds: { grounding: { strong: GROUND.strong, partial: GROUND.partial, boostCap: GROUND.boostCap }, coverage: COVERAGE_THRESHOLDS },
      agreement,
      fixtures: rows.map((row) => ({ id: row.id, category: FIXTURE_CATEGORIES[row.category], text: row.text, expected: row.expected, actual: row.actual, similarity: row.similarity, scoreWithBoost: row.scoreWithBoost, anchorSentence: row.anchor })),
      note: 'Twenty feedback sentences written for this project, each with an expected label chosen when the sentence was written. A small check that the thresholds behave as intended, not a measure of real-world accuracy.',
    };
    await mkdir(join(ROOT, 'validation'), { recursive: true });
    await writeFile(join(ROOT, 'validation', 'fixture-results.json'), `${JSON.stringify(validation, null, 2)}\n`);

    // The same 20 fixtures analysed as one draft, against the record above, where each
    // is analysed on its own. The quantized runtime pads each batch of sentences, so a
    // similarity value moves a little with the sentences placed beside it. The size of
    // that move is recorded as a measurement of a known limit. It is not a pass or fail.
    const draft = await chrome.newPage();
    await draft.setViewport(1440, 900);
    await draft.navigate(`${server.url}/`);
    await draft.waitFor('Boolean(window.LinkBack)', { timeout: 15000 });
    await draft.click('[data-action="start-guided"]');
    await draft.waitFor('!document.querySelector("#screen-desk").hidden', { timeout: 10000 });
    await draft.type('#feedback', VALIDATION_FIXTURES.map((fixture) => fixture.text).join(' '));
    await draft.click('#analyze-button');
    await waitReport(draft, 1, 120000);
    const together = await getState(draft);
    const aligned = together.report.sentences.length === rows.length;
    const shifts = aligned ? together.report.sentences.map((sentence, index) => Number(Math.abs(sentence.similarity - rows[index].similarity).toFixed(4))) : [];
    INFO.fixturesAsOneDraft = {
      sentences: together.report.sentences.length,
      largestSimilarityShift: aligned ? Math.max(...shifts) : null,
      sentencesShiftedAtLeastTwoThousandths: shifts.filter((shift) => shift >= 0.002).length,
      labelsChanged: aligned ? together.report.sentences.filter((sentence, index) => sentence.label !== rows[index].actual.label).length : null,
      anchorsChanged: aligned ? together.report.sentences.filter((sentence, index) => sentence.anchor.number !== rows[index].anchor).length : null,
      anchorsChangedInNoClearLink: aligned ? together.report.sentences.filter((sentence, index) => sentence.anchor.number !== rows[index].anchor && rows[index].actual.label === 'weak').length : null,
    };
    await consoleClean(chrome, 'fixtures as one draft');
    });


  } catch (error) {
    exitCode = 1;
    check('the verification script ran to the end', false, error.message);
  } finally {
    const failed = RESULTS.filter((r) => !r.pass);
    if (failed.length) exitCode = 1;
    const summary = {
      generatedAt: new Date().toISOString(),
      browser: 'Google Chrome, headless, throwaway profile',
      checks: RESULTS.length,
      passed: RESULTS.length - failed.length,
      failed: failed.length,
      results: RESULTS,
      measurements: INFO,
    };
    await mkdir(join(ROOT, 'validation'), { recursive: true });
    await writeFile(join(ROOT, 'validation', 'browser-check-results.json'), `${JSON.stringify(summary, null, 2)}\n`);
    await chrome.close();
    await server.close();
    if (prefixed) await prefixed.close();
    await rm(WORK, { recursive: true, force: true });
    console.log(`\n${summary.passed} of ${summary.checks} checks passed, ${summary.failed} failed.`);
    console.log(`Measurements: ${JSON.stringify(INFO)}`);
  }
  process.exit(exitCode);
}

main().catch((error) => {
  console.error(error);
  process.exit(2);
});
