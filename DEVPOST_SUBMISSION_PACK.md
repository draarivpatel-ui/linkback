# LinkBack: Devpost Submission Pack

## Project name

LinkBack

## Tagline

A private browser-local practice studio for evidence-grounded peer feedback.

## Short description

LinkBack is a practice studio for one skill students are rarely taught directly: how to give useful feedback on someone else's work. A student reads a short fictional artifact, writes the feedback they would give a classmate, and runs an analysis entirely in their own browser. LinkBack never rewrites the feedback. It shows which feedback sentences are tied to exact artifact sentences, which ones are vague, which ones give the author nothing to try, and which important issues the reviewer missed. The student then revises their own feedback and sees whether the revision became more grounded, more specific, more actionable and more respectful.

## Live URL

https://aariv.xyz/linkback/

## GitHub URL

https://github.com/draarivpatel-ui/linkback

## Demo video URL

https://youtu.be/cc1aIWTENXA

## Hackathon

ForgeHacks December 2026

## The problem

Peer review is common because teacher time is scarce, but students are often asked to review classmates without being shown what good feedback looks like. The results are comments such as "good job" or "make it clearer". Those comments neither point to evidence nor tell the author what to try next.

LinkBack gives students a safe place to practice before they review real classmates. The artifacts are fictional and every practice artifact hides a small bank of expert issues, so missing something carries no social cost.

## What it does

- **Artifact reader.** A fictional artifact shown as numbered sentences with a reading estimate.
- **Feedback editor.** A plain editor with a word count and a reminder to write to the author. A judge or teacher can load a typed sample draft, which is always labeled as a sample and never presented as the student's own writing.
- **Evidence report.** Each feedback sentence becomes a card with three signals (evidence link, concrete detail, next step) and a tone reading. Selecting a card highlights the closest artifact sentence and shows the similarity value and every adjustment applied to it.
- **Hidden expert issues.** For the three practice scenarios only (Fertilizer and Bean Growth, The New Library Ordinance, and The Crashing Study Timer). An issue counts as covered when meaning and key terms both agree. Issues the reviewer missed stay hidden, with their labels withheld, until the student asks for a question or reveals the expert note. The exports keep those labels hidden as well, and the JSON export names a hidden issue only by its position.
- **Revision loop.** LinkBack asks one question at a time and never supplies a rewritten sentence. A second analysis produces a before-and-after comparison on separate dimensions. There is no overall grade.
- **Local export.** The report can be downloaded as Markdown or JSON.

## How it works

The application is a static site with no build step, no server, no accounts and no inference API.

| Layer | What it does | Source file |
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

Deterministic rules sit beside the model on purpose. A quoted phrase, a shared number, strong word overlap or a sentence the feedback names by number can raise a score, but never by more than 0.08. The coordinator also refuses to call an anchor strong when the raw similarity is below 0.45, whatever the adjustment. These safeguards are what keep a weakly grounded comment from looking well grounded, and they are the reason every label can be explained.

Similarity thresholds were set before the build at 0.60 for a strong link and 0.45 for a partial link, checked against the validation fixtures, and then frozen. They were not tuned to make the numbers look better.

One rule follows from direct evidence rather than similarity. A comment that names one or more valid sentences by number (such as "Sentence 7 claims" or "Sentences 4 and 6 conflict") is anchored to the highest-scoring cited sentence and counts as at least a partial link (an explicit-citation partial floor), because naming a sentence directly is concrete evidence of a link. The raw similarity remains visible beside the pair as a separate reading (semantic similarity with the model, or word-overlap score in rule-only mode), and if an uncited sentence is more similar in meaning it is shown as a visible alternative. Out-of-range sentence numbers are flagged.

## Privacy

- Artifact and feedback text are analyzed in a background worker inside the browser. Nothing is sent to an inference server.
- The app makes requests only for its own files on the same site. Remote model loading is disabled in the runtime, so a missing local file fails visibly instead of falling back to a model hub.
- The app sets no cookies, keeps no history and writes nothing to localStorage or sessionStorage. The model and runtime files may be kept in the browser's Cache Storage so later visits can reuse them. No artifact or feedback text is stored there.
- A report leaves the browser only when the student downloads it.

## Technology stack

| Component | Version | License |
| --- | --- | --- |
| Transformers.js | 4.3.2 | Apache-2.0 |
| ONNX Runtime Web | 1.31.0-dev.20260914-8d85527a0 | MIT |
| all-MiniLM-L6-v2 (quantized ONNX export) | revision 751bff37 of Xenova/all-MiniLM-L6-v2 | Apache-2.0 |
| Application code | Vanilla JavaScript, CSS and HTML, no framework, no build step | MIT |

Every vendored file is listed with its byte count and SHA-256 hash in `vendor/MANIFEST.json`.

## Validation results

### Unit tests

139 of 139 tests passing, run with the built-in Node test runner (`node --test tests/`). They cover sentence segmentation, exact offsets, input limits, cosine similarity, tie-breaking, threshold boundaries, the boost cap, single and multi-sentence explicit citations, coordinator conflict rules, rule-only wording, coverage ordering, non-stopword scenario key terms, worker termination, export escaping, repeat determinism, fixture labels for the three rule-based signals, a 23-test regression and generalization rule suite in rule-only mode (`tests/held-out.test.js`, split into 9 audit regression tests and 14 generalization tests), and repository hygiene.

### Browser checks

124 of 124 checks passing, run in headless Chrome through the DevTools Protocol (`node scripts/browser-check.mjs`). The run covers the start screen, the guided flow with a cold model, evidence pairing and the keyboard tab order of the evidence cards, the hidden-issue reveal, the revision comparison, export, a restart while an analysis is still running, a restart during the first model download, console and network cleanliness, methods-diagram geometry and text size at seven viewport widths, keyboard-only use, reduced motion, colour contrast, own-artifact mode, the rule-only fallback, a retried model worker start, hosting under a path prefix, end-to-end browser verification of all three practice scenarios (Fertilizer and Bean Growth, The New Library Ordinance, and The Crashing Study Timer), and the fixture comparison. Full records are committed in `validation/browser-check-results.json`.

### Fixture comparison

20 feedback sentences written for this project, each analysed on its own against an expected label chosen when the sentence was written:

| Signal | Agreement | Disagreements |
| --- | --- | --- |
| Evidence link (sentence model with fixed rules) | 17 of 20 | 3 |
| Concrete detail (fixed rules) | 20 of 20 | 0 |
| Next step (fixed rules) | 20 of 20 | 0 |
| Tone (fixed rules) | 20 of 20 | 0 |

The three evidence-link disagreements stay in the record rather than being hidden. Two comments written to be evidence-linked and actionable are rated as partial links at 0.47 and 0.49 against the sentences they refer to. One speculative comment is rated as a partial link at 0.54 although its expected label is no clear link. This is the main weakness of judging evidence by sentence similarity, and the reason every score is shown next to its sentence pair. Full records are committed in `validation/fixture-results.json`.

These fixtures are a small check that the thresholds behave as intended. They are not a benchmark, they were written by the same team that built the system, and they do not measure real-world accuracy.

## Known limitations

- Sentence embeddings measure how related two sentences are. A comment can be related to an artifact sentence and still be wrong, unfair or incomplete. That is why every score is shown next to its sentence pair.
- A similarity value can move by a few hundredths when the rest of the draft changes. The quantized runtime embeds sentences in batches that are padded to a common length, so a sentence's vector depends a little on which sentences are placed beside it. In the recorded browser run, the 20 validation fixtures analysed as one draft differed by as much as 0.019 from the same fixtures analysed one at a time. No link label changed, but 5 of the 20 comments were pointed at a different artifact sentence.
- The rules for concrete detail, next step and tone use fixed English word lists. They miss phrasing they do not know and they work best on the kind of short, plainly written feedback the practice artifacts invite.
- Issue coverage exists only for the three practice scenarios (Fertilizer and Bean Growth, The New Library Ordinance, and The Crashing Study Timer). LinkBack never invents an issue bank for pasted text.
- An explicit sentence citation (such as "sentence 7" or "sentences 4 and 6") counts as at least a partial link even when the raw similarity is low; the raw similarity is always shown beside the label as a separate reading.
- The model reads each sentence on its own. It does not check whether the artifact is correct, and it does not detect contradictions between sentences.
- Very long sentences are embedded in pieces, which can blur their link.
- Feedback is limited to 4,000 characters and an artifact to 12,000. Longer text is refused rather than cut.
- No classroom trial has been run. Nothing in this project is a measured learning outcome.

## AI assistance disclosure

This project was built with AI assistance during the hackathon. An AI coding agent wrote the application code, the tests, the verification scripts, the practice content and a first draft of the documentation, working from a written specification supplied by the submitter. The sentence model and the inference runtime are third-party open-source components and are used as distributed. No generative model is part of the product.

## How to run it locally

Any static file server works. One with no dependencies is included:

```sh
node scripts/serve.mjs . 8080
```

Then open `http://127.0.0.1:8080/`.

### Tests

```sh
node --test tests/
```

### Browser verification

```sh
node scripts/browser-check.mjs
```

## Licenses

The LinkBack application code is released under the MIT License. The vendored model and runtime files keep their own licenses and are listed in `vendor/NOTICES.md`.
