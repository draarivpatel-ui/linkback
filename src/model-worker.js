// Model worker for LinkBack.
// Loads a pinned, locally served sentence-embedding model inside a Web Worker so
// the page stays responsive. Remote model loading is switched off: if a local
// file is missing the load fails visibly instead of quietly reaching the network.
//
// The tokenizer is built directly from the two tokenizer files this worker fetches
// itself. In Transformers.js 4.3.2 the automatic tokenizer loader first checks that
// a file "exists", and for a model path served over http it only performs that
// check when remote models are allowed. With remote loading disabled the check
// reports the tokenizer as missing, so the app supplies the files itself.

import { AutoModel, BertTokenizer, env } from '../vendor/transformers-4.3.2/transformers.min.js';

const VENDOR = new URL('../vendor/', self.location.href);
const RUNTIME_DIR = 'onnxruntime-web-1.31.0-dev.20260914-8d85527a0';
const MODEL_ID = 'all-MiniLM-L6-v2';
const MODEL_DIR = new URL(`${MODEL_ID}/`, new URL('models/', VENDOR));
const BATCH_SIZE = 16;

// Same-origin paths for the model files and the WebAssembly runtime.
env.allowLocalModels = true;
env.allowRemoteModels = false;
env.localModelPath = new URL('models/', VENDOR).href;
env.useBrowserCache = true;
env.useWasmCache = true;
env.backends.onnx.wasm.wasmPaths = {
  mjs: new URL(`${RUNTIME_DIR}/ort-wasm-simd-threaded.asyncify.mjs`, VENDOR).href,
  wasm: new URL(`${RUNTIME_DIR}/ort-wasm-simd-threaded.asyncify.wasm`, VENDOR).href,
};

// Byte counts of the two files the runtime loads without reporting progress.
// A unit test keeps these equal to the entries in vendor/MANIFEST.json.
const KNOWN_FILE_BYTES = Object.freeze({
  'tokenizer.json': 711661,
  [`${RUNTIME_DIR}/ort-wasm-simd-threaded.asyncify.wasm`]: 26861777,
});

let componentsPromise = null;

function post(message, transfer) {
  self.postMessage(message, transfer ?? []);
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The model file ${url.pathname} could not be loaded from this site (HTTP ${response.status}).`);
  return response.json();
}

async function loadTokenizer() {
  const [tokenizerJSON, tokenizerConfig, specialTokensMap] = await Promise.all([
    fetchJson(new URL('tokenizer.json', MODEL_DIR)),
    fetchJson(new URL('tokenizer_config.json', MODEL_DIR)),
    fetchJson(new URL('special_tokens_map.json', MODEL_DIR)),
  ]);
  return new BertTokenizer(tokenizerJSON, { ...tokenizerConfig, ...specialTokensMap });
}

function loadComponents(requestId) {
  if (!componentsPromise) {
    componentsPromise = (async () => {
      const runtimeFile = `${RUNTIME_DIR}/ort-wasm-simd-threaded.asyncify.wasm`;
      post({ type: 'progress', requestId, file: runtimeFile, loaded: 0, total: KNOWN_FILE_BYTES[runtimeFile] });
      const tokenizer = await loadTokenizer();
      post({ type: 'progress', requestId, file: 'tokenizer.json', loaded: KNOWN_FILE_BYTES['tokenizer.json'], total: KNOWN_FILE_BYTES['tokenizer.json'], stage: 'file-done' });
      const model = await AutoModel.from_pretrained(MODEL_ID, {
        device: 'wasm',
        dtype: 'q8',
        progress_callback: (event) => {
          if (event?.status === 'progress') {
            post({
              type: 'progress',
              requestId,
              file: String(event.file ?? event.name ?? ''),
              loaded: Number(event.loaded ?? 0),
              total: Number(event.total ?? 0),
            });
          } else if (event?.status === 'done') {
            post({ type: 'progress', requestId, file: String(event.file ?? event.name ?? ''), stage: 'file-done' });
          }
        },
      });
      post({ type: 'progress', requestId, file: runtimeFile, stage: 'file-done' });
      return { tokenizer, model };
    })();
  }
  return componentsPromise;
}

// Mean pooling weighted by the attention mask, then unit length, which is how
// all-MiniLM-L6-v2 turns token vectors into one sentence vector. The mask arrives
// as 64-bit integers, so each weight is converted to a plain number first.
function poolRows(hidden, attentionMask, batch, tokens, width) {
  const weights = new Float32Array(batch * tokens);
  for (let i = 0; i < weights.length; i += 1) weights[i] = Number(attentionMask[i]);

  const rows = [];
  for (let b = 0; b < batch; b += 1) {
    const vector = new Float32Array(width);
    let mass = 0;
    for (let t = 0; t < tokens; t += 1) {
      const weight = weights[b * tokens + t];
      if (!weight) continue;
      mass += weight;
      const offset = (b * tokens + t) * width;
      for (let c = 0; c < width; c += 1) vector[c] += hidden[offset + c] * weight;
    }
    let norm = 0;
    if (mass > 0) {
      for (let c = 0; c < width; c += 1) {
        vector[c] /= mass;
        norm += vector[c] * vector[c];
      }
      norm = Math.sqrt(norm);
    }
    if (norm > 0) for (let c = 0; c < width; c += 1) vector[c] /= norm;
    rows.push(vector);
  }
  return rows;
}

async function embedTexts(requestId, texts) {
  const { tokenizer, model } = await loadComponents(requestId);
  const vectors = [];
  for (let start = 0; start < texts.length; start += BATCH_SIZE) {
    const batch = texts.slice(start, start + BATCH_SIZE);
    const inputs = tokenizer(batch, { padding: true, truncation: true });
    const output = await model(inputs);
    const hidden = output.last_hidden_state ?? output.token_embeddings;
    if (!hidden) throw new Error('The model did not return token vectors.');
    const [batchSize, tokens, width] = hidden.dims;
    if (batchSize !== batch.length) throw new Error('The model returned an unexpected batch size.');
    vectors.push(...poolRows(hidden.data, inputs.attention_mask.data, batchSize, tokens, width));
  }
  return vectors;
}

self.onmessage = async (event) => {
  const { id, type, texts } = event.data ?? {};
  try {
    if (type === 'load') {
      await loadComponents(id);
      post({ id, type: 'loaded', model: MODEL_ID, dimensions: 384, runtime: RUNTIME_DIR });
    } else if (type === 'embed') {
      const list = Array.isArray(texts) ? texts.filter((text) => typeof text === 'string' && text.trim()) : [];
      if (!list.length) {
        post({ id, type: 'vectors', dimensions: 0, vectors: [] });
      } else {
        const vectors = await embedTexts(id, list);
        post({ id, type: 'vectors', dimensions: vectors[0].length, vectors }, vectors.map((vector) => vector.buffer));
      }
    }
  } catch (error) {
    const detail = error instanceof Error ? `${error.message}` : String(error);
    post({ id, type: 'error', message: detail });
  }
};
