// Text preparation for LinkBack.
// Normalization, sentence segmentation with exact offsets, input limits, and the
// deterministic lexical features that the analyzers and the coordinator rely on.
// Everything here is pure: no DOM, no network, no model.

export const LIMITS = Object.freeze({
  artifactChars: 12000,
  feedbackChars: 4000,
  minFeedbackChars: 20,
});

// Characters that read as a space but are not U+0020.
const SPACE_RUN = /[\u0009\u00A0\u2002-\u200A\u202F\u2007\u3000]+/g;
const ZERO_WIDTH = /[\u200B-\u200D\uFEFF]/g;

export function normalizeText(raw) {
  let text = String(raw ?? '').normalize('NFC');
  text = text.replace(/\r\n?/g, '\n').replace(ZERO_WIDTH, '');
  const lines = text.split('\n').map((line) => line.replace(SPACE_RUN, ' ').replace(/ {2,}/g, ' ').trim());
  while (lines.length && lines[0] === '') lines.shift();
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines.join('\n').replace(/\n{3,}/g, '\n\n');
}

export function countWords(text) {
  const matches = String(text).match(/[A-Za-z0-9\u00C0-\uFFFF]+(?:['\u2019-][A-Za-z0-9\u00C0-\uFFFF]+)*/g);
  return matches ? matches.length : 0;
}

// Sentence-ending punctuation. The full-width forms cover pasted CJK text.
const TERMINATORS = new Set(['.', '!', '?', '\u3002', '\uFF01', '\uFF1F', '\u2026']);
// Characters that may sit between a terminator and the space that ends a sentence.
const CLOSERS = new Set(['"', '\u201D', '\u2019', "'", ')', ']', '}', '\u300D', '\u300F', '\u3011', '>', '\u203A']);

// Abbreviations that are usually followed by a capital letter, so they never end a sentence.
const ABBREVIATION_BEFORE_CAPITAL = /(?:^|[^A-Za-z])(?:dr|mr|mrs|ms|jr|sr|prof|fig|st|no|ch|sec|dept|univ|mtg|est)\.$/i;
// Abbreviations that end a sentence only when the next word starts a new one.
const ABBREVIATION = /(?:^|[^A-Za-z])(?:e\.g|i\.e|etc|vs|cf|approx|deg|min|max|avg|vol|inc|co|corp|et al|ph\.d)\.$/i;

function isLetter(char) {
  return /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]/.test(char);
}

// Short real words that legitimately end a sentence, unlike short abbreviations.
const COMMON_SHORT_WORDS = new Set(
  ('it is was has had he we so no my us do be as at by if in of on or to up am an go me ok yes you its his her our are did get got let may can ' +
    'one two six ten way day new old big few all any end add use try top own off out far now how why who run put say see too yet per via i a').split(' '),
);

function isDigit(char) {
  return char >= '0' && char <= '9';
}

function sourceCharIsUpper(text, index) {
  const char = text[index];
  return isLetter(char) && char === char.toUpperCase();
}

function isSingleInitialBefore(text, dotIndex) {
  // "J. K. Rowling" or "the U.S. Government": a lone letter or letter-dot run before the period.
  let i = dotIndex - 1;
  let letters = 0;
  let dots = 0;
  while (i >= 0) {
    const c = text[i];
    if (isLetter(c)) {
      letters += 1;
    } else if (c === '.' && letters > 0) {
      dots += 1;
      letters = 0;
    } else {
      break;
    }
    i -= 1;
  }
  if (dots === 0) {
    if (letters !== 1 || (i >= 0 && isLetter(text[i]))) return false;
    return sourceCharIsUpper(text, dotIndex - 1);
  }
  // A letter-and-dot run such as "U.S." is never a sentence end.
  return letters <= 2;
}

/**
 * Splits normalized text into sentences. Each sentence records the exact start and end
 * offsets in the input text, so text.slice(start, end) always reproduces it.
 */
export function splitSentences(text) {
  const source = String(text ?? '');
  const out = [];
  const n = source.length;
  let start = -1;
  let paragraph = 0;
  let i = 0;

  const push = (end) => {
    if (start >= 0 && end > start) {
      out.push({ index: out.length, paragraph, start, end, raw: source.slice(start, end) });
    }
    start = -1;
  };

  while (i < n) {
    const c = source[i];

    if (c === '\n') {
      if (start >= 0) push(i);
      // A blank line starts a new paragraph.
      if (source[i + 1] === '\n') paragraph += 1;
      i += 1;
      while (source[i] === ' ' || (source[i] === '\n' && source[i + 1] !== '\n')) i += 1;
      continue;
    }

    if (c === ' ') {
      if (start >= 0 && source[i + 1] === '\n') push(i);
      i += 1;
      continue;
    }

    if (start < 0) start = i;

    if (TERMINATORS.has(c)) {
      // A period between two digits is a decimal point, not a sentence end.
      if (c === '.' && i > 0 && isDigit(source[i - 1])) {
        let j = i + 1;
        while (j < n && CLOSERS.has(source[j])) j += 1;
        if (j < n && isDigit(source[j])) {
          i += 1;
          continue;
        }
      }

      let j = i + 1;
      while (j < n && CLOSERS.has(source[j])) j += 1;
      // The terminator must be followed by a space, a line break or the end of the text.
      if (j < n && source[j] !== ' ' && source[j] !== '\n') {
        i += 1;
        continue;
      }

      if (c === '.' || c === '\u2026') {
        const before = source.slice(Math.max(0, start), i + 1);
        const nextWord = nextNonSpace(source, j);
        const nextChar = nextWord >= 0 ? source[nextWord] : '';
        const nextIsCapital = nextChar !== '' && isLetter(nextChar) && nextChar === nextChar.toUpperCase();
        const nextIsLower = nextChar !== '' && isLetter(nextChar) && nextChar === nextChar.toLowerCase();
        if (ABBREVIATION_BEFORE_CAPITAL.test(before)) {
          i += 1;
          continue;
        }
        if (ABBREVIATION.test(before) && !nextIsCapital) {
          i += 1;
          continue;
        }
        // A lone capital letter before a period is an initial, as in "J. K. Rowan".
        if (isSingleInitialBefore(source, i)) {
          i += 1;
          continue;
        }
        // A lowercase word after a short token is probably an abbreviation, as in "approx. five".
        // A lowercase word after a long token, a digit or a common short word starts a casually
        // typed sentence, as in "i like it. the second part is unclear.", so the text splits there.
        const tokenBefore = (before.match(/([A-Za-z]+)\.$/) || [])[1] || '';
        if (nextIsLower && tokenBefore.length > 0 && tokenBefore.length <= 3 && !COMMON_SHORT_WORDS.has(tokenBefore.toLowerCase())) {
          i += 1;
          continue;
        }
      }

      push(j);
      i = j;
      continue;
    }

    i += 1;
  }

  push(n);
  return out;
}

function nextNonSpace(text, from) {
  let j = from;
  while (j < text.length && (text[j] === ' ' || text[j] === '\n')) j += 1;
  return j < text.length ? j : -1;
}

export function splitParagraphs(text) {
  const source = String(text ?? '');
  const out = [];
  let start = 0;
  for (let i = 0; i <= source.length; i += 1) {
    if (i === source.length || (source[i] === '\n' && source[i + 1] === '\n')) {
      if (i > start) out.push({ index: out.length, start, end: i });
      while (source[i] === '\n') i += 1;
      start = i;
    }
  }
  return out;
}

/**
 * Validates and prepares artifact or feedback text. Input that is too long is refused
 * with a clear message. Nothing is ever silently cut.
 */
export function prepareText(raw, kind) {
  const isArtifact = kind === 'artifact';
  const limit = isArtifact ? LIMITS.artifactChars : LIMITS.feedbackChars;
  const label = isArtifact ? 'artifact' : 'feedback';
  const text = normalizeText(raw);
  if (!text) {
    return { ok: false, code: 'empty', message: `The ${label} is empty. Write or paste some text first.` };
  }
  if (text.length > limit) {
    return {
      ok: false,
      code: 'too-long',
      length: text.length,
      limit,
      message: `The ${label} is ${text.length.toLocaleString('en-US')} characters, which is longer than the ${limit.toLocaleString('en-US')} character limit. Shorten it and try again. Nothing was cut.`,
    };
  }
  const paragraphs = splitParagraphs(text);
  const sentences = splitSentences(text);
  return { ok: true, kind, text, paragraphs, sentences, charCount: text.length, wordCount: countWords(text) };
}

// Lowercased word tokens. Apostrophes are folded so "doesn't" and "doesn’t" match.
const WORD_PATTERN = /[A-Za-z0-9\u00C0-\u024F]+(?:['\u2019-][A-Za-z0-9\u00C0-\u024F]+)*/g;

export function wordsOf(text) {
  const matches = String(text ?? '').replace(/\u2019/g, "'").toLowerCase().match(WORD_PATTERN);
  return matches ? matches : [];
}

export function stem(word) {
  let w = String(word).toLowerCase().replace(/'s$/, '');
  if (w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (w.endsWith('sses')) w = w.slice(0, -2);
  else if (/(?:sh|ch|x|z)es$/.test(w)) w = w.slice(0, -2);
  else if (w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) w = w.slice(0, -1);
  if (w.endsWith('ing') && w.length > 5) w = w.slice(0, -3);
  else if (w.endsWith('ed') && w.length > 4) w = w.slice(0, -2);
  if (w.endsWith('e') && w.length > 3) w = w.slice(0, -1);
  return w;
}

// Function words that carry no topic.
export const STOPWORDS = new Set(
  ('a an the and or but if then than so as of to in on at by for with from into about over under up down out off again further once here there when where why how all any both each few more most other some such no nor not only own same too very ' +
    'i me my mine we us our ours you your yours he him his she her hers it its they them their theirs this that these those am is are was were be been being have has had having do does did doing will would shall should can could may might must ' +
    'just also really very one ones because while during before after above below between through during').split(' '),
);

// Words that belong to the language of commenting rather than to the topic of the artifact.
export const COMMENT_WORDS = new Set(
  ('sentence sentences paragraph paragraphs section sections line lines page pages title heading introduction intro conclusion abstract essay paper write writing wrote author reader readers ' +
    'feedback comment comments review reviewer critique point points idea ideas argument arguments evidence example examples source sources citation quote quoting reference ' +
    'good great nice awesome amazing cool excellent fantastic wonderful perfect love likes job improve improvement clearer specific detail details information ' +
    'thing things stuff part parts way ways lot bit lots make makes making made include includes including explain explains explained describe describes described mention mentions mentioned ' +
    'state states stated say says said tell tells told think thinks thought feel feels felt know knows knew ' +
    'work works worked read reads reading understand understands understood confused confuse boring interesting grammar spelling punctuation word words phrase phrases').split(' '),
);

export function contentStems(text, { ignoreCommentWords = false } = {}) {
  const out = new Set();
  for (const word of wordsOf(text)) {
    if (word.length < 2) continue;
    if (STOPWORDS.has(word)) continue;
    if (ignoreCommentWords && COMMENT_WORDS.has(word)) continue;
    out.add(stem(word));
  }
  return out;
}

export function numbersOf(text) {
  const matches = String(text ?? '').match(/\d[\d,]*(?:\.\d+)?/g) || [];
  return matches.map((raw) => {
    const plain = raw.replace(/,/g, '');
    const [whole, fraction] = plain.split('.');
    const trimmedWhole = whole.replace(/^0+(?=\d)/, '');
    const trimmedFraction = (fraction ?? '').replace(/0+$/, '');
    return trimmedFraction ? `${trimmedWhole}.${trimmedFraction}` : trimmedWhole;
  });
}

export function quotedSpansOf(text) {
  const out = [];
  const pattern = /"([^"]{3,}?)"|\u201C([\s\S]{3,}?)\u201D|\u2018([\s\S]{3,}?)\u2019(?!s)/g;
  let match;
  while ((match = pattern.exec(String(text ?? '')))) {
    out.push((match[1] ?? match[2] ?? match[3] ?? '').trim());
  }
  return out.filter(Boolean);
}

export function foldForMatch(text) {
  return String(text ?? '')
    .normalize('NFC')
    .replace(/\u201C|\u201D/g, '"')
    .replace(/\u2018|\u2019/g, "'")
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function containsFolded(haystack, needle) {
  const n = foldForMatch(needle);
  return n.length >= 4 && foldForMatch(haystack).includes(n);
}

const IMPERATIVE_VERBS = new Set(
  ('add remove replace revise rewrite reword rephrase shorten tighten narrow limit qualify clarify explain describe specify state name list mention include cite quote reference report give show tell ' +
    'check test compare measure define try use avoid consider reduce expand elaborate support back soften hedge cut split move reorder label format fix correct proofread reread rethink reconsider link attach ' +
    'provide share note mark highlight underline italicize capitalize punctuate document record summarize paraphrase').split(' '),
);

export const MODALS = new Set(['could', 'should', 'might', 'would', 'may', 'can', 'will', 'must']);

// Words that come right before a suggested action in a second clause, as in "so report the average".
const SUGGESTION_LEADS = ['to', 'try', 'consider', 'and', 'then', 'so', 'or', 'but', 'please', 'by'];

// Suggestion verbs matched by stem, so "add", "added", "adding" and "to add" all count.
export const SUGGESTION_STEMS = new Set(
  [...IMPERATIVE_VERBS, 'say', 'write', 'discuss', 'cover', 'detail', 'talk', 'suggest', 'recommend'].map(stem),
);

const PRAISE_PHRASES = [
  'good job', 'great job', 'nice job', 'well done', 'great work', 'good work', 'nice work', 'good essay',
  'really strong', 'agree with everything', 'awesome', 'amazing', 'love it',
  'loved it', 'excellent', 'fantastic', 'wonderful', 'impressive', 'really good', 'very good', 'so good', 'looks good',
  'nice', 'great', 'cool', 'perfect', 'brilliant', 'outstanding', 'neat', 'solid work', 'beautiful', 'i like', 'i love',
];

const GENERIC_CRITIQUE_PHRASES = [
  'needs work', 'make it better', 'make it clearer', 'be clearer', 'hard to follow', 'hard to understand', "doesn't make sense",
  'does not make sense', 'boring', 'too long', 'too short', 'too wordy', 'add more detail', 'needs more detail', 'more detail',
  'more information', 'fix the grammar', 'fix your grammar', 'grammar mistakes', 'spelling mistakes', 'not good', 'pretty bad',
  'is bad', 'is wrong', 'is incorrect', 'needs improvement', 'could be improved', 'could be better', 'not clear', "isn't clear",
  'make sense', 'more specific', 'be more specific', 'a lot of mistakes', 'some mistakes',
];

const CRITIQUE_CUES = new Set(
  ('unclear confusing missing lacks lacking lacked needs needed need wrong incorrect error errors mistake mistakes overstated overstates overstate unsupported vague inconsistent ' +
    "doesn't didn't isn't aren't wasn't weren't cannot can't couldn't fail fails failed failing problem problems issue issues concern concerns " +
    'questionable unsourced unrelated overlooked forgot forget ignores ignore ignored contradicts contradict bias biased flaw flaws gap gaps unlikely insufficient').split(' '),
);
const CRITIQUE_PATTERNS = [
  /\b(?:does|did|is|are|was|were|has|have|had|do)\s+not\b/i,
  /\b(?:has|have|had)\s+no\b/i,
  /\bthere\s+(?:is|are|was|were)\s+no\b/i,
  /\bnot\s+(?:good|great|clear|enough|very|well)\b/i,
  /\btoo\s+(?:many|much|few|little|long|short|small|big|broad|vague|strong|weak|confusing|complicated|hard|difficult|general|technical|repetitive|casual)\b/i,
  /\bno\s+[a-z]+\s+(?:was|were|is|are|has|have|had|been|could|would|can)\b/i,
  /\beven (?:though|if)\b/i,
  /\bleaves?\s+out\b/i,
  /\bomits?\b|\bomitted\b/i,
  /\bfails?\s+to\b/i,
];

// All-or-nothing wording. "Every", "all" and directive "must" are left out on purpose:
// "every"/"all" describe an artifact fairly ("all three trays"), and "must" in peer feedback
// is normally a concrete directive ("You must add a control group.").
const ABSOLUTE_TERMS = new Set(
  ('always never everyone everybody nobody none nothing impossible definitely certainly proves proven guarantee obviously').split(' '),
);

const ABSOLUTE_ALT = [...ABSOLUTE_TERMS].join('|');

// Unquoted references that critique or report an artifact's strong wording rather than
// making an all-or-nothing claim of the reviewer's own (e.g., "Don't claim it proves causation",
// "Instead of saying proves...", "The word proves is too strong").
const CRITIQUED_ABSOLUTE_PATTERNS = [
  /\b(?:don't|do\s+not|cannot|can't|doesn't|does\s+not|didn't|did\s+not|avoid|stop|shouldn't|should\s+not|instead\s+of|rather\s+than)\s+(?:claim(?:ing)?|say(?:ing)?|writ(?:e|ing)|us(?:e|ing)|stat(?:e|ing)|argu(?:e|ing)|assum(?:e|ing)|conclud(?:e|ing)|call(?:ing)?)\b[^.;!?,]{0,60}/gi,
  new RegExp(`\\b(?:the\\s+)?words?\\s+(?:${ABSOLUTE_ALT})\\b`, 'gi'),
  new RegExp(`\\b(?:saying|claiming|writing)\\s+(?:that\\s+|it\\s+|this\\s+)?(?:${ABSOLUTE_ALT})\\b`, 'gi'),
  /\b(?:sentence|sentences|line|lines|paragraph|paragraphs|section|sections|the\s+author|the\s+essay|the\s+report|the\s+abstract|the\s+conclusion)\s*(?:#?\d{1,2}\s+)?(?:says|claims|states|writes|argues)\b[^.;!?,]{0,60}/gi,
  /\bnot\s+proven\b/gi,
];

function findOwnAbsolutes(text) {
  let masked = String(text ?? '');
  for (const pattern of CRITIQUED_ABSOLUTE_PATTERNS) {
    masked = masked.replace(pattern, (match) =>
      match.replace(new RegExp(`\\b(?:${ABSOLUTE_ALT})\\b`, 'gi'), ' '),
    );
  }
  return wordsOf(masked).filter((word) => ABSOLUTE_TERMS.has(word));
}

// Past-omission or non-directive verbs before "to <verb>", as in "You forgot to include...".
// These describe what is missing rather than giving the author a forward next step.
const NON_DIRECTIVE_TO_VERBS = new Set(
  ('forgot forget forgets forgetting failed fail fails failing neglected neglect neglects omitted omit omits refused refuse refuses used tried wanted seem seems seemed appear appears appeared').split(' '),
);

// Adverbs that often sit between a modal and a suggestion verb, as in "You should probably add...".
const MODAL_ADVERBS = new Set(
  ('also just maybe perhaps first still instead even further always never rather better').split(' '),
);

function isModalAdverb(word) {
  return Boolean(word) && (MODAL_ADVERBS.has(word) || (word.length > 4 && word.endsWith('ly')));
}

// Verbs that turn a prohibitive imperative ("Don't claim...", "Do not say...") into a concrete next step.
const PROHIBITIVE_VERBS = new Set([
  ...IMPERATIVE_VERBS,
  'claim', 'say', 'write', 'state', 'assume', 'conclude', 'generalize', 'overgeneralize',
  'overstate', 'exaggerate', 'ignore', 'skip', 'omit', 'forget', 'leave', 'guess', 'blame',
]);

const HEDGE_TERMS = new Set(['maybe', 'perhaps', 'possibly', 'probably', 'seems', 'seem', 'somewhat', 'arguably', 'likely', 'apparently', 'sort', 'kind']);

const HARSH_TERMS = new Set(
  ('garbage trash stupid dumb idiot idiotic ridiculous pathetic useless terrible awful horrible horrendous sucks sucked worst lame nonsense junk lazy careless sloppy clueless pointless').split(' '),
);

const HARSH_PATTERNS = [
  /\b(?:you|u)\s+(?:are|'re|r)\s+(?:so\s+)?(?:bad|terrible|lazy|stupid|dumb|awful|worthless|bad at)\b/i,
  // "You did not even..." or "you did not bother/read/care" attacks the author. A factual
  // critique like "you did not try a tray without fertilizer" names a missing step, not a character flaw.
  /\b(?:you|u)\s+(?:didn't|did not|don't|do not)\s+(?:even|bother|read|care)\b/i,
  /\b(?:this|it|the project|the writing|your work)\s+(?:is|'s|was)\s+(?:just\s+)?(?:garbage|trash|stupid|dumb|ridiculous|pathetic|useless|terrible|awful|horrible|nonsense|junk|the worst)\b/i,
  /\bwaste of (?:my|the)\s+time\b/i,
  /\b(?:did|do)\s+you\s+even\b/i,
  // Dismissive or hostile phrases that attack the author rather than the work.
  /\b(?:you\s+)?(?:clearly\s+)?(?:have|has)\s+no\s+idea\b/i,
  /\bno\s+idea\s+(?:what|how|why)\b/i,
  /\bclueless\b/i,
  /\bshut\s+up\b/i,
  /\bget\s+lost\b/i,
  /\b(?:nobody|no\s+one)\s+cares\b/i,
  /\b(?:you|u)\s+suck\b/i,
];

const STRUCTURE_PATTERNS = [
  /\b(?:sentence|sentences|line|lines|paragraph|paragraphs|section|sections|table|tables|figure|figures|fig|chart|title|heading|intro|introduction|conclusion|abstract|results|methods?|claim|thesis|opening|closing)\s+(?:#)?(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|final|next|previous|opening|closing)\b/i,
  /\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|final|next|previous)\s+(sentence|line|paragraph|section|table|figure|chart|title|heading|intro|introduction|conclusion|abstract|results|methods?|claim|thesis|opening|closing)\b/i,
  /\b(?:the|your|this|that|these|those)\s+(claim|claims|conclusion|introduction|title|results|methods?|abstract|thesis|argument|examples?|data|evidence|numbers?|measurements?|sample|procedure|background|discussion)\b/i,
];

const QUESTION_STARTS = new Set(
  'what which who whom whose when where why how can could would will do does did is are was were has have should might may'.split(' '),
);

const AUTHOR_DIRECTED = /\b(?:you|your|u|ur)\b/i;

export function sentenceFeatures(sentenceText) {
  const text = String(sentenceText ?? '');
  const words = wordsOf(text);
  const lower = text.toLowerCase().replace(/\u2019/g, "'");
  const joined = lower.replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();

  const findPhrases = (phrases) => phrases.filter((phrase) => joined.includes(phrase));
  const findTerms = (terms) => words.filter((word) => terms.has(word));
  const findPatterns = (patterns) => (patterns.some((pattern) => pattern.test(text)) ? [true] : []);

  const firstWord = words.length ? words[0] : '';
  const secondWord = words.length > 1 ? words[1] : '';
  const startsImperative = IMPERATIVE_VERBS.has(firstWord) || (firstWord === 'please' && IMPERATIVE_VERBS.has(secondWord));
  const hasQuestion = /\?\s*$/.test(text.trim()) || /\uFF1F\s*$/.test(text.trim());
  const firstIsQuestionWord = QUESTION_STARTS.has(firstWord);
  const verbAfterLead = words.some((word, i) => {
    if (!SUGGESTION_STEMS.has(stem(word))) return false;
    if (i === 0) return true;
    const prev = words[i - 1];
    if (MODALS.has(prev)) return true;
    if (i >= 2 && MODALS.has(words[i - 2]) && isModalAdverb(prev)) return true;
    if (prev === 'to' && i >= 2 && NON_DIRECTIVE_TO_VERBS.has(words[i - 2])) return false;
    return SUGGESTION_LEADS.includes(prev);
  });
  // A directive can also open a later clause, as in "...; narrow this to bean plants."
  const clauseLead = text.split(/[;:,]/).slice(1).some((clause) => {
    const clauseWords = wordsOf(clause);
    const first = clauseWords[0];
    const second = clauseWords[1];
    if (!first) return false;
    return SUGGESTION_STEMS.has(stem(first)) || (first === 'please' && Boolean(second) && SUGGESTION_STEMS.has(stem(second)));
  });
  // Prohibitive directives such as "Don't claim..." or "Do not say..." (without a subject
  // like "You don't...") tell the author a specific thing to avoid.
  const prohibitiveDirective =
    text.split(/[;:,]/).some((clause) => {
      const match = clause.trim().match(/^(?:(?:so|and|but|then|please)\s+)?(?:don['\u2019]t|do\s+not)\s+(?:just\s+|simply\s+)?([a-z]+)\b/i);
      return Boolean(match && PROHIBITIVE_VERBS.has(match[1].toLowerCase()));
    }) ||
    [...text.matchAll(/\b(?:shouldn['\u2019]t|should\s+not)\s+(?:just\s+|simply\s+)?([a-z]+)\b/gi)].some((match) =>
      PROHIBITIVE_VERBS.has(match[1].toLowerCase()),
    );
  // "You need a control group" or "you need to add one" is a directive, not just a critique.
  const youNeedDirective = /\b(?:you|u)\s+need\s+(?:to\s+)?[a-z]/i.test(text);
  const suggestsAction = verbAfterLead || clauseLead || prohibitiveDirective || youNeedDirective;

  const negatedPraise = /\b(?:not|isn't|is not|wasn't|was not)\s+(?:that\s+|very\s+|so\s+)?(?:good|great|nice|awesome|amazing|excellent|fantastic|wonderful|perfect|brilliant|impressive)\b/i.test(text);
  const praiseFound = negatedPraise ? [] : findPhrases(PRAISE_PHRASES);
  const genericCritique = findPhrases(GENERIC_CRITIQUE_PHRASES);
  const critiqueWords = findTerms(CRITIQUE_CUES);
  const critiquePatterns = CRITIQUE_PATTERNS.filter((pattern) => pattern.test(text));
  const hasCritique = genericCritique.length > 0 || critiqueWords.length > 0 || critiquePatterns.length > 0;
  const hasBut = /\b(?:but|however|although|though)\b/i.test(text);

  let kind = 'statement';
  if (hasQuestion) kind = 'question';
  else if (hasCritique && (startsImperative || suggestsAction)) kind = 'suggestion';
  else if (hasCritique) kind = 'critique';
  else if (startsImperative || suggestsAction) kind = 'suggestion';
  else if (praiseFound.length) kind = 'praise';

  return {
    wordCount: words.length,
    firstWord,
    secondWord,
    hasQuestion,
    firstIsQuestionWord,
    startsImperative,
    hasSuggestionVerb: suggestsAction,
    kind,
    praise: praiseFound,
    genericCritique,
    critiqueWords,
    hasCritique,
    hasBut,
    absolutes: findOwnAbsolutes(text),
    hedges: findTerms(HEDGE_TERMS).concat(/\b(?:i think|i feel|i believe|kind of|sort of|a bit|a little)\b/i.test(joined) ? ['hedging phrase'] : []),
    harsh: findTerms(HARSH_TERMS),
    harshPatterns: HARSH_PATTERNS.filter((pattern) => pattern.test(text)),
    structureRefs: STRUCTURE_PATTERNS.filter((pattern) => pattern.test(text)),
    numbers: numbersOf(text),
    quotes: quotedSpansOf(text),
    authorDirected: AUTHOR_DIRECTED.test(text),
  };
}

// Long sentences are embedded in pieces so the model's length limit is respected.
export const EMBED_PIECE_CHARS = 220;

export function embedPieces(text, maxChars = EMBED_PIECE_CHARS) {
  const source = String(text ?? '').trim();
  if (!source) return [];
  if (source.length <= maxChars) return [source];
  const separators = /; |: |, |\s+-\s+/;
  const rough = source.split(separators).filter(Boolean);
  const pieces = [];
  let current = '';
  const flush = () => {
    if (current.trim()) pieces.push(current.trim());
    current = '';
  };
  for (const part of rough) {
    const candidate = current ? `${current} ${part}` : part;
    if (candidate.length <= maxChars) {
      current = candidate;
      continue;
    }
    flush();
    if (part.length <= maxChars) {
      current = part;
      continue;
    }
    // A single overlong stretch with no separator is broken at word boundaries.
    let chunk = '';
    for (const word of part.split(' ')) {
      if (`${chunk} ${word}`.trim().length > maxChars && chunk) {
        pieces.push(chunk.trim());
        chunk = word;
      } else {
        chunk = `${chunk} ${word}`.trim();
      }
    }
    current = chunk;
  }
  flush();
  return pieces.length ? pieces : [source.slice(0, maxChars)];
}

export function readingMinutes(wordCount) {
  return Math.max(1, Math.round(wordCount / 220));
}
