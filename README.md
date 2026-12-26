# LinkBack

LinkBack is a practice studio for one skill students are rarely taught directly, how to give useful feedback on someone else's work.

A student reads a short fictional artifact (three are available, from science, history/civics, and software), writes the feedback they would give a classmate, and runs an analysis in their own browser. LinkBack never rewrites the feedback. It shows which feedback sentences are tied to exact artifact sentences, which ones are vague, which ones give the author nothing to try, and which important issues the reviewer missed. The student then revises their own feedback and sees whether the revision became more grounded, more specific, more actionable and more respectful.

The loop is read, write, inspect evidence, revise, compare.

![How a check runs](assets/architecture.svg)

## Project links

- **Live app:** https://aariv.xyz/linkback/
- **Repository:** https://github.com/draarivpatel-ui/linkback
- **Demo video:** https://youtu.be/cc1aIWTENXA

## The problem

Peer review is common because teacher time is scarce, but students are often asked to review classmates without being shown what good feedback looks like. The results are comments such as "good job" or "make it clearer". Those comments neither point to evidence nor tell the author what to try next.

LinkBack gives students a safe place to practice before they review real classmates. The artifacts are fictional and every practice artifact hides a small bank of expert issues, so missing something carries no social cost.

## What it does

- **Artifact reader.** A fictional artifact shown as numbered sentences with a reading estimate.
- **Feedback editor.** A plain editor with a word count and a reminder to write to the author. A judge or teacher can load a typed sample draft, which is always labeled as a sample and never presented as the student's own writing.
- **Evidence report.** Each feedback sentence becomes a card with three signals (evidence link, concrete detail, next step) and a tone reading. Selecting a card highlights the closest artifact sentence and shows the similarity value and every adjustment applied to it.
- **Hidden expert issues.** For the three practice artifacts only (science abstract, history/civics essay, software bug report). An issue counts as covered when meaning and key terms both agree. Issues the reviewer missed stay hidden, with their labels withheld, until the student asks for a question or reveals the expert note. The exports keep those labels hidden as well, and the JSON export names a hidden issue only by its position.
- **Revision loop.** LinkBack asks one question at a time and never supplies a rewritten sentence. A second analysis produces a before-and-after comparison on separate dimensions. There is no overall grade.
- **Local export.** The report can be downloaded as Markdown or JSON.

## Try it

The site is static and needs no build step.

1. Choose a practice artifact from the start screen. Three are available: a science project abstract, a history and civics argument essay, and a software bug report.
2. Write feedback on the artifact (at least 20 characters), or choose **Load the sample feedback** to start from a deliberately weak draft.
3. Choose **Analyze my feedback**. The first analysis downloads about 50 MB of model and runtime files from the same site. Later visits reuse the browser cache.
4. Select evidence cards, reveal hidden issues, then choose **Revise my feedback** and edit your own text.
5. Download the report if you want a copy.

## How it works

| Layer | What it does | Where |
| --- | --- | --- |
| Text preparation | Normalizes text, splits it into sentences, keeps exact offsets for highlighting, and extracts fixed word features | `src/text-prepare.js` |
| Sentence model | Turns each sentence into 384 numbers with a quantized all-MiniLM-L6-v2, running in a background worker through WebAssembly | `src/model-worker.js`, `src/embed-bridge.js` |
| Evidence linking | Compares each feedback sentence with every artifact sentence and keeps the closest pair, the raw similarity and any bounded adjustment | `src/analyze-grounding.js` |
| Comment quality | Applies fixed English rules for concrete detail, next step and tone, and lists the reason behind every label | `src/analyze-quality.js` |
| Issue coverage | Compares the feedback with the hidden issue bank of a practice artifact | `src/analyze-coverage.js` |
| Coordinator | Merges the three results, caps labels that would overclaim, and reports separate dimensions instead of a grade | `src/coordinate-report.js` |
| Report and export | Renders the evidence cards and builds the Markdown and JSON reports | `src/workspace.js`, `src/report-export.js` |

### The AI, and why it is more than a wrapper

The model does not generate text. It produces sentence vectors that the app uses for evidence retrieval, issue matching and revision comparison. The app itself does the segmentation, feature extraction, cosine comparison, thresholding, conflict resolution and explanation.

Deterministic rules sit beside the model on purpose. A quoted phrase, a shared number, or strong word overlap can raise a score, but never by more than 0.08. The coordinator also refuses to call an anchor strong when the raw similarity is below 0.45, whatever the adjustment. These safeguards are what keep a weakly grounded comment from looking well grounded, and they are the reason every label can be explained.

Similarity thresholds were set before the build at 0.60 for a strong link and 0.45 for a partial link, checked against the validation fixtures, and then frozen. They were not tuned to make the numbers look better.

One rule follows from direct evidence rather than similarity. A comment that names one or more valid sentences by number, as in "Sentence 7 claims" or "Sentences 4 and 6 conflict", is anchored to the highest-scoring cited sentence and counts as at least a partial link, because citing a sentence by number is direct evidence of a connection. The raw similarity is still displayed beside the pair as a separate reading (labeled as semantic similarity with the model, or word-overlap score in rule-only mode), so a named sentence with little in common shows a low similarity value next to its partial-link label. When an uncited sentence is more similar in meaning, it is shown beside the named sentence. A sentence number that does not exist is reported.

## Privacy

- Artifact and feedback text are analyzed in a background worker inside the browser. Nothing is sent to an inference server.
- The app makes requests only for its own files on the same site. Remote model loading is disabled in the runtime, so a missing local file fails visibly instead of falling back to a model hub.
- The app sets no cookies, keeps no history and writes nothing to localStorage or sessionStorage. The model and runtime files may be kept in the browser's Cache Storage so later visits can reuse them. No artifact or feedback text is stored there.
- A report leaves the browser only when the student downloads it.

## Validation and its limits

Two machine-generated records are committed with the project:

- `validation/fixture-results.json` compares the system's output with 20 feedback sentences written for this project. Each fixture is analysed on its own against an expected label chosen when the sentence was written.
- `validation/browser-check-results.json` records the headless Chrome checks and their measurements for the committed build.

On the 20 fixtures, the system agreed with the expected labels as follows:

| Signal | Agreement | Disagreements |
| --- | --- | --- |
| Evidence link (sentence model with fixed rules) | 17 of 20 | 3 |
| Concrete detail (fixed rules) | 20 of 20 | 0 |
| Next step (fixed rules) | 20 of 20 | 0 |
| Tone (fixed rules) | 20 of 20 | 0 |

The three evidence-link disagreements stay in the record rather than being hidden:

- Two comments written to be evidence-linked and actionable (`strong-1` and `strong-4`) are rated as partial links, at 0.47 and 0.49 against the sentences they refer to. Both name or quote the sentence they refer to, and the model still places them below the 0.60 threshold.
- One speculative comment ("probably grew because of the sunlight", `borderline-1`) is rated as a partial link at 0.54, although its expected label is no clear link. This is the main weakness of judging evidence by sentence similarity, and the reason every score is shown next to its sentence pair.

The unit test suite (`node --test tests/`) passes 139 of 139 tests. The headless Chrome run recorded for this build passed 124 of 124 checks. It covers the start screen, the guided flow with a cold model, evidence pairing and the keyboard tab order of the evidence cards, the hidden-issue reveal, the revision comparison, export, a restart while an analysis is still running, a restart during the first model download, console and network cleanliness, methods-diagram geometry and text size at seven viewport widths, keyboard-only use, reduced motion, colour contrast, own-artifact mode, the rule-only fallback, a retried model worker start, hosting under a path prefix, end-to-end analysis across all three practice scenarios, and the fixture comparison.

The detailed measurements are in `validation/browser-check-results.json`. The static shell does not request model files, the first analysis includes the whole download and varies with machine load, inference runs in a worker, and every request in the recorded run stayed on the local origin. On a slower or busier machine the first analysis in a new tab can take a few seconds while the model session is prepared.

These fixtures are a small check that the thresholds behave as intended. They are not a benchmark, they were written by the same team that built the system, and they do not measure real-world accuracy. Their expected labels are part of that content and are covered by the AI assistance disclosure at the end of this README.

A separate regression and generalization rule test suite (rule-only mode) lives in `tests/held-out.test.js` (23 tests total). Its grounding checks pass `artifactVectors: null` and `feedbackVectors: null`, so it tests deterministic quality and citation rules rather than the ONNX embedding model. It is split into two explicit parts: 9 audit regression tests covering comments that directly motivated rule fixes (including constructive missing-step critiques like "You did not try a tray without fertilizer.", directive modals like "You must add a control group.", specific praise like "I like how you kept all three trays on the same windowsill.", dismissive/hostile wording like "You clearly have no idea how to grow bean plants." and "Shut up, this makes no sense.", unquoted critique references to artifact words like "Don't claim it proves causation", omission vs. forward-directive distinctions like "You forgot to include...", modal-plus-adverb directives like "You should probably add...", and vague praise detection on the civics sample draft) and 14 generalization tests checking additional hand-written phrasing in rule-only mode. This suite is reported separately from the 20-sentence model-backed validation fixtures so the two are never conflated. All 23 rule tests pass, but this is a small hand-written test suite, not a held-out benchmark or a measured real-world accuracy figure.

## Known limitations

- Sentence embeddings measure how related two sentences are. A comment can be related to an artifact sentence and still be wrong, unfair or incomplete. That is why every score is shown next to its sentence pair.
- A similarity value can move by a few hundredths when the rest of the draft changes. The quantized runtime embeds sentences in batches that are padded to a common length, so a sentence's vector depends a little on which sentences are placed beside it. In the recorded browser run, the 20 validation fixtures analysed as one draft differed by as much as 0.019 from the same fixtures analysed one at a time. No link label changed, but 5 of the 20 comments were pointed at a different artifact sentence. The recorded run counts all 5 changed anchors in the no-clear-link group. A comment with no clear link may therefore be pointed at a different artifact sentence when the rest of the draft changes. Analysing the same text again gives the same report.
- The rules for concrete detail, next step and tone use fixed English word lists. They miss phrasing they do not know and they work best on the kind of short, plainly written feedback the practice artifacts invite.
- Issue coverage exists only for the three practice artifacts. LinkBack never invents an issue bank for pasted text.
- The model reads each sentence on its own. It does not check whether the artifact is correct, and it does not detect contradictions between sentences.
- Very long sentences are embedded in pieces, which can blur their link.
- Feedback is limited to 4,000 characters and an artifact to 12,000, with a minimum of 20 characters for feedback. Longer text is refused rather than cut, so a long draft must be shortened or excerpted before analysis.
- An explicit sentence citation (as in "sentence 7") counts as at least a partial link even when the semantic similarity is low. The raw similarity is always shown beside the label so the two readings stay separate.
- No classroom trial has been run. Nothing in this project is a measured learning outcome.

### An upstream finding

In Transformers.js 4.3.2 the automatic tokenizer loader first checks that a tokenizer config file exists. For a model path served over HTTP, that check only makes a request when remote models are allowed. With remote loading disabled, the tokenizer is reported as missing and the model cannot be used through the standard loader. LinkBack works around this by fetching its own tokenizer files from the same site and constructing the tokenizer directly. Remote model loading stays disabled.

## Run it locally

Any static file server works. One with no dependencies is included:

```sh
node scripts/serve.mjs . 8080
```

Then open `http://127.0.0.1:8080/`.

### Tests

The unit tests use the Node test runner and need no installed packages:

```sh
node --test tests/
```

### Browser verification

The browser verification drives a real headless Chrome through the DevTools Protocol, also with no installed packages:

```sh
node scripts/browser-check.mjs
```

It uses a throwaway browser profile, which it removes when it finishes. It also saves screenshots to `assets/screenshots/` and rewrites the two files in `validation/`.

## Repository layout

| Path | Contents |
| --- | --- |
| `index.html`, `linkback.css`, `favicon.svg` | The static site |
| `src/` | Application modules |
| `vendor/` | Pinned model and runtime files, with `MANIFEST.json` listing byte counts and SHA-256 hashes, and `NOTICES.md` for licenses |
| `tests/` | Unit tests |
| `scripts/` | Static server, browser driver and browser verification |
| `assets/` | Architecture diagram and screenshots |
| `validation/` | Fixture comparison and browser check records |
| `BUILD-LOG.md` | Timestamped build log, started from a live server clock when the repository was created |

## Licenses

The LinkBack application code is released under the MIT License. The vendored model and runtime files keep their own licenses and are listed in `vendor/NOTICES.md`.

## AI assistance disclosure

This project was built with AI assistance during the hackathon. An AI coding agent wrote the application code, the tests, the verification scripts, the practice content and a first draft of this documentation, working from a written specification supplied by the submitter. The sentence model and the inference runtime are third-party open-source components and are used as distributed. No generative model is part of the product.

## Related work

LinkBack is not the first feedback coach. Earlier work in this space includes interactive guidance for critique (CritiqueKit), calibration exercises in classroom peer-review systems (such as Kritik), and tools that help writers interpret the feedback they receive (such as Friction and Synthia).

LinkBack's narrower contribution is a private, browser-local practice loop that makes the evidence behind feedback visible, compares a review with hidden expert issues, measures revision on separate dimensions, and refuses to write the feedback for the learner.
