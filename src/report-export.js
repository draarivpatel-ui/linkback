// Report export for LinkBack.
// Turns a coordinated report into Markdown or JSON that can be saved locally.
// Feedback text is user-authored, so it is fenced or escaped rather than pasted raw.

const ESCAPES = {
  '|': '\\|',
  '\n': ' ',
  '\r': '',
};

export function tableCell(value) {
  return String(value ?? '').replace(/[|\n\r]/g, (char) => ESCAPES[char]).trim();
}

// A fence is always longer than any run of backticks inside the text.
export function fenceFor(text) {
  const runs = String(text ?? '').match(/`+/g) || [];
  const longest = runs.reduce((max, run) => Math.max(max, run.length), 0);
  return '`'.repeat(Math.max(3, longest + 1));
}

export function fencedBlock(text) {
  const fence = fenceFor(text);
  return `${fence}\n${String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n+$/, '')}\n${fence}`;
}

export function headingNumber(index) {
  return index + 1;
}

const TONE_WORD = { strong: 'Strong', partial: 'Partial', weak: 'Weak' };

function percent(value) {
  return value === null || value === undefined ? 'not applicable' : `${Math.round(value * 100)}%`;
}

function formatWhen(iso) {
  return iso.replace('.000Z', 'Z').replace('T', ' ');
}

export function toMarkdown(report, context) {
  const lines = [];
  const { scenario, artifact, feedbackText, generatedAt, comparison, revealed = [], historyLength = 0 } = context;
  lines.push('# LinkBack evidence report', '');
  lines.push(scenario ? `Practice artifact: ${tableCell(scenario.title)} (${tableCell(scenario.artifactType)}, fictional)` : 'Artifact: your own text');
  lines.push(`Engine: ${tableCell(report.engine.name)}`);
  lines.push(`Generated: ${tableCell(formatWhen(generatedAt))}`);
  lines.push('');

  lines.push('## Artifact sentences', '');
  artifact.sentences.forEach((sentence) => lines.push(`${headingNumber(sentence.index)}. ${tableCell(sentence.raw ?? sentence.text)}`));
  lines.push('');

  lines.push('## Your feedback', '');
  lines.push(fencedBlock(feedbackText), '');

  lines.push('## Sentence by sentence', '');
  lines.push('| # | Your sentence | Evidence anchor | Similarity | Concrete detail | Next step | Tone |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- |');
  for (const sentence of report.sentences) {
    lines.push(
      `| ${sentence.number} | ${tableCell(sentence.text)} | Sentence ${sentence.anchor.number} (${TONE_WORD[sentence.label]}) | ${sentence.similarity.toFixed(2)} | ${sentence.specificity.level} | ${sentence.nextStep.state} | ${sentence.tone.level} |`,
    );
  }
  lines.push('');

  if (report.coverage) {
    lines.push('## Expert issues', '');
    lines.push('| Issue | Status | Covered by |');
    lines.push('| --- | --- | --- |');
    for (const issue of report.coverage.issues) {
      const revealedNow = revealed.includes(issue.id) || issue.status === 'covered';
      const label = revealedNow ? issue.label : 'Hidden until revealed';
      const by = issue.status === 'covered' ? `Sentence ${issue.best.sentenceNumber} (similarity ${issue.best.similarity.toFixed(2)})` : issue.status === 'possible' ? `Possibly sentence ${issue.best.sentenceNumber}` : 'Not noticed';
      lines.push(`| ${tableCell(label)} | ${issue.status} | ${by} |`);
    }
    lines.push('');
  }

  lines.push('## What to look at', '');
  if (!report.attention.length) {
    lines.push('Nothing is flagged. Read the evidence pairs anyway, because a score is a signal and not a verdict.');
  }
  for (const item of report.attention) {
    lines.push(`- ${item.sentenceNumber ? `Sentence ${item.sentenceNumber}. ` : ''}${tableCell(item.text)}`);
  }
  lines.push('');

  if (comparison) {
    lines.push(`## Revision comparison (check ${historyLength})`, '');
    lines.push('| Dimension | Before | After | Change |');
    lines.push('| --- | --- | --- | --- |');
    for (const row of comparison) {
      lines.push(`| ${tableCell(row.label)} | ${row.before ? percent(row.before.value) : 'not applicable'} | ${percent(row.after.value)} | ${row.direction} |`);
    }
    lines.push('');
  }

  lines.push('## Method and limits', '');
  lines.push('The similarity value is the cosine similarity between a sentence-vector from all-MiniLM-L6-v2 and the artifact sentence-vector, plus a bounded boost of at most 0.08 for exact quotes, shared numbers and word overlap. When feedback names exactly one sentence, that sentence is the anchor. When the closest sentence by meaning differs, it is shown beside it.' + (report.engine.id === 'rules-only' ? ' This report used word overlap only, because the model did not load.' : ''), '');
  lines.push(tableCell(report.engine.detail), '');
  lines.push('Similarity measures how related two sentences are. It does not prove that a comment is true, fair or complete. The labels are coaching signals, not grades.', '');
  return `${lines.join('\n')}\n`;
}

export function toJsonReport(report, context) {
  const { scenario, artifact, feedbackText, generatedAt, comparison, revealed = [], historyLength = 0 } = context;
  const compactSentence = (sentence) => ({
    number: sentence.number,
    text: sentence.text,
    kind: sentence.kind,
    evidenceAnchor: {
      sentenceNumber: sentence.anchor.number,
      sentenceText: sentence.anchor.text,
      similarity: Number(sentence.similarity.toFixed(4)),
      scoreWithBoost: Number(sentence.score.toFixed(4)),
      boost: sentence.boost.parts.map((part) => ({ kind: part.kind, amount: part.amount, detail: part.detail })),
      alternative: sentence.alternative ? { sentenceNumber: sentence.alternative.number, scoreWithBoost: Number(sentence.alternative.score.toFixed(4)), moreSimilarByMeaning: Boolean(sentence.alternative.moreSimilarByMeaning) } : null,
    },
    label: sentence.label,
    concreteDetail: { level: sentence.specificity.level, score: sentence.specificity.score, reasons: sentence.specificity.reasons.map((r) => r.text) },
    nextStep: { state: sentence.nextStep.state, reasons: sentence.nextStep.reasons.map((r) => r.text) },
    tone: { level: sentence.tone.level, reasons: sentence.tone.reasons.map((r) => r.text) },
    notes: sentence.notes.map((note) => note.text),
  });

  return {
    schema: report.schema,
    generatedAt,
    product: 'LinkBack',
    engine: { id: report.engine.id, name: report.engine.name, detail: report.engine.detail },
    thresholds: report.thresholds,
    scenario: scenario ? { id: scenario.id, title: scenario.title, artifactType: scenario.artifactType, fictional: true } : null,
    artifact: {
      sentenceCount: artifact.sentences.length,
      wordCount: artifact.wordCount,
      sentences: artifact.sentences.map((sentence, index) => ({ number: index + 1, text: sentence.raw ?? sentence.text })),
    },
    feedback: { text: feedbackText, sentenceCount: report.sentences.length },
    sentences: report.sentences.map(compactSentence),
    dimensions: report.dimensions.map((d) => ({ key: d.key, label: d.label, numerator: d.num, denominator: d.den, value: d.value === null ? null : Number(d.value.toFixed(4)) })),
    attention: report.attention.map((item) => ({ code: item.code, sentenceNumber: item.sentenceNumber, text: item.text })),
    coverage: report.coverage
      ? {
          mode: report.coverage.mode,
          counts: report.coverage.counts,
          note: 'An issue that is neither covered nor revealed is exported by its position, status and reason only. Its label, closest feedback sentence and matched key terms are included once it is covered or revealed.',
          issues: report.coverage.issues.map((issue, index) => {
            const revealedNow = revealed.includes(issue.id) || issue.status === 'covered';
            return {
              // The position on screen ("Issue 3 of 5"), never the descriptive id, which would name a hidden issue.
              id: `issue-${index + 1}`,
              status: issue.status,
              label: revealedNow ? issue.label : null,
              reason: issue.reason,
              bestMatch: revealedNow
                ? { sentenceNumber: issue.best.sentenceNumber || null, similarity: Number(issue.best.similarity.toFixed(4)), keyTerms: issue.best.hits }
                : null,
            };
          }),
        }
      : null,
    revision: comparison
      ? {
          checkNumber: historyLength,
          rows: comparison.map((row) => ({
            key: row.key,
            label: row.label,
            before: row.before ? { numerator: row.before.num, denominator: row.before.den, value: row.before.value === null ? null : Number(row.before.value.toFixed(4)) } : null,
            after: { numerator: row.after.num, denominator: row.after.den, value: row.after.value === null ? null : Number(row.after.value.toFixed(4)) },
            direction: row.direction,
          })),
        }
      : null,
    disclaimer: 'Similarity measures how related two sentences are. It does not prove that a comment is true, fair or complete. Labels are coaching signals, not grades.',
  };
}

export function downloadName(kind, scenario, when = new Date()) {
  const stem = scenario ? `linkback-report-${scenario.id}` : 'linkback-report';
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${when.getUTCFullYear()}${pad(when.getUTCMonth() + 1)}${pad(when.getUTCDate())}-${pad(when.getUTCHours())}${pad(when.getUTCMinutes())}`;
  return `${stem}-${stamp}.${kind}`;
}
