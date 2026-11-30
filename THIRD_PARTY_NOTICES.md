# Third-party components

## Included in `dist/RAG-Notas.html` and `dist/modelos/runtime/`

| Component | Used for | License |
|---|---|---|
| [Transformers.js](https://github.com/huggingface/transformers.js) (Hugging Face) | running the embedding model | Apache License 2.0 |
| [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (Microsoft) | engine for the embedding model | MIT |
| [wllama](https://github.com/ngxson/wllama) | running the language model | MIT |
| [llama.cpp](https://github.com/ggml-org/llama.cpp) (included in wllama) | engine for the language model | MIT |
| [PDF.js](https://github.com/mozilla/pdf.js) (Mozilla) | reading PDFs | Apache License 2.0 |

Build-only: [esbuild](https://github.com/evanw/esbuild) (MIT) and [ESLint](https://github.com/eslint/eslint) (MIT).

## Models (not included in the repository)

| Model | Used for | License | SHA-256 of the tested version |
|---|---|---|---|
| [multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small) (intfloat), ONNX int8 | semantic search | MIT | `model_quantized.onnx`: `f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193` |
| [Qwen3-0.6B](https://huggingface.co/Qwen/Qwen3-0.6B) (Qwen), GGUF Q4_K_M | AI answers | Apache License 2.0 | `Qwen3-0.6B-Q4_K_M.gguf`: `ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a` |

Anyone distributing `dist/` with the models must include this file.
