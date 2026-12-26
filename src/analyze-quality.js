// Quality analyzer for LinkBack.
// Transparent rules for three coaching signals on every feedback sentence:
// concrete detail (specificity), whether the author gets a next step, and tone.
// The rules are deterministic and every label lists the reasons behind it.

import {
  SUGGESTION_STEMS,
  containsFolded,
  contentStems,
  foldForMatch,
  numbersOf,
  quotedSpansOf,
  sentenceFeatures,
  stem,
} from './text-prepare.js';

export const QUALITY_LEVELS = Object.freeze({
  specificity: ['low', 'medium', 'high'],
  nextStep: ['present', 'missing', 'not-applicable'],
  tone: ['respectful', 'absolutist', 'harsh'],
});

const MIN_QUOTE_CHARS = 5;
const LOCALIZED_REFERENCE = /\b(?:here|this part|this bit|this section|this sentence|this paragraph|this line|this claim|this example)\b/i;
const SUGGESTION_MARKERS = /\b(?:instead|so that|for example|for instance|such as|i suggest|i recommend|one way|it would help|it would be better|a good idea)\b/i;
// Numbers that are part of a location reference, as in "sentence 2" or "sentences 4 and 6", are not evidence.
const LOCATION_NUMBER = /\b(?:sentence|sentences|line|lines|paragraph|paragraphs|section|sections|figure|fig|page|table)\s*#?\d{1,2}\b(?:(?:\s*,\s*(?:and|or)\s+|\s*,\s*|\s+(?:and|or)\s+|\s*&\s*)#?\d{1,2}\b)*/gi;

export function stripQuoted(text) {
  return String(text ?? '')
    .replace(/"[^"]*"|\u201C[\s\S]*?\u201D|\u2018[\s\S]*?\u2019(?!s)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreSpecificity(features, text, artifact) {
  const reasons = [];
  let score = 0;

  const found = [];
  const missing = [];
  for (const span of features.quotes) {
    if (span.replace(/\s+/g, ' ').length < MIN_QUOTE_CHARS) continue;
    if (containsFolded(artifact.text, span)) found.push(span);
    else missing.push(span);
  }
  if (found.length) {
    score += 2;
    reasons.push({ code: 'exact-quote', text: `Quotes the artifact: "${found[0]}"` });
  }
  for (const span of missing) {
    reasons.push({ code: 'quote-not-found', text: `The quotation "${span}" was not found in the artifact, so it cannot serve as evidence.` });
  }

  const textWithoutLocations = text.replace(LOCATION_NUMBER, ' ');
  const numbers = numbersOf(textWithoutLocations);
  const artifactNumbers = new Set(numbersOf(artifact.text).filter((n) => n.length >= 2));
  const sharedNumbers = numbers.filter((n) => artifactNumbers.has(n));
  if (sharedNumbers.length) {
    score += 2;
    reasons.push({ code: 'number-in-artifact', text: `Uses the number ${sharedNumbers[0]}, which also appears in the artifact.` });
  } else if (numbers.length) {
    score += 1;
    reasons.push({ code: 'number', text: `Uses the number ${numbers[0]}.` });
  }

  if (features.structureRefs.length) {
    score += 2;
    const match = text.match(features.structureRefs[0]);
    reasons.push({ code: 'structure', text: `Points to a specific place: "${(match ? match[0] : text).trim()}"` });
  }

  const feedbackStems = contentStems(text, { ignoreCommentWords: true });
  const shared = [...feedbackStems].filter((s) => artifact.stems.has(s));
  if (shared.length >= 2) {
    score += 2;
    reasons.push({ code: 'overlap', text: `Shares ${shared.length} topic words with the artifact, such as ${shared.slice(0, 3).join(', ')}.` });
  } else if (shared.length === 1) {
    score += 1;
    reasons.push({ code: 'overlap', text: `Shares one topic word with the artifact: ${shared[0]}.` });
  }

  if (LOCALIZED_REFERENCE.test(text)) {
    score += 1;
    reasons.push({ code: 'localized', text: 'Points at one part of the work.' });
  }

  // Praise phrases like "good job" are generic on their own. But "I like how you kept
  // all three trays on the same windowsill" names specific evidence, so the praise
  // penalty only applies when no other concrete signal is present.
  const hasConcreteSignal =
    found.length > 0 ||
    sharedNumbers.length > 0 ||
    features.structureRefs.length > 0 ||
    shared.length >= 2 ||
    LOCALIZED_REFERENCE.test(text);
  if (features.praise.length && !hasConcreteSignal) {
    score -= 2;
    reasons.push({ code: 'generic-praise', text: `Generic praise phrase: "${features.praise[0]}".` });
  }
  if (features.genericCritique.length) {
    score -= 2;
    reasons.push({ code: 'generic-critique', text: `Generic criticism phrase: "${features.genericCritique[0]}".` });
  }
  if (features.wordCount <= 5) {
    score -= 1;
    reasons.push({ code: 'short', text: `Only ${features.wordCount} words long.` });
  }

  if (!reasons.length) {
    reasons.push({ code: 'no-detail', text: 'Names no quotation, number, place or topic word from the artifact.' });
  }

  const level = score >= 4 ? 'high' : score >= 2 ? 'medium' : 'low';
  return { level, score, reasons };
}

function nextStepState(features, text) {
  const reasons = [];
  const firstStem = features.firstWord ? stem(features.firstWord) : '';
  if (features.startsImperative) {
    reasons.push({ code: 'imperative', text: 'Starts with an action the author can take.' });
  } else if (SUGGESTION_STEMS.has(firstStem)) {
    reasons.push({ code: 'leading-action', text: `Starts with an action: "${features.firstWord}".` });
  } else if (features.hasSuggestionVerb) {
    reasons.push({ code: 'suggested-action', text: 'Suggests something the author could do.' });
  } else if (features.hasQuestion && features.firstIsQuestionWord) {
    reasons.push({ code: 'directing-question', text: 'Asks the author a question that needs an answer.' });
  } else if (SUGGESTION_MARKERS.test(text)) {
    reasons.push({ code: 'suggestion-marker', text: 'Offers a direction, such as an example or an alternative.' });
  }

  if (reasons.length) return { state: 'present', reasons };
  if (features.kind === 'praise') {
    return { state: 'not-applicable', reasons: [{ code: 'praise-only', text: 'Praise only, so there is nothing for the author to do.' }] };
  }
  if (features.hasCritique) {
    return { state: 'missing', reasons: [{ code: 'problem-without-step', text: 'Names a problem but gives the author nothing to try.' }] };
  }
  return { state: 'missing', reasons: [{ code: 'statement-without-step', text: 'Describes the work without saying what the author should keep, change or check.' }] };
}

function toneLevel(features, text) {
  const bare = stripQuoted(text);
  const bareFeatures = sentenceFeatures(bare);
  const reasons = [];
  if (bareFeatures.harsh.length) {
    reasons.push({ code: 'harsh-word', text: `Insulting wording: ${bareFeatures.harsh.join(', ')}.` });
  }
  if (bareFeatures.harshPatterns.length) {
    reasons.push({ code: 'author-directed', text: 'Attacks the author rather than the work.' });
  }
  if (reasons.length) return { level: 'harsh', reasons };

  const absolutes = bareFeatures.absolutes.filter((word) => !features.harsh.includes(word));
  if (absolutes.length) {
    reasons.push({ code: 'absolute', text: `All-or-nothing wording: ${absolutes.join(', ')}.` });
    return { level: 'absolutist', reasons };
  }

  if (bareFeatures.hedges.length) {
    reasons.push({ code: 'hedge', text: 'Leaves room for doubt, which reads as respectful.' });
  }
  if (!reasons.length) {
    reasons.push({ code: 'neutral', text: 'Describes the work without insulting or all-or-nothing wording.' });
  }
  return { level: 'respectful', reasons };
}

/**
 * Scores each feedback sentence. `feedback` and `artifact` are prepared text objects.
 */
export function analyzeQuality(feedback, artifact) {
  return feedback.sentences.map((sentence, index) => {
    const features = sentenceFeatures(sentence.raw);
    const specificity = scoreSpecificity(features, sentence.raw, artifact);
    const nextStep = nextStepState(features, sentence.raw);
    const tone = toneLevel(features, sentence.raw);
    return {
      index,
      number: index + 1,
      text: sentence.raw,
      kind: features.kind,
      isPraiseOnly: features.kind === 'praise',
      hasCritique: features.hasCritique,
      specificity,
      nextStep,
      tone,
    };
  });
}
