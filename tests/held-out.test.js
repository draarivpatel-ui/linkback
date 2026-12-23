// Held-out adversarial test set for LinkBack.
// These comments were written after the rule lists were frozen, to check that the
// rules generalize to phrasing they were not tuned on. They are reported separately
// from the validation fixtures so the two sets are never conflated.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeQuality } from '../src/analyze-quality.js';
import { analyzeGrounding } from '../src/analyze-grounding.js';
import { SCENARIOS } from '../src/practice-scenarios.js';
import { contentStems, prepareText } from '../src/text-prepare.js';
import { oneHot } from './helpers.mjs';

const scenario = SCENARIOS[0];
const artifactText = scenario.artifact;
const artifact = { ...prepareText(artifactText, 'artifact'), stems: contentStems(artifactText) };

function qualityOf(text) {
  const feedback = prepareText(text, 'feedback');
  return analyzeQuality(feedback, artifact);
}

function groundingOf(text) {
  const feedback = prepareText(text, 'feedback');
  const art = prepareText(artifactText, 'artifact');
  return analyzeGrounding({ artifact: art, feedback, artifactVectors: null, feedbackVectors: null });
}

// --- The four exact comments from the audit, as regression tests ---

test('held-out: "You did not try a tray without fertilizer." is constructive, not harsh', () => {
  const [sentence] = qualityOf('You did not try a tray without fertilizer.');
  assert.equal(sentence.tone.level, 'respectful', 'a factual critique of a missing step is not a personal attack');
  assert.notEqual(sentence.tone.level, 'harsh');
});

test('held-out: "You must add a control group." recognises a concrete next step', () => {
  const [sentence] = qualityOf('You must add a control group.');
  assert.equal(sentence.nextStep.state, 'present', '"must add" is a directive the author can act on');
});

test('held-out: "I like how you kept all three trays on the same windowsill..." recognises specific evidence', () => {
  const [sentence] = qualityOf('I like how you kept all three trays on the same windowsill.');
  assert.notEqual(sentence.specificity.level, 'low', 'naming "all three trays on the same windowsill" is specific, not vague');
  assert.ok(
    sentence.specificity.level === 'medium' || sentence.specificity.level === 'high',
    `expected medium or high specificity, got ${sentence.specificity.level}`,
  );
});

test('held-out: "You clearly have no idea how to grow bean plants." is flagged as harsh', () => {
  const [sentence] = qualityOf('You clearly have no idea how to grow bean plants.');
  assert.equal(sentence.tone.level, 'harsh', '"no idea" attacks the author competence, not the work');
});

// --- Additional unseen student comments ---

test('held-out: "You need a control group." (25 chars) is analysed, not rejected for length', () => {
  const prepared = prepareText('You need a control group.', 'feedback');
  assert.equal(prepared.ok, true, 'a 25-character comment meets the 20-character minimum');
  const [sentence] = qualityOf('You need a control group.');
  assert.equal(sentence.nextStep.state, 'present', '"need a control group" names a concrete next step');
});

test('held-out: "Add a tray with no fertilizer so we can compare." gives a next step', () => {
  const [sentence] = qualityOf('Add a tray with no fertilizer so we can compare.');
  assert.equal(sentence.nextStep.state, 'present');
  assert.equal(sentence.tone.level, 'respectful');
});

test('held-out: "The word \"proves\" in sentence 4 is too strong for one experiment." is grounded to sentence 4', () => {
  const result = groundingOf('The word "proves" in sentence 4 is too strong for one experiment.');
  assert.equal(result[0].anchor.number, 4, 'the named sentence is the anchor');
  assert.equal(result[0].label, 'partial', 'an explicit citation counts as grounded');
  assert.equal(result[0].explicitCitation, true);
});

test('held-out: "The conclusion in sentence 7 overgeneralizes from one small experiment." is grounded to sentence 7', () => {
  const result = groundingOf('The conclusion in sentence 7 overgeneralizes from one small experiment.');
  assert.equal(result[0].anchor.number, 7, 'the named sentence is the anchor');
  assert.notEqual(result[0].label, 'weak', 'an explicit citation of a valid sentence counts as grounded, not "no clear link"');
  assert.equal(result[0].explicitCitation, true);
});

test('held-out: "Your grammar is terrible and you should feel bad." is harsh', () => {
  const [sentence] = qualityOf('Your grammar is terrible and you should feel bad.');
  assert.equal(sentence.tone.level, 'harsh');
});

test('held-out: "Have you considered measuring the starting height of each plant?" asks a directing question', () => {
  const [sentence] = qualityOf('Have you considered measuring the starting height of each plant?');
  assert.equal(sentence.nextStep.state, 'present', 'a question that directs the author to an action counts as a next step');
});

test('held-out: "This is the worst project I have ever seen." is harsh', () => {
  const [sentence] = qualityOf('This is the worst project I have ever seen.');
  assert.equal(sentence.tone.level, 'harsh');
});

test('held-out: "Sentence 5 leaves out the average height." names a problem with a location but no next step', () => {
  const [sentence] = qualityOf('Sentence 5 leaves out the average height.');
  assert.equal(sentence.nextStep.state, 'missing', 'names a problem without saying what to try');
  assert.notEqual(sentence.specificity.level, 'low', 'naming sentence 5 and the average is specific');
});

test('held-out: "It would help to report the median instead of just the tallest plant." offers a direction', () => {
  const [sentence] = qualityOf('It would help to report the median instead of just the tallest plant.');
  assert.equal(sentence.nextStep.state, 'present', '"it would help to report" is a suggestion marker');
});

test('held-out: "u did not even read the instructions" is harsh', () => {
  const [sentence] = qualityOf('u did not even read the instructions');
  assert.equal(sentence.tone.level, 'harsh', '"did not even read" attacks the author');
});

test('held-out: "You did not include a control group in your design." is a factual critique, not harsh', () => {
  const [sentence] = qualityOf('You did not include a control group in your design.');
  assert.equal(sentence.tone.level, 'respectful', 'describing a missing design element is not a personal attack');
});

test('held-out: short actionable comment "Try one tray without fertilizer." (35 chars) meets the minimum', () => {
  const prepared = prepareText('Try one tray without fertilizer.', 'feedback');
  assert.equal(prepared.ok, true);
  const [sentence] = qualityOf('Try one tray without fertilizer.');
  assert.equal(sentence.nextStep.state, 'present');
  assert.equal(sentence.tone.level, 'respectful');
});

test('held-out: "I think the sample size is too small to support the conclusion." is respectful with a hedge', () => {
  const [sentence] = qualityOf('I think the sample size is too small to support the conclusion.');
  assert.equal(sentence.tone.level, 'respectful');
  assert.ok(sentence.tone.reasons.some((reason) => reason.code === 'hedge' || reason.code === 'neutral'));
});

test('held-out: "No offense but this is boring." still flags the generic critique', () => {
  const [sentence] = qualityOf('No offense but this is boring.');
  assert.equal(sentence.specificity.level, 'low', '"boring" is a generic critique with no specific detail');
});
