import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LIMITS,
  containsFolded,
  contentStems,
  embedPieces,
  normalizeText,
  numbersOf,
  prepareText,
  quotedSpansOf,
  sentenceFeatures,
  splitParagraphs,
  splitSentences,
  stem,
  wordsOf,
} from '../src/text-prepare.js';

const split = (text) => splitSentences(normalizeText(text)).map((sentence) => sentence.raw);

test('sentence segmentation keeps abbreviations that precede a capital letter', () => {
  assert.deepEqual(split('Then Dr. Patel arrived. Fig. 3 shows the result.'), ['Then Dr. Patel arrived.', 'Fig. 3 shows the result.']);
  assert.deepEqual(split('See Mr. Lee and Mrs. Rogers tomorrow. They agree.'), ['See Mr. Lee and Mrs. Rogers tomorrow.', 'They agree.']);
});

test('sentence segmentation splits after abbreviations when a new sentence starts', () => {
  assert.deepEqual(split('It covers light, water, etc. The second tray failed.'), ['It covers light, water, etc.', 'The second tray failed.']);
  assert.deepEqual(split('The trays, e.g. the first one, dried out. Water them daily.'), ['The trays, e.g. the first one, dried out.', 'Water them daily.']);
});

test('sentence segmentation does not split initials or letter abbreviations', () => {
  assert.deepEqual(split('This was measured in the U.S. in 2020. It worked.'), ['This was measured in the U.S. in 2020.', 'It worked.']);
  assert.deepEqual(split('J. K. Rowan wrote it. The class read it.'), ['J. K. Rowan wrote it.', 'The class read it.']);
});

test('sentence segmentation treats a period between digits as a decimal point', () => {
  assert.deepEqual(split('The plant grew 3.5 cm. The control grew 2.75 cm.'), ['The plant grew 3.5 cm.', 'The control grew 2.75 cm.']);
  assert.deepEqual(split('Values were 0.05, 0.10 and 1.20. Then they rose.'), ['Values were 0.05, 0.10 and 1.20.', 'Then they rose.']);
});

test('sentence segmentation handles questions, exclamations and a missing final period', () => {
  assert.deepEqual(split('Did it work? Yes! Not really'), ['Did it work?', 'Yes!', 'Not really']);
});

test('sentence segmentation closes a sentence after a closing quotation mark', () => {
  assert.deepEqual(split('He wrote, "This works." Then he left.'), ['He wrote, "This works."', 'Then he left.']);
  assert.deepEqual(split('She said, \u201CIt failed.\u201D Next, she tried again.'), ['She said, \u201CIt failed.\u201D', 'Next, she tried again.']);
});

test('sentence segmentation splits casually typed sentences that start lowercase', () => {
  assert.deepEqual(split('i like it. the second part is unclear.'), ['i like it.', 'the second part is unclear.']);
  assert.deepEqual(split('nice project. i like the plants. add a control'), ['nice project.', 'i like the plants.', 'add a control']);
});

test('sentence segmentation keeps an unknown abbreviation before a lowercase word', () => {
  assert.deepEqual(split('It costs approx. five dollars per tray.'), ['It costs approx. five dollars per tray.']);
});

test('sentence segmentation ends a sentence at a line break', () => {
  assert.deepEqual(split('Line one\nLine two\n\nParagraph two. Also here.'), ['Line one', 'Line two', 'Paragraph two.', 'Also here.']);
});

test('sentence segmentation returns nothing for empty or blank input', () => {
  assert.deepEqual(splitSentences(''), []);
  assert.deepEqual(splitSentences('   \n\n  '), []);
  assert.equal(prepareText('   ', 'feedback').ok, false);
  assert.equal(prepareText('', 'artifact').code, 'empty');
});

test('sentence offsets reproduce the exact sentence text', () => {
  const prepared = prepareText('Plants grew 3.5 cm in 2020. Then Dr. Patel, e.g. the teacher, left.\n\n"A quote." Done', 'artifact');
  assert.equal(prepared.ok, true);
  let previousEnd = -1;
  for (const sentence of prepared.sentences) {
    assert.equal(prepared.text.slice(sentence.start, sentence.end), sentence.raw);
    assert.equal(sentence.raw.trim(), sentence.raw);
    assert.ok(sentence.start > previousEnd, 'sentences do not overlap and stay in order');
    previousEnd = sentence.end;
  }
  assert.equal(prepared.sentences[0].paragraph, 0);
  assert.equal(prepared.sentences[prepared.sentences.length - 1].paragraph, 1);
});

test('paragraphs are tracked separately from sentences', () => {
  const text = normalizeText('One.\nTwo.\n\nThree.');
  const paragraphs = splitParagraphs(text);
  assert.equal(paragraphs.length, 2);
  assert.equal(text.slice(paragraphs[1].start, paragraphs[1].end), 'Three.');
  const sentences = splitSentences(text);
  assert.deepEqual(sentences.map((s) => s.paragraph), [0, 0, 1]);
});

test('input longer than the limit is refused with a clear message and nothing is cut', () => {
  const longFeedback = prepareText('x'.repeat(LIMITS.feedbackChars + 1), 'feedback');
  assert.equal(longFeedback.ok, false);
  assert.equal(longFeedback.code, 'too-long');
  assert.match(longFeedback.message, /4,001/);
  assert.match(longFeedback.message, /Nothing was cut/);
  assert.equal('sentences' in longFeedback, false);

  const longArtifact = prepareText('y'.repeat(LIMITS.artifactChars + 1), 'artifact');
  assert.equal(longArtifact.ok, false);
  assert.equal(longArtifact.code, 'too-long');

  assert.equal(prepareText('z'.repeat(LIMITS.feedbackChars), 'feedback').ok, true);
});

test('normalization folds line endings, special spaces and zero-width characters', () => {
  assert.equal(normalizeText('a\r\nb\r\nc'), 'a\nb\nc');
  assert.equal(normalizeText('a\u00A0\u00A0b\t\tc'), 'a b c');
  assert.equal(normalizeText('  lead and trail   '), 'lead and trail');
  assert.equal(normalizeText('zero\u200Bwidth'), 'zerowidth');
  assert.equal(normalizeText('a\n\n\n\nb'), 'a\n\nb');
});

test('word tokens fold curly apostrophes', () => {
  assert.deepEqual(wordsOf('It doesn\u2019t work'), ['it', "doesn't", 'work']);
});

test('a light stem maps inflections to one form', () => {
  assert.equal(stem('measured'), stem('measuring'));
  assert.equal(stem('measure'), stem('measured'));
  assert.equal(stem('causes'), stem('cause'));
  assert.equal(stem('caused'), stem('cause'));
  assert.equal(stem('trays'), stem('tray'));
  assert.notEqual(stem('analysis'), stem('analyses'));
});

test('content stems drop function words and can drop commenting vocabulary', () => {
  const stems = [...contentStems('The sentence is unclear about the control group', { ignoreCommentWords: true })];
  assert.ok(!stems.includes('the'));
  assert.ok(!stems.includes('sentenc'));
  assert.ok(stems.includes('control'));
  assert.ok(stems.includes('unclear'));
});

test('numbers are normalized and quoted spans are found in both quote styles', () => {
  assert.deepEqual(numbersOf('The plant reached 1,200 mm or 0.050 cm, about 3.50 times.'), ['1200', '0.05', '3.5']);
  assert.deepEqual(quotedSpansOf('The claim \u201Calways gives the best results\u201D is too broad. And "proves that" is strong.'), ['always gives the best results', 'proves that']);
});

test('folded matching ignores quote style, case and extra spaces', () => {
  assert.equal(containsFolded('He said \u201Cthis Works.\u201D', 'this works'), true);
  assert.equal(containsFolded('He said this works.', 'this failed'), false);
  assert.equal(containsFolded('abc', 'ab'), false);
});

test('long sentences are embedded in bounded pieces without losing words', () => {
  const words = Array.from({ length: 150 }, (_, i) => `word${i}`).join(' ');
  const pieces = embedPieces(words, 120);
  assert.ok(pieces.length > 1);
  for (const piece of pieces) {
    assert.ok(piece.length <= 120);
    assert.ok(piece.length > 0);
  }
  assert.equal(pieces.join(' ').replace(/\s+/g, ' ').trim(), words);
  assert.deepEqual(embedPieces('short one'), ['short one']);
  assert.deepEqual(embedPieces('   '), []);
});

test('sentence features detect praise, criticism, questions, commands and harsh wording', () => {
  assert.equal(sentenceFeatures('Good job!').kind, 'praise');
  assert.equal(sentenceFeatures('This is confusing.').kind, 'critique');
  assert.equal(sentenceFeatures('Could you report the average height for each tray?').kind, 'question');
  assert.equal(sentenceFeatures('Add a tray without fertilizer.').kind, 'suggestion');
  assert.equal(sentenceFeatures('Adding a tray without fertilizer would help.').kind, 'suggestion');

  const harsh = sentenceFeatures('You were lazy with the experiment and the writing is terrible.');
  assert.ok(harsh.harsh.length > 0);
  assert.equal(harsh.authorDirected, true);

  const quoted = sentenceFeatures('The word "proves" in sentence 4 is too strong.');
  assert.equal(quoted.structureRefs.length, 1);
  assert.deepEqual(quoted.quotes, ['proves']);
  assert.equal(quoted.absolutes.length, 1);
});
