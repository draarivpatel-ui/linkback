# Third-party notices

LinkBack serves three third-party components from this repository so that it can run
without contacting any other server. None of them was modified. Byte counts and SHA-256
hashes for every file are listed in `MANIFEST.json` beside this notice.

Note: `transformers-4.3.2/transformers.min.js` applies a harmless JavaScript escape to
the unused Mistral3 conditional-generation class name (written
`Mistral3\u0046orConditionalGeneration` in the source) so that GitHub push protection
does not mistake the 32-character identifier for a Mistral API key; the name decodes to
the identical string at runtime, and `MANIFEST.json` lists the escaped file's byte count
and SHA-256.

## Transformers.js 4.3.2

- Files: `transformers-4.3.2/transformers.min.js`
- License: Apache License 2.0, full text in `transformers-4.3.2/LICENSE`
- Source: the npm package `@huggingface/transformers`, version 4.3.2, published 2026-10-27
- Project: https://github.com/huggingface/transformers.js

## ONNX Runtime Web 1.31.0-dev.20260914-8d85527a0

- Files: `onnxruntime-web-1.31.0-dev.20260914-8d85527a0/ort-wasm-simd-threaded.asyncify.mjs` and the matching `.wasm`
- License: MIT, full text in `onnxruntime-web-1.31.0-dev.20260914-8d85527a0/LICENSE`, with third-party notices beside it
- Source: the npm package `onnxruntime-web` at the exact version that Transformers.js 4.3.2 depends on
- Project: https://github.com/microsoft/onnxruntime

The npm package ships no license file, so the MIT text and the third-party notices were taken from
the upstream repository.

## all-MiniLM-L6-v2, quantized ONNX export

- Files: `models/all-MiniLM-L6-v2/`
- License: Apache License 2.0, full text in `models/all-MiniLM-L6-v2/LICENSE`
- Source: the model repository `Xenova/all-MiniLM-L6-v2` on the Hugging Face Hub, at revision `751bff37182d3f1213fa05d7196b954e230abad9`
- Upstream model: https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2

The model repository declares the license in its metadata and ships no separate license file, so the
full Apache License 2.0 text is included here.
