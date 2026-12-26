// Coordinator for LinkBack.
// Runs the three analyzers on one shared set of sentence vectors, then merges the
// results into one explainable report. The coordinator exists to stop the report
// from overclaiming: it caps labels, separates dimensions instead of issuing a
// grade, and turns conflicts into plain-language notes.

import { analyzeCoverage } from './analyze-coverage.js';
import { GROUND, analyzeGrounding, collectUnits, composeVectors } from './analyze-grounding.js';
import { analyzeQuality } from './analyze-quality.js';
import { contentStems } from './text-prepare.js';

export const THRESHOLDS = Object.freeze({
  grounding: { strong: GROUND.strong, partial: GROUND.partial, boostCap: GROUND.boostCap },
  coverage: { covered: 0.55, possible: 0.46 },
});

export const ENGINE = Object.freeze({
  model: {
    id: 'minilm-wasm',
    name: 'all-MiniLM-L6-v2 (quantized) running in this browser',
    detail: 'Sentence embeddings from a 384-dimension transformer, executed locally through WebAssembly in a background worker.',
  },
  rules: {
    id: 'rules-only',
    name: 'Rule-only analysis (no model)',
    detail: 'The model did not load, so grounding and coverage use word overlap only. Labels are capped at partial.',
  },
});

export async function runAnalysis({ artifact, feedback, scenario, embed }) {
  const artifactUnits = collectUnits(artifact);
  const feedbackUnits = collectUnits(feedback);
  const issueTexts = scenario ? scenario.issues.map((issue) => `${issue.label}. ${issue.description}`) : [];
  let issueVectors = null;
  let feedbackVectors = null;
  let artifactVectors = null;
  let engine = ENGINE.rules;

  if (typeof embed === 'function') {
    const issueStart = artifactUnits.units.length + feedbackUnits.units.length;
    const units = [...artifactUnits.units, ...feedbackUnits.units, ...issueTexts];
    const vectors = await embed(units);
    if (!Array.isArray(vectors) || vectors.length !== units.length) {
      throw new Error('The embedding engine returned an unexpected number of vectors.');
    }
    artifactVectors = composeVectors(vectors.slice(0, artifactUnits.units.length), artifactUnits.ranges);
    feedbackVectors = composeVectors(vectors.slice(artifactUnits.units.length, issueStart), feedbackUnits.ranges);
    issueVectors = scenario ? vectors.slice(issueStart).map((vector) => Array.from(vector)) : null;
    engine = ENGINE.model;
  }

  const enrichedArtifact = { ...artifact, stems: contentStems(artifact.text) };
  const grounding = analyzeGrounding({ artifact, feedback, artifactVectors, feedbackVectors });
  const quality = analyzeQuality(feedback, enrichedArtifact);
  const coverage = analyzeCoverage({ scenario, feedback, grounding, issueVectors, feedbackVectors });
  return coordinateReport({ grounding, quality, coverage, engine });
}

export const DIMENSIONS = Object.freeze([
  { key: 'grounded', label: 'Tied to a sentence', hint: 'Feedback sentences that point at a specific artifact sentence.', higherIsBetter: true },
  { key: 'specific', label: 'Concrete detail', hint: 'Feedback sentences that quote, number or name what they refer to.', higherIsBetter: true },
  { key: 'actionable', label: 'Next step given', hint: 'Comments that raise a problem and also say what to try.', higherIsBetter: true },
  { key: 'respectful', label: 'Respectful wording', hint: 'Feedback sentences without insulting or belittling wording.', higherIsBetter: true },
]);

export const COVERAGE_DIMENSION = Object.freeze({
  key: 'coverage',
  label: 'Expert issues noticed',
  hint: 'Hidden issues from the practice scenario that your feedback touches.',
  higherIsBetter: true,
});

const ATTENTION_TEXT = {
  harsh: 'This wording attacks the author or the work instead of describing a problem.',
  'needs-evidence': 'This comment is detailed, but it does not point at any sentence in the artifact.',
  'vague-praise': 'This is kind, but it does not tell the author what to keep doing.',
  'problem-without-step': 'This comment names a problem but gives the author nothing to try.',
  'statement-without-step': 'This sentence describes the work without saying what the author should keep, change or check.',
  absolutist: 'All-or-nothing wording is usually too strong for one piece of evidence.',
  'quote-not-found': 'A quotation in this comment was not found in the artifact.',
};

function capLabel(groundingEntry, engineId) {
  const raw = groundingEntry.similarity;
  const boosted = groundingEntry.score;
  let label = groundingEntry.label;
  const notes = [];

  // An explicit citation of a valid sentence number is direct evidence of a link.
  // The label already reflects this; here we only add a transparency note.
  if (groundingEntry.explicitCitation && raw < GROUND.partial) {
    const scoreKind = engineId === 'rules-only' ? 'word-overlap score' : 'semantic similarity';
    notes.push({
      code: 'explicit-citation',
      tone: 'info',
      text: `You named sentence ${groundingEntry.anchor.number} directly, so this counts as tied to it. The ${scoreKind} on its own is ${(raw * 100).toFixed(0)} percent, shown here as a separate reading.`,
    });
  }

  // An exact quote can lift a borderline anchor to partial, but never straight to strong.
  if (label === 'strong' && raw < GROUND.partial) {
    label = 'partial';
    const matchKind = engineId === 'rules-only' ? 'word-overlap score' : 'semantic match';
    notes.push({ code: 'capped', tone: 'info', text: `An exact quote raised this score, but the ${matchKind} on its own is weak, so this counts as a partial anchor.` });
  }
  if (engineId === 'rules-only' && label === 'strong') {
    label = 'partial';
    notes.push({ code: 'possible-only', tone: 'info', text: 'Without the semantic model this is a possible anchor, based on shared words only.' });
  }
  if (groundingEntry.alternative?.moreSimilarByMeaning) {
    notes.push({
      code: 'named-anchor',
      tone: 'info',
      text: `You named sentence ${groundingEntry.anchor.number}, so the link goes there. Sentence ${groundingEntry.alternative.number} is more similar in meaning, so compare both.`,
    });
  } else if (groundingEntry.ambiguous) {
    notes.push({
      code: 'ambiguous-anchor',
      tone: 'info',
      text: `Sentence ${groundingEntry.alternative.number} scores almost the same, so look at both sentences before trusting this link.`,
    });
  }
  if (groundingEntry.namedOutOfRange?.length) {
    notes.push({
      code: 'bad-sentence-reference',
      tone: 'warn',
      text: `This comment names sentence ${groundingEntry.namedOutOfRange.join(', ')}, but the artifact has ${groundingEntry.artifactSentences} sentences. Check the number.`,
    });
  }
  return { label, notes };
}

export function coordinateReport({ grounding, quality, coverage, engine }) {
  const engineId = engine.id;
  const sentences = grounding.map((entry, i) => {
    const qualityEntry = quality[i];
    const capped = capLabel(entry, engineId);
    const notes = capped.notes.slice();

    if (qualityEntry.specificity.reasons.some((reason) => reason.code === 'quote-not-found')) {
      notes.push({ code: 'quote-not-found', tone: 'warn', text: ATTENTION_TEXT['quote-not-found'] });
    }
    if (qualityEntry.tone.level === 'harsh') {
      notes.push({ code: 'harsh', tone: 'alert', text: ATTENTION_TEXT.harsh });
    } else if (qualityEntry.tone.level === 'absolutist') {
      notes.push({ code: 'absolutist', tone: 'warn', text: ATTENTION_TEXT.absolutist });
    }
    if (capped.label === 'weak' && qualityEntry.specificity.level !== 'low' && qualityEntry.nextStep.state === 'present') {
      notes.push({ code: 'needs-evidence', tone: 'warn', text: ATTENTION_TEXT['needs-evidence'] });
    } else if (qualityEntry.isPraiseOnly && qualityEntry.specificity.level === 'low') {
      notes.push({ code: 'vague-praise', tone: 'warn', text: ATTENTION_TEXT['vague-praise'] });
    } else if (qualityEntry.nextStep.state === 'missing') {
      const code = qualityEntry.hasCritique ? 'problem-without-step' : 'statement-without-step';
      notes.push({ code, tone: 'warn', text: ATTENTION_TEXT[code] });
    }
    // Any non-praise comment that is specific, tied to a sentence and respectful counts,
    // whether it criticises or suggests.
    const direct =
      !qualityEntry.isPraiseOnly &&
      qualityEntry.nextStep.state === 'present' &&
      capped.label !== 'weak' &&
      qualityEntry.specificity.level !== 'low' &&
      qualityEntry.tone.level === 'respectful';
    if (direct) {
      notes.push({ code: 'direct-and-grounded', tone: 'good', text: 'Direct, specific and tied to a sentence. This is what useful criticism looks like.' });
    }

    return {
      index: entry.index,
      number: entry.number,
      text: entry.text,
      kind: qualityEntry.kind,
      label: capped.label,
      similarity: entry.similarity,
      score: entry.score,
      boost: entry.boost,
      anchor: entry.anchor,
      alternative: entry.alternative,
      specificity: qualityEntry.specificity,
      nextStep: qualityEntry.nextStep,
      tone: qualityEntry.tone,
      notes,
    };
  });

  const total = sentences.length;
  const count = (predicate) => sentences.filter(predicate).length;
  const needingStep = count((s) => s.nextStep.state !== 'not-applicable');

  const dimensions = DIMENSIONS.map((dimension) => {
    let num = 0;
    let den = total;
    switch (dimension.key) {
      case 'grounded':
        num = count((s) => s.label === 'strong' || s.label === 'partial');
        break;
      case 'specific':
        num = count((s) => s.specificity.level === 'high' || s.specificity.level === 'medium');
        break;
      case 'actionable':
        num = count((s) => s.nextStep.state === 'present');
        den = needingStep;
        break;
      case 'respectful':
        num = count((s) => s.tone.level !== 'harsh');
        break;
      default:
        break;
    }
    return { ...dimension, num, den, value: den ? num / den : null };
  });

  if (coverage) {
    dimensions.push({ ...COVERAGE_DIMENSION, num: coverage.counts.covered, den: coverage.counts.total, value: coverage.counts.total ? coverage.counts.covered / coverage.counts.total : null });
  }

  const attention = [];
  const attentionOrder = ['harsh', 'needs-evidence', 'vague-praise', 'problem-without-step', 'statement-without-step', 'absolutist', 'quote-not-found'];
  for (const code of attentionOrder) {
    for (const sentence of sentences) {
      if (sentence.notes.some((note) => note.code === code)) {
        attention.push({ code, sentenceNumber: sentence.number, text: ATTENTION_TEXT[code], sentenceText: sentence.text });
      }
    }
  }
  // Hidden issues stay hidden: the attention list gives counts, never labels.
  if (coverage) {
    const missed = coverage.counts.missed;
    const possible = coverage.counts.possible;
    if (missed) {
      attention.push({
        code: 'missed-issue',
        sentenceNumber: null,
        text: `${missed} expert ${missed === 1 ? 'issue is' : 'issues are'} not addressed yet. ${missed === 1 ? 'It stays' : 'They stay'} hidden until you choose to reveal ${missed === 1 ? 'it' : 'them'} in the issue grid.`,
      });
    }
    if (possible) {
      attention.push({
        code: 'possible-issue',
        sentenceNumber: null,
        text: `${possible} expert ${possible === 1 ? 'issue may be' : 'issues may be'} partly addressed, but the link is uncertain. Open the issue grid to judge ${possible === 1 ? 'it' : 'them'} yourself.`,
      });
    }
  }

  // One targeted question at a time. Issue questions come first, in bank order,
  // and never include the expert note.
  const questions = [];
  if (coverage) {
    for (const issue of coverage.issues) {
      if (issue.status === 'covered') continue;
      questions.push({ id: `issue:${issue.id}`, source: 'issue', issueId: issue.id, sentenceNumber: issue.best.sentenceIndex >= 0 ? issue.best.sentenceNumber : null, text: issue.probe });
    }
  }
  for (const code of ['needs-evidence', 'problem-without-step', 'statement-without-step', 'vague-praise', 'absolutist', 'harsh']) {
    for (const sentence of sentences) {
      if (!sentence.notes.some((note) => note.code === code)) continue;
      const prompts = {
        'needs-evidence': 'Which exact sentence in the artifact is this comment about? Quote a few words from it.',
        'problem-without-step': 'What could the author try next to fix this problem?',
        'statement-without-step': 'What should the author keep, change or check here?',
        'vague-praise': 'Which part is worth keeping, and what makes it work?',
        absolutist: 'Which words here claim more than one piece of evidence can support?',
        harsh: 'How could you describe this problem in words that respect the author?',
      };
      questions.push({ id: `sentence:${code}:${sentence.number}`, source: 'sentence', code, sentenceNumber: sentence.number, text: prompts[code] });
    }
  }

  return {
    schema: 'linkback-report/1',
    engine,
    thresholds: THRESHOLDS,
    sentences,
    dimensions,
    attention,
    coverage,
    questions,
    counts: {
      feedbackSentences: total,
      needingStep,
      harsh: count((s) => s.tone.level === 'harsh'),
      absolutist: count((s) => s.tone.level === 'absolutist'),
    },
  };
}

/**
 * Compares two reports dimension by dimension. There is deliberately no total score.
 */
export function compareReports(previous, current) {
  return current.dimensions.map((dimension) => {
    const before = previous?.dimensions.find((item) => item.key === dimension.key) ?? null;
    const beforeValue = before && before.den ? before.num / before.den : null;
    const afterValue = dimension.den ? dimension.num / dimension.den : null;
    let direction = 'same';
    if (beforeValue !== null && afterValue !== null) {
      const delta = afterValue - beforeValue;
      if (Math.abs(delta) < 1e-9) direction = 'same';
      else direction = dimension.higherIsBetter ? (delta > 0 ? 'improved' : 'regressed') : delta > 0 ? 'regressed' : 'improved';
    } else if (beforeValue === null && afterValue === null) {
      direction = 'same';
    } else if (afterValue !== null && beforeValue === null) {
      direction = 'new';
    }
    return {
      key: dimension.key,
      label: dimension.label,
      hint: dimension.hint,
      before: before ? { num: before.num, den: before.den, value: beforeValue } : null,
      after: { num: dimension.num, den: dimension.den, value: afterValue },
      direction,
    };
  });
}

export function improvedAndRemaining(comparison, report) {
  const improved = comparison.filter((row) => row.direction === 'improved').map((row) => row.label);
  const regressed = comparison.filter((row) => row.direction === 'regressed').map((row) => row.label);
  const stillOpen = report.attention.map((item) => (item.sentenceNumber ? `Sentence ${item.sentenceNumber}: ${item.text}` : item.text));
  return { improved, regressed, same: comparison.filter((row) => row.direction === 'same').map((row) => row.label), stillOpen };
}
