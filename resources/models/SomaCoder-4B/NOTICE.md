# SomoCoder-4B — Model Notice & Provenance

**SomoCoder-4B is not a model trained from scratch by the SomoCode project.**

It is a pre-configured distribution of **Qwen3.5-4B**, repackaged for SomoCode with
an agent system prompt, a Modelfile, and carefully chosen runtime defaults.

| Item | Value |
| --- | --- |
| Bundled model name | SomaCoder-4B |
| Bundled weights file | `SomaCoder-4B-Q4_K_M.gguf` |
| Base model | [Qwen/Qwen3.5-4B](https://huggingface.co/Qwen/Qwen3.5-4B) (Qwen team) |
| Quantized GGUF source | [unsloth/Qwen3.5-4B-GGUF](https://huggingface.co/unsloth/Qwen3.5-4B-GGUF), file `Qwen3.5-4B-Q4_K_M.gguf` |
| Quantization | Q4_K_M (Unsloth dynamic GGUF, file type 15) |
| Architecture | `qwen35` (hybrid attention, 32 blocks, embedding 2560) |
| Native context length | 262,144 tokens (SomoCode defaults to 8,192) |
| File size | 2,740,937,888 bytes (2.55 GiB) |
| Parameter scale | ~4 billion |
| Weights license | Apache License 2.0 — see `LICENSE` / `LICENSE-Qwen3.5-4B.txt` |

## What “SomoCoder” adds

- A dedicated coding-agent system prompt (workspace-aware tool use, edit discipline,
  verification habits, six-language replies) applied by the SomoCode desktop app.
- An Ollama-compatible `Modelfile` for use outside the app.
- Local-model runtime tuning: Q4_K_M is the quality-oriented portable default, and
  SomoCode disables the model's long thinking pass unless “Reasoning effort” is set
  to **High**, keeping CPU responses practical.

No weight fine-tuning, distillation, or other modification of the Qwen3.5-4B weights
was performed. The GGUF file is the upstream Unsloth quantization, renamed. Any
benchmark or quality statement about Qwen3.5-4B applies to this bundle as-is, subject
to quantization effects.

## Smaller MSI variant

Windows Installer packages have a hard 2 GB package limit. The portable/unpacked
release ships the full **Q4_K_M** weights above; the MSI installer ships the smaller
**UD-IQ2_M** quantization from the same Unsloth repository (`Qwen3.5-4B-UD-IQ2_M.gguf`,
renamed `SomaCoder-4B-UD-IQ2_M.gguf`, 1,759,997,088 bytes / 1.64 GiB, SHA-256
`cb4c45ca42c0d7777667e94e3963f8e59e939b3665098328ce601feb5be129c1`) so the installer stays
a single offline file. Both variants run the same agent prompt, tools, skills, and UI,
and the MSI variant is more heavily quantized (lower local quality, especially on
smaller or non-English codebases). For the highest local response quality, use the
portable package or replace the model file with any compatible `.gguf`.

## Upstream files included

- `LICENSE` / `LICENSE-Qwen3.5-4B.txt` — Apache License 2.0 from `Qwen/Qwen3.5-4B`.
- `UPSTREAM_Qwen3.5-4B_README.md` — model card from `Qwen/Qwen3.5-4B`.
- `UPSTREAM_Qwen3.5-4B_config.json` — upstream configuration metadata.
- `UPSTREAM_Unsloth_GGUF_README.md` — quantization notes from `unsloth/Qwen3.5-4B-GGUF`.

The SomoCode application source is licensed separately under the MIT License (see
the repository root).
