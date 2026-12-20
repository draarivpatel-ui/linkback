import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeCoverage, termHits } from '../src/analyze-coverage.js';
import { prepareText } from '../src/text-prepare.js';
import { SCENARIOS } from '../src/practice-scenarios.js';
import { oneHot } from './helpers.mjs';

const scenario = SCENARIOS[0];
const artifact = prepareText(scenario.artifact, 'artifact');

function coverageFor(texts, { issueVectors = null, feedbackVectors = null } = {}) {
  const feedback = prepareText(texts.join(' '), 'feedback');
  const grounding = feedback.sentences.map((sentence, index) => ({ index, anchor: { index: 0 } }));
  return analyzeCoverage({ scenario, feedback, grounding, issueVectors, feedbackVectors });
}

test('an issue counts as covered only when meaning and key terms both agree', () => {
  const issueVectors = scenario.issues.map((_, i) => oneHot(i));
  // Feedback vector identical to the first issue (no control), with the key term "control".
  const result = coverageFor(['Add a control group of unfertilized plants.'], { issueVectors, feedbackVectors: [oneHot(0)] });
  assert.equal(result.issues.find((issue) => issue.id === 'no-control').status, 'covered');
  assert.equal(result.issues.find((issue) => issue.id === 'no-control').best.sentenceNumber, 1);
  assert.equal(result.counts.covered, 1);
});

test('a close meaning with no key term is only possible, never covered', () => {
  const issueVectors = scenario.issues.map((_, i) => oneHot(i));
  const result = coverageFor(['This part needs a different arrangement.'], { issueVectors, feedbackVectors: [oneHot(0)] });
  const issue = result.issues.find((item) => item.id === 'no-control');
  assert.equal(issue.best.similarity >= 0.55, true);
  assert.equal(issue.status, 'possible');
  assert.match(issue.reason, /none of the key terms/);
});

test('a key term with only partly related meaning is possible', () => {
  const issueVectors = scenario.issues.map((_, i) => oneHot(i));
  // Cosine of exactly 0.5 with the first issue's vector.
  const halfway = Float32Array.from([1, Math.sqrt(3), 0, 0, 0, 0, 0, 0]);
  const result = coverageFor(['The control knob was red.'], { issueVectors, feedbackVectors: [halfway] });
  assert.equal(result.issues.find((issue) => issue.id === 'no-control').status, 'possible');
});

test('an issue nothing touches stays missed', () => {
  const issueVectors = scenario.issues.map((_, i) => oneHot(i));
  const result = coverageFor(['Good job!'], { issueVectors, feedbackVectors: [oneHot(7)] });
  assert.equal(result.counts.missed, scenario.issues.length);
  assert.equal(result.counts.covered, 0);
});

test('the covering sentence is chosen by similarity, then key terms, then position', () => {
  const issueVectors = scenario.issues.map((_, i) => oneHot(i));
  const result = coverageFor(['Good job!', 'Add a control group.'], { issueVectors, feedbackVectors: [oneHot(0), oneHot(0)] });
  assert.equal(result.issues.find((issue) => issue.id === 'no-control').best.sentenceNumber, 2);

  const tie = coverageFor(['Nice.', 'Cool.'], { issueVectors, feedbackVectors: [oneHot(0), oneHot(0)] });
  assert.equal(tie.issues.find((issue) => issue.id === 'no-control').best.sentenceNumber, 1);
});

test('key terms match by stem and by whole phrase', () => {
  const issue = scenario.issues.find((item) => item.id === 'no-control');
  assert.deepEqual(termHits(issue, 'Please add an unfertilized tray as a comparison.'), ['comparison', 'unfertilized']);
  assert.deepEqual(termHits(issue, 'Add a tray without fertilizer.'), ['without fertilizer']);
  assert.deepEqual(termHits(issue, 'Add a tray with no fertilizer at all.'), ['no fertilizer']);
  assert.deepEqual(termHits(issue, 'The plant is tall.'), []);
});

test('there is no coverage report without a scenario', () => {
  const feedback = prepareText('Good job.', 'feedback');
  assert.equal(analyzeCoverage({ scenario: null, feedback, grounding: [], issueVectors: null, feedbackVectors: null }), null);
});

test('without a model, coverage uses key terms only and never claims a full match', () => {
  const result = coverageFor(['Add a control group of unfertilized plants.']);
  assert.equal(result.mode, 'rules-only');
  const issue = result.issues.find((item) => item.id === 'no-control');
  assert.equal(issue.status, 'possible');
  assert.match(issue.reason, /no semantic model/);
  assert.ok(result.issues.every((item) => item.status !== 'covered'));
});

test('each issue carries its question and expert note for the reveal step', () => {
  const result = coverageFor(['Good job!']);
  for (const issue of result.issues) {
    assert.ok(issue.probe.length > 0);
    assert.ok(issue.note.length > 0);
    assert.ok(Array.isArray(issue.anchors));
  }
});
