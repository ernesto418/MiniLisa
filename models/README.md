# models/

The models are not stored in Git because of their size. Place them here before `npm run build`; the build copies them to `dist/modelos/`.

```
models/
  busqueda/                  semantic search (multilingual-e5-small, ONNX int8)
    model_quantized.onnx
    tokenizer.json
    tokenizer_config.json
    config.json
    special_tokens_map.json
  ia/                        AI answers (optional)
    Qwen3-0.6B-Q4_K_M.gguf   (or any other .gguf model)
```

Sources and licenses: see the main README → "Models". To check the files: `npm run verify-models`.
