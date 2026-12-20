// Deterministic stand-in for the sentence model, shared by the unit tests.
// Each word stem is hashed into its own dimension, so texts that share words get
// similar vectors and the output never changes between runs.

import { normalizeVector } from '../src/analyze-grounding.js';
import { stem, wordsOf } from '../src/text-prepare.js';

function hash(text) {
  let value = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    value ^= text.charCodeAt(i);
    value = Math.imul(value, 16777619);
  }
  return value >>> 0;
}

export function fakeEmbed(texts) {
  return Promise.resolve(
    texts.map((text) => {
      const vector = new Float32Array(64);
      for (const word of new Set(wordsOf(text).map(stem))) vector[hash(word) % 64] += 1;
      return normalizeVector(vector);
    }),
  );
}

// An embed function that answers with chosen vectors, for exact threshold tests.
export function scriptedEmbed(vectors) {
  let call = 0;
  return () => {
    const answer = vectors[call];
    call += 1;
    return Promise.resolve(answer);
  };
}

export function oneHot(index, size = 8) {
  const vector = new Float32Array(size);
  vector[index] = 1;
  return vector;
}
