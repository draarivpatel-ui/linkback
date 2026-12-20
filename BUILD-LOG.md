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
