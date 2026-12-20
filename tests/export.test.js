import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareReports, runAnalysis } from '../src/coordinate-report.js';
import { prepareText } from '../src/text-prepare.js';
import { SCENARIOS } from '../src/practice-scenarios.js';
import { downloadName, fenceFor, fencedBlock, tableCell, toMarkdown, toJsonReport } from '../src/report-export.js';
import { fakeEmbed, oneHot } from './helpers.mjs';

const scenario = SCENARIOS[0];
const artifact = prepareText(scenario.artifact, 'artifact');
const generatedAt = '2026-12-20T18:00:00.000Z';

async function reportFor(text, withScenario = true) {
  return runAnalysis({ artifact, feedback: prepareText(text, 'feedback'), scenario: withScenario ? scenario : null, embed: fakeEmbed });
}

function contextFor(feedbackText, extra = {}) {
  return { scenario, artifact, feedbackText, generatedAt, comparison: null, historyLength: 1, revealed: [], ...extra };
}

test('a code fence is always longer than any run of backticks in the text', () => {
  assert.equal(fenceFor('plain text'), '```');
  assert.equal(fenceFor('a `b` c'), '```');
  assert.equal(fenceFor('a ``b`` c'), '```');
  assert.equal(fenceFor('x `` y ``` z'), '````');
  const blocked = fencedBlock('first\n```\ninside\n```\nlast');
  assert.ok(blocked.startsWith('````\n'));
  assert.ok(blocked.endsWith('\n````'));
  assert.equal((blocked.match(/````/g) ?? []).length, 2);
});

test('table cells cannot break out of their column', () => {
  assert.equal(tableCell('a | b\nc'), 'a \\| b c');
  assert.equal(tableCell(null), '');
});

test('Markdown export contains the feedback as written, inside a fence', async () => {
  const feedbackText = 'Good job. | # not a heading\n```\nnot a fence either';
  const report = await reportFor(feedbackText);
  const markdown = toMarkdown(report, contextFor(feedbackText));
  assert.ok(markdown.includes('````\nGood job. | # not a heading\n```\nnot a fence either\n````'));
  assert.ok(markdown.includes('# LinkBack evidence report'));
  assert.ok(markdown.includes('Practice artifact: Fertilizer and Bean Growth'));
  assert.ok(markdown.includes('| # | Your sentence | Evidence anchor | Similarity |'));
});

test('Markdown export keeps unrevealed issues hidden and shows revealed ones', async () => {
  const report = await reportFor('Good job!');
  const hidden = toMarkdown(report, contextFor('Good job!'));
  assert.equal(hidden.includes('No control group'), false);
  assert.ok(hidden.includes('Hidden until revealed'));

  const issue = scenario.issues[2];
  const shown = toMarkdown(report, contextFor('Good job!', { revealed: [issue.id] }));
  assert.ok(shown.includes(issue.label));
  assert.equal(shown.includes(scenario.issues[0].label), false);
});

// An issue the student has neither covered nor revealed must not be identifiable
// from the export: no descriptive id, no label, no closest sentence, no key term.
function assertPositionOnly(exported, index, source) {
  assert.equal(exported.id, `issue-${index + 1}`, `issue ${index + 1} is named by its position`);
  assert.equal(exported.status, source.status);
  assert.equal(exported.reason, source.reason);
  assert.equal(exported.label, null);
  assert.equal(exported.bestMatch, null);
}

test('JSON export names an unrevealed issue only by its position', async () => {
  // This comment uses a key term of the third issue, so the issue bank does match it.
  const feedbackText = 'The average is missing entirely from this write-up and you should fix it.';
  const report = await reportFor(feedbackText);
  assert.deepEqual(report.coverage.issues[2].best.hits, ['average']);
  assert.notEqual(report.coverage.issues[2].status, 'covered');
  const json = toJsonReport(report, contextFor(feedbackText));
  json.coverage.issues.forEach((exported, index) => assertPositionOnly(exported, index, report.coverage.issues[index]));
  const text = JSON.stringify(json.coverage);
  for (const issue of scenario.issues) {
    assert.equal(text.includes(issue.id), false, `${issue.id} is a descriptive id`);
    assert.equal(text.includes(issue.label), false, `${issue.label} is a label`);
  }
  for (const term of scenario.issues.flatMap((issue) => issue.terms)) {
    assert.equal(text.includes(`"${term}"`), false, `${term} is a key term`);
  }
});

test('JSON export gives a revealed issue its label, closest sentence and key terms', async () => {
  const feedbackText = 'The average is missing entirely from this write-up and you should fix it.';
  const report = await reportFor(feedbackText);
  const source = report.coverage.issues[2];
  const json = toJsonReport(report, contextFor(feedbackText, { revealed: [source.id] }));
  assert.deepEqual(json.coverage.issues[2], {
    id: 'issue-3',
    status: source.status,
    label: 'Unclear measurement',
    reason: source.reason,
    bestMatch: { sentenceNumber: 1, similarity: Number(source.best.similarity.toFixed(4)), keyTerms: ['average'] },
  });
  json.coverage.issues.forEach((exported, index) => {
    if (index !== 2) assertPositionOnly(exported, index, report.coverage.issues[index]);
  });
});

test('JSON export gives a covered issue its label, closest sentence and key terms', async () => {
  const feedbackText = 'Sentence 2 says fertilizer was added to every tray, so add one tray without it to use as a control group.';
  // The feedback vector equals the first issue's vector, so that issue is covered.
  const embed = () => Promise.resolve([...artifact.sentences.map(() => oneHot(0)), oneHot(0), ...scenario.issues.map((_, i) => oneHot(i))]);
  const report = await runAnalysis({ artifact, feedback: prepareText(feedbackText, 'feedback'), scenario, embed });
  assert.equal(report.coverage.issues[0].status, 'covered');
  const json = toJsonReport(report, contextFor(feedbackText));
  const covered = report.coverage.issues[0];
  assert.deepEqual(json.coverage.issues[0], {
    id: 'issue-1',
    status: 'covered',
    label: 'No control group',
    reason: covered.reason,
    bestMatch: { sentenceNumber: 1, similarity: 1, keyTerms: ['control', 'control group'] },
  });
  json.coverage.issues.forEach((exported, index) => {
    if (index !== 0) assertPositionOnly(exported, index, report.coverage.issues[index]);
  });
});

test('a possible match stays as hidden as a missed one until it is revealed', async () => {
  // The first issue is a possible match with two key terms, so the match itself is not a reveal.
  const feedbackText = 'Sentence 2 says fertilizer was added to every tray, so add one tray without it to use as a control group.';
  const report = await reportFor(feedbackText);
  assert.equal(report.coverage.issues[0].status, 'possible');
  assert.deepEqual(report.coverage.issues[0].best.hits, ['control', 'control group']);
  const json = toJsonReport(report, contextFor(feedbackText));
  json.coverage.issues.forEach((exported, index) => assertPositionOnly(exported, index, report.coverage.issues[index]));
  assert.equal(JSON.stringify(json.coverage).includes('"control group"'), false);
});

test('Markdown export includes the uncertainty statement and the engine used', async () => {
  const report = await reportFor('Good job!');
  const markdown = toMarkdown(report, contextFor('Good job!'));
  assert.match(markdown, /does not prove that a comment is true, fair or complete/);
  assert.ok(markdown.includes(report.engine.name));
  assert.ok(markdown.includes('coaching signals, not grades'));
});

test('Markdown export explains the named-sentence evidence rule', async () => {
  const report = await reportFor('Sentence 4 overstates the result.');
  const markdown = toMarkdown(report, contextFor('Sentence 4 overstates the result.'));
  assert.match(markdown, /When feedback names exactly one sentence, that sentence is the anchor/);
  assert.match(markdown, /closest sentence by meaning differs, it is shown beside it/);
});

test('Markdown export includes the revision comparison when one exists', async () => {
  const before = await reportFor('Good job!');
  const after = await reportFor('Good job! The conclusion is wrong.');
  const comparison = compareReports(before, after);
  const markdown = toMarkdown(after, contextFor('Good job! The conclusion is wrong.', { comparison, historyLength: 2 }));
  assert.ok(markdown.includes('## Revision comparison (check 2)'));
  assert.ok(markdown.includes('| Concrete detail |'));
});

test('JSON export has a stable schema and rounds scores', async () => {
  const feedbackText = 'Good job! Sentence 2 says fertilizer was added to every tray, so add a control.';
  const report = await reportFor(feedbackText);
  const json = toJsonReport(report, contextFor(feedbackText));
  assert.equal(json.schema, 'linkback-report/1');
  assert.equal(json.product, 'LinkBack');
  assert.equal(json.scenario.fictional, true);
  assert.equal(json.feedback.text, feedbackText);
  assert.equal(json.sentences.length, report.sentences.length);
  for (const sentence of json.sentences) {
    assert.ok(Number.isFinite(sentence.evidenceAnchor.similarity));
    assert.ok(['strong', 'partial', 'weak'].includes(sentence.label));
    assert.ok(Array.isArray(sentence.notes));
  }
  assert.equal(json.revision, null);
  assert.equal(JSON.parse(JSON.stringify(json)).sentences.length, json.sentences.length);
});

test('JSON export reports your own artifact without a scenario', async () => {
  const report = await reportFor('Good job!', false);
  const json = toJsonReport(report, { scenario: null, artifact, feedbackText: 'Good job!', generatedAt, comparison: null, historyLength: 1, revealed: [] });
  assert.equal(json.scenario, null);
  assert.equal(json.coverage, null);
  assert.equal(json.dimensions.length, 4);
});

test('download names are plain, dated and never contain user text', () => {
  const when = new Date('2026-12-20T18:05:00Z');
  assert.equal(downloadName('md', scenario, when), 'linkback-report-bean-growth-20261220-1805.md');
  assert.equal(downloadName('json', null, when), 'linkback-report-20261220-1805.json');
});
