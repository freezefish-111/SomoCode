# SomaCoder-4B

SomoCode's bundled local coding model: **Qwen3.5-4B**, Q4_K_M quantized by Unsloth,
configured with a SomoCode coding-agent prompt and local-optimized runtime defaults.

- **File:** `SomaCoder-4B-Q4_K_M.gguf` (2,740,937,888 bytes)
- **Source weights:** `unsloth/Qwen3.5-4B-GGUF` → `Qwen3.5-4B-Q4_K_M.gguf`
- **Base model:** `Qwen/Qwen3.5-4B` (Apache-2.0)
- **SHA-256:** see `manifest.json`
- **Provenance:** SomoCoder-4B is a repackaged Qwen3.5-4B distribution with a system
  prompt/Modelfile — not a separately trained model. See `NOTICE.md` for details.

## Using it

SomoCode starts the bundled `llama-server` (llama.cpp) automatically on first send
and serves the model at a local OpenAI-compatible endpoint. No API key or network
connection is needed.

You can also load the same weights with Ollama:

```powershell
cd resources\models\SomaCoder-4B
ollama create somacoder-4b -f Modelfile
ollama run somacoder-4b
```

## Local performance notes (CPU)

- First response can take roughly 30–60 seconds on a 12-core desktop CPU because the
  full agent prompt and tool schema are processed in one pass; follow-up turns reuse
  the cached prompt and are much faster.
- The model's thinking pass is disabled unless Settings → Models → **Reasoning effort**
  is set to **High**. Qwen3.5 thinking tokens are expensive on CPU.
- Active skills are condensed for the local model to keep the prompt compact. API
  models receive the full skill texts.
- `llama-server` supports GPU offload if you supply a GPU-enabled runtime and set
  GPU layers in Settings.

## Upstream files

`LICENSE`, `LICENSE-Qwen3.5-4B.txt`, `UPSTREAM_Qwen3.5-4B_README.md`,
`UPSTREAM_Qwen3.5-4B_config.json`, and `UPSTREAM_Unsloth_GGUF_README.md` are included
for attribution and license compliance.
