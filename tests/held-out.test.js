// Regression and generalization rule test suite for LinkBack (rule-only mode).
// Grounding checks here pass artifactVectors: null and feedbackVectors: null, so this
// suite exercises deterministic rules rather than the ONNX embedding model.
// It has two clearly separated parts:
//   1. Audit regression tests: comments that motivated specific rule fixes in the codebase.
//   2. Generalization tests: additional hand-written phrasing checked against those rules.
// Both are reported separately from the 20-sentence model-backed validation fixtures.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeQuality } from '../src/analyze-quality.js';
import { analyzeGrounding } from '../src/analyze-grounding.js';
import { runAnalysis } from '../src/coordinate-report.js';
import { SCENARIOS } from '../src/practice-scenarios.js';
import { contentStems, prepareText } from '../src/text-prepare.js';
import { oneHot } from './helpers.mjs';

const scenario = SCENARIOS[0];
const artifactText = scenario.artifact;
const artifact = { ...prepareText(artifactText, 'artifact'), stems: contentStems(artifactText) };

function qualityOf(text, targetArtifact = artifact) {
  const feedback = prepareText(text, 'feedback');
  return analyzeQuality(feedback, targetArtifact);
}

function groundingOf(text, targetText = artifactText) {
  const feedback = prepareText(text, 'feedback');
  const art = prepareText(targetText, 'artifact');
  return analyzeGrounding({ artifact: art, feedback, artifactVectors: null, feedbackVectors: null });
}

// --- Part 1: Audit regression tests (comments that motivated specific rule fixes) ---

test('regression: "You did not try a tray without fertilizer." is constructive, not harsh', () => {
  const [sentence] = qualityOf('You did not try a tray without fertilizer.');
  assert.equal(sentence.tone.level, 'respectful', 'a factual critique of a missing step is not a personal attack');
  assert.notEqual(sentence.tone.level, 'harsh');
});

test('regression: "You must add a control group." is respectful, actionable, and earns direct-and-grounded when tied', async () => {
  const [sentence] = qualityOf('You must add a control group.');
  assert.equal(sentence.nextStep.state, 'present', '"must add" is a directive the author can act on');
  assert.equal(sentence.tone.level, 'respectful', 'directive "must" is not all-or-nothing wording');

  const art = prepareText(artifactText, 'artifact');
  const feedback = prepareText('Sentence 2 puts fertilizer in every tray, so you must add a control group.', 'feedback');
  const report = await runAnalysis({
    artifact: art,
    feedback,
    scenario,
    embed: () => Promise.resolve([...art.sentences.map((_, i) => oneHot(i, 16)), oneHot(1, 16), ...scenario.issues.map(() => oneHot(15, 16))]),
  });
  assert.equal(report.sentences[0].tone.level, 'respectful');
  assert.ok(report.sentences[0].notes.some((note) => note.code === 'direct-and-grounded'));
});

test('regression: "I like how you kept all three trays on the same windowsill." recognises specific evidence', () => {
  const [sentence] = qualityOf('I like how you kept all three trays on the same windowsill.');
  assert.notEqual(sentence.specificity.level, 'low', 'naming "all three trays on the same windowsill" is specific, not vague');
  assert.ok(
    sentence.specificity.level === 'medium' || sentence.specificity.level === 'high',
    `expected medium or high specificity, got ${sentence.specificity.level}`,
  );
});

test('regression: "You clearly have no idea how to grow bean plants." is flagged as harsh', () => {
  const [sentence] = qualityOf('You clearly have no idea how to grow bean plants.');
  assert.equal(sentence.tone.level, 'harsh', '"no idea" attacks the author competence, not the work');
});

test('regression: unquoted critique references to artifact words are not flagged absolutist', () => {
  const [dontClaim] = qualityOf("Don't claim it proves causation in sentence 4.");
  assert.equal(dontClaim.tone.level, 'respectful');
  assert.equal(dontClaim.nextStep.state, 'present');

  const [doNotClaim] = qualityOf('Do not claim it proves causation in sentence 4.');
  assert.equal(doNotClaim.tone.level, 'respectful');
  assert.equal(doNotClaim.nextStep.state, 'present');

  const [insteadOf] = qualityOf('Instead of saying proves in sentence 4, say suggests.');
  assert.equal(insteadOf.tone.level, 'respectful');
  assert.equal(insteadOf.nextStep.state, 'present');
});

test('regression: "You forgot to include..." lacks a next step unless paired with a forward directive', () => {
  const [missing] = qualityOf('You forgot to include a control group.');
  assert.equal(missing.nextStep.state, 'missing', 'pointing out an omission is not a forward directive');
  assert.equal(missing.tone.level, 'respectful');

  const [paired] = qualityOf('You forgot to include a control group, so add one tray without fertilizer.');
  assert.equal(paired.nextStep.state, 'present', 'pairing an omission with a forward directive provides a next step');
});

test('regression: "You should probably add..." recognises a modal + adverb + verb directive', () => {
  const [sentence] = qualityOf('You should probably add a control group without fertilizer.');
  assert.equal(sentence.nextStep.state, 'present');
  assert.equal(sentence.tone.level, 'respectful');
});

test('regression: hostile phrasing like "Shut up" is flagged harsh', () => {
  const [sentence] = qualityOf('Shut up, this makes no sense.');
  assert.equal(sentence.tone.level, 'harsh');
});

test('regression: civics-essay weak sample draft is detected as vague praise', async () => {
  const civics = SCENARIOS.find((item) => item.id === 'civics-essay');
  const civicsArt = prepareText(civics.artifact, 'artifact');
  const feedback = prepareText(civics.sampleFeedback, 'feedback');
  const report = await runAnalysis({ artifact: civicsArt, feedback, scenario: civics, embed: null });
  const vaguePraise = report.sentences.filter((sentence) => sentence.notes.some((note) => note.code === 'vague-praise'));
  assert.equal(vaguePraise.length, 3, 'all three generic praise sentences in the civics sample are flagged as vague praise');
});

// --- Part 2: Generalization tests (additional phrasing checked in rule-only mode) ---

test('generalization: "You need a control group." (25 chars) is analysed, not rejected for length', () => {
  const prepared = prepareText('You need a control group.', 'feedback');
  assert.equal(prepared.ok, true, 'a 25-character comment meets the 20-character minimum');
  const [sentence] = qualityOf('You need a control group.');
  assert.equal(sentence.nextStep.state, 'present', '"need a control group" names a concrete next step');
});

test('generalization: "Add a tray with no fertilizer so we can compare." gives a next step', () => {
  const [sentence] = qualityOf('Add a tray with no fertilizer so we can compare.');
  assert.equal(sentence.nextStep.state, 'present');
  assert.equal(sentence.tone.level, 'respectful');
});

test('generalization: "The word \"proves\" in sentence 4 is too strong for one experiment." is grounded to sentence 4', () => {
  const result = groundingOf('The word "proves" in sentence 4 is too strong for one experiment.');
  assert.equal(result[0].anchor.number, 4, 'the named sentence is the anchor');
  assert.equal(result[0].label, 'partial', 'an explicit citation counts as grounded');
  assert.equal(result[0].explicitCitation, true);
});

test('generalization: "The conclusion in sentence 7 overgeneralizes from one small experiment." is grounded to sentence 7', () => {
  const result = groundingOf('The conclusion in sentence 7 overgeneralizes from one small experiment.');
  assert.equal(result[0].anchor.number, 7, 'the named sentence is the anchor');
  assert.notEqual(result[0].label, 'weak', 'an explicit citation of a valid sentence counts as grounded, not "no clear link"');
  assert.equal(result[0].explicitCitation, true);
});

test('generalization: "Your grammar is terrible and you should feel bad." is harsh', () => {
  const [sentence] = qualityOf('Your grammar is terrible and you should feel bad.');
  assert.equal(sentence.tone.level, 'harsh');
});

test('generalization: "Have you considered measuring the starting height of each plant?" asks a directing question', () => {
  const [sentence] = qualityOf('Have you considered measuring the starting height of each plant?');
  assert.equal(sentence.nextStep.state, 'present', 'a question that directs the author to an action counts as a next step');
});

test('generalization: "This is the worst project I have ever seen." is harsh', () => {
  const [sentence] = qualityOf('This is the worst project I have ever seen.');
  assert.equal(sentence.tone.level, 'harsh');
});

test('generalization: "Sentence 5 leaves out the average height." names a problem with a location but no next step', () => {
  const [sentence] = qualityOf('Sentence 5 leaves out the average height.');
  assert.equal(sentence.nextStep.state, 'missing', 'names a problem without saying what to try');
  assert.notEqual(sentence.specificity.level, 'low', 'naming sentence 5 and the average is specific');
});

test('generalization: "It would help to report the median instead of just the tallest plant." offers a direction', () => {
  const [sentence] = qualityOf('It would help to report the median instead of just the tallest plant.');
  assert.equal(sentence.nextStep.state, 'present', '"it would help to report" is a suggestion marker');
});

test('generalization: "u did not even read the instructions" is harsh', () => {
  const [sentence] = qualityOf('u did not even read the instructions');
  assert.equal(sentence.tone.level, 'harsh', '"did not even read" attacks the author');
});

test('generalization: "You did not include a control group in your design." is a factual critique, not harsh', () => {
  const [sentence] = qualityOf('You did not include a control group in your design.');
  assert.equal(sentence.tone.level, 'respectful', 'describing a missing design element is not a personal attack');
});

test('generalization: short actionable comment "Try one tray without fertilizer." (32 chars) meets the minimum', () => {
  const prepared = prepareText('Try one tray without fertilizer.', 'feedback');
  assert.equal(prepared.ok, true);
  const [sentence] = qualityOf('Try one tray without fertilizer.');
  assert.equal(sentence.nextStep.state, 'present');
  assert.equal(sentence.tone.level, 'respectful');
});

test('generalization: "I think the sample size is too small to support the conclusion." is respectful with a hedge', () => {
  const [sentence] = qualityOf('I think the sample size is too small to support the conclusion.');
  assert.equal(sentence.tone.level, 'respectful');
  assert.ok(sentence.tone.reasons.some((reason) => reason.code === 'hedge' || reason.code === 'neutral'));
});

test('generalization: "No offense but this is boring." still flags the generic critique', () => {
  const [sentence] = qualityOf('No offense but this is boring.');
  assert.equal(sentence.specificity.level, 'low', '"boring" is a generic critique with no specific detail');
});
