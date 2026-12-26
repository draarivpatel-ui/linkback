// Embedding bridge for LinkBack.
// The only main-thread code that talks to the model worker. Requests carry an id,
// so a reply that arrives after the user has moved on is recognised as stale and
// dropped instead of overwriting a newer report.

export function createEmbedBridge({ onProgress, onLog } = {}) {
  let worker = null;
  let nextId = 1;
  const pending = new Map();
  let loading = null;
  let loadError = null;
  let ready = false;

  function ensureWorker() {
    if (worker) return worker;
    const created = new Worker(new URL('./model-worker.js', import.meta.url), { type: 'module' });
    worker = created;
    created.onmessage = (event) => {
      const data = event.data ?? {};
      if (data.type === 'progress') {
        onProgress?.(data);
        return;
      }
      if (data.type === 'log') {
        onLog?.(data.message);
        return;
      }
      const entry = pending.get(data.id);
      if (!entry) return; // stale reply, the request was already settled
      pending.delete(data.id);
      if (data.type === 'error') entry.reject(new Error(data.message ?? 'The model worker reported an error.'));
      else entry.resolve(data);
    };
    created.onerror = (event) => {
      if (worker !== created) return; // a worker that was already discarded reports nothing
      const message = event.message ? `The model worker failed to start: ${event.message}` : 'The model worker failed to start.';
      rejectAll(new Error(message));
      loading = null;
      ready = false;
      // A worker that failed to start answers no later message and does not report the
      // failure a second time, so it is discarded. The next request creates a new worker,
      // which either starts or fails again and is reported again.
      worker = null;
      created.onmessage = null;
      created.onerror = null;
      created.terminate();
    };
    return created;
  }

  function rejectAll(error) {
    for (const [, entry] of pending) entry.reject(error);
    pending.clear();
  }

  function request(type, payload = {}) {
    const id = nextId;
    nextId += 1;
    const target = ensureWorker();
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      target.postMessage({ id, type, ...payload });
    });
  }

  // One shared load. Cancelling an analysis never cancels the download, so a later
  // attempt reuses it instead of starting over.
  function load() {
    if (ready) return Promise.resolve({ ready: true });
    if (loading) return loading;
    loadError = null;
    loading = request('load')
      .then((result) => {
        ready = true;
        return result;
      })
      .catch((error) => {
        if (error?.code !== 'cancelled') loadError = error;
        loading = null;
        throw error;
      });
    return loading;
  }

  async function embed(texts) {
    await load();
    const result = await request('embed', { texts });
    if (!Array.isArray(result.vectors) || result.vectors.length !== texts.length) {
      throw new Error('The model returned an unexpected number of sentence vectors.');
    }
    return result.vectors;
  }

  function status() {
    return { ready, loading: !ready && Boolean(loading), loadError: loadError ? loadError.message : null };
  }

  function terminate() {
    rejectAll(Object.assign(new Error('The model worker was terminated.'), { code: 'cancelled' }));
    loading = null;
    loadError = null;
    ready = false;
    if (worker) {
      const current = worker;
      worker = null;
      current.onmessage = null;
      current.onerror = null;
      current.terminate();
    }
  }

  return { load, embed, status, terminate };
}
