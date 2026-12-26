# LinkBack build log

This log records when the project was started and what was verified along the way.
Times come from a live server `Date` header, read in the same command that wrote the entry.

## Window check

- Official building window for ForgeHacks December 2026 opens at 17:00:00 GMT on 2026-12-20.
- Server time when this repository was created: Sun, 20 Dec 2026 17:19:53 GMT
- Result: the repository and every file in it were created after the window opened.

## Start

- Repository created on branch `main` with this log as its first file.
- Shape: a static site with no server, no accounts, no inference API and no generative model.

## Clean-room check before the first source file

A filename and content scan ran across the local collection of earlier hackathon repositories before any
application code was written. It was a verification step only. No earlier project source file was opened.

- Folders scanned: 1506
- Text files in scope: 33421
- Control pattern `<html` matched 1426 files and the word `feedback` matched 492 files, so the scan read real content.
- The project name and the phrases `peer feedback`, `feedback literacy` and `evidence-grounded feedback` matched 0 files.
- The planned module file names matched 0 files. The stylesheet was renamed to `linkback.css` because the generic
  name `styles.css` already exists in 830 other repositories.

## Pinned dependencies, checked live at the start of the build

| Component | Version | License | Check |
| --- | --- | --- | --- |
| Transformers.js | 4.3.2, published 2026-10-27 | Apache-2.0 | npm registry |
| ONNX Runtime Web, used by Transformers.js | 1.31.0-dev.20260914-8d85527a0 | MIT | npm registry |
| all-MiniLM-L6-v2, quantized ONNX export | revision 751bff37 of Xenova/all-MiniLM-L6-v2 | Apache-2.0 | Hugging Face model tree |

Every vendored file is listed with its byte count and SHA-256 hash in `vendor/MANIFEST.json`.

## Progress at Sun, 20 Dec 2026 17:48:12 GMT

- Static shell, critique desk, evidence report, revision loop and methods screen written.
- Text preparation, evidence linking, comment quality, issue coverage, coordinator and export modules written.
- One practice scenario with five hidden issues and 20 handcrafted feedback fixtures written.
- Unit tests with the built-in Node test runner: 95 tests, 95 passing. They cover sentence segmentation,
  exact offsets, input limits, cosine similarity, tie-breaking, threshold boundaries, the boost cap,
  coordinator conflict rules, coverage ordering, export escaping, repeat determinism, the fixture labels
  for the three rule-based signals, and repository hygiene.
- Vendored model and runtime verified by hash. The first worker load attempt failed inside the tokenizer
  step of the pinned runtime before any model weights were requested. Investigation is time-boxed.

## Model loading resolved at about Sun, 20 Dec 2026 18:12:39 GMT

- Root cause of the earlier failure: in Transformers.js 4.3.2 the automatic tokenizer loader first checks
  that a tokenizer config file exists, and for a model path served over HTTP it only makes that request
  when remote models are allowed. With remote loading disabled the tokenizer was reported as missing.
  A search of the vendor's public issue tracker found no existing report.
- Resolution: the worker fetches its own tokenizer files from this site and constructs the tokenizer
  directly. Remote model loading stays disabled. Mean pooling and unit normalization are computed by
  the application rather than by the pipeline helper.
- All model and runtime files were requested from this site only: eight files, no other origin.

## Evidence rules and frozen thresholds

- Similarity thresholds stay at the starting values of 0.60 for a strong link and 0.45 for a partial link.
  They were checked against the fixtures and then frozen. Lowering them would have promoted the
  borderline fixtures, so they were not moved to improve the numbers.
- One rule was added on principle after a fixture exposed it: a comment that names exactly one sentence
  that exists is anchored to that sentence, and the sentence that is more similar in meaning is shown
  alongside it. A sentence number that does not exist is reported.
- Fixture agreement with the real model: evidence link 17 of 20, concrete detail 20 of 20, next step 20 of 20,
  tone 20 of 20. The three evidence-link disagreements are listed in `validation/fixture-results.json`
  and explained in the README.

## Verification completed at about Sun, 20 Dec 2026 18:12:39 GMT

- Unit tests: 101 tests, 101 passing.
- Headless Chrome: 72 of 72 checks passing, run through the shared browser lock on a
  throwaway profile that was removed afterwards. The record is `validation/browser-check-results.json`.
- Honesty harness of the build station: 43 files audited, 0 violations.
- Keyboard-only use found one real defect, focus lost after a hidden-issue action redrew the report,
  which was fixed and is now covered by a check.

## Review fixes at Sun, 20 Dec 2026 19:27:44 GMT

An independent review of commit `c370d02` found two P2 items and several P3 items. This round fixes both P2 items
and the three main P3 items. The code, tests and documentation in this round were also written by an AI coding
agent.

- **Start over during a running analysis.** Resetting the desk now retires any analysis that is still running. Its
  result is ignored when it arrives, so it can no longer refill the cleared desk or become the baseline for the
  next revision comparison. Any model download it is waiting on is left running for the next analysis.
- **Fixture labels.** The fixtures are no longer described as labelled by a person. Each expected label was
  chosen when its sentence was written, and the README points to the AI assistance
  disclosure for authorship. The wording changed in the README, the methods screen, the source comments, the
  validation summary, the test and check names, and the note in `validation/fixture-results.json`.
- **JSON export.** An issue that is neither covered nor revealed is exported by its position only. Its descriptive
  id, closest feedback sentence and matched key terms are included once it is covered or revealed.
- **Keyboard tab order.** Selecting an evidence card, by click or by arrow key, leaves exactly one card as a tab
  stop.
- **Known limitations.** The README and the methods screen now state that a similarity value can move by a few
  hundredths with the sentences embedded beside it. The browser check records the size of that move: 0.0189 at
  the most across the 20 fixtures, with no link label changed.
- Unit tests: 105 tests, 105 passing. The four new export tests fail on the export code of the reviewed commit.
- Headless Chrome: 87 of 87 checks passing, run through the shared browser lock on a throwaway profile that was
  removed afterwards. The same checks run against the three previous source files fail 12 of the 86 that ran,
  including the stale report after a restart and the two tab stops. The records in `validation/` and the
  screenshots are from the passing run.
- Honesty harness of the build station: 39 files audited, 0 violations.

## Review polish at Sun, 20 Dec 2026 20:33:00 GMT

The second independent review of commit `4c866bd` found no P1 or P2 item and left a small set of P3 polish items. This
round closes those items. The code, tests and documentation in this round were written by an AI coding agent.

- **Background model status.** Choosing Start over while the first model download is still running now leaves the
  status line in an accurate downloading state. When that background load finishes, the cleared desk updates to model
  ready. When it fails, the cleared desk shows the failure and offers rule-only analysis. Browser checks cover all
  three states.
- **Methods diagram.** The desktop architecture diagram was rebalanced with taller boxes and two-line sub-captions,
  and phone widths use a stacked version drawn for the narrow screen. Automated geometry checks at 1440, 1024 and 390
  px verify that every text box stays inside its shape, no two diagram texts overlap, and the page has no horizontal
  overflow.
- **Copy and export nits.** The failed-load message no longer doubles its final full stop, the download progress row
  hides once the model is ready, the privacy note describes Cache Storage precisely, the methods screen and Markdown
  export explain the named-sentence rule, the known limits cover batching drift, changed anchors, long sentences and
  the input-size limits, the fixture-label wording is accurate, and the JSON export note includes the generic reason
  field.
- **Batching measurement.** The browser check now records anchor changes beside label changes when the 20 fixtures are
  analysed as one draft. In the committed run, the largest similarity shift is 0.0189, no label changed, and 5 anchors
  changed. The run records all 5 changed anchors in the no-clear-link group.
- **Start screenshot.** One run of the browser check photographed the start screen part-way through its 220 ms
  entrance animation, with the text slightly faded and shifted. The check now lets that animation finish and
  measures the screen at rest before it takes the screenshot.
- Unit tests: 106 tests, 106 passing.
- Headless Chrome: 98 of 98 checks passing, run through the shared browser lock on a throwaway profile that was
  removed afterwards. The records in `validation/` and the screenshots are from the passing run.
- Honesty harness of the build station: 39 files audited, 0 violations.

## Review fixes at Sun, 20 Dec 2026 22:52:47 GMT

The third independent review of commit `831f05f` found no P1 or P2 item and two small P3 items. This round closes both. The code, tests and documentation in this round were written by an AI coding agent. The time in this heading was read from the clock of the build machine, in UTC, after the verification run. It was not read from a live server, because this round made no request to any other site.

- **A model worker that fails to start.** The bridge now discards a worker that fails to start and ends it. Before, it kept that worker. A worker that failed to start answers no later message, so a second attempt from the main "Analyze my feedback" button waited until the page was reloaded. The next request now creates a new worker. It either starts, or it fails again, and the second failure is reported with the same two buttons. After a failure, Start over shows the failure and its buttons instead of a download that is not running. Six unit tests cover the bridge with a stand-in worker. Four of them fail on the bridge of the reviewed commit.
- **Methods diagram from 609 px to 820 px.** The desktop diagram shrinks with the figure, and below a 778 px viewport its smallest text fell under 12 px, down to 9.18 px at 609 px. The stacked diagram drawn for phones is now shown up to 820 px. On wider screens it keeps the width of a phone and is centred, so its smallest text is 16 px from 609 px to 820 px, the size of the page text beside it. The desktop diagram is unchanged and is first shown at 821 px, where its smallest text is 12.72 px. At 390 px the stacked diagram is unchanged, with a smallest text of 11.33 px.
- **Diagram checks.** The browser check now measures the diagram at seven widths: 1440, 1024, 821, 800, 768, 609 and 390 px. At each width no text leaves its box, no two texts overlap and the page has no horizontal overflow. At every width from 609 px up, the smallest text must be at least 12 px. The measured sizes are recorded in `validation/browser-check-results.json`.
- **Scrollbars in the browser check.** macOS gives a page either a classic scrollbar, which takes about 15 px of the layout width, or an overlay one that takes none. It chooses by the pointing devices connected when the browser starts. During this round the check began to run with a classic scrollbar. That made every page 15 px narrower and would have changed the width of the screenshots. The browser started by the check now hides its scrollbars, which gives the full-width layout of the records committed before this round. With that launcher, the check script of the previous commit reproduces three of its five screenshots byte for byte. The methods screenshot differs only in its "last run" line, and the 1440 px report in 56 scattered pixels.
- Unit tests: 112 tests, 112 passing.
- Headless Chrome: 117 of 117 checks passing, run through the shared browser lock on a throwaway profile that was
  removed afterwards. The records in `validation/` and the screenshots are from the passing run. Nineteen checks
  were added. None was removed, and none of the earlier checks changed its pass state. Run against the code of the
  reviewed commit, the new checks fail as the review described: the desk is still busy after 6 seconds with one
  worker created and none discarded, Start over reports a download that is not running, the next analysis does not
  finish, and the smallest diagram text is 11.83 px at 768 px and 9.18 px at 609 px.
- Screenshots against the previous commit: three of the five are byte-identical. The 1440 px report differs in 56
  scattered pixels, each by at most 15 levels out of 255, as it also does between runs of the unchanged check. The
  methods screenshot differs in its "last run" line and in the antialiasing along the edges of the diagram's
  strokes, each pixel there by at most 63 levels. No text, box or arrow moved.
- The fixture record is unchanged apart from its timestamp. Agreement stays at 17 of 20 for evidence links and
  20 of 20 for each of the other three signals.
- The honesty harness of the build station was not run in this round.

## Audit fixes and three-scenario browser verification at Sat, 26 Dec 2026 00:48:00 GMT

A follow-up review of commit `cc28f8f` flagged 3 P0 items and 7 P1 items. This round closes all 10 items. The code, tests and documentation in this round were written by an AI coding agent. The time in this heading was read from the clock of the build machine in UTC.

- **Browser verification across all three practice scenarios.** Updated the start-screen practice list check from `=== 1` to `=== SCENARIOS.length` (`3`), and added browser smoke checks clicking, loading samples for, and running local model analysis on `civics-essay` (The New Library Ordinance) and `bug-report` (The Crashing Study Timer), in addition to `bean-growth` (Fertilizer and Bean Growth).
- **Honest rule test suite framing.** Renamed `tests/held-out.test.js` documentation and `README.md` descriptions from "written after the rule lists were frozen" to a "regression and generalization rule test suite (rule-only mode)" with 9 clearly separated audit regression tests and 14 generalization tests, all running with `artifactVectors: null`.
- **Documentation and count sync.** Synced exact unit test and browser check counts across `README.md`, `DEVPOST_SUBMISSION_PACK.md` and `BUILD-LOG.md`; documented the explicit-citation `partial` floor in `DEVPOST_SUBMISSION_PACK.md`; and updated singular "the practice artifact" / "the practice scenario" references to the three practice scenarios in `DEVPOST_SUBMISSION_PACK.md` and `index.html`.
- **Rule accuracy and citation handling.**
  - Removed directive modal `'must'` from `ABSOLUTE_TERMS` so `"You must add a control group."` is respectful and earns `direct-and-grounded` when grounded.
  - Updated `NAMED_SENTENCE` and `analyzeGrounding` to parse plural and multi-sentence citations (`"Sentences 4 and 6"`, `"Sentences 2, 4, and 8"`) and allow `namedValid.length >= 1` while keeping `explicitCitation: true`.
  - Replaced dead stopword key terms `'because'` and `'where'` in `civics-essay` with matchable non-stopword domain terms (`'causation'`, `'unsupported'`, `'unsourced'`, `'unverified'`) and added a unit test guarding every scenario term against stopwords.
  - Exempted unquoted critique references to artifact words (`"Don't claim it proves causation"`, `"Instead of saying proves..."`) from `absolutist` tone; added `'good essay'`, `'really strong'` and `'agree with everything'` to `PRAISE_PHRASES`; treated `"You forgot to include..."` as `nextStep: 'missing'` unless paired with a forward directive; supported modal-plus-adverb directives (`"You should probably add..."`) and prohibitive imperatives (`"Don't claim..."`, `"Do not claim..."`) as `nextStep: 'present'`; and flagged hostile phrasing (`"Shut up"`) as `harsh`.
- **UI, styling and worker cleanup.** Added `.attention li.is-good` positive green styling in `linkback.css`; changed rule-only `explicit-citation` notes in `src/coordinate-report.js` to say `"word-overlap score"` instead of `"semantic similarity"`; moved the feedback reminder into the `#feedback` textarea `placeholder`; hid `#sample-banner` immediately on `input`; and added `bridge.terminate()` in `src/embed-bridge.js` so `retry-model` terminates the previous worker before discarding `bridge`.
- Unit tests: 139 tests, 139 passing (`node --test tests/`).
- Headless Chrome: 124 of 124 checks passing (`node scripts/browser-check.mjs`), run through the shared browser lock on a throwaway profile. Fixture agreement remains 17 of 20 for evidence links and 20 of 20 for concrete detail, next step and tone.
