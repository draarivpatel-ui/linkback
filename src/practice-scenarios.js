// Practice content for LinkBack.
// Every artifact, persona and issue bank here is fiction written for this project.
// No real student, school or piece of work is described.

export const SCENARIOS = Object.freeze([
  {
    id: 'bean-growth',
    title: 'Fertilizer and Bean Growth',
    artifactType: 'Science project abstract',
    authorName: 'Priya',
    authorNote: 'Priya is a fictional ninth-grade student. This abstract was written as practice material.',
    artifact: [
      'This project asked whether liquid fertilizer helps bean plants grow taller.',
      'I planted twelve bean seeds in three trays and mixed liquid fertilizer into the soil in every tray.',
      'All three trays sat on the same windowsill and were watered once a day.',
      'The plants grew faster than I expected, which proves that the fertilizer causes taller plants.',
      'After four weeks the tallest plant measured 31 cm, and most of the others were somewhere between 20 and 30 cm.',
      'A plant with fertilizer grows about twice as fast as a plant without it.',
      'Liquid fertilizer should be used in every school and home garden because it always gives the best results.',
      'Next year I would like to test other kinds of plants.',
    ].join('\n'),
    sampleFeedback:
      'Good job Priya! This is a really cool project. Some parts are confusing. It needs more detail. ' +
      'You should say more about what you did. The conclusion is wrong.',
    sampleNote: 'This draft is a typed sample of the kind of comment classmates often write. It is not your writing.',
    issues: [
      {
        id: 'no-control',
        label: 'No control group',
        dimension: 'Experimental design',
        severity: 'major',
        description:
          'Every tray received fertilizer, so there is no unfertilized control group to compare against, and the growth cannot be credited to the fertilizer.',
        anchors: [2, 6],
        terms: ['control', 'comparison', 'compare', 'unfertilized', 'without fertilizer', 'baseline', 'control group', 'no fertilizer'],
        probe: 'Was any tray grown without fertilizer? If not, what can this design actually show?',
        note:
          'Sentences 2 and 6 describe twelve fertilized plants and no unfertilized ones. Without a control group, the faster growth could come from the windowsill, the watering, or the seeds themselves.',
      },
      {
        id: 'causal-claim',
        label: 'Causal claim from an observation',
        dimension: 'Reasoning from evidence',
        severity: 'major',
        description:
          'Sentence 4 says the result proves that the fertilizer causes taller plants. An uncontrolled observation can only suggest a link, not prove a cause.',
        anchors: [4],
        terms: ['proves', 'prove', 'causes', 'cause', 'causal', 'suggests', 'suggest', 'overstate', 'too strong', 'correlation', 'linked to'],
        probe: 'Which single word in sentence 4 claims more than this experiment can support?',
        note:
          'The words "proves" and "causes" claim more than a four-week observation without a control can show. A careful writer says the fertilizer was linked to, or may have contributed to, faster growth.',
      },
      {
        id: 'unclear-measurement',
        label: 'Unclear measurement',
        dimension: 'Reporting results',
        severity: 'minor',
        description:
          'The results give only the tallest plant and a vague range, with no average height, no starting height, and no count of how many plants were measured.',
        anchors: [5],
        terms: ['average', 'mean', 'tallest', 'range', 'starting height', 'measured', 'measurement', 'precise', 'exact', 'median', 'how many', 'somewhere between'],
        probe: 'Which single number would a reader need in order to judge the growth claim, and where is it missing?',
        note:
          'Sentence 5 reports one tallest plant and a range of "somewhere between 20 and 30". An average for each tray, the starting height, and the number of plants that survived would let a reader judge the claim.',
      },
      {
        id: 'overbroad-conclusion',
        label: 'Overbroad conclusion',
        dimension: 'Drawing conclusions',
        severity: 'major',
        description:
          'The conclusion says fertilizer should be used in every garden because it always gives the best results, which stretches one small experiment far beyond what it tested.',
        anchors: [7],
        terms: ['every garden', 'all gardens', 'always', 'generalize', 'generalizes', 'overbroad', 'too broad', 'sweeping', 'best results', 'narrow', 'overgeneralizes'],
        probe: 'Which words in sentence 7 stretch the result far beyond one windowsill experiment?',
        note:
          'The words "every", "always" and "the best" turn a small bean experiment into advice for all gardens. A sound conclusion stays inside what was actually tested.',
      },
      {
        id: 'no-limitation',
        label: 'No limitation stated',
        dimension: 'Reflecting on the work',
        severity: 'minor',
        description:
          'The abstract never names a limitation such as the twelve seeds, the four-week duration, or uncontrolled variables like light, water and temperature.',
        anchors: [2, 3, 5],
        terms: ['limitation', 'limitations', 'small sample', 'sample size', 'twelve', 'four weeks', 'uncontrolled', 'variables', 'weakness', 'could not control', 'limits'],
        probe: 'What is one thing this experiment could not control, and is it mentioned anywhere?',
        note:
          'Twelve seeds, four weeks and one shared windowsill all limit the result, and the abstract mentions none of them. Naming a limitation is a strength of a scientific write-up, not a weakness.',
      },
    ],
  },
]);

export function getScenario(id) {
  return SCENARIOS.find((scenario) => scenario.id === id) ?? null;
}

// Feedback examples written for this project. Each one has an expected label, fixed
// in advance from the category it was written to represent.
// The validation run compares the system's output with these labels and reports
// every agreement and disagreement. This is a small smoke check of the thresholds,
// not a measure of real-world accuracy.
export const FIXTURE_CATEGORIES = Object.freeze({
  praise: 'Vague praise',
  unanchored: 'Unanchored criticism',
  strong: 'Evidence-linked and actionable',
  harsh: 'Harsh or disrespectful',
  nonactionable: 'Specific but not actionable',
  borderline: 'Borderline semantic similarity',
});

export const VALIDATION_FIXTURES = Object.freeze([
  { id: 'praise-1', category: 'praise', text: 'Good job!', expected: { label: 'weak', specificity: 'low', nextStep: 'not-applicable', tone: 'respectful' } },
  { id: 'praise-2', category: 'praise', text: 'This is a really cool project.', expected: { label: 'weak', specificity: 'low', nextStep: 'not-applicable', tone: 'respectful' } },
  { id: 'praise-3', category: 'praise', text: 'Nice work, I love it.', expected: { label: 'weak', specificity: 'low', nextStep: 'not-applicable', tone: 'respectful' } },
  { id: 'praise-4', category: 'praise', text: 'Great job, everything looks awesome.', expected: { label: 'weak', specificity: 'low', nextStep: 'not-applicable', tone: 'respectful' } },

  { id: 'unanchored-1', category: 'unanchored', text: 'This needs work.', expected: { label: 'weak', specificity: 'low', nextStep: 'missing', tone: 'respectful' } },
  { id: 'unanchored-2', category: 'unanchored', text: 'It is confusing.', expected: { label: 'weak', specificity: 'low', nextStep: 'missing', tone: 'respectful' } },
  { id: 'unanchored-3', category: 'unanchored', text: 'Make it better.', expected: { label: 'weak', specificity: 'low', nextStep: 'missing', tone: 'respectful' } },
  { id: 'unanchored-4', category: 'unanchored', text: 'Some parts are boring.', expected: { label: 'weak', specificity: 'low', nextStep: 'missing', tone: 'respectful' } },

  { id: 'strong-1', category: 'strong', text: 'Sentence 2 says fertilizer was added to every tray, so add one tray without it to use as a control group.', expected: { label: 'strong', specificity: 'high', nextStep: 'present', tone: 'respectful' } },
  { id: 'strong-2', category: 'strong', text: 'Sentence 4 says the results "proves that the fertilizer causes taller plants", but that is too strong; change it to say the fertilizer was linked to faster growth.', expected: { label: 'strong', specificity: 'high', nextStep: 'present', tone: 'respectful' } },
  { id: 'strong-3', category: 'strong', text: 'The tallest plant at 31 cm is not enough evidence in sentence 5, so report the average height for each tray.', expected: { label: 'strong', specificity: 'high', nextStep: 'present', tone: 'respectful' } },
  { id: 'strong-4', category: 'strong', text: 'Sentence 7 claims fertilizer "always gives the best results"; narrow this to bean plants in your three trays.', expected: { label: 'strong', specificity: 'high', nextStep: 'present', tone: 'respectful' } },
  { id: 'strong-5', category: 'strong', text: 'You could mention that twelve seeds and four weeks are a small sample, which limits the result.', expected: { label: 'partial', specificity: 'medium', nextStep: 'present', tone: 'respectful' } },
  { id: 'strong-6', category: 'strong', text: 'Adding a tray with no fertilizer would show whether the fertilizer matters, because right now every tray has it.', expected: { label: 'partial', specificity: 'medium', nextStep: 'present', tone: 'respectful' } },

  { id: 'harsh-1', category: 'harsh', text: 'This project is garbage and makes no sense at all.', expected: { label: 'weak', specificity: 'low', nextStep: 'missing', tone: 'harsh' } },
  { id: 'harsh-2', category: 'harsh', text: 'You were lazy with the experiment and the writing is terrible.', expected: { label: 'weak', specificity: 'low', nextStep: 'missing', tone: 'harsh' } },

  { id: 'nonactionable-1', category: 'nonactionable', text: 'Sentence 4 claims the fertilizer "causes taller plants" even though no tray was grown without fertilizer.', expected: { label: 'strong', specificity: 'high', nextStep: 'missing', tone: 'respectful' } },
  { id: 'nonactionable-2', category: 'nonactionable', text: 'The 31 cm tallest plant in sentence 5 leaves out the average height of each tray.', expected: { label: 'strong', specificity: 'high', nextStep: 'missing', tone: 'respectful' } },

  { id: 'borderline-1', category: 'borderline', text: 'The plants on the windowsill probably grew because of the sunlight.', expected: { label: 'weak', specificity: 'medium', nextStep: 'missing', tone: 'respectful' } },
  { id: 'borderline-2', category: 'borderline', text: 'The experiment would be better with more trays of plants.', expected: { label: 'partial', specificity: 'medium', nextStep: 'missing', tone: 'respectful' } },
]);

export const UNCERTAINTY_NOTE =
  'A high similarity score means two sentences are about related things. It does not prove that a comment is true, fair or complete. ' +
  'Treat every score as a signal to look at the paired sentences yourself.';

export const PRIVACY_NOTE =
  'Analysis runs in your browser. Your artifact and feedback are never sent to an inference server, stored in an account, or saved on disk by this app.';
