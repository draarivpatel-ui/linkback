import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIXTURE_CATEGORIES, SCENARIOS, VALIDATION_FIXTURES } from '../src/practice-scenarios.js';
import { prepareText } from '../src/text-prepare.js';

const scenario = SCENARIOS[0];

test('the fixture set is complete and well formed', () => {
  assert.ok(VALIDATION_FIXTURES.length >= 18);
  assert.equal(new Set(VALIDATION_FIXTURES.map((fixture) => fixture.id)).size, VALIDATION_FIXTURES.length);
  const count = (category) => VALIDATION_FIXTURES.filter((fixture) => fixture.category === category).length;
  assert.equal(count('praise'), 4);
  assert.equal(count('unanchored'), 4);
  assert.ok(count('strong') >= 4);
  assert.equal(count('harsh'), 2);
  assert.equal(count('nonactionable'), 2);
  assert.equal(count('borderline'), 2);
  for (const fixture of VALIDATION_FIXTURES) {
    assert.ok(FIXTURE_CATEGORIES[fixture.category], `${fixture.id} has a known category`);
    assert.ok(fixture.text.length > 0);
    for (const key of ['label', 'specificity', 'nextStep', 'tone']) assert.ok(fixture.expected[key], `${fixture.id} is missing ${key}`);
  }
});

test('every fixture is exactly one feedback sentence', () => {
  for (const fixture of VALIDATION_FIXTURES) {
    const prepared = prepareText(fixture.text, 'feedback');
    assert.equal(prepared.ok, true, fixture.id);
    assert.equal(prepared.sentences.length, 1, `${fixture.id} splits into ${prepared.sentences.length} sentences`);
  }
});

test('fixtures do not repeat one another and cover distinct weaknesses', () => {
  const texts = new Set(VALIDATION_FIXTURES.map((fixture) => fixture.text.toLowerCase()));
  assert.equal(texts.size, VALIDATION_FIXTURES.length);
  const tones = new Set(VALIDATION_FIXTURES.map((fixture) => fixture.expected.tone));
  assert.deepEqual([...tones].sort(), ['harsh', 'respectful']);
  const steps = new Set(VALIDATION_FIXTURES.map((fixture) => fixture.expected.nextStep));
  assert.deepEqual([...steps].sort(), ['missing', 'not-applicable', 'present']);
});

test('the practice scenario is self-consistent', () => {
  const artifact = prepareText(scenario.artifact, 'artifact');
  assert.equal(artifact.ok, true);
  assert.equal(artifact.sentences.length, 8);
  assert.equal(scenario.issues.length, 5);
  const seen = new Set();
  for (const issue of scenario.issues) {
    assert.ok(!seen.has(issue.id));
    seen.add(issue.id);
    for (const anchor of issue.anchors) assert.ok(anchor >= 1 && anchor <= artifact.sentences.length, `${issue.id} anchor ${anchor} is out of range`);
    assert.ok(issue.terms.length >= 5, `${issue.id} needs key terms`);
    assert.ok(issue.probe.endsWith('?'), `${issue.id} asks a question`);
    assert.ok(issue.note.length > 40, `${issue.id} has an expert note`);
    assert.ok(['major', 'minor'].includes(issue.severity));
  }
});

test('the issue bank covers every issue the artifact was written to contain', () => {
  assert.deepEqual(
    scenario.issues.map((issue) => issue.id),
    ['no-control', 'causal-claim', 'unclear-measurement', 'overbroad-conclusion', 'no-limitation'],
  );
});

test('the scenario is labeled as fiction and the sample draft is labeled as a sample', () => {
  assert.match(scenario.authorNote, /fictional/);
  assert.match(scenario.sampleNote, /not your writing/);
  const sample = prepareText(scenario.sampleFeedback, 'feedback');
  assert.ok(sample.sentences.length >= 4);
});
