import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GROUND,
  analyzeGrounding,
  collectUnits,
  composeVectors,
  cosine,
  labelFor,
  lexicalBoost,
  lexicalSimilarity,
  meanVector,
  namedSentences,
  normalizeVector,
} from '../src/analyze-grounding.js';
import { prepareText } from '../src/text-prepare.js';
import { oneHot, scriptedEmbed } from './helpers.mjs';

const near = (a, b, epsilon = 1e-6) => assert.ok(Math.abs(a - b) < epsilon, `${a} is not within ${epsilon} of ${b}`);

test('cosine similarity is correct on known vectors', () => {
  near(cosine([1, 0, 0], [1, 0, 0]), 1);
  near(cosine([1, 0, 0], [0, 1, 0]), 0);
  near(cosine([1, 0, 0], [-1, 0, 0]), -1);
  near(cosine([1, 0], [1, 1]), 1 / Math.sqrt(2));
  near(cosine([3, 4], [4, 3]), 24 / 25);
  near(cosine([1, 2, 3], [1, 2, 3]), 1);
  assert.equal(cosine([0, 0], [1, 1]), 0);
});

test('vectors of different lengths are refused instead of producing a meaningless score', () => {
  assert.throws(() => cosine([1, 0], [1, 0, 0]), RangeError);
});

test('vectors are normalized and pooled by mean', () => {
  const pooled = meanVector([oneHot(0), oneHot(1)]);
  near(pooled[0], Math.SQRT1_2);
  near(pooled[1], Math.SQRT1_2);
  near(Math.hypot(...normalizeVector([3, 4])), 1);
  assert.deepEqual(meanVector([]), []);
});

test('grounding labels follow the frozen thresholds exactly', () => {
  assert.equal(labelFor(GROUND.strong), 'strong');
  assert.equal(labelFor(GROUND.strong - 0.0001), 'partial');
  assert.equal(labelFor(GROUND.partial), 'partial');
  assert.equal(labelFor(GROUND.partial - 0.0001), 'weak');
  assert.equal(labelFor(0), 'weak');
});

test('the lexical boost is bounded and lists every part it applied', () => {
  const artifactSentence = 'After four weeks the tallest plant measured 31 cm.';
  const feedback = 'The "tallest plant measured 31 cm" phrase in sentence 5 is vague.';
  const boost = lexicalBoost(feedback, artifactSentence, new Set(['31']));
  assert.ok(boost.parts.some((part) => part.kind === 'exact-quote'));
  assert.ok(boost.parts.some((part) => part.kind === 'shared-number'));
  assert.ok(boost.total <= GROUND.boostCap);
  assert.equal(boost.total, Math.min(GROUND.boostCap, boost.parts.reduce((sum, part) => sum + part.amount, 0)));
});

test('a location number such as "sentence 2" is not treated as shared evidence', () => {
  const boost = lexicalBoost('Sentence 5 is vague.', 'After four weeks the tallest plant measured 31 cm.', new Set(['31']));
  assert.ok(!boost.parts.some((part) => part.kind === 'shared-number'));
});

test('a sentence the feedback names outranks a slightly more similar sentence', () => {
  const { artifact, feedback } = desk('Sentence 3 claims too much; narrow this to bean plants.', 'Fertilizer went into three trays of bean plants. The result was surprising. Every garden should use it.');
  // Sentence 1 is the most similar by the model, but the feedback names sentence 3.
  const artifactVectors = [Float32Array.from([0.9, 0.435889, 0]), Float32Array.from([0, 0, 1]), Float32Array.from([0.86, 0.510292, 0])];
  const result = analyzeGrounding({ artifact, feedback, artifactVectors, feedbackVectors: [Float32Array.from([1, 0, 0])] });
  assert.equal(result[0].anchor.index, 2);
  assert.ok(result[0].boost.parts.some((part) => part.kind === 'named-sentence'));
  assert.equal(result[0].boost.total, GROUND.boostCap);
  assert.deepEqual([...namedSentences('Sentence 7 and sentence 12, but not sentence 99x')].slice(0, 2), [6, 11]);
});

test('a single named sentence becomes the anchor and counts as grounded even with low similarity', () => {
  const { artifact, feedback } = desk('Sentence 3 is overstated.', 'Fertilizer went into three trays of bean plants. The result was surprising. Every garden should use it.');
  const artifactVectors = [oneHot(0), oneHot(1), oneHot(2)];
  const result = analyzeGrounding({ artifact, feedback, artifactVectors, feedbackVectors: [oneHot(0)] });
  assert.equal(result[0].anchor.index, 2, 'the named sentence wins even though its similarity is 0');
  assert.equal(result[0].label, 'partial', 'an explicit citation counts as grounded even when semantic similarity is low');
  assert.equal(result[0].explicitCitation, true);
  assert.equal(result[0].namedAnchor, true);
  assert.equal(result[0].similarity, 0, 'the raw semantic similarity is still shown transparently');
  assert.equal(result[0].alternative.moreSimilarByMeaning, true);
  assert.equal(result[0].alternative.index, 0);
});

test('plural and multi-sentence citations match every listed sentence and keep explicitCitation', () => {
  assert.deepEqual([...namedSentences('Sentences 4 and 6 conflict.')], [3, 5]);
  assert.deepEqual([...namedSentences('Check sentences 2, 4, and 8.')], [1, 3, 7]);
  assert.deepEqual([...namedSentences('Sentences 4 & 8 overgeneralize.')], [3, 7]);

  const artifactText = 'One. Two. Three. Four. Five. Six. Seven. Eight.';
  const { artifact, feedback } = desk('Sentences 4 and 6 contradict each other.', artifactText);
  const artifactVectors = artifact.sentences.map((_, i) => oneHot(i, 10));
  const result = analyzeGrounding({ artifact, feedback, artifactVectors, feedbackVectors: [oneHot(0, 10)] });
  assert.ok([3, 5].includes(result[0].anchor.index), 'anchors to one of the cited sentences');
  assert.equal(result[0].explicitCitation, true);
  assert.equal(result[0].namedAnchor, true);
  assert.equal(result[0].label, 'partial');
  assert.equal(result[0].alternative.moreSimilarByMeaning, true);
  assert.equal(result[0].alternative.index, 0);
});

test('a sentence number that does not exist is reported instead of silently re-pointed', async () => {
  const { runAnalysis } = await import('../src/coordinate-report.js');
  const { artifact, feedback } = desk('Sentence 12 makes no sense.', 'One sentence here. Another one there.');
  const report = await runAnalysis({ artifact, feedback, scenario: null, embed: null });
  assert.equal(report.sentences[0].anchor.index, 0);
  assert.ok(report.sentences[0].notes.some((note) => note.code === 'bad-sentence-reference'));
  assert.ok(report.sentences[0].notes.some((note) => /sentence 12/.test(note.text) && /2 sentences/.test(note.text)));
});

test('word overlap boosts only when at least two topic words are shared', () => {
  const one = lexicalBoost('The plant is tall.', 'The tallest plant measured 31 cm.', new Set());
  const many = lexicalBoost('The tallest plant measured far more than the others.', 'The tallest plant measured 31 cm.', new Set(['31']));
  assert.ok(!one.parts.some((part) => part.kind === 'word-overlap'));
  assert.ok(many.parts.some((part) => part.kind === 'word-overlap'));
});

function desk(feedbackText, artifactText) {
  return {
    artifact: prepareText(artifactText, 'artifact'),
    feedback: prepareText(feedbackText, 'feedback'),
  };
}

test('a feedback sentence is anchored to the artifact sentence it copies', () => {
  const artifactText = 'The trays sat on a windowsill. Liquid fertilizer was mixed into every tray. Next year more plants will be tested.';
  const { artifact, feedback } = desk('Liquid fertilizer was mixed into every tray, so add a control.', artifactText);
  const result = analyzeGrounding({ artifact, feedback, artifactVectors: null, feedbackVectors: null });
  assert.equal(result[0].anchor.index, 1);
  assert.ok(result[0].similarity > 0.2);
});

test('an exact tie is broken by the earlier artifact sentence', () => {
  const artifactText = 'The result was surprising. The result was surprising. Nothing else changed.';
  const { artifact, feedback } = desk('The result was surprising.', artifactText);
  const identical = artifact.sentences.map(() => oneHot(0));
  const result = analyzeGrounding({ artifact, feedback, artifactVectors: identical, feedbackVectors: [oneHot(0)] });
  assert.equal(result[0].anchor.index, 0);
  assert.equal(result[0].similarity, 1);
});

test('the anchor is the most similar sentence, and a near tie is reported as ambiguous', () => {
  const { artifact, feedback } = desk('Water the trays daily.', 'Water the trays daily. Feed the plants weekly. Prune the trees yearly.');
  const artifactVectors = [oneHot(0), oneHot(1), oneHot(7)];
  const close = analyzeGrounding({ artifact, feedback, artifactVectors, feedbackVectors: [normalizeVector(Float32Array.from([0.9, 0.95, 0, 0, 0, 0, 0, 0]))] });
  assert.equal(close[0].anchor.index, 1);
  assert.equal(close[0].ambiguous, true);
  assert.ok(close[0].alternative);

  const clear = analyzeGrounding({ artifact, feedback, artifactVectors, feedbackVectors: [oneHot(7)] });
  assert.equal(clear[0].anchor.index, 2);
  assert.equal(clear[0].ambiguous, false);
  assert.equal(clear[0].alternative, null);
});

test('long sentences are embedded as pieces and pooled back into one vector', () => {
  const { artifact, feedback } = desk(`${'The result was surprising. '.repeat(20)}It really was.`, 'The result was surprising.');
  const artifactUnits = collectUnits(artifact);
  const feedbackUnits = collectUnits(feedback);
  assert.equal(artifactUnits.units.length, 1);
  assert.ok(feedbackUnits.units.length > 1);
  const vectors = feedbackUnits.units.map(() => oneHot(0));
  const pooled = composeVectors(vectors, feedbackUnits.ranges);
  assert.equal(pooled.length, feedback.sentences.length);
  near(Math.hypot(...pooled[0]), 1);
  near(pooled[0][0], 1);
});

test('without a model, grounding falls back to word overlap and stays conservative', () => {
  const artifact = prepareText('I planted twelve bean seeds in three trays.', 'artifact');
  const anchored = lexicalSimilarity('Sentence 2 says twelve bean seeds were planted in trays.', artifact.sentences[0].raw, new Set(['twelv', 'bean', 'seed', 'three', 'tray', 'plant']));
  const unrelated = lexicalSimilarity('Good job!', artifact.sentences[0].raw, new Set(['twelv', 'bean', 'seed']));
  assert.ok(anchored > 0.3);
  assert.equal(unrelated, 0);
  assert.ok(anchored <= 0.89);
});

test('an unexpected number of vectors from the model is reported, not silently used', async () => {
  const { runAnalysis } = await import('../src/coordinate-report.js');
  const { artifact, feedback } = desk('Good job.', 'Plants grew. They were tall.');
  await assert.rejects(
    runAnalysis({ artifact, feedback, scenario: null, embed: scriptedEmbed([[oneHot(0)]]) }),
    /unexpected number of vectors/,
  );
});
