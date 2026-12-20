import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeQuality, stripQuoted } from '../src/analyze-quality.js';
import { SCENARIOS, VALIDATION_FIXTURES } from '../src/practice-scenarios.js';
import { contentStems, prepareText } from '../src/text-prepare.js';

const artifactText = SCENARIOS[0].artifact;
const artifact = { ...prepareText(artifactText, 'artifact'), stems: contentStems(artifactText) };

function qualityOf(text) {
  const feedback = prepareText(text, 'feedback');
  return analyzeQuality(feedback, artifact);
}

test('vague praise scores low on detail, needs no next step and stays respectful', () => {
  for (const text of ['Good job!', 'This is a really cool project.', 'Nice work, I love it.']) {
    const [sentence] = qualityOf(text);
    assert.equal(sentence.specificity.level, 'low', text);
    assert.equal(sentence.nextStep.state, 'not-applicable', text);
    assert.equal(sentence.tone.level, 'respectful', text);
    assert.ok(sentence.specificity.reasons.some((reason) => reason.code === 'generic-praise'), text);
  }
});

test('unanchored criticism is vague, lacks a next step and stays respectful', () => {
  for (const text of ['This needs work.', 'It is confusing.', 'Make it better.', 'Some parts are boring.']) {
    const [sentence] = qualityOf(text);
    assert.equal(sentence.specificity.level, 'low', text);
    assert.equal(sentence.nextStep.state, 'missing', text);
    assert.equal(sentence.tone.level, 'respectful', text);
  }
});

test('insulting wording and attacks on the author are flagged as harsh', () => {
  assert.equal(qualityOf('This project is garbage and makes no sense at all.')[0].tone.level, 'harsh');
  const lazy = qualityOf('You were lazy with the experiment and the writing is terrible.')[0];
  assert.equal(lazy.tone.level, 'harsh');
  assert.ok(lazy.tone.reasons.some((reason) => reason.code === 'author-directed'));
});

test('a quoted insult is not the reviewer being harsh', () => {
  const [sentence] = qualityOf('Sentence 7 uses the word "terrible", which is too strong.');
  assert.equal(sentence.tone.level, 'respectful');
});

test('strong feedback is concrete, actionable and respectful', () => {
  const text = 'Sentence 2 says fertilizer was added to every tray, so add one tray without it to use as a control group.';
  const [sentence] = qualityOf(text);
  assert.equal(sentence.specificity.level, 'high');
  assert.equal(sentence.nextStep.state, 'present');
  assert.equal(sentence.tone.level, 'respectful');
  assert.ok(sentence.specificity.reasons.some((reason) => reason.code === 'structure'));
});

test('a next step is recognised after a connector, a semicolon or a question', () => {
  assert.equal(qualityOf('The tallest plant at 31 cm is not enough evidence in sentence 5, so report the average height for each tray.')[0].nextStep.state, 'present');
  assert.equal(qualityOf('Sentence 7 claims fertilizer "always gives the best results"; narrow this to bean plants in your three trays.')[0].nextStep.state, 'present');
  assert.equal(qualityOf('Could you report the average height for each tray?')[0].nextStep.state, 'present');
  assert.equal(qualityOf('You could mention that twelve seeds and four weeks are a small sample, which limits the result.')[0].nextStep.state, 'present');
});

test('a specific criticism with no next step is reported as missing one', () => {
  const text = 'Sentence 4 claims the fertilizer "causes taller plants" even though no tray was grown without fertilizer.';
  const [sentence] = qualityOf(text);
  assert.equal(sentence.specificity.level, 'high');
  assert.equal(sentence.nextStep.state, 'missing');
  assert.ok(sentence.nextStep.reasons.some((reason) => reason.code === 'problem-without-step'));
});

test('absolutes quoted from the artifact are not counted against the reviewer', () => {
  const [sentence] = qualityOf('Sentence 4 says the results "proves that the fertilizer causes taller plants", but that is too strong; change it to say the fertilizer was linked to faster growth.');
  assert.equal(sentence.tone.level, 'respectful');
});

test('all-or-nothing wording written by the reviewer is flagged as absolutist', () => {
  const [sentence] = qualityOf('Your conclusion is always wrong and nothing here can be trusted.');
  assert.equal(sentence.tone.level, 'absolutist');
});

test('a quotation that is not in the artifact is reported as unusable evidence', () => {
  const [sentence] = qualityOf('The phrase "twice as fast as lightning" is exaggerated.');
  assert.ok(sentence.specificity.reasons.some((reason) => reason.code === 'quote-not-found'));
  assert.ok(!sentence.specificity.reasons.some((reason) => reason.code === 'exact-quote'));
});

test('direct criticism is not treated as disrespect', () => {
  const [sentence] = qualityOf('The 31 cm tallest plant in sentence 5 leaves out the average height of each tray.');
  assert.equal(sentence.hasCritique, true);
  assert.equal(sentence.tone.level, 'respectful');
});

test('every sentence gets a reason for each of the three signals', () => {
  for (const sentence of qualityOf(SCENARIOS[0].sampleFeedback)) {
    assert.ok(sentence.specificity.reasons.length > 0);
    assert.ok(sentence.nextStep.reasons.length > 0);
    assert.ok(sentence.tone.reasons.length > 0);
  }
});

test('stripQuoted removes quoted spans so quoted words do not count as the reviewer\u2019s own wording', () => {
  assert.equal(stripQuoted('The word "terrible" is strong.'), 'The word is strong.');
  assert.equal(stripQuoted('She said \u201Cnothing works\u201D and left.'), 'She said and left.');
  assert.equal(stripQuoted('The plant\u2019s height'), 'The plant\u2019s height');
});

test('the rule-based signals agree with every hand-assigned fixture label', () => {
  const disagreements = [];
  for (const fixture of VALIDATION_FIXTURES) {
    const [sentence] = qualityOf(fixture.text);
    for (const key of ['specificity', 'nextStep', 'tone']) {
      if (sentence[key].level !== fixture.expected[key] && sentence[key].state !== fixture.expected[key]) {
        disagreements.push(`${fixture.id} ${key}: expected ${fixture.expected[key]}, got ${sentence[key].level ?? sentence[key].state}`);
      }
    }
  }
  assert.deepEqual(disagreements, []);
});
