import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createEmbedBridge } from '../src/embed-bridge.js';

// Stand-in for the browser's Worker. It keeps every message it is sent, lets a test
// deliver a reply or a start failure, and counts how often it is terminated.
class FakeWorker {
  static all = [];

  constructor(url, options) {
    this.url = String(url);
    this.type = options?.type ?? null;
    this.sent = [];
    this.onmessage = null;
    this.onerror = null;
    this.terminations = 0;
    FakeWorker.all.push(this);
  }

  postMessage(message) {
    this.sent.push(message);
  }

  terminate() {
    this.terminations += 1;
  }
}

const browserWorker = globalThis.Worker;

after(() => {
  globalThis.Worker = browserWorker;
});

function freshBridge(options) {
  FakeWorker.all = [];
  globalThis.Worker = FakeWorker;
  return createEmbedBridge(options);
}

const idle = { ready: false, loading: false, loadError: null };

function reply(worker, message) {
  worker.onmessage({ data: message });
}

function answer(worker, index, message) {
  reply(worker, { id: worker.sent[index].id, ...message });
}

// embed() posts its request on a later tick, once the model has been awaited.
const posted = () => new Promise((done) => setImmediate(done));

test('a worker that answers is kept for every later request', async () => {
  const bridge = freshBridge();
  const load = bridge.load();
  const worker = FakeWorker.all[0];
  assert.equal(FakeWorker.all.length, 1);
  assert.equal(worker.type, 'module');
  assert.match(worker.url, /model-worker\.js$/);
  assert.deepEqual(worker.sent.map((message) => message.type), ['load']);
  assert.deepEqual(bridge.status(), { ready: false, loading: true, loadError: null });

  answer(worker, 0, { type: 'loaded', model: 'all-MiniLM-L6-v2', dimensions: 384 });
  assert.deepEqual(await load, { id: 1, type: 'loaded', model: 'all-MiniLM-L6-v2', dimensions: 384 });
  assert.deepEqual(bridge.status(), { ready: true, loading: false, loadError: null });

  const embedding = bridge.embed(['First sentence.', 'Second sentence.']);
  await posted();
  assert.deepEqual(worker.sent[1], { id: 2, type: 'embed', texts: ['First sentence.', 'Second sentence.'] });
  answer(worker, 1, { type: 'vectors', dimensions: 2, vectors: [[1, 0], [0, 1]] });
  assert.deepEqual(await embedding, [[1, 0], [0, 1]]);

  // A ready model is not loaded again.
  assert.deepEqual(await bridge.load(), { ready: true });
  assert.equal(worker.sent.length, 2);
  assert.equal(FakeWorker.all.length, 1);
  assert.equal(worker.terminations, 0);
});

test('a worker that fails to start is discarded, and the next load starts a new worker', async () => {
  const bridge = freshBridge();
  const first = bridge.load();
  const failed = FakeWorker.all[0];
  const firstId = failed.sent[0].id;

  failed.onerror({ message: 'script blocked' });
  await assert.rejects(first, /The model worker failed to start: script blocked$/);
  assert.equal(failed.terminations, 1);
  assert.deepEqual(bridge.status(), { ready: false, loading: false, loadError: 'The model worker failed to start: script blocked' });

  // The request that was waiting on the failed worker is settled, so nothing waits forever.
  const second = bridge.load();
  assert.equal(FakeWorker.all.length, 2);
  const fresh = FakeWorker.all[1];
  assert.notEqual(fresh, failed);
  assert.deepEqual(fresh.sent.map((message) => message.type), ['load']);
  assert.notEqual(fresh.sent[0].id, firstId);
  assert.deepEqual(bridge.status(), { ready: false, loading: true, loadError: null });

  answer(fresh, 0, { type: 'loaded', model: 'all-MiniLM-L6-v2', dimensions: 384 });
  assert.deepEqual(await second, { id: 2, type: 'loaded', model: 'all-MiniLM-L6-v2', dimensions: 384 });

  const embedding = bridge.embed(['A sentence.']);
  await posted();
  assert.deepEqual(fresh.sent[1], { id: 3, type: 'embed', texts: ['A sentence.'] });
  answer(fresh, 1, { type: 'vectors', dimensions: 3, vectors: [[1, 2, 3]] });
  assert.deepEqual(await embedding, [[1, 2, 3]]);
  assert.deepEqual(bridge.status(), { ready: true, loading: false, loadError: null });
  assert.equal(fresh.terminations, 0);
  assert.equal(failed.terminations, 1);
});

test('a second failed start is reported again, and each failure discards its worker', async () => {
  const bridge = freshBridge();
  const first = bridge.load();
  FakeWorker.all[0].onerror({});
  // A start failure can arrive without a message.
  await assert.rejects(first, /^Error: The model worker failed to start\.$/);
  assert.deepEqual(bridge.status(), { ready: false, loading: false, loadError: 'The model worker failed to start.' });

  const second = bridge.load();
  FakeWorker.all[1].onerror({ message: 'still blocked' });
  await assert.rejects(second, /The model worker failed to start: still blocked$/);
  assert.equal(FakeWorker.all.length, 2);
  assert.deepEqual(FakeWorker.all.map((worker) => worker.terminations), [1, 1]);
  assert.deepEqual(bridge.status(), { ready: false, loading: false, loadError: 'The model worker failed to start: still blocked' });

  const third = bridge.load();
  assert.equal(FakeWorker.all.length, 3);
  answer(FakeWorker.all[2], 0, { type: 'loaded' });
  assert.deepEqual(await third, { id: 3, type: 'loaded' });
});

test('a failure after the model had loaded rejects the open request and reloads on a new worker', async () => {
  const bridge = freshBridge();
  const load = bridge.load();
  const worker = FakeWorker.all[0];
  answer(worker, 0, { type: 'loaded' });
  await load;
  assert.deepEqual(bridge.status(), { ready: true, loading: false, loadError: null });

  const embedding = bridge.embed(['A sentence.']);
  await posted();
  assert.deepEqual(worker.sent.map((message) => message.type), ['load', 'embed']);
  worker.onerror({ message: 'runtime stopped' });
  await assert.rejects(embedding, /The model worker failed to start: runtime stopped$/);
  assert.deepEqual(bridge.status(), idle);
  assert.equal(worker.terminations, 1);

  const retry = bridge.embed(['A sentence.']);
  const fresh = FakeWorker.all[1];
  assert.deepEqual(fresh.sent.map((message) => message.type), ['load']);
  assert.equal(bridge.status().loading, true);
  answer(fresh, 0, { type: 'loaded' });
  await posted();
  assert.deepEqual(fresh.sent.map((message) => message.type), ['load', 'embed']);
  answer(fresh, 1, { type: 'vectors', vectors: [[1]] });
  assert.deepEqual(await retry, [[1]]);
  assert.equal(fresh.terminations, 0);
});

test('a discarded worker can no longer reach the bridge, even with a second failure', async () => {
  const bridge = freshBridge();
  const first = bridge.load();
  const failed = FakeWorker.all[0];
  // Kept from before the failure, as an event already queued in the browser would be.
  const lateFailure = failed.onerror;
  const lateReply = failed.onmessage;
  const firstId = failed.sent[0].id;

  lateFailure({ message: 'script blocked' });
  await assert.rejects(first, /The model worker failed to start: script blocked$/);
  assert.equal(failed.onmessage, null);
  assert.equal(failed.onerror, null);

  const second = bridge.load();
  const fresh = FakeWorker.all[1];
  lateFailure({ message: 'a second report of the first failure' });
  lateReply({ data: { id: firstId, type: 'loaded' } });
  assert.equal(fresh.terminations, 0);
  assert.equal(FakeWorker.all.length, 2);
  assert.deepEqual(bridge.status(), { ready: false, loading: true, loadError: null });

  answer(fresh, 0, { type: 'loaded' });
  assert.deepEqual(await second, { id: 2, type: 'loaded' });
});

test('a load the worker reports as failed keeps that worker for the next attempt', async () => {
  const bridge = freshBridge();
  const first = bridge.load();
  const worker = FakeWorker.all[0];
  answer(worker, 0, { type: 'error', message: 'The model file could not be loaded from this site (HTTP 404).' });
  await assert.rejects(first, /HTTP 404/);
  assert.deepEqual(bridge.status(), { ready: false, loading: false, loadError: 'The model file could not be loaded from this site (HTTP 404).' });

  const second = bridge.load();
  assert.equal(FakeWorker.all.length, 1);
  assert.deepEqual(worker.sent.map((message) => message.type), ['load', 'load']);
  assert.equal(worker.terminations, 0);
  answer(worker, 1, { type: 'loaded' });
  assert.deepEqual(await second, { id: 2, type: 'loaded' });
});

test('terminate stops the active worker, rejects open requests as cancelled and resets status', async () => {
  const bridge = freshBridge();
  const pending = bridge.load();
  const worker = FakeWorker.all[0];

  bridge.terminate();
  await assert.rejects(pending, (error) => error.code === 'cancelled');
  assert.equal(worker.terminations, 1);
  assert.equal(worker.onmessage, null);
  assert.equal(worker.onerror, null);
  assert.deepEqual(bridge.status(), idle);
});
