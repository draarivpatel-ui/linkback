// Coverage analyzer for LinkBack.
// For practice scenarios only. Compares each hidden expert issue with the feedback
// and reports covered, possible or missed. "Possible" is kept separate on purpose:
// similar meaning without a shared key term is not treated as noticing the issue.

import { cosine } from './analyze-grounding.js';
import { contentStems, foldForMatch, stem, wordsOf } from './text-prepare.js';

const contentWords = wordsOf;

export const COVERAGE_THRESHOLDS = Object.freeze({
  covered: 0.55,
  possible: 0.46,
});

// Key terms of an issue that appear in one feedback sentence.
export function termHits(issue, text) {
  // Words only, so a term that ends a sentence still matches across its period.
  const padded = ` ${contentWords(text).join(' ')} `;
  const stems = contentStems(text);
  const hits = [];
  for (const term of issue.terms) {
    const folded = foldForMatch(term);
    if (folded.length < 2) continue;
    if (folded.includes(' ')) {
      if (padded.includes(` ${folded} `)) hits.push(term);
    } else if (stems.has(stem(folded))) {
      hits.push(term);
    }
  }
  return hits;
}

function lexicalIssueSimilarity(issue, text) {
  const issueStems = contentStems(`${issue.label} ${issue.description}`);
  const textStems = contentStems(text);
  if (!textStems.size || !issueStems.size) return 0;
  let shared = 0;
  for (const s of textStems) if (issueStems.has(s)) shared += 1;
  return (2 * shared) / (textStems.size + issueStems.size);
}

// Strict ordering: higher similarity first, then more key terms, then the earlier sentence.
function isBetter(candidate, current) {
  if (!current) return true;
  if (candidate.similarity > current.similarity + 1e-9) return true;
  if (candidate.similarity < current.similarity - 1e-9) return false;
  if (candidate.hits.length !== current.hits.length) return candidate.hits.length > current.hits.length;
  return candidate.sentenceIndex < current.sentenceIndex;
}

function decideStatus(best, useModel) {
  const hasTerms = best.hits.length > 0;
  if (useModel) {
    if (best.similarity >= COVERAGE_THRESHOLDS.covered && hasTerms) {
      return ['covered', 'A feedback sentence is closely related to this issue and uses one of its key terms.'];
    }
    if (best.similarity >= COVERAGE_THRESHOLDS.covered) {
      return ['possible', 'A feedback sentence is closely related, but it uses none of the key terms, so the match may be a coincidence.'];
    }
    if (hasTerms && (best.similarity >= COVERAGE_THRESHOLDS.possible || best.anchorMatch)) {
      return ['possible', 'A feedback sentence uses a key term for this issue, but its meaning is only partly related.'];
    }
    return ['missed', 'No feedback sentence is closely related to this issue.'];
  }
  if (hasTerms && (best.hits.length >= 2 || best.anchorMatch)) {
    return ['possible', 'Key terms for this issue appear in the feedback. Word matching only, with no semantic model.'];
  }
  if (hasTerms) {
    return ['possible', 'One key term for this issue appears in the feedback. Word matching only, with no semantic model.'];
  }
  return ['missed', 'No key term for this issue appears in the feedback. Word matching only, with no semantic model.'];
}

/**
 * Matches the issue bank against the feedback. `issueVectors` and `feedbackVectors`
 * are precomputed normalized vectors, or null to fall back to word overlap.
 */
export function analyzeCoverage({ scenario, feedback, grounding, issueVectors, feedbackVectors }) {
  if (!scenario) return null;
  const useModel = Array.isArray(issueVectors) && Array.isArray(feedbackVectors);
  const anchorBySentence = new Map(grounding.map((entry) => [entry.index, entry.anchor.index + 1]));

  const issues = scenario.issues.map((issue, i) => {
    let best = null;
    feedback.sentences.forEach((sentence, j) => {
      const similarity = useModel ? cosine(issueVectors[i], feedbackVectors[j]) : lexicalIssueSimilarity(issue, sentence.raw);
      const candidate = {
        sentenceIndex: j,
        sentenceNumber: j + 1,
        similarity,
        hits: termHits(issue, sentence.raw),
        anchorMatch: issue.anchors.includes(anchorBySentence.get(j)),
      };
      if (isBetter(candidate, best)) best = candidate;
    });
    if (!best) best = { sentenceIndex: -1, sentenceNumber: 0, similarity: 0, hits: [], anchorMatch: false };
    const [status, reason] = decideStatus(best, useModel);

    return {
      id: issue.id,
      label: issue.label,
      dimension: issue.dimension,
      severity: issue.severity,
      anchors: issue.anchors,
      probe: issue.probe ?? null,
      note: issue.note ?? null,
      status,
      reason,
      best,
    };
  });

  const count = (status) => issues.filter((issue) => issue.status === status).length;
  return {
    issues,
    counts: { total: issues.length, covered: count('covered'), possible: count('possible'), missed: count('missed') },
    mode: useModel ? 'model' : 'rules-only',
  };
}
