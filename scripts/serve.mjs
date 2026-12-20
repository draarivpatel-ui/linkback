// Minimal static file server for local verification. No dependencies.
// Can serve a repository at the root or under a path prefix, so the site can be
// checked the way a project page on a static host would serve it.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.ico': 'image/x-icon',
  '': 'application/octet-stream',
};

export async function startServer({ root, prefix = '', port = 0, host = '127.0.0.1' }) {
  const base = resolve(root);
  const cleanPrefix = prefix ? `/${prefix.replace(/^\/|\/$/g, '')}` : '';
  const requests = [];

  const server = createServer(async (request, response) => {
    const url = new URL(request.url, `http://${host}`);
    requests.push({ method: request.method, path: url.pathname, range: request.headers.range ?? null });
    const fail = (status, message) => {
      response.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' });
      response.end(request.method === 'HEAD' ? undefined : message);
    };
    if (cleanPrefix && !url.pathname.startsWith(`${cleanPrefix}/`) && url.pathname !== cleanPrefix) {
      fail(404, 'Not found');
      return;
    }
    let relative = decodeURIComponent(url.pathname.slice(cleanPrefix.length));
    if (relative === '' || relative.endsWith('/')) relative += 'index.html';
    const target = resolve(base, `.${relative}`);
    if (target !== base && !target.startsWith(base + sep)) {
      fail(403, 'Forbidden');
      return;
    }
    try {
      const body = await readFile(target);
      response.writeHead(200, {
        'content-type': MIME[extname(target).toLowerCase()] ?? MIME[''],
        'content-length': body.length,
        'cache-control': 'no-store',
      });
      response.end(request.method === 'HEAD' ? undefined : body);
    } catch {
      fail(404, 'Not found');
    }
  });

  await new Promise((resolveListen) => server.listen(port, host, resolveListen));
  const address = server.address();
  return {
    url: `http://${host}:${address.port}${cleanPrefix}`,
    origin: `http://${host}:${address.port}`,
    port: address.port,
    prefix: cleanPrefix,
    requests,
    close: () => new Promise((done) => server.close(done)),
  };
}

if (process.argv[1] && import.meta.url === `file://${resolve(process.argv[1])}`) {
  const root = resolve(process.argv[2] ?? '.');
  const port = Number(process.argv[3] ?? 8080);
  const prefix = process.argv[4] ?? '';
  const server = await startServer({ root, port, prefix });
  console.log(`Serving ${root} at ${server.url}`);
}
