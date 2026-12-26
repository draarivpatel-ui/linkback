// Grounding analyzer for LinkBack.
// Connects each feedback sentence to the artifact sentence it is most related to.
// The similarity comes from sentence embeddings when the model is available and from
// word overlap when it is not. A small bounded boost rewards exact quotes, shared
// numbers and strong word overlap. The pair and the score are always kept together.

import {
  contentStems,
  containsFolded,
  embedPieces,
  foldForMatch,
  numbersOf,
  quotedSpansOf,
} from './text-prepare.js';

export const GROUND = Object.freeze({
  strong: 0.6,
  partial: 0.45,
  boostCap: 0.08,
  quoteBoost: 0.06,
  numberBoost: 0.03,
  overlapBoost: 0.02,
  minQuoteChars: 5,
  ambiguousGap: 0.02,
});

export function cosine(a, b) {
  if (a.length !== b.length) throw new RangeError(`Vectors must have the same length (${a.length} and ${b.length}).`);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function normalizeVector(vector) {
  let norm = 0;
  for (let i = 0; i < vector.length; i += 1) norm += vector[i] * vector[i];
  norm = Math.sqrt(norm);
  if (norm === 0) return Array.from(vector);
  return Array.from(vector, (value) => value / norm);
}

export function meanVector(vectors) {
  if (!vectors.length) return [];
  const length = vectors[0].length;
  const mean = new Array(length).fill(0);
  for (const vector of vectors) {
    for (let i = 0; i < length; i += 1) mean[i] += vector[i];
  }
  return normalizeVector(mean.map((value) => value / vectors.length));
}

export function labelFor(score) {
  if (score >= GROUND.strong) return 'strong';
  if (score >= GROUND.partial) return 'partial';
  return 'weak';
}

// Numbers that are part of a location reference, as in "sentence 2" or "sentences 4 and 6", are not evidence.
const LOCATION_NUMBER = /\b(?:sentence|sentences|line|lines|paragraph|paragraphs|section|sections|figure|fig|page|table)\s*#?\d{1,2}\b(?:(?:\s*,\s*(?:and|or)\s+|\s*,\s*|\s+(?:and|or)\s+|\s*&\s*)#?\d{1,2}\b)*/gi;

// A sentence or list of sentences the feedback names directly, as in "Sentence 7 claims"
// or "Sentences 4 and 6 conflict".
const NAMED_SENTENCE = /\b(?:sentence|sentences|line|lines|paragraph|paragraphs|section|sections)\s*#?(\d{1,2})\b((?:(?:\s*,\s*(?:and|or)\s+|\s*,\s*|\s+(?:and|or)\s+|\s*&\s*)#?\d{1,2}\b)*)/gi;

export function namedSentences(feedbackText) {
  const out = new Set();
  for (const match of String(feedbackText ?? '').matchAll(NAMED_SENTENCE)) {
    out.add(Number(match[1]) - 1);
    if (match[2]) {
      for (const extra of match[2].matchAll(/\d{1,2}/g)) {
        out.add(Number(extra[0]) - 1);
      }
    }
  }
  return out;
}

export function lexicalBoost(feedbackText, artifactSentenceText, artifactNumbers, candidateIndex = null) {
  const parts = [];

  // Naming a sentence is direct evidence, so it takes the whole boost.
  if (candidateIndex !== null && namedSentences(feedbackText).has(candidateIndex)) {
    return { total: GROUND.boostCap, parts: [{ kind: 'named-sentence', amount: GROUND.boostCap, detail: 'you named this sentence' }] };
  }

  const artifactFolded = foldForMatch(artifactSentenceText);
  const quote = quotedSpansOf(feedbackText).find((span) => span.length >= GROUND.minQuoteChars && artifactFolded.includes(foldForMatch(span)));
  if (quote) parts.push({ kind: 'exact-quote', amount: GROUND.quoteBoost, detail: `"${quote}"` });

  const numbers = numbersOf(feedbackText.replace(LOCATION_NUMBER, ' ')).filter((n) => n.length >= 2 && artifactNumbers.has(n));
  if (numbers.length) parts.push({ kind: 'shared-number', amount: GROUND.numberBoost, detail: numbers[0] });

  const feedbackStems = contentStems(feedbackText, { ignoreCommentWords: true });
  const sentenceStems = contentStems(artifactSentenceText);
  let shared = 0;
  for (const s of feedbackStems) if (sentenceStems.has(s)) shared += 1;
  if (shared >= 3) parts.push({ kind: 'word-overlap', amount: GROUND.overlapBoost, detail: `${shared} shared topic words` });
  else if (shared === 2) parts.push({ kind: 'word-overlap', amount: GROUND.overlapBoost / 2, detail: `${shared} shared topic words` });

  const total = Math.min(GROUND.boostCap, parts.reduce((sum, part) => sum + part.amount, 0));
  return { total, parts };
}

export function lexicalSimilarity(feedbackText, artifactSentenceText, artifactSentenceStems) {
  const feedbackStems = contentStems(feedbackText, { ignoreCommentWords: true });
  if (!feedbackStems.size) return 0;
  let shared = 0;
  for (const s of feedbackStems) if (artifactSentenceStems.has(s)) shared += 1;
  const dice = (2 * shared) / (feedbackStems.size + artifactSentenceStems.size || 1);
  const quote = quotedSpansOf(feedbackText).some((span) => span.length >= GROUND.minQuoteChars && containsFolded(artifactSentenceText, span)) ? 0.3 : 0;
  return Math.min(0.89, dice + quote);
}

export function collectUnits(preparedList) {
  const units = [];
  const ranges = [];
  for (const sentence of preparedList.sentences) {
    const pieces = embedPieces(sentence.raw);
    ranges.push([units.length, units.length + pieces.length]);
    units.push(...pieces);
  }
  return { units, ranges };
}

export function composeVectors(vectors, ranges) {
  return ranges.map(([start, end]) => meanVector(vectors.slice(start, end)));
}

/**
 * Pairs every feedback sentence with its closest artifact sentence.
 * Vectors are precomputed normalized arrays, or null to fall back to word overlap.
 */
export function analyzeGrounding({ artifact, feedback, artifactVectors, feedbackVectors }) {
  const useModel = Array.isArray(artifactVectors) && Array.isArray(feedbackVectors);
  const artifactNumbers = new Set(numbersOf(artifact.text).filter((n) => n.length >= 2));
  const artifactStems = artifact.sentences.map((sentence) => contentStems(sentence.raw));

  return feedback.sentences.map((sentence, i) => {
    const candidates = artifact.sentences.map((target, j) => {
      const raw = useModel ? cosine(feedbackVectors[i], artifactVectors[j]) : lexicalSimilarity(sentence.raw, target.raw, artifactStems[j]);
      const boost = lexicalBoost(sentence.raw, target.raw, artifactNumbers, j);
      return { index: j, raw, boost, adjusted: Math.min(1, raw + boost.total) };
    });
    // Stable order: higher score first, and the earlier sentence wins an exact tie.
    candidates.sort((a, b) => b.adjusted - a.adjusted || a.index - b.index);
    const count = artifact.sentences.length;
    const namedAll = [...namedSentences(sentence.raw)];
    const namedValid = namedAll.filter((n) => n >= 0 && n < count);
    const namedOutOfRange = namedAll.filter((n) => n < 0 || n >= count).map((n) => n + 1);

    // A comment that names one or more sentences that exist is anchored to the
    // highest-scoring cited sentence. Naming a sentence is direct evidence, so it
    // outranks an uncited sentence that is merely more similar in meaning. That more
    // similar uncited sentence is kept as a visible alternative.
    let best = candidates[0];
    let byMeaning = null;
    if (namedValid.length >= 1) {
      const namedValidSet = new Set(namedValid);
      const namedCandidate = candidates.find((candidate) => namedValidSet.has(candidate.index));
      if (namedCandidate && namedCandidate !== best) {
        byMeaning = best;
        best = namedCandidate;
      }
    }
    const others = candidates.filter((candidate) => candidate !== best);
    const runnerUp = byMeaning ?? others[0] ?? null;
    const nearTie = !byMeaning && Boolean(runnerUp) && best.adjusted >= GROUND.partial && best.adjusted - runnerUp.adjusted <= GROUND.ambiguousGap;
    const showAlternative = Boolean(byMeaning) || nearTie;

    // An explicit citation of one or more valid sentence numbers is direct evidence
    // that the comment is tied to a cited sentence. The label reflects the citation
    // (at least partial), while the raw similarity stays visible as a separate reading.
    const namedAnchor = Boolean(best.boost.parts.some((part) => part.kind === 'named-sentence'));
    const explicitCitation = namedAnchor && namedValid.length >= 1;
    let label = labelFor(best.adjusted);
    if (explicitCitation && label === 'weak') label = 'partial';

    return {
      index: i,
      number: i + 1,
      text: sentence.raw,
      label,
      similarity: best.raw,
      score: best.adjusted,
      boost: best.boost,
      ambiguous: showAlternative,
      namedAnchor,
      explicitCitation,
      namedOutOfRange,
      artifactSentences: count,
      anchor: {
        index: best.index,
        number: best.index + 1,
        text: artifact.sentences[best.index].raw,
      },
      alternative: runnerUp && showAlternative
        ? { index: runnerUp.index, number: runnerUp.index + 1, text: artifact.sentences[runnerUp.index].raw, score: runnerUp.adjusted, moreSimilarByMeaning: Boolean(byMeaning) }
        : null,
    };
  });
}
