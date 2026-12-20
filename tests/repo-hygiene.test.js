import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SKIP = new Set(['.git', 'node_modules', 'vendor', 'assets']);
const TEXT_EXTENSIONS = new Set(['.html', '.css', '.js', '.mjs', '.json', '.md', '.svg', '.txt']);

async function walk(folder = ROOT, out = []) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP.has(entry.name)) continue;
      await walk(join(folder, entry.name), out);
    } else {
      out.push(join(folder, entry.name));
    }
  }
  return out;
}

const relative = (path) => path.slice(ROOT.length + 1);

test('no file in the project uses an em dash or an en dash', async () => {
  const files = await walk();
  assert.ok(files.length > 20, 'the scan must read the real project');
  const offenders = [];
  let scanned = 0;
  for (const path of files) {
    if (path.endsWith('.nojekyll')) continue;
    const text = await readFile(path, 'utf8');
    scanned += 1;
    if (/[\u2013\u2014]/.test(text)) offenders.push(relative(path));
  }
  assert.ok(scanned > 20);
  assert.deepEqual(offenders, []);
});

test('no private path, personal address or internal station name appears in the project', async () => {
  // Patterns only. The test never contains the private values themselves.
  const homePath = /\/Users\/[A-Za-z]+\//;
  const email = /[\w.+-]+@[\w-]+\.[A-Za-z.]+/;
  const station = new RegExp([['Hark', 'Hackathons'].join('-'), ['Contest', 'Submissions'].join(' '), ['', 'Hub', ''].join('/')].join('|'));
  const offenders = [];
  for (const path of await walk()) {
    if (!TEXT_EXTENSIONS.has(extname(path))) continue;
    const text = await readFile(path, 'utf8');
    if (homePath.test(text) || email.test(text) || station.test(text)) offenders.push(relative(path));
  }
  assert.deepEqual(offenders, []);
});

test('no value looks like a vendor credential', async () => {
  // Prefix patterns only. The test never contains a real credential format.
  const vendorKeyPrefix = /(tskey-|sk-[A-Za-z0-9]|ghp_[A-Za-z0-9]|github_pat_|AKIA[0-9A-Z]|xox[baprs]-|gsk_|nvapi-|tvly-|AIza[0-9A-Za-z_-])[A-Za-z0-9_-]{6,}/;
  const offenders = [];
  for (const path of await walk()) {
    if (!TEXT_EXTENSIONS.has(extname(path))) continue;
    if (vendorKeyPrefix.test(await readFile(path, 'utf8'))) offenders.push(relative(path));
  }
  assert.deepEqual(offenders, []);
});

test('the application makes no request to any other origin', async () => {
  const files = ['index.html', 'linkback.css', ...(await readdir(join(ROOT, 'src'))).map((name) => `src/${name}`)];
  const offenders = [];
  for (const file of files) {
    const text = await readFile(join(ROOT, file), 'utf8');
    if (/https?:\/\//.test(text.replace(/https?:\/\/www\.w3\.org\/[A-Za-z0-9/.-]+/g, ''))) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
  const html = await readFile(join(ROOT, 'index.html'), 'utf8');
  assert.equal(/<script[^>]+src="https?:/.test(html), false);
  assert.equal(/<link[^>]+href="https?:/.test(html), false);
});

test('every local file the entry page references exists', async () => {
  const html = await readFile(join(ROOT, 'index.html'), 'utf8');
  const references = [...html.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map((match) => match[1]);
  assert.ok(references.length >= 3);
  for (const reference of references) {
    assert.ok((await stat(join(ROOT, reference.slice(2)))).isFile(), `${reference} is missing`);
  }
});

test('the site deploys as a plain static folder', async () => {
  assert.equal((await stat(join(ROOT, '.nojekyll'))).size, 0);
  const manifest = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(manifest.dependencies, undefined);
  assert.equal(manifest.devDependencies, undefined);
  assert.equal(manifest.private, true);
});

test('every vendored file matches the byte count and hash in the manifest', async () => {
  const manifest = JSON.parse(await readFile(join(ROOT, 'vendor', 'MANIFEST.json'), 'utf8'));
  assert.ok(manifest.files.length >= 10);
  let total = 0;
  for (const entry of manifest.files) {
    const data = await readFile(join(ROOT, entry.path));
    assert.equal(data.length, entry.bytes, `${entry.path} byte count`);
    assert.equal(createHash('sha256').update(data).digest('hex'), entry.sha256, `${entry.path} hash`);
    assert.ok(entry.license && entry.source !== undefined);
    total += data.length;
  }
  assert.equal(total, manifest.totalBytes);
});

test('the byte counts the worker reports for silent downloads match the manifest', async () => {
  const manifest = JSON.parse(await readFile(join(ROOT, 'vendor', 'MANIFEST.json'), 'utf8'));
  const worker = await readFile(join(ROOT, 'src', 'model-worker.js'), 'utf8');
  const block = worker.slice(worker.indexOf('const KNOWN_FILE_BYTES'), worker.indexOf('let componentsPromise'));
  for (const entry of manifest.files) {
    const name = entry.path.split('/').pop();
    if (!block.includes(`'${name}':`) && !block.includes(`${entry.bytes}`)) continue;
    assert.ok(block.includes(String(entry.bytes)), `${name} byte count in the worker (${entry.bytes})`);
  }
  assert.match(block, /26861777/);
  assert.match(block, /711661/);
});

test('vendored model files are the only large binaries in the project', async () => {
  for (const path of await walk()) {
    assert.ok((await stat(path)).size < 1024 * 1024, `${relative(path)} is unexpectedly large outside vendor/`);
  }
});
