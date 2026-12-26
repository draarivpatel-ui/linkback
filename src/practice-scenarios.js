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
          'Sentence 6 claims a fertilized plant grows "twice as fast" as one without it, but every tray received fertilizer, so no baseline measurement exists to support that comparison. The "twice as fast" figure is unsupported: without an unfertilized control group, there is no data showing how fast a plant without fertilizer actually grows.',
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
  {
    id: 'civics-essay',
    title: 'The New Library Ordinance',
    artifactType: 'History and Civics argument essay',
    authorName: 'Marcus',
    authorNote: 'Marcus is a fictional tenth-grade student. This essay was written as practice material.',
    artifact: [
      'Last spring our town council passed an ordinance that funded a new public library on Main Street.',
      'The council announced the decision at a meeting on March 12 and the library opened in November.',
      'After the library opened, many residents said they supported the council because the library proves that local government works.',
      'This shows that voting in local elections always leads to better public services.',
      'The old library on Oak Avenue was closed in 2019 because the building had structural damage.',
      'Some residents had asked for the old building to be repaired instead of replaced.',
      'Therefore the new library was clearly the only reasonable option the council could have chosen.',
      'In conclusion, every town should follow our example and build a new library.',
    ].join('\n'),
    sampleFeedback:
      'Good essay Marcus! I agree with everything you said. The conclusion is really strong. ' +
      'You should add more detail. Some parts need work.',
    sampleNote: 'This draft is a typed sample of the kind of comment classmates often write. It is not your writing.',
    issues: [
      {
        id: 'unsourced-causation',
        label: 'Unsourced causal claim',
        dimension: 'Reasoning from evidence',
        severity: 'major',
        description:
          'Sentence 3 says the library proves that local government works, but resident opinions after the fact do not establish what caused the council decision or whether government worked.',
        anchors: [3],
        terms: ['proves', 'prove', 'caused', 'cause', 'causation', 'unsupported', 'leads to', 'resulted', 'due to', 'evidence', 'source', 'data', 'survey'],
        probe: 'What evidence in the essay connects resident opinions to the claim that local government works?',
        note:
          'Sentence 3 treats post-opening resident satisfaction as proof that local government works. But the essay gives no survey data, no comparison to other towns, and no evidence about what the council actually did well. Satisfaction with one library does not prove a general claim about government.',
      },
      {
        id: 'overgeneralization',
        label: 'Overgeneralization from one case',
        dimension: 'Drawing conclusions',
        severity: 'major',
        description:
          'Sentences 4 and 8 stretch one town library decision into a universal claim about all local elections and all towns.',
        anchors: [4, 8],
        terms: ['always', 'every', 'all towns', 'every town', 'generalize', 'overgeneralize', 'too broad', 'sweeping', 'universal', 'all cases'],
        probe: 'Which words in sentences 4 and 8 claim more than one town\'s experience can support?',
        note:
          'The words "always" in sentence 4 and "every town" in sentence 8 turn one library decision into advice for all towns. A single case, without comparison to other towns or consideration of different circumstances, cannot support a universal recommendation.',
      },
      {
        id: 'false-dilemma',
        label: 'False dilemma',
        dimension: 'Reasoning from evidence',
        severity: 'major',
        description:
          'Sentence 7 claims the new library was the only reasonable option, ignoring the repair alternative mentioned in sentence 6 and other possibilities like renovation or a different site.',
        anchors: [6, 7],
        terms: ['only option', 'only reasonable', 'no alternative', 'false dilemma', 'either or', 'other options', 'alternatives', 'repair', 'renovate', 'instead'],
        probe: 'What alternatives to a new building does the essay mention, and does sentence 7 address them?',
        note:
          'Sentence 6 mentions that some residents asked for repairs instead. Sentence 7 then claims the new library was "the only reasonable option" without addressing the repair alternative or comparing costs. Presenting two options as the only possibilities when others exist is a false dilemma.',
      },
      {
        id: 'missing-source',
        label: 'Missing source for facts',
        dimension: 'Using evidence',
        severity: 'minor',
        description:
          'Dates and events like the March 12 meeting, the November opening, and the 2019 closure are stated without any source, so a reader cannot verify them.',
        anchors: [2, 5],
        terms: ['source', 'cite', 'citation', 'reference', 'according to', 'verify', 'unsourced', 'unverified', 'which document', 'minutes', 'record'],
        probe: 'Where could a reader check the dates and events mentioned in sentences 2 and 5?',
        note:
          'The essay states specific dates (March 12, November, 2019) and events (structural damage, council vote) without citing any source. A careful writer points to council minutes, news articles, or official records so readers can verify the facts.',
      },
      {
        id: 'no-counterargument',
        label: 'No counterargument addressed',
        dimension: 'Reflecting on the work',
        severity: 'minor',
        description:
          'The essay never acknowledges or responds to residents who preferred repairing the old library or who had concerns about the cost.',
        anchors: [6, 7, 8],
        terms: ['counterargument', 'opposing', 'disagree', 'criticism', 'concern', 'cost', 'objection', 'other side', 'however', 'although'],
        probe: 'What is one concern a resident might have about the new library, and does the essay respond to it?',
        note:
          'The essay mentions that some residents wanted repairs (sentence 6) but never explains why those concerns were outweighed. Addressing a counterargument directly, even briefly, makes an argument more convincing rather than weaker.',
      },
    ],
  },
  {
    id: 'bug-report',
    title: 'The Crashing Study Timer',
    artifactType: 'Software bug report',
    authorName: 'Sofia',
    authorNote: 'Sofia is a fictional eleventh-grade student. This bug report was written as practice material.',
    artifact: [
      'My study timer app crashes every time I use it.',
      'I built it last month using Python and a simple graphical interface.',
      'When I click the start button, the window freezes and then closes.',
      'This always happens no matter what I try.',
      'The timer is supposed to help students track study sessions.',
      'I tested it on my laptop and it worked fine yesterday.',
      'The crash is definitely caused by the start button being badly designed.',
      'Nobody should use this app until I fix it.',
    ].join('\n'),
    sampleFeedback:
      'Cool app idea Sofia! This is awesome. The bug report is interesting. ' +
      'You should explain more. It needs work.',
    sampleNote: 'This draft is a typed sample of the kind of comment classmates often write. It is not your writing.',
    issues: [
      {
        id: 'no-reproduction-steps',
        label: 'No clear reproduction steps',
        dimension: 'Reporting results',
        severity: 'major',
        description:
          'The report says the app crashes but does not give step-by-step instructions that would let another person reproduce the crash reliably.',
        anchors: [1, 3],
        terms: ['reproduce', 'steps', 'step by step', 'exactly', 'procedure', 'how to', 'reproduce the crash', 'replication'],
        probe: 'Could another person follow this report and make the crash happen on their own computer? What is missing?',
        note:
          'A useful bug report lets someone else reproduce the problem. This report says "click the start button" but does not specify the operating system, the Python version, what happens before the click, or whether the crash happens on the first click or after several uses. Without these details, another person cannot reliably trigger the crash.',
      },
      {
        id: 'contradictory-evidence',
        label: 'Contradictory evidence ignored',
        dimension: 'Reasoning from evidence',
        severity: 'major',
        description:
          'Sentence 6 says the app worked fine yesterday, but sentence 4 says the crash always happens. The report does not address this contradiction.',
        anchors: [4, 6],
        terms: ['contradiction', 'contradict', 'inconsistent', 'yesterday', 'worked fine', 'always', 'conflict', 'discrepancy'],
        probe: 'Sentences 4 and 6 seem to conflict. What changed between yesterday and today, and does the report investigate this?',
        note:
          'Sentence 4 claims the crash "always happens" but sentence 6 says it "worked fine yesterday." These statements conflict. A careful report would investigate what changed: a different file, an update, a different user account, or a different way of clicking. Ignoring the contradiction means the cause cannot be identified.',
      },
      {
        id: 'unsupported-cause',
        label: 'Unsupported cause claim',
        dimension: 'Reasoning from evidence',
        severity: 'major',
        description:
          'Sentence 7 states the crash is "definitely caused by" the button design, but no debugging evidence is given to support this specific cause.',
        anchors: [7],
        terms: ['definitely', 'caused by', 'because of', 'root cause', 'debug', 'error message', 'traceback', 'log', 'evidence for'],
        probe: 'What evidence in the report supports the claim that the button design causes the crash?',
        note:
          'Sentence 7 asserts a definite cause (button design) without any supporting evidence such as an error message, a traceback, or a debugging log. The crash could equally be caused by a missing file, a thread issue, or a resource problem. Claiming certainty without evidence misleads anyone trying to fix the bug.',
      },
      {
        id: 'no-environment-info',
        label: 'Missing environment details',
        dimension: 'Reporting results',
        severity: 'minor',
        description:
          'The report does not state the operating system, Python version, or any error messages, which are essential for diagnosing a crash.',
        anchors: [2, 3],
        terms: ['operating system', 'os', 'version', 'python version', 'error message', 'environment', 'system', 'platform', 'windows', 'mac', 'linux'],
        probe: 'What information about the computer and software environment is missing from this report?',
        note:
          'The report mentions Python and a graphical interface but gives no version numbers, no operating system, and no error message text. These details are often the key to diagnosing a crash. A good bug report always includes the environment and any error output.',
      },
      {
        id: 'overbroad-recommendation',
        label: 'Overbroad recommendation',
        dimension: 'Drawing conclusions',
        severity: 'minor',
        description:
          'Sentence 8 says nobody should use the app, which stretches a personal crash experience into a recommendation for all users.',
        anchors: [8],
        terms: ['nobody', 'no one', 'should not use', 'everyone', 'all users', 'overbroad', 'too broad', 'generalize'],
        probe: 'Does one person\'s crash experience justify telling nobody to use the app? What would be a more precise recommendation?',
        note:
          'Sentence 8 generalizes from one user\'s experience to all potential users. A more precise statement would describe the specific conditions under which the crash occurs and advise caution in those conditions, rather than a blanket rejection.',
      },
    ],
  },
]);

export function getScenario(id) {
  return SCENARIOS.find((scenario) => scenario.id === id) ?? null;
}

// Feedback examples written for this project. Each one has an expected label chosen
// when the sentence was written.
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
