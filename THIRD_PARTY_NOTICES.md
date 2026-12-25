# Third-Party Notices

SomoCode is MIT-licensed (see `LICENSE`). It bundles, downloads, or depends on the
following third-party components. Their licenses apply to those components.

## Bundled model — SomaCoder-4B

**SomaCoder-4B is not a model trained from scratch by SomoCode.** It is a repackaged
distribution of **Qwen3.5-4B** with a SomoCode coding-agent prompt/modelfile.

| Component | Source | License |
| --- | --- | --- |
| Qwen3.5-4B model weights (base model) | [Qwen/Qwen3.5-4B](https://huggingface.co/Qwen/Qwen3.5-4B) | Apache-2.0 (`resources/models/SomaCoder-4B/LICENSE`) |
| GGUF quantization (Q4_K_M, UD-IQ2_M) | [unsloth/Qwen3.5-4B-GGUF](https://huggingface.co/unsloth/Qwen3.5-4B-GGUF) | Apache-2.0 (derived from Qwen3.5-4B) |

Full provenance, hashes, and the distinction between the portable (Q4_K_M) and MSI
(UD-IQ2_M) quantizations are documented in
`resources/models/SomaCoder-4B/NOTICE.md` and `manifest.json`.

## Bundled local runtime — llama.cpp

| Component | Source | License |
| --- | --- | --- |
| llama.cpp b13435 (`llama-server.exe`, DLLs) | [ggml-org/llama.cpp](https://github.com/ggml-org/llama.cpp) | MIT (`resources/runtime/llama/LICENSE-llama.cpp.txt`) |
| LLVM OpenMP runtime (`libomp.dll`) | [LLVM](https://llvm.org/) | Apache-2.0 with LLVM Exceptions (`resources/runtime/llama/LICENSE-LLVM-OpenMP`) |

The runtime is fetched by `scripts/fetch-runtime.mjs` from the official llama.cpp
release `llama-b13435-bin-win-cpu-x64.zip` and pruned to the files `llama-server`
needs.

## Application framework

| Component | Source | License |
| --- | --- | --- |
| Electron 45 | [electron/electron](https://github.com/electron/electron) | MIT; bundles Chromium (BSD-style and other licenses) and Node.js (MIT) |
| Chromium / Node.js | Electron distribution | See `LICENSE.electron.txt` and `LICENSES.chromium.html` generated inside the packaged app |

## Fonts (bundled in the renderer)

| Component | Source | License |
| --- | --- | --- |
| Inter (variable) | [rsms/inter](https://github.com/rsms/inter) via `@fontsource-variable/inter` | SIL Open Font License 1.1 |
| JetBrains Mono (variable) | [JetBrains/JetBrainsMono](https://github.com/JetBrains/JetBrainsMono) via `@fontsource-variable/jetbrains-mono` | SIL Open Font License 1.1 |

## Open-source libraries

Bundled into the renderer or used at build time (all via npm):

| Library | License |
| --- | --- |
| React, React DOM | MIT |
| Zustand | MIT |
| lucide-react (Lucide icons) | ISC |
| react-markdown, remark-gfm, rehype-highlight | MIT |
| highlight.js | BSD-3-Clause |
| Vite, @vitejs/plugin-react | MIT |
| TypeScript | Apache-2.0 |
| electron-builder | MIT |
| sharp (libvips) | Apache-2.0 (libvips: LGPL-3.0) |

## Application icons

The SomoCode icon set (`resources/icon.svg`, `resources/icon.png`, `build/`) is original
artwork created for this project and is covered by the project's MIT License.

## Web chat bridge & external services

SomoCode's optional web chat bridge (Settings → Cloud & Web) is original code that
controls a locally launched Microsoft Edge / Google Chrome window through the public
Chrome DevTools Protocol. It does not bundle or copy source code from
[EAgent](https://github.com/YaoGaoChaoLe/EAgent) (GPL-3.0); only the general idea of
using a web chat page as a coding backend was inspired by that project.

- **Microsoft Edge / Google Chrome** are not bundled. If installed on the machine they
  are launched as separate processes with a dedicated user-data directory and a local
  debugging port. Their own licenses apply.
- **DeepSeek** (`https://chat.deepseek.com`, the default web chat URL) and any other
  web chat provider you configure are third-party services governed by their own terms
  of service and privacy policies. Automating a consumer web chat may violate those
  terms; enabling the bridge is opt-in, gated by a risk notice, and done at your own
  risk with your own account. SomoCode is not affiliated with or endorsed by DeepSeek.
- No credential is read, exported, or stored by SomoCode for the web bridge; the
  browser's own profile directory stores the session.

## Acknowledgements

SomoCode is inspired by the open-source coding-agent experience of OpenCode and the
broader local-LLM community (llama.cpp, Ollama, Qwen, Unsloth). It is an independent
project and is not affiliated with or endorsed by any of them. Some agent-workbench
ideas (Plan/Build modes, workspace checkpoints, web page reading, and the web chat
bridge) were inspired by the [EAgent](https://github.com/YaoGaoChaoLe/EAgent) project
(GPL-3.0); all SomoCode implementations are original code.
