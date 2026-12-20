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
