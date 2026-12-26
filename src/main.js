// LinkBack application controller.
// Owns the screen state, runs the analysis and draws the report. The student's
// feedback is only ever read, analyzed and shown back. It is never rewritten.

import { runAnalysis, compareReports, improvedAndRemaining } from './coordinate-report.js';
import { createEmbedBridge } from './embed-bridge.js';
import { VALIDATION_FIXTURES, UNCERTAINTY_NOTE, getScenario } from './practice-scenarios.js';
import { downloadName, toMarkdown, toJsonReport } from './report-export.js';
import { LIMITS, countWords, prepareText, readingMinutes } from './text-prepare.js';
import {
  clearHighlights,
  h,
  highlightSentences,
  renderArtifact,
  renderAttention,
  renderChips,
  renderDelta,
  renderDimensions,
  renderIssues,
  renderPair,
  renderValidation,
  selectChip,
} from './workspace.js';

const $ = (selector) => document.querySelector(selector);

const elements = {
  screens: () => [...document.querySelectorAll('[data-screen]')],
  artifactSentences: () => $('#artifact-sentences'),
  readingMeasure: () => $('#reading-measure'),
  artifactPersona: () => $('#artifact-persona'),
  deskTitle: () => $('#desk-title'),
  feedback: () => $('#feedback'),
  wordCount: () => $('#word-count'),
  sampleBanner: () => $('#sample-banner'),
  analyze: () => $('#analyze-button'),
  sample: () => $('#sample-button'),
  modelState: () => $('#model-state'),
  progressRow: () => $('#progress-row'),
  progress: () => $('#model-progress'),
  progressLabel: () => $('#progress-label'),
  feedbackError: () => $('#feedback-error'),
  fallbackRow: () => $('#fallback-row'),
  revisePanel: () => $('#revise-panel'),
  questionCount: () => $('#question-count'),
  questionText: () => $('#question-text'),
  report: () => $('#report'),
  reportBody: () => $('#report-body'),
  uncertainty: () => $('#uncertainty-note'),
  ownForm: () => $('#own-form'),
  ownArtifact: () => $('#own-artifact'),
  ownError: () => $('#own-error'),
  validation: () => $('#validation-summary'),
};

const state = {
  screen: 'start',
  mode: null,
  scenario: null,
  artifact: null,
  sampleLoaded: false,
  history: [],
  revealed: new Set(),
  asked: new Set(),
  questionIndex: 0,
  selectedSentence: null,
  runId: 0,
  busy: false,
  forceRules: false,
  validationLoaded: false,
};

let bridge = null;
const fileProgress = new Map();

function currentBridge() {
  if (!bridge) {
    bridge = createEmbedBridge({
      onProgress: (event) => handleProgress(event),
      onLog: () => setModelState('ready', 'Model ready. Analysis runs in this browser.'),
    });
  }
  return bridge;
}

function setModelState(kind, text) {
  const node = elements.modelState();
  node.classList.toggle('is-error', kind === 'error');
  node.dataset.state = kind;
  node.textContent = text;
  if (kind === 'ready' || kind === 'rules' || kind === 'error') elements.progressRow().hidden = true;
}

function modelLoadErrorMessage(message) {
  const detail = String(message ?? 'unknown error').trim().replace(/[.!?]+$/, '') || 'unknown error';
  return `The model could not load: ${detail}. You can try again, or continue with rule-only analysis, which uses word overlap instead of the model.`;
}

const MODEL_IDLE = 'Model not loaded yet. The first analysis downloads about 50 MB from this site, then your browser caches the files.';

function handleProgress(event) {
  if (!event.file) return;
  const entry = fileProgress.get(event.file) ?? { loaded: 0, total: 0 };
  if (event.stage === 'file-done') {
    entry.done = true;
    if (entry.total) entry.loaded = entry.total;
  } else {
    entry.loaded = Math.max(entry.loaded, event.loaded);
    if (event.total) entry.total = Math.max(entry.total, event.total);
  }
  fileProgress.set(event.file, entry);
  const totals = [...fileProgress.values()];
  const total = totals.reduce((sum, item) => sum + (item.total || 0), 0);
  const loaded = totals.reduce((sum, item) => sum + Math.min(item.loaded, item.total || item.loaded), 0);
  elements.progressRow().hidden = false;
  if (total > 0) {
    const percent = Math.min(100, Math.round((loaded / total) * 100));
    elements.progress().value = percent;
    elements.progressLabel().textContent = `${percent}% (${(loaded / 1048576).toFixed(1)} of ${(total / 1048576).toFixed(1)} MB)`;
    setModelState('loading', percent >= 100 ? 'Files downloaded. Preparing the model and runtime.' : 'Downloading the model and runtime from this site.');
  } else {
    elements.progress().removeAttribute('value');
    elements.progressLabel().textContent = `${(loaded / 1048576).toFixed(1)} MB downloaded`;
    setModelState('loading', 'Downloading the model and runtime from this site.');
  }
}

const MODEL_READY = 'Model ready. Analysis runs in this browser.';

// Shows the model state that matches the bridge when the desk opens or restarts.
function syncModelState() {
  const status = currentBridge().status();
  elements.fallbackRow().hidden = true;
  if (state.forceRules) {
    setModelState('rules', 'Rule-only analysis is on. Labels come from word overlap and are capped at partial. Try the model again whenever you like.');
    elements.fallbackRow().hidden = false;
  } else if (status.ready) {
    setModelState('ready', MODEL_READY);
  } else if (status.loadError) {
    setModelState('error', modelLoadErrorMessage(status.loadError));
    elements.fallbackRow().hidden = false;
  } else if (status.loading) {
    setModelState('loading', 'Downloading the model and runtime from this site.');
  } else {
    setModelState('idle', MODEL_IDLE);
  }
}

function setBusy(busy) {
  state.busy = busy;
  elements.analyze().disabled = busy || elements.feedback().value.trim().length < LIMITS.minFeedbackChars;
  elements.analyze().textContent = busy ? 'Analyzing' : 'Analyze my feedback';
  elements.analyze().setAttribute('aria-busy', busy ? 'true' : 'false');
  elements.sample().disabled = busy || state.mode !== 'guided';
}

function showScreen(name) {
  state.screen = name;
  for (const screen of elements.screens()) screen.hidden = screen.dataset.screen !== name;
  const heading = document.querySelector(`[data-screen="${name}"] h1, [data-screen="${name}"] h2`);
  if (heading) {
    heading.setAttribute('tabindex', '-1');
    heading.focus({ preventScroll: true });
  }
  window.scrollTo({ top: 0, behavior: 'auto' });
}

function updateCount() {
  const value = elements.feedback().value;
  elements.wordCount().textContent = `${countWords(value)} word${countWords(value) === 1 ? '' : 's'}`;
  elements.analyze().disabled = state.busy || value.trim().length < LIMITS.minFeedbackChars;
}

// Clears the desk. An analysis that is still running belongs to the desk being
// cleared, so it is retired here: its result is ignored when it arrives, and it can
// never refill this desk or become the baseline for the next comparison. A retired
// run no longer clears the busy state, so the reset does that itself. Any model
// download it is waiting on is left alone, so a later analysis reuses it.
function resetDesk({ keepArtifact = true } = {}) {
  state.runId += 1;
  state.history = [];
  state.revealed = new Set();
  state.asked = new Set();
  state.questionIndex = 0;
  state.selectedSentence = null;
  state.forceRules = false;
  state.sampleLoaded = false;
  elements.feedback().value = '';
  elements.sampleBanner().hidden = true;
  elements.report().hidden = true;
  elements.revisePanel().hidden = true;
  elements.fallbackRow().hidden = true;
  elements.feedbackError().hidden = true;
  elements.feedbackError().textContent = '';
  if (!keepArtifact) state.artifact = null;
  clearHighlights(elements.artifactSentences());
  setBusy(false);
  updateCount();
}

function openScenario(id) {
  const scenario = getScenario(id);
  if (!scenario) return;
  const artifact = prepareText(scenario.artifact, 'artifact');
  if (!artifact.ok) return;
  state.mode = 'guided';
  state.scenario = scenario;
  state.artifact = artifact;
  elements.deskTitle().textContent = scenario.title;
  elements.readingMeasure().textContent = `${artifact.sentences.length} sentences, ${artifact.wordCount} words, about ${readingMinutes(artifact.wordCount)} minute${readingMinutes(artifact.wordCount) === 1 ? '' : 's'} to read`;
  elements.artifactPersona().textContent = `${scenario.artifactType} by ${scenario.authorName}. ${scenario.authorNote}`;
  elements.sample().hidden = false;
  renderArtifact(elements.artifactSentences(), artifact);
  resetDesk();
  syncModelState();
  showScreen('desk');
  elements.feedback().focus();
}

function openOwn(prepared) {
  state.mode = 'own';
  state.scenario = null;
  state.artifact = prepared;
  elements.deskTitle().textContent = 'Your own artifact';
  elements.readingMeasure().textContent = `${prepared.sentences.length} sentences, ${prepared.wordCount} words, about ${readingMinutes(prepared.wordCount)} minute${readingMinutes(prepared.wordCount) === 1 ? '' : 's'} to read`;
  elements.artifactPersona().textContent = 'This is the text you pasted. There is no hidden issue bank for it.';
  elements.sample().hidden = true;
  renderArtifact(elements.artifactSentences(), prepared);
  resetDesk();
  syncModelState();
  showScreen('desk');
  elements.feedback().focus();
}

function showFeedbackError(message) {
  elements.feedbackError().textContent = message;
  elements.feedbackError().hidden = false;
}

async function analyze() {
  if (state.busy || !state.artifact) return;
  elements.feedbackError().hidden = true;
  const feedback = prepareText(elements.feedback().value, 'feedback');
  if (!feedback.ok) {
    showFeedbackError(feedback.message);
    return;
  }
  const runId = state.runId + 1;
  state.runId = runId;
  setBusy(true);
  setModelState('analyzing', `Analyzing ${feedback.sentences.length} feedback sentence${feedback.sentences.length === 1 ? '' : 's'}.`);
  try {
    const embed = state.forceRules ? null : (texts) => currentBridge().embed(texts);
    const report = await runAnalysis({ artifact: state.artifact, feedback, scenario: state.mode === 'guided' ? state.scenario : null, embed });
    if (runId !== state.runId) {
      if (!state.busy) syncModelState();
      return;
    }
    state.history.push({ report, feedbackText: feedback.text });
    state.questionIndex = 0;
    state.selectedSentence = null;
    renderReport();
    setModelState(report.engine.id === 'rules-only' ? 'rules' : 'ready', report.engine.id === 'rules-only' ? 'Rule-only analysis is on. Labels come from word overlap and are capped at partial. Try the model again whenever you like.' : 'Model ready. Analysis ran in this browser.');
    elements.fallbackRow().hidden = report.engine.id !== 'rules-only';
  } catch (error) {
    if (runId !== state.runId || error?.code === 'cancelled') {
      if (runId !== state.runId && !state.busy) syncModelState();
      return;
    }
    if (!state.forceRules) {
      setModelState('error', modelLoadErrorMessage(error.message));
      elements.fallbackRow().hidden = false;
    } else {
      setModelState('error', `The analysis failed: ${error.message}`);
      elements.fallbackRow().hidden = true;
    }
  } finally {
    if (runId === state.runId) setBusy(false);
  }
}

function latest() {
  return state.history[state.history.length - 1] ?? null;
}

function buildExport(kind) {
  const last = latest();
  if (!last) return null;
  const previous = state.history[state.history.length - 2] ?? null;
  const context = {
    scenario: state.mode === 'guided' ? state.scenario : null,
    artifact: state.artifact,
    feedbackText: last.feedbackText,
    generatedAt: new Date().toISOString(),
    comparison: previous ? compareReports(previous.report, last.report) : null,
    historyLength: state.history.length,
    revealed: [...state.revealed],
  };
  if (kind === 'markdown') return { name: downloadName('md', context.scenario), text: toMarkdown(last.report, context), type: 'text/markdown;charset=utf-8' };
  return { name: downloadName('json', context.scenario), text: `${JSON.stringify(toJsonReport(last.report, context), null, 2)}\n`, type: 'application/json;charset=utf-8' };
}

function download(kind) {
  const file = buildExport(kind);
  if (!file) return;
  const url = URL.createObjectURL(new Blob([file.text], { type: file.type }));
  const anchor = h('a', { href: url, download: file.name });
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function selectSentence(number) {
  const last = latest();
  if (!last) return;
  const sentence = last.report.sentences.find((item) => item.number === number);
  if (!sentence) return;
  state.selectedSentence = number;
  selectChip($('#chips'), number);
  renderPair($('#pair-body'), sentence);
  $('#pair').hidden = false;
  highlightSentences(elements.artifactSentences(), { anchored: sentence.anchor.index });
}

function renderReport() {
  const last = latest();
  if (!last) return;
  const report = last.report;
  const body = elements.reportBody();
  body.replaceChildren();
  elements.uncertainty().textContent = UNCERTAINTY_NOTE;

  const chipsBlock = h('section', { class: 'report-block', 'aria-labelledby': 'chips-title' }, [
    h('h4', { id: 'chips-title', text: 'Your feedback, sentence by sentence' }),
    h('ol', { id: 'chips', class: 'chips' }),
  ]);
  const pairBlock = h('section', { class: 'report-block pair', id: 'pair', 'aria-labelledby': 'pair-title', hidden: '' }, [
    h('h4', { id: 'pair-title', text: 'Selected pair' }),
    h('div', { id: 'pair-body', class: 'pair-row' }),
  ]);
  const dimensionsBlock = h('section', { class: 'report-block', 'aria-labelledby': 'dimensions-title' }, [
    h('h4', { id: 'dimensions-title', text: 'Where this feedback stands' }),
    h('ul', { id: 'dimensions', class: 'dimensions' }),
  ]);
  const issuesBlock = h('section', { class: 'report-block', 'aria-labelledby': 'issues-title' }, [
    h('h4', { id: 'issues-title', text: report.coverage ? 'Hidden expert issues' : 'Issue coverage' }),
    h('div', { id: 'issues', class: 'issues-block' }),
  ]);
  const attentionBlock = h('section', { class: 'report-block', 'aria-labelledby': 'attention-title' }, [
    h('h4', { id: 'attention-title', text: 'What to look at' }),
    h('ul', { id: 'attention', class: 'attention' }),
  ]);
  const deltaBlock = h('section', { class: 'report-block', id: 'delta', 'aria-labelledby': 'delta-title', hidden: '' }, [
    h('h4', { id: 'delta-title', text: 'Revision comparison' }),
    h('div', { id: 'delta-body' }),
  ]);
  body.append(chipsBlock, pairBlock, dimensionsBlock, issuesBlock, attentionBlock, deltaBlock);

  renderChips($('#chips'), report, selectSentence);
  renderDimensions($('#dimensions'), report.dimensions);
  if (report.coverage) {
    renderIssues($('#issues'), report.coverage, { revealed: state.revealed, asked: state.asked }, {});
  } else {
    $('#issues').append(
      h('p', { class: 'field-note', text: 'There is no hidden issue bank for your own artifact, so coverage is not reported. LinkBack never invents one.' }),
    );
  }
  renderAttention($('#attention'), report.attention);

  const previous = state.history[state.history.length - 2];
  if (previous) {
    const comparison = compareReports(previous.report, report);
    renderDelta($('#delta-body'), comparison, improvedAndRemaining(comparison, report), state.history.length);
    deltaBlock.hidden = false;
  }

  elements.report().hidden = false;
  const firstNumber = state.selectedSentence && report.sentences.some((item) => item.number === state.selectedSentence) ? state.selectedSentence : report.sentences[0].number;
  selectSentence(firstNumber);
}

// Redrawing the report replaces the button that was pressed, so focus is moved to
// the card it belonged to instead of falling back to the top of the page.
function focusIssue(issueId) {
  const card = document.querySelector(`#issues .issue[data-issue="${issueId}"]`);
  if (card) card.focus();
}

function renderQuestion() {
  const last = latest();
  if (!last || !last.report.questions.length) {
    elements.revisePanel().hidden = true;
    return;
  }
  const questions = last.report.questions;
  state.questionIndex = ((state.questionIndex % questions.length) + questions.length) % questions.length;
  const question = questions[state.questionIndex];
  elements.questionCount().textContent = `Question ${state.questionIndex + 1} of ${questions.length}`;
  elements.questionText().textContent = question.text;
  if (question.source === 'issue') state.asked.add(question.issueId);
  elements.revisePanel().hidden = false;
}

function startRevision() {
  if (!latest()) return;
  state.questionIndex = 0;
  renderQuestion();
  if (latest().report.questions.length) {
    const issueQuestion = latest().report.questions[0];
    if (issueQuestion.source === 'issue') renderReport();
  }
  elements.feedback().focus();
  elements.feedback().scrollIntoView({ block: 'center', behavior: 'auto' });
}

async function loadValidation() {
  if (state.validationLoaded) return;
  state.validationLoaded = true;
  try {
    const response = await fetch(new URL('./validation/fixture-results.json', document.baseURI));
    if (!response.ok) throw new Error('not recorded');
    renderValidation(elements.validation(), await response.json());
  } catch {
    renderValidation(elements.validation(), null);
  }
}

// Automation hook, used by the local verification script and by nobody else.
async function runFixtures() {
  const scenario = getScenario('bean-growth');
  const artifact = prepareText(scenario.artifact, 'artifact');
  const rows = [];
  for (const fixture of VALIDATION_FIXTURES) {
    const feedback = prepareText(fixture.text, 'feedback');
    const report = await runAnalysis({ artifact, feedback, scenario, embed: (texts) => currentBridge().embed(texts) });
    const sentence = report.sentences[0];
    rows.push({
      id: fixture.id,
      category: fixture.category,
      text: fixture.text,
      expected: fixture.expected,
      actual: { label: sentence.label, specificity: sentence.specificity.level, nextStep: sentence.nextStep.state, tone: sentence.tone.level },
      similarity: Number(sentence.similarity.toFixed(4)),
      scoreWithBoost: Number(sentence.score.toFixed(4)),
      anchor: sentence.anchor.number,
      issues: report.coverage.issues.filter((issue) => issue.status !== 'missed').map((issue) => ({ id: issue.id, status: issue.status, similarity: Number(issue.best.similarity.toFixed(4)) })),
    });
  }
  return rows;
}

window.LinkBack = Object.freeze({
  version: '1.0.0',
  getState: () => ({
    screen: state.screen,
    mode: state.mode,
    scenarioId: state.scenario?.id ?? null,
    historyLength: state.history.length,
    engine: latest()?.report.engine.id ?? null,
    model: currentBridge().status(),
    revealed: [...state.revealed],
    report: latest()?.report ?? null,
    busy: state.busy,
  }),
  analyze: () => analyze(),
  exportText: (kind) => buildExport(kind),
  runFixtures: () => runFixtures(),
});

document.addEventListener('click', (event) => {
  const scenarioButton = event.target.closest?.('[data-scenario]');
  if (scenarioButton) {
    openScenario(scenarioButton.dataset.scenario);
    return;
  }
  const button = event.target.closest?.('[data-action]');
  if (!button) return;
  const action = button.dataset.action;
  const issueId = button.dataset.issue;
  switch (action) {
    case 'home':
      resetDesk({ keepArtifact: false });
      state.mode = null;
      showScreen('start');
      break;
    case 'methods':
      showScreen('methods');
      loadValidation();
      break;
    case 'start-guided':
      openScenario('bean-growth');
      break;
    case 'start-own':
      showScreen('own');
      elements.ownArtifact().focus();
      break;
    case 'load-sample':
      if (state.mode !== 'guided') break;
      elements.feedback().value = state.scenario.sampleFeedback;
      state.sampleLoaded = true;
      elements.sampleBanner().hidden = false;
      elements.feedbackError().hidden = true;
      updateCount();
      elements.feedback().focus();
      break;
    case 'clear-sample':
      elements.feedback().value = '';
      state.sampleLoaded = false;
      elements.sampleBanner().hidden = true;
      updateCount();
      elements.feedback().focus();
      break;
    case 'analyze':
      analyze();
      break;
    case 'retry-model':
      state.forceRules = false;
      if (bridge) {
        bridge.terminate();
        bridge = null;
      }
      fileProgress.clear();
      elements.fallbackRow().hidden = true;
      setModelState('idle', MODEL_IDLE);
      analyze();
      break;
    case 'use-rules':
      state.forceRules = true;
      elements.fallbackRow().hidden = true;
      analyze();
      break;
    case 'revise':
      startRevision();
      break;
    case 'edit-feedback':
      elements.feedback().focus();
      break;
    case 'next-question':
      state.questionIndex += 1;
      renderQuestion();
      renderReport();
      elements.questionText().focus?.();
      break;
    case 'issue-question':
      state.asked.add(issueId);
      renderReport();
      focusIssue(issueId);
      break;
    case 'issue-reveal':
      state.revealed.add(issueId);
      state.asked.add(issueId);
      renderReport();
      focusIssue(issueId);
      break;
    case 'issue-pair': {
      const issue = latest()?.report.coverage?.issues.find((item) => item.id === issueId);
      if (issue && issue.best.sentenceNumber) selectSentence(issue.best.sentenceNumber);
      break;
    }
    case 'issue-anchor': {
      const issue = latest()?.report.coverage?.issues.find((item) => item.id === issueId);
      if (issue) highlightSentences(elements.artifactSentences(), { extra: issue.anchors.map((n) => n - 1) });
      break;
    }
    case 'export-markdown':
      download('markdown');
      break;
    case 'export-json':
      download('json');
      break;
    case 'restart':
      resetDesk();
      syncModelState();
      elements.feedback().focus();
      break;
    default:
      break;
  }
});

function syncSampleBanner() {
  if (state.sampleLoaded && elements.feedback().value !== state.scenario?.sampleFeedback) {
    state.sampleLoaded = false;
    elements.sampleBanner().hidden = true;
  }
}

elements.feedback().addEventListener('input', () => {
  elements.feedbackError().hidden = true;
  syncSampleBanner();
  updateCount();
});

elements.ownForm().addEventListener('submit', (event) => {
  event.preventDefault();
  const prepared = prepareText(elements.ownArtifact().value, 'artifact');
  if (!prepared.ok) {
    elements.ownError().textContent = prepared.message;
    elements.ownError().hidden = false;
    elements.ownArtifact().setAttribute('aria-invalid', 'true');
    return;
  }
  elements.ownError().hidden = true;
  elements.ownArtifact().removeAttribute('aria-invalid');
  openOwn(prepared);
});

elements.feedback().addEventListener('change', syncSampleBanner);

updateCount();
setModelState('idle', MODEL_IDLE);
