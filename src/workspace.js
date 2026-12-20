// View helpers for LinkBack. Build DOM nodes with textContent only, so pasted text is
// always shown as text and never interpreted as markup.

export function h(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of [children].flat(3)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const LINK_TEXT = { strong: 'Strong link', partial: 'Partial link', weak: 'No clear link' };
const DETAIL_TEXT = { high: 'Concrete', medium: 'Some detail', low: 'Vague' };
const STEP_TEXT = { present: 'Next step given', missing: 'No next step', 'not-applicable': 'None needed' };
const TONE_TEXT = { respectful: 'Respectful', absolutist: 'All-or-nothing wording', harsh: 'Harsh wording' };

const LINK_TONE = { strong: 'good', partial: 'info', weak: 'warn' };
const DETAIL_TONE = { high: 'good', medium: 'info', low: 'warn' };
const STEP_TONE = { present: 'good', missing: 'warn', 'not-applicable': 'quiet' };
const TONE_TONE = { respectful: 'good', absolutist: 'warn', harsh: 'alert' };
const NOTE_TONE = { good: 'good', info: 'info', warn: 'warn', alert: 'alert' };

function signal(tone, text) {
  return h('span', { class: `signal signal-${tone}`, text });
}

function reducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

export function renderArtifact(container, prepared) {
  container.replaceChildren();
  let lastParagraph = -1;
  for (const sentence of prepared.sentences) {
    const startsParagraph = sentence.paragraph !== lastParagraph;
    lastParagraph = sentence.paragraph;
    container.append(
      h(
        'li',
        {
          class: 'sentence',
          id: `artifact-sentence-${sentence.index + 1}`,
          dataset: { index: String(sentence.index) },
          ...(startsParagraph ? { 'data-paragraph-start': '' } : {}),
        },
        [h('span', { class: 'sentence-number', 'aria-hidden': 'true', text: String(sentence.index + 1) }), h('span', { class: 'sentence-text', text: sentence.raw })],
      ),
    );
  }
}

export function clearHighlights(container) {
  for (const node of container.querySelectorAll('.sentence')) {
    node.classList.remove('is-anchored', 'is-extra', 'is-alert');
    node.removeAttribute('aria-current');
  }
}

// Synchronized highlighting: one anchored sentence, optional related sentences.
export function highlightSentences(container, { anchored = null, extra = [], alert = [] } = {}) {
  clearHighlights(container);
  let target = null;
  for (const node of container.querySelectorAll('.sentence')) {
    const index = Number(node.dataset.index);
    if (anchored !== null && index === anchored) {
      node.classList.add('is-anchored');
      node.setAttribute('aria-current', 'true');
      target = node;
    } else if (extra.includes(index)) node.classList.add('is-extra');
    else if (alert.includes(index)) node.classList.add('is-alert');
  }
  if (target) target.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  return target;
}

// Roving tab stop: exactly one evidence card is reachable with Tab. The others are
// still focusable by click or arrow key, so a selected card never adds a second stop.
function setTabStop(chips, target) {
  for (const chip of chips) chip.tabIndex = chip === target ? 0 : -1;
}

export function renderChips(container, report, onSelect) {
  container.replaceChildren();
  report.sentences.forEach((sentence) => {
    const notes = sentence.notes.filter((note) => note.code === 'direct-and-grounded');
    container.append(
      h('li', {}, [
        h(
          'button',
          {
            type: 'button',
            class: 'chip',
            dataset: { sentence: String(sentence.number) },
            'aria-pressed': 'false',
            'aria-controls': 'pair',
            tabindex: '-1',
          },
          [
            h('span', { class: 'chip-number', text: `Sentence ${sentence.number}` }),
            h('span', { class: 'chip-text', text: sentence.text }),
            h('span', { class: 'signals' }, [
              signal(LINK_TONE[sentence.label], `${LINK_TEXT[sentence.label]}, to sentence ${sentence.anchor.number}`),
              signal(DETAIL_TONE[sentence.specificity.level], `Detail: ${DETAIL_TEXT[sentence.specificity.level]}`),
              signal(STEP_TONE[sentence.nextStep.state], STEP_TEXT[sentence.nextStep.state]),
              signal(TONE_TONE[sentence.tone.level], TONE_TEXT[sentence.tone.level]),
              ...notes.map((note) => signal('good', 'Direct and grounded')),
            ]),
          ],
        ),
      ]),
    );
  });

  const chips = [...container.querySelectorAll('.chip')];
  setTabStop(chips, chips[0] ?? null);
  if (!container.dataset.wired) {
    container.dataset.wired = 'true';
    container.addEventListener('click', (event) => {
      const chip = event.target.closest?.('.chip');
      if (chip) onSelect(Number(chip.dataset.sentence));
    });
    container.addEventListener('keydown', (event) => {
      const list = [...container.querySelectorAll('.chip')];
      const current = list.indexOf(document.activeElement);
      if (current === -1) return;
      let next = null;
      if (event.key === 'ArrowDown' || event.key === 'ArrowRight') next = (current + 1) % list.length;
      else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') next = (current - 1 + list.length) % list.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = list.length - 1;
      if (next === null) return;
      event.preventDefault();
      setTabStop(list, list[next]);
      list[next].focus();
    });
  }
}

export function selectChip(container, number) {
  const chips = [...container.querySelectorAll('.chip')];
  const selected = chips.find((chip) => Number(chip.dataset.sentence) === number) ?? chips[0] ?? null;
  for (const chip of chips) chip.setAttribute('aria-pressed', chip === selected ? 'true' : 'false');
  setTabStop(chips, selected);
}

function reasonsList(title, reasons) {
  return h('div', { class: 'pair-block' }, [
    h('p', { class: 'pair-label', text: title }),
    h('ul', { class: 'reasons' }, reasons.map((reason) => h('li', { text: reason.text }))),
  ]);
}

export function renderPair(container, sentence, extraIndex = null) {
  container.replaceChildren();
  const scoreLine = [
    h('span', { class: 'score', text: `Similarity ${sentence.similarity.toFixed(2)}` }),
  ];
  for (const part of sentence.boost.parts) {
    scoreLine.push(h('span', { class: 'score', text: `+${part.amount.toFixed(2)} ${part.kind.replace('-', ' ')} (${part.detail})` }));
  }
  if (sentence.boost.total) scoreLine.push(h('span', { class: 'score', text: `Label uses ${sentence.score.toFixed(2)}` }));

  container.append(
    h('div', { class: 'pair-row' }, [
      h('div', {}, [h('p', { class: 'pair-label', text: `Your sentence ${sentence.number}` }), h('p', { class: 'pair-text', text: sentence.text })]),
      h('div', {}, [
        h('p', { class: 'pair-label', text: `Closest artifact sentence, sentence ${sentence.anchor.number}` }),
        h('p', { class: 'pair-text', text: sentence.anchor.text }),
      ]),
      h('div', { class: 'signals' }, scoreLine),
      sentence.alternative
        ? h('p', {
            class: 'pair-label',
            text: sentence.alternative.moreSimilarByMeaning
              ? `Sentence ${sentence.alternative.number} is more similar in meaning (${sentence.alternative.score.toFixed(2)}), but the comment names sentence ${sentence.anchor.number}.`
              : `Sentence ${sentence.alternative.number} scores almost the same (${sentence.alternative.score.toFixed(2)}), so check it as well.`,
          })
        : null,
      extraIndex !== null ? h('p', { class: 'pair-label', text: `The expert note for this issue also refers to sentence ${extraIndex}.` }) : null,
      reasonsList('Concrete detail', sentence.specificity.reasons),
      reasonsList('Next step', sentence.nextStep.reasons),
      reasonsList('Tone', sentence.tone.reasons),
      sentence.notes.length ? reasonsList('Notes', sentence.notes) : null,
    ]),
  );
}

function fraction(num, den, noun) {
  if (!den) return 'not applicable';
  return `${num} of ${den} ${den === 1 ? noun : `${noun}s`}`;
}

export function renderDimensions(container, dimensions) {
  container.replaceChildren();
  for (const dimension of dimensions) {
    const noun = dimension.key === 'coverage' ? 'issue' : 'sentence';
    const percent = dimension.value === null ? 0 : Math.round(dimension.value * 100);
    container.append(
      h('li', { class: 'dimension' }, [
        h('div', { class: 'dimension-head' }, [
          h('span', { text: dimension.label }),
          h('span', { class: 'dimension-value', text: fraction(dimension.num, dimension.den, noun) }),
        ]),
        h('div', { class: 'bar', 'aria-hidden': 'true' }, [h('div', { class: `bar-fill${percent === 100 ? ' is-full' : ''}`, style: `width: ${percent}%` })]),
        h('p', { class: 'dimension-hint', text: dimension.hint }),
      ]),
    );
  }
}

export function renderAttention(container, attention) {
  container.replaceChildren();
  if (!attention.length) {
    container.append(h('li', { class: 'is-good', text: 'Nothing is flagged. Read the evidence pairs anyway, because a score is a signal and not a verdict.' }));
    return;
  }
  for (const item of attention) {
    container.append(
      h('li', { class: item.code === 'harsh' ? 'is-alert' : '' }, [
        item.sentenceNumber ? h('span', { class: 'attention-where', text: `Sentence ${item.sentenceNumber}. ` }) : null,
        item.text,
      ]),
    );
  }
}

// The issue grid. Hidden issues show neither label nor note until the student reveals them.
export function renderIssues(container, coverage, view, handlers) {
  container.replaceChildren();
  container.append(
    h('p', { class: 'field-note', text: 'These issues were written by a teacher figure for this practice artifact. A covered issue names the sentence that covers it. A hidden issue stays hidden until you ask for its question or its expert note.' }),
  );
  const list = h('ol', { class: 'issues' });
  coverage.issues.forEach((issue, i) => {
    const revealed = view.revealed.has(issue.id);
    const asked = view.asked.has(issue.id);
    const parts = [];
    let title = `Issue ${i + 1} of ${coverage.issues.length}`;
    if (issue.status === 'covered' || revealed) title = issue.label;
    parts.push(h('p', { class: 'issue-title', text: title }));
    parts.push(h('p', { class: 'issue-reason', text: issue.reason }));

    if (issue.status === 'covered') {
      parts.push(
        h('p', { class: 'issue-reason', text: `Covered by your sentence ${issue.best.sentenceNumber} (similarity ${issue.best.similarity.toFixed(2)}).` }),
      );
    }
    if (issue.status === 'possible') {
      parts.push(h('p', { class: 'issue-reason', text: `Closest match is your sentence ${issue.best.sentenceNumber} (similarity ${issue.best.similarity.toFixed(2)}). Judge it yourself.` }));
    }
    if (issue.status !== 'covered' && asked) {
      parts.push(h('p', { class: 'question', text: issue.probe ?? 'What would a careful reader notice here?' }));
    }
    if (revealed) {
      parts.push(h('p', { class: 'issue-note', text: issue.note ?? '' }));
      parts.push(
        h(
          'button',
          { type: 'button', class: 'btn btn-quiet btn-small', dataset: { action: 'issue-anchor', issue: issue.id } },
          `Show the ${issue.anchors.length === 1 ? 'sentence' : 'sentences'} it refers to (${issue.anchors.join(', ')})`,
        ),
      );
    }

    const actions = h('div', { class: 'issue-actions' });
    if (issue.status === 'covered') {
      actions.append(h('button', { type: 'button', class: 'btn btn-small', dataset: { action: 'issue-pair', issue: issue.id } }, 'Show the pair'));
    } else {
      if (!asked) actions.append(h('button', { type: 'button', class: 'btn btn-small', dataset: { action: 'issue-question', issue: issue.id } }, 'Show the question'));
      if (!revealed) actions.append(h('button', { type: 'button', class: 'btn btn-small', dataset: { action: 'issue-reveal', issue: issue.id } }, 'Reveal the expert note'));
    }
    parts.push(actions);

    // The card can take focus, so a keyboard user keeps their place after the report is redrawn.
    list.append(h('li', { class: `issue issue-${issue.status}`, dataset: { issue: issue.id }, tabindex: '-1' }, parts));
  });
  container.append(list);
}

export function renderDelta(container, comparison, summary, checkNumber) {
  container.replaceChildren();
  const word = { improved: 'Improved', regressed: 'Regressed', same: 'No change', new: 'First measurement' };
  const rows = comparison.map((row) =>
    h('li', { class: 'delta-row' }, [
      h('div', { class: 'delta-head' }, [
        h('span', { text: row.label }),
        h('span', { class: `delta-direction delta-${row.direction}`, text: word[row.direction] }),
      ]),
      h(
        'div',
        { class: 'delta-values' },
        `${row.before ? fraction(row.before.num, row.before.den, row.key === 'coverage' ? 'issue' : 'sentence') : 'not yet measured'} before, ${fraction(row.after.num, row.after.den, row.key === 'coverage' ? 'issue' : 'sentence')} now`,
      ),
    ]),
  );
  container.append(
    h('p', { class: 'field-note', text: `Check ${checkNumber} compared with check ${checkNumber - 1}. Each dimension moves on its own. There is no overall grade.` }),
    h('ul', { class: 'delta' }, rows),
    h('div', { class: 'delta-summary' }, [
      summary.improved.length ? h('p', { text: `What improved: ${summary.improved.join(', ')}.` }) : null,
      summary.regressed.length ? h('p', { text: `What moved backwards: ${summary.regressed.join(', ')}.` }) : null,
      summary.same.length ? h('p', { text: `Unchanged: ${summary.same.join(', ')}.` }) : null,
      h('p', { class: 'field-note', text: 'Still to work on:' }),
      h('ul', { class: 'reasons' }, summary.stillOpen.map((line) => h('li', { text: line }))),
    ]),
  );
}

export function renderValidation(container, results) {
  container.replaceChildren();
  if (!results) {
    container.append(h('p', { text: 'No validation run has been recorded yet for this build.' }));
    return;
  }
  const rows = Object.entries(results.agreement ?? {}).map(([dimension, value]) =>
    h('tr', {}, [h('td', { text: dimension }), h('td', { text: `${value.agree} of ${value.total}` }), h('td', { text: `${value.disagreements.length} disagreement${value.disagreements.length === 1 ? '' : 's'}` })]),
  );
  container.append(
    h('p', { text: `${results.fixtureCount} fixtures, last run ${results.generatedAt} with ${results.engine}. Agreement between the system and the expected labels:` }),
    h('table', {}, [h('thead', {}, h('tr', {}, [h('th', { scope: 'col', text: 'Signal' }), h('th', { scope: 'col', text: 'Agreement' }), h('th', { scope: 'col', text: 'Disagreements' })])), h('tbody', {}, rows)]),
    h('p', { class: 'field-note', text: 'A disagreement is not hidden. Fixtures where a sentence looks related to the artifact without truly being grounded are expected to disagree, and that is the main known weakness of this method.' }),
  );
}
