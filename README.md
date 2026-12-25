# SomoCode

**A warm, local-first AI coding workspace for Windows.**  
Built with Electron, React and TypeScript, SomoCode ships with a bundled coding-agent model, and can also drive your own API keys, local [Ollama](https://ollama.com) models, and any `.gguf` files on disk.

![SomoCode chat workspace](docs/screenshot.png)

## Highlights

- **Local-first & private by default** — the bundled **SomaCoder-4B** model and a pruned `llama.cpp` CPU runtime are included; no account, API key, or internet connection is needed for local chats. There is no SomoCode cloud backend and no telemetry.
- **Bring your own models** — OpenAI, Anthropic, Google Gemini, DeepSeek, OpenRouter, Groq, xAI and Mistral presets, plus unlimited custom OpenAI-compatible or Anthropic-compatible providers. Add your own API keys, test the connection, and fetch the model list. A dedicated **My Cloud API** card in **Settings → Cloud & Web** points SomoCode at your own endpoint in one place.
- **Web chat bridge (opt-in, EAgent-style)** — drive a logged-in web chat (default DeepSeek) in a dedicated Edge/Chrome window through the Chrome DevTools Protocol and use it as a model, including the full tool/approval loop. Disabled by default and gated behind a risk notice; see [Web chat bridge](#web-chat-bridge-opt-in) below.
- **Ollama & GGUF discovery** — auto-discovers locally installed Ollama models (configurable URL and refresh interval) and scans folders (including deep scans) for `.gguf` files, reading each file's real architecture, parameter count, quantization, and context length from GGUF metadata. GGUF models run on the bundled `llama-server` runtime.
- **A real workspace agent** — streaming chat with visible reasoning, tool calling with Markdown diffs, and approval prompts:
  - `read_file`, `write_file`, `edit_file`, `list_files`, `search_files`, `run_command`, `fetch_url`, `save_snapshot`, `list_snapshots`
  - Permission modes: **Ask**, **Auto-edit**, **Full-auto**, **Read-only**
  - Per-session workspace selection, project list, step limit, command timeout, and workspace-boundary protection
- **Plan & Build modes** — switch any session between **Build** (full tools) and **Plan** (read-only research: inspect files and the web, then produce an implementation plan without touching the workspace). The mode is saved per session and shown in the chat header.
- **Workspace snapshots** — checkpoint a project at any moment and later review changes as a line diff, restore the checkpoint, or delete it. Restores first save a safety snapshot of the current state, and the agent can create checkpoints itself with `save_snapshot`.
- **Read the web** — the `fetch_url` tool fetches public http(s) pages for the agent, converts HTML to readable text, strips scripts/styles, and truncates long pages.
- **Custom skills** — eight built-in Markdown skills (code review, debugging, docs, explain, git workflow, refactoring, security review, testing) plus your own skills with full CRUD, enable/disable toggles, import from Markdown/text files, and restore-built-ins.
- **Six languages** — 简体中文, 繁體中文, 日本語, English, 한국어, Deutsch — covering the entire UI, onboarding, and messages.
- **Deep settings** — dark/light/system themes, accent colours, font scale, compact mode, send shortcut, reasoning visibility, auto-title, sampling parameters, reasoning effort, context size, CPU threads / GPU layers, keep-loaded idle timer, custom runtime path, scan behaviour, permission modes, step/time limits, data export, and update checks.
- **Original desktop experience** — frameless custom title bar, warm editorial design, bundled Inter + JetBrains Mono variable fonts, onboarding wizard, keyboard shortcuts, and an in-app update checker that reads GitHub releases.

## Bundled model — SomaCoder-4B

> **Provenance note:** SomaCoder-4B is **not** a model trained from scratch by this project. It is a repackaged distribution of **Qwen/Qwen3.5-4B** (Apache-2.0), quantized to GGUF by Unsloth, renamed and paired with a SomoCode coding-agent prompt, a `Modelfile`, and local-model runtime defaults. No weight fine-tuning was performed.

| | Portable / unpacked package | MSI installer |
| --- | --- | --- |
| Weights file | `SomaCoder-4B-Q4_K_M.gguf` | `SomaCoder-4B-UD-IQ2_M.gguf` |
| Quantization | Q4_K_M (Unsloth dynamic) | UD-IQ2_M (Unsloth dynamic) |
| Size | 2,740,937,888 bytes (2.55 GiB) | 1,759,997,088 bytes (1.64 GiB) |
| SHA-256 | `00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4` | `cb4c45ca42c0d7777667e94e3963f8e59e939b3665098328ce601feb5be129c1` |
| Why | Best local quality | Windows Installer packages cannot exceed 2 GB, so the MSI ships the smaller quantization to stay a single offline file |

Both variants share the same app, agent prompt, tools, skills, and bundled `llama.cpp` runtime. See [`resources/models/SomaCoder-4B/NOTICE.md`](resources/models/SomaCoder-4B/NOTICE.md), `manifest.json`, `Modelfile`, and the upstream license/README files in that folder for full attribution.

## Getting started (from source)

Requirements: Windows 10/11 x64, Node.js 22+ (tested on Node 24), npm, and ~12 GB of free disk space for dependencies, models, and build artifacts. GPU offload is optional; the bundled runtime is CPU-only.

```powershell
npm install

# Fetch the pruned llama.cpp runtime into resources/runtime/llama
npm run fetch:runtime

# Fetch the bundled model weights (multi-GB, resumable, SHA-256 verified)
npm run fetch:model                        # Q4_K_M -> portable default
npm run fetch:model -- --variant UD-IQ2_M  # smaller quant -> used by the MSI

npm run build   # renderer (Vite) + main/preload (tsc)
npm start       # launch Electron with the built app
```

Notes:

- If the Electron binary did not download during `npm install`, run
  `$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'; node node_modules/electron/install.js`.
- `fetch:model` uses `https://hf-mirror.com` by default; override with `HF_MIRROR` or `HF_ENDPOINT`.
- `fetch:runtime` downloads the official `llama.cpp` `b13435` Windows CPU archive; override with `LLAMA_RUNTIME_URL`.
- For renderer hot-reload during development, run `npm run build:electron` once, start `npm run dev:renderer`, then launch a second terminal with
  `$env:VITE_DEV_SERVER_URL='http://localhost:5173'; npm start`.

## Packaging

```powershell
npm run pack:dir   # portable: release/win-unpacked/ + release/SomoCode-Portable-1.0.0-x64.zip (Q4_K_M)
npm run pack:msi   # installer: release/SomoCode-Setup-1.0.0-x64.msi (UD-IQ2_M)
```

- `release/win-unpacked/` contains `SomoCode.exe` and the `resources/` folder (`app.asar`, `models/`, `runtime/`, `skills/`, `icon.png`). Distribute the folder as-is or use the generated zip.
- `release/SomoCode-Setup-1.0.0-x64.msi` is an assisted Windows Installer wizard (per-user or per-machine install, install-folder picker, desktop and Start Menu shortcuts, run-after-finish). It bundles the smaller **UD-IQ2_M** weights because Windows Installer packages are limited to 2 GB. The MSI build is staged in `release/msi-build/` and the finished `.msi` is moved into `release/`, so it never overwrites the portable `win-unpacked` folder.
- The unpacked `portable` folder can be upgraded to Q4_K_M (or any compatible `.gguf`) at any time by replacing the `.gguf` in `resources\models\SomaCoder-4B\` — the app auto-detects `SomaCoder-4B-*.gguf`.
- On restricted networks set `ELECTRON_MIRROR` and `ELECTRON_BUILDER_BINARIES_MIRROR` (for example to `https://npmmirror.com/mirrors/electron/` and `https://npmmirror.com/mirrors/electron-builder-binaries/`) before packaging.
- Release builds are unsigned; Windows SmartScreen may warn about downloaded binaries.

## Features in detail

### Chat & agent workspace

- Create, rename, search/pin, and delete sessions; each session remembers its own model and active skills (or inherits the global set).
- Choose a workspace folder per session, or pick from saved projects; a default `Documents\SomoCode Projects` folder is created on first launch.
- Streaming responses with collapsible reasoning, syntax-highlighted Markdown/GFM, copy buttons, and per-tool timing.
- Tool calls render as cards with arguments, results, and inline diffs. Sensitive actions show an approval bar with **Allow once / Always allow / Deny**.
- **Plan/Build switch** in the composer: Plan mode offers only read-only tools (`read_file`, `list_files`, `search_files`, `fetch_url`) and asks the model for a concrete plan; Build mode unlocks edits and shell commands.
- **Snapshots menu** in the composer: create a checkpoint, review added/modified/deleted files with line diffs, restore (with an automatic pre-restore backup), or delete snapshots.
- Stop generation at any time; stale runs are aborted when deleting a session.

### Models page

- One list for **Bundled**, **GGUF**, **Ollama**, **API**, and (when enabled) **Web chat** models, with capability badges, metadata, and quick-start actions.
- Start/stop the local `llama-server` runtime, watch its status and errors, and see the active port and model.
- Add GGUF folders, trigger scans/deep scans, and refresh Ollama discovery.
- **API providers tab:** manage built-in and custom providers — display name, OpenAI-compatible or Anthropic-compatible protocol, base URL, API key, model list, test connection, fetch available models, and enable/disable.

### Skills

- Built-in skills live in `resources/skills/`; user skills and overrides are stored in `%APPDATA%\SomoCode\skills\`.
- Create/edit skills in the app with name, description, tags, and Markdown instructions; import existing files; reset built-ins at any time.
- Active skills are injected into the agent system prompt. For local models the guidance is condensed to keep CPU prompts practical; API models receive the full text.

### Settings

- **General:** language, send shortcut, auto-title, update checks.
- **Appearance:** theme (dark / light / system), accent colour, font scale, compact mode, reasoning visibility, live preview.
- **Models & runtime:** default model, Ollama URL and refresh interval, startup/deep scan toggles, GGUF scan depth, custom runtime path, context size (default 8192), max reply tokens, temperature, top-p, reasoning effort, CPU threads, GPU layers, keep-loaded minutes.
- **Cloud & Web:** one-click **My Cloud API** endpoint setup (OpenAI/Anthropic format, Base URL, key, model IDs, Save & test) and the opt-in **web chat bridge** (URL, browser path, debug port, profile folder, reply timeout, send delay, live status, open chat window / check sign-in / stop browser).
- **Permissions:** default permission mode (Ask / Auto-edit / Full-auto / Read-only), workspace-boundary override, max agent steps, command timeout.
- **Data & about:** open data / skills / snapshots / logs folders, export or clear sessions, reset settings, version and GitHub links, check for updates.

### My Cloud API

**Settings → Cloud & Web → My Cloud API** stores a provider with id `my-cloud-api` (name `My Cloud API`) using the same encrypted vault and connection tester as **Models → API Providers**:

1. Pick **OpenAI-compatible** or **Anthropic-compatible**.
2. Enter the Base URL, for example `https://api.deepseek.com/v1` or your relay/proxy endpoint.
3. Optionally paste an API key (encrypted with Windows DPAPI; leave blank to keep the saved key; remove it any time).
4. List model IDs separated by commas, for example `deepseek-chat, deepseek-reasoner`.
5. Click **Save cloud API** or **Save & test connection**. The models appear in the model picker as `api:my-cloud-api:<model>` and can also be managed or disabled under **Models → API Providers**.

### Web chat bridge (opt-in)

Inspired by the [EAgent](https://github.com/YaoGaoChaoLe/EAgent) project's idea of using a web chat page as a coding backend. SomoCode's implementation is original code written from scratch against the public Chrome DevTools Protocol (CDP); no EAgent (GPL-3.0) source code is copied or linked.

- **Disabled by default.** Enabling it the first time requires confirming a risk notice (remembered locally as `somo.webBridgeAck`).
- **How it works:** SomoCode launches a separate Edge/Chrome window with a dedicated profile folder (`%APPDATA%\SomoCode\web-bridge-profile\` by default) and a local debugging port (default `47391`), navigates to the configured chat URL (default `https://chat.deepseek.com`), sends the prompt through the page's input box, and reads the streamed reply from the DOM. It reuses the same agent loop, tool approval cards, Plan/Build modes, and workspace tools; tools are requested through a plain-text `somo-tool` JSON block in the prompt, so tool calling is less reliable than a native API.
- **Sign-in:** click **Open chat window**, sign in once in that window, then click **Check sign-in**. The profile persists between launches, so later sessions are usually already signed in.
- **Controls:** web chat URL, browser executable (auto-detects Edge/Chrome if empty), debug port, profile folder, reply timeout (30–1800 s), and send delay (0–10000 ms, default 800 ms to reduce request rate).
- **Model entry:** once enabled, **DeepSeek Web** (`web:deepseek`) appears in the model picker and Models page.

> **Risk & terms-of-service warning:** automating a consumer web chat may violate that service's terms of service, and your account could be rate-limited, suspended, or banned. The bridge is intended only for use with your own account and at your own risk. SomoCode is not affiliated with or endorsed by DeepSeek or EAgent. Do not remove the send delay or use the bridge for high-volume automated traffic.

### Languages

The UI ships complete translations for `zh-CN`, `zh-TW`, `ja`, `en`, `ko`, and `de`. On first run the language is chosen from the system locale and can be changed at any time in Settings or onboarding.

## Local model performance notes

- `llama-server` runs on CPU by default with an 8192-token context to keep memory and prompt-processing time reasonable. On a 12-core Xeon test machine without GPU offload, prompt processing is roughly 55–60 tokens/sec and generation roughly 6–7 tokens/sec.
- The first message of a session takes tens of seconds because the agent prompt and tool schemas are processed in one pass; later turns reuse the KV cache and are much faster.
- Qwen3.5's thinking pass is disabled for the bundled/GGUF local models unless **Settings → Models → Reasoning effort** is set to **High**. This keeps CPU responses direct and practical.
- To speed things up, lower context size or the number of active skills, or supply a GPU-enabled `llama-server` build via **Custom runtime path** and raise **GPU layers**.
- API models and Ollama are unaffected by these local-runtime defaults.

## Project structure

```text
electron/
  main.ts                 Electron main process, IPC, window, updater check
  preload.ts              contextBridge API surface
  lib/
    agent.ts              Agent loop, approvals, context budgeting
    llm.ts                Streaming clients (OpenAI-compatible + Anthropic)
    models.ts             Unified model registry (bundled/GGUF/Ollama/API/Web)
    webbridge.ts          Opt-in CDP web chat bridge (browser lifecycle, send/receive, tool-block parser)
    gguf.ts               GGUF header/metadata parser
    ollama.ts             Ollama discovery
    runtime.ts            llama-server lifecycle
    skills.ts             Built-in + user skills
    snapshots.ts          Workspace checkpoints (create/list/diff/restore)
    sessions.ts           Sessions & projects persistence
    settings.ts           Settings, providers, DPAPI-encrypted secrets vault
    tools.ts              Workspace tools + permissions + glob/regex search
    paths.ts, jsonStore.ts, logger.ts
shared/                   Types, defaults, provider presets
src/
  components/             Chat, composer, snapshot manager, model picker, sidebar, onboarding, UI kit
  pages/                  Models, Skills, Settings
  store/                  Zustand app store
  i18n/                   Six locale files
  styles/                 Design system CSS
resources/
  models/SomaCoder-4B/    Weights (fetched), manifest, Modelfile, notices, upstream docs
  runtime/llama/          Pruned llama.cpp runtime (fetched)
  skills/                 Built-in Markdown skills
scripts/                  Icon generation, fetch-model, fetch-runtime, build-msi
tests/                    Node test runner suites
```

## Data locations & privacy

- App data: `%APPDATA%\SomoCode\` — `settings.json`, `providers.json`, `secrets.json`, `sessions.json`, `projects.json`, `skills\`, `snapshots\`, `logs\`, `web-bridge-profile\` (optional, only when the web chat bridge is enabled), window state.
- API keys are encrypted at rest with Electron `safeStorage` (Windows DPAPI) and never logged; IPC only exposes whether a key exists.
- Chat requests go directly from your machine to the provider or local runtime you chose. There is no SomoCode backend.
- The web chat bridge (when enabled) runs a local browser window you control; conversations with the web chat service go directly between that browser and the service, and the reply text is read locally via CDP. No credentials are read or stored by SomoCode itself.
- The update checker only calls `https://api.github.com/repos/freezefish-111/SomoCode/releases/latest` (and can be disabled in Settings).

## Verification

```powershell
npm run typecheck   # renderer + electron TypeScript projects
npm test            # 29 tests: GGUF parsing, skills, tools/permissions, snapshots/diffs, context budgeting, web bridge protocol
```

## Acknowledgements

SomoCode's interfaces and workflows were designed independently, but a few agent-workbench ideas were inspired by other open-source projects. In particular, Plan/Build modes, workspace checkpoints with diff review, web page reading, and the opt-in web chat bridge follow concepts seen in the [EAgent](https://github.com/YaoGaoChaoLe/EAgent) project (GPL-3.0). EAgent is an EasyLanguage (`.e`/`.ec`) desktop application; SomoCode's implementations are original TypeScript code and share no source with it. DeepSeek, EAgent, and all other product names are trademarks of their respective owners; SomoCode is not affiliated with or endorsed by them.

## License

SomoCode application source is released under the [MIT License](LICENSE).
Bundled models, the llama.cpp runtime, Electron, fonts, and npm libraries remain under
their respective licenses — see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and
[`resources/models/SomaCoder-4B/NOTICE.md`](resources/models/SomaCoder-4B/NOTICE.md).
