import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareReports, improvedAndRemaining, runAnalysis } from '../src/coordinate-report.js';
import { prepareText } from '../src/text-prepare.js';
import { SCENARIOS } from '../src/practice-scenarios.js';
import { fakeEmbed, oneHot } from './helpers.mjs';

const scenario = SCENARIOS[0];
const artifact = prepareText(scenario.artifact, 'artifact');
const run = (text, { withScenario = true, embed = fakeEmbed } = {}) =>
  runAnalysis({ artifact, feedback: prepareText(text, 'feedback'), scenario: withScenario ? scenario : null, embed });

test('a report has separate dimensions and no overall grade', async () => {
  const report = await run(scenario.sampleFeedback);
  assert.equal(report.schema, 'linkback-report/1');
  assert.deepEqual(report.dimensions.map((d) => d.key), ['grounded', 'specific', 'actionable', 'respectful', 'coverage']);
  assert.equal('score' in report, false);
  assert.equal('grade' in report, false);
  assert.equal('overall' in report, false);
  for (const dimension of report.dimensions) {
    assert.ok(dimension.num <= dimension.den);
    assert.equal(typeof dimension.higherIsBetter, 'boolean');
  }
});

test('your own artifact reports four dimensions and no coverage', async () => {
  const report = await run('Good job. The second sentence is confusing.', { withScenario: false });
  assert.deepEqual(report.dimensions.map((d) => d.key), ['grounded', 'specific', 'actionable', 'respectful']);
  assert.equal(report.coverage, null);
  assert.equal(report.questions.some((question) => question.source === 'issue'), false);
});

test('an exact quote lifts a weak match to partial, never to strong', async () => {
  // The feedback quotes artifact sentence 7 word for word, but its vector has a cosine of only 0.40 with it.
  const feedback = prepareText('The phrase "liquid fertilizer should be used in every school and home garden" needs a limit.', 'feedback');
  const artifactVectors = artifact.sentences.map((_, i) => (i === 6 ? oneHot(0, 16) : oneHot(2 + i, 16)));
  const feedbackVector = Float32Array.from([0.4, Math.sqrt(1 - 0.16), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const embed = () => Promise.resolve([...artifactVectors, feedbackVector, ...scenario.issues.map(() => oneHot(1, 16))]);
  const report = await runAnalysis({ artifact, feedback, scenario, embed });
  const sentence = report.sentences[0];
  assert.equal(sentence.anchor.index, 6);
  assert.ok(sentence.similarity < 0.45, 'the raw match is weak');
  assert.ok(sentence.boost.parts.some((part) => part.kind === 'exact-quote'), 'the quote added a boost');
  assert.equal(sentence.label, 'partial');
  assert.ok(sentence.score <= 0.53, 'the capped boost cannot reach the strong threshold');
});

test('the coordinator never lets a boosted weak anchor be labeled strong', async () => {
  const { coordinateReport } = await import('../src/coordinate-report.js');
  const grounding = [
    {
      index: 0, number: 1, text: 'A quoted phrase needs a limit.', label: 'strong', similarity: 0.4, score: 0.62,
      boost: { total: 0.22, parts: [{ kind: 'exact-quote', amount: 0.22, detail: 'x' }] }, ambiguous: false,
      anchor: { index: 6, number: 7, text: 'Quoted.' }, alternative: null,
    },
  ];
  const quality = [
    {
      index: 0, number: 1, text: 'A quoted phrase needs a limit.', kind: 'suggestion', isPraiseOnly: false, hasCritique: false,
      specificity: { level: 'high', score: 5, reasons: [] }, nextStep: { state: 'present', reasons: [] }, tone: { level: 'respectful', reasons: [] },
    },
  ];
  const report = coordinateReport({ grounding, quality, coverage: null, engine: { id: 'minilm-wasm', name: 'test', detail: 'test' } });
  assert.equal(report.sentences[0].label, 'partial');
  assert.ok(report.sentences[0].notes.some((note) => note.code === 'capped'));
});

test('a detailed, actionable comment with no anchor is flagged as needing evidence', async () => {
  // The feedback vector is unrelated to every artifact sentence, so no anchor is plausible.
  // No sentence number is named, so there is no explicit citation to ground it.
  const orthogonal = () => Promise.resolve([...artifact.sentences.map((_, i) => oneHot(i, 32)), oneHot(31, 32), ...scenario.issues.map(() => oneHot(30, 32))]);
  const report = await run('The claim about 99 whales is too small to support the conclusion, so add 400 more whales.', { embed: orthogonal });
  assert.equal(report.sentences[0].label, 'weak');
  assert.notEqual(report.sentences[0].specificity.level, 'low');
  assert.equal(report.sentences[0].nextStep.state, 'present');
  assert.ok(report.attention.some((item) => item.code === 'needs-evidence'));
});

test('generic praise is kind but flagged as low in information', async () => {
  const report = await run('Good job!');
  assert.ok(report.attention.some((item) => item.code === 'vague-praise'));
  assert.equal(report.dimensions.find((d) => d.key === 'actionable').den, 0);
});

test('a problem stated with no next step is flagged', async () => {
  const report = await run('The conclusion is wrong.');
  assert.ok(report.attention.some((item) => item.code === 'problem-without-step'));
});

test('harsh wording is listed first among things to look at', async () => {
  const report = await run('This is great. This project is garbage and makes no sense at all.');
  assert.equal(report.attention[0].code, 'harsh');
  assert.equal(report.attention[0].sentenceNumber, 2);
  assert.equal(report.counts.harsh, 1);
  assert.equal(report.dimensions.find((d) => d.key === 'respectful').num, 1);
});

test('specific, grounded, respectful criticism is recognised as good practice', async () => {
  // The feedback vector matches artifact sentence 2 exactly.
  const anchored = () => Promise.resolve([...artifact.sentences.map((_, i) => oneHot(i, 16)), oneHot(1, 16), ...scenario.issues.map(() => oneHot(15, 16))]);
  const report = await run('Sentence 2 says fertilizer was added to every tray, so add one tray without it to use as a control group.', { embed: anchored });
  assert.equal(report.sentences[0].label, 'strong');
  assert.ok(report.sentences[0].notes.some((note) => note.code === 'direct-and-grounded'));
});

test('hidden issues are counted but never named in the attention list or the questions', async () => {
  const report = await run('Good job!');
  const labels = scenario.issues.map((issue) => issue.label);
  for (const item of report.attention) {
    for (const label of labels) assert.ok(!item.text.includes(label), 'attention text leaks an issue label');
  }
  for (const question of report.questions) {
    for (const note of scenario.issues.map((issue) => issue.note)) assert.ok(!question.text.includes(note.slice(0, 40)), 'a question leaks an expert note');
  }
  assert.ok(report.attention.some((item) => item.code === 'missed-issue'));
});

test('questions are asked one at a time, in issue-bank order, for issues not yet covered', async () => {
  const report = await run('Good job!');
  const issueQuestions = report.questions.filter((question) => question.source === 'issue');
  assert.deepEqual(
    issueQuestions.map((question) => question.issueId),
    scenario.issues.map((issue) => issue.id),
  );
  assert.equal(new Set(report.questions.map((question) => question.id)).size, report.questions.length);
});

test('covering an issue removes its question', async () => {
  const covered = await run('Sentence 2 says fertilizer was added to every tray, so add one tray without it to use as a control group.', {
    embed: () => Promise.resolve([...artifact.sentences.map(() => oneHot(0)), oneHot(0), ...scenario.issues.map((_, i) => oneHot(i))]),
  });
  // The feedback vector equals the first issue's vector, so that issue is covered.
  assert.equal(covered.coverage.issues[0].status, 'covered');
  assert.equal(covered.questions.some((question) => question.issueId === 'no-control'), false);
});

test('rule-only analysis is labeled and never claims a strong anchor', async () => {
  const report = await run(scenario.sampleFeedback, { embed: null });
  assert.equal(report.engine.id, 'rules-only');
  assert.ok(report.sentences.every((sentence) => sentence.label !== 'strong'));
  assert.equal(report.coverage.mode, 'rules-only');
});

test('rule-only explicit citation note says word-overlap score, not semantic similarity', async () => {
  const report = await run('Sentence 4 is overstated.', { embed: null });
  const note = report.sentences[0].notes.find((item) => item.code === 'explicit-citation');
  assert.ok(note, 'explicit-citation note is present');
  assert.match(note.text, /The word-overlap score on its own is \d+ percent/);
  assert.equal(/semantic similarity/i.test(note.text), false);
});

test('repeating an analysis on unchanged input gives an identical report', async () => {
  const first = await run(scenario.sampleFeedback);
  const second = await run(scenario.sampleFeedback);
  assert.equal(JSON.stringify(first), JSON.stringify(second));
});

test('the comparison reports each dimension on its own, with no total', async () => {
  const before = await run('Good job! This is cool.');
  const after = await run('Sentence 2 says fertilizer was added to every tray, so add one tray without it to use as a control group. Good job!');
  const comparison = compareReports(before, after);
  assert.equal(comparison.length, after.dimensions.length);
  assert.ok(comparisonHas(comparison, 'grounded', 'improved'));
  assert.ok(comparison.every((row) => !('total' in row)));
  const summary = improvedAndRemaining(comparison, after);
  assert.ok(summary.improved.includes('Tied to a sentence'));
  assert.ok(summary.stillOpen.length > 0);
});

function comparisonHas(rows, key, direction) {
  return rows.find((row) => row.key === key)?.direction === direction;
}

test('a dimension that was not applicable before and is applicable now is marked new', async () => {
  const before = await run('Good job!', { withScenario: false });
  const after = await run('The conclusion is wrong. Add a limit.', { withScenario: false });
  const row = compareReports(before, after).find((item) => item.key === 'actionable');
  assert.equal(row.before.value, null);
  assert.equal(row.direction, 'new');
});

test('a report on the sample draft keeps every feedback sentence', async () => {
  const sample = prepareText(scenario.sampleFeedback, 'feedback');
  const report = await run(scenario.sampleFeedback);
  assert.equal(report.sentences.length, sample.sentences.length);
  assert.deepEqual(
    report.sentences.map((sentence) => sentence.text),
    sample.sentences.map((sentence) => sentence.raw),
  );
});
