# Ghost 👻

**An open-source AI coding agent for Android and Termux (ARM64) — built for long-running terminal sessions, KV-prefix cache efficiency, and verifiable standalone releases.**

[![Release](https://img.shields.io/github/v/release/bello6234/ghost-agent?label=release)](https://github.com/bello6234/ghost-agent/releases/latest)
[![CI](https://github.com/bello6234/ghost-agent/actions/workflows/ghost-build.yml/badge.svg?branch=ghost-rebrand)](https://github.com/bello6234/ghost-agent/actions/workflows/ghost-build.yml)
[![Platform](https://img.shields.io/badge/platform-Android%20%7C%20Termux%20ARM64-3DDC84)](https://github.com/bello6234/ghost-agent/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Built with Bun](https://img.shields.io/badge/runtime-Bun%201.3.14-black)](https://bun.sh)
[![Issues](https://img.shields.io/github/issues/bello6234/ghost-agent)](https://github.com/bello6234/ghost-agent/issues)

Ghost is an MIT-licensed fork of [OpenCode](https://github.com/anomalyco/opencode) (originally `sst/opencode`) built as a lightweight **Termux coding agent** and **ARM64 AI CLI**. It inherits OpenCode's TUI, MCP, and LSP architecture while adding standalone `linux-arm64-musl` packaging, source-level context and compaction controls, and verifiable CI release tooling—no laptop or PRoot container required.

- **Who it's for:** Developers who want to read, edit, and debug code directly on an Android phone inside Termux (`aarch64`).
- **Why choose Ghost on Termux:** Standalone ARM64 musl releases paired with KV-prefix cache hygiene, clamped `48K / 64K` compaction defaults, anti-loop guards, post-hook tool capping, and optional NVIDIA compaction offloading with main-model fallback.
- **Supported devices & architectures:** **Android / Termux (`aarch64` / ARM64)** is the primary tested and supported platform. Other OS/arch targets exist from upstream but are untested in this fork.
- **Install in minutes:** See [Installation (Android / Termux ARM64)](#installation-android--termux-arm64) (latest published release: `v0.1.2-termux`; note that GitHub Artifact Attestations apply only to newer CI-built artifacts, not retroactively to `v0.1.0–v0.1.2`).

> [!NOTE]
> Ghost inherits OpenCode's TUI, MCP, and LSP subsystems, **but** individual external MCP servers and language servers on Android/Termux require separate device testing and dependencies. Ghost does **not** sandbox tool execution—see [Security](#security).

---

## Contents

- [Why Ghost exists](#why-ghost-exists)
- [Main features](#main-features)
- [Ghost vs. stock OpenCode](#ghost-vs-stock-opencode)
- [Architecture overview](#architecture-overview)
- [Platform compatibility](#platform-compatibility)
- [Installation (Android / Termux ARM64)](#installation-android--termux-arm64)
- [First-run tutorial](#first-run-tutorial)
- [Provider configuration](#provider-configuration)
- [Configuration reference](#configuration-reference)
- [Environment variables](#environment-variables)
- [Usage examples](#usage-examples)
- [Benchmarks](#benchmarks)
- [Building from source](#building-from-source)
- [Troubleshooting](#troubleshooting)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [Security](#security)
- [License and attribution](#license-and-attribution)

---

## Why Ghost exists

Running an AI coding agent directly on an Android phone in Termux—without a laptop, remote VM, or external proxy—surfaces three practical problems:

1. **Packaging:** Upstream does not ship a standalone Termux ARM64 release with the musl loader and runtime libraries required on Android Bionic.
2. **Token and KV-cache waste:** Dynamic system prompts, fluctuating MCP tool ordering, in-place message mutations, uncapped post-hook tool outputs, and accumulated `reasoning_content` break prefix caches and inflate input costs on long sessions.
3. **Compaction instability and cost:** When auto-compaction triggers too aggressively or ratchets upward after reordering tail messages, long runs burn uncached tokens or loop.

Ghost addresses all three directly in the binary and release workflow.

---

## Main features

All items below reflect behavior verified in this repository's source code:

- **Android/Termux ARM64 standalone packaging:** Prebuilt `linux-arm64-musl` binary plus required musl runtime loader, packaged with a `.sha256` checksum on GitHub Releases.
- **Deterministic KV-prefix preservation:**
  - `packages/opencode/src/session/system.ts` omits dynamic dates from environment prompts, sorts `<available_references>` with `localeCompare`, and uses compact skill indexing (`Skill.fmt(list, { verbose: false })`).
  - `packages/opencode/src/session/tools.ts` sorts MCP tools alphabetically (`localeCompare`) before serialization.
  - `packages/opencode/src/session/reminders.ts` returns a shallow copy with deduplicated synthetic parts instead of mutating historical user messages in place.
- **Context ceiling & anti-loop compaction guards:**
  - `packages/opencode/src/session/overflow.ts` and `packages/core/src/session/compaction.ts` enforce `DEFAULT_MAX_CONTEXT = 64_000` and `DEFAULT_COMPACT_AT = 48_000` (overridable via `GHOST_MAX_CONTEXT` and `GHOST_COMPACT_AT`), clamping thresholds safely.
  - `canAutoCompact` enforces a 2-turn cooldown (`MIN_TURNS_BETWEEN_COMPACTIONS = 2`), skips reordered pre-compaction tail messages (`msg.info.id <= summaryMsg.info.id`), and applies a baseline growth guard (`max(2_000, floor(threshold * 0.25))`) when the post-compaction baseline already meets or exceeds the threshold.
  - `packages/opencode/src/session/prompt.ts` avoids waking a finished text-only turn with auto-compaction and auto-continue.
  - `packages/core/src/session/compaction.ts` summary template explicitly separates edits **already written to disk** from edits **still pending** so resuming agents avoid re-applying completed edits.
- **Tool-output sanitization & shell cap:**
  - `packages/opencode/src/tool/truncate.ts` strips ANSI escape sequences, trailing spaces, and excessive blank lines via `sanitizeAndCap()`, keeping a 60% head / 40% tail window capped at `DEFAULT_MAX_TOOL_CHARS = 8_000` (`GHOST_MAX_TOOL_CHARS`).
  - `packages/opencode/src/session/tools.ts` runs `Truncate.sanitizeAndCap()` *after* `tool.execute.after` hooks so plugin hooks cannot bypass the ceiling.
  - `packages/opencode/src/tool/shell.ts` caps shell output preview metadata (`MAX_METADATA_LENGTH`) to `12_000` chars (down from `30_000`).
- **Instruction file budgeting:**
  - `packages/opencode/src/session/instruction.ts` drops deprecated `CONTEXT.md` auto-injection and caps loaded instruction files (`AGENTS.md`, `CLAUDE.md`) at `DEFAULT_MAX_INSTRUCTION_CHARS = 6_000` (`GHOST_MAX_INSTRUCTION_CHARS`).
- **Turn-scoped reasoning retention:**
  - `packages/opencode/src/provider/transform.ts` keeps interleaved reasoning fields (such as `reasoning_content`) intact for assistant messages within the active tool-call turn (`idx > lastUserIdx`, required by DeepSeek to avoid `400` errors) and sends `""` for completed older turns.
  - Setting `GHOST_DISABLE_THINKING=1` (or `true`) strips reasoning text across all assistant messages.
- **Optional free NVIDIA compaction offloading with fallback:**
  - `packages/opencode/src/session/compaction.ts` routes compaction to `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` when `NVIDIA_API_KEY` is available (overridable via `GHOST_COMPACT_MODEL` or `agent.compaction.model`).
  - `packages/opencode/src/provider/provider.ts` performs a read-only check of `~/.zshrc` and `~/.bashrc` for `NVIDIA_API_KEY` if not already set in the environment or provider config.
  - On override failure, error, or empty summary, Ghost deletes the partial assistant message (`session.removeMessage`) and retries compaction with the session's main model.
- **Additional Ghost commands:** Includes `/goal` (autonomous goal execution prompt template) and `/btw` (compact side-question prompt template) in `packages/opencode/src/command/index.ts`, plus `/swarm` and `/teamwork` orchestration commands.
- **Legacy compatibility:** `packages/opencode/src/ghost-env.ts` maps unset `OPENCODE_*` variables to `GHOST_*` at startup, and `packages/opencode/src/config/config.ts` loads both `ghost.json`/`ghost.jsonc`/`.ghost/` and legacy `opencode.json`/`opencode.jsonc`/`.opencode/`.

---

## Ghost vs. stock OpenCode

| Capability | Stock OpenCode | Ghost (`ghost-rebrand`) |
| :--- | :--- | :--- |
| **Android / Termux ARM64 release** | No official standalone Termux ARM64 tarball | Prebuilt `linux-arm64-musl` binary + loader + `.sha256` checksum |
| **Default context / compact ceiling** | Model context minus fixed buffer | Clamped `GHOST_MAX_CONTEXT=64000` / `GHOST_COMPACT_AT=48000` |
| **KV-prefix cache hygiene** | Dynamic prompt/ordering/mutation churn possible | Static env prompt, sorted refs & MCP tools, immutable reminders, compact skill index |
| **Post-hook tool output cap** | Hook output can exceed truncation cap | `Truncate.sanitizeAndCap()` runs after `tool.execute.after` (default `8000` chars) |
| **Instruction file budget** | Loads `CONTEXT.md` (deprecated) and uncapped files | Drops `CONTEXT.md`; caps files at `6000` chars (`GHOST_MAX_INSTRUCTION_CHARS`) |
| **Older-turn `reasoning_content`** | Re-sent on historical assistant turns | Sent only for active tool-call turn; `""` on older turns; optional `GHOST_DISABLE_THINKING` |
| **Auto-compaction offloading** | Uses main model unless manually configured | Auto-offloads to `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` when `NVIDIA_API_KEY` is found |
| **Compaction failure handling** | Stops/fails if override errors | Removes partial message and retries with main model |
| **Compaction anti-ratchet guard** | Not present | 2-turn cooldown + reordered tail skip + baseline growth check |
| **Config & env compatibility** | `opencode.json` / `OPENCODE_*` | `ghost.json` / `.ghost/` / `GHOST_*` (with legacy `opencode` fallback) |

---

## Architecture overview

Ghost is a Bun + Turborepo TypeScript monorepo. Runtime dependencies flow strictly from `schema` to `core`/`protocol`, and from those into `server` (`client` depends only on `schema` and `protocol`).

```text
ghost-src/
├── packages/
│   ├── opencode/        # Main CLI, sessions, compaction, providers, tools, MCP, LSP, server
│   ├── core/            # Shared domain services, flags, database, compaction prompt builder
│   ├── schema/          # Shared schemas (Effect Schema)
│   ├── protocol/        # Public HTTP/API protocol definitions
│   ├── server/          # HTTP server layer (Hono)
│   ├── client/          # Generated & runtime API client
│   ├── tui/             # Terminal UI (SolidJS + OpenTUI)
│   ├── app/             # Web UI (SolidJS)
│   ├── desktop/         # Electron desktop wrapper (upstream-derived)
│   ├── llm/             # LLM abstractions
│   ├── plugin/          # Plugin SDK (@ghost-ai/plugin)
│   ├── sdk/ & sdk-next/ # JavaScript SDKs
│   ├── http-recorder/   # Deterministic HTTP cassette recorder for tests
│   └── ...              # Additional upstream workspace packages
├── docs/
│   ├── benchmarks/      # Benchmark methodology, measured logs, limitations
│   ├── RELEASE.md       # Versioning, ARM64 build, archive, and checksum guide
│   └── LAUNCH.md        # Social preview, topics, demo script, announcement draft
├── .github/
│   ├── ISSUE_TEMPLATE/  # Bug, feature, installation, and performance issue forms
│   └── workflows/       # Active Ghost CI & Termux ARM64 build workflow
├── ROADMAP.md           # Public development roadmap
├── CONTRIBUTING.md      # Contributor guide
└── SECURITY.md          # Security model & responsible disclosure policy
```

> [!IMPORTANT]
> Internal package names such as `packages/opencode` and root `"name": "opencode"` are intentionally retained for upstream fork compatibility and smooth merges. See [CONTRIBUTING.md](CONTRIBUTING.md) for details.

---

## Platform compatibility

| Platform | Status | Notes |
| :--- | :--- | :--- |
| **Android / Termux (`aarch64` / ARM64)** | **Supported (Primary)** | Prebuilt `ghost-termux-arm64.tar.gz` (`linux-arm64-musl` + loader) tested on Termux |
| **Linux (`x64` / `arm64`, glibc or musl)** | Untested in this fork | Upstream build targets exist in `packages/opencode/script/build.ts`; build from source |
| **macOS (`arm64` / `x64`)** | Untested in this fork | Upstream build targets exist; not validated by Ghost releases |
| **Windows (`x64`)** | Untested in this fork | Upstream build targets exist; not validated by Ghost releases |

---

## Installation (Android / Termux ARM64)

### Option 1: Prebuilt release binary (recommended)

#### 1. Install Termux prerequisites

```bash
pkg update && pkg install -y curl tar coreutils ca-certificates
```

#### 2. Download and verify the latest release

```bash
mkdir -p "$HOME/.ghost"
cd "$HOME/.ghost"

curl -fsSL -o ghost-termux-arm64.tar.gz \
  https://github.com/bello6234/ghost-agent/releases/latest/download/ghost-termux-arm64.tar.gz
curl -fsSL -o ghost-termux-arm64.tar.gz.sha256 \
  https://github.com/bello6234/ghost-agent/releases/latest/download/ghost-termux-arm64.tar.gz.sha256

sha256sum -c ghost-termux-arm64.tar.gz.sha256
```

#### 3. Extract and set executable permissions

```bash
tar -xzf ghost-termux-arm64.tar.gz -C "$HOME/.ghost"
chmod +x "$HOME/.ghost/ghost" "$HOME/.ghost/ld-musl-aarch64.so.1"
rm -f ghost-termux-arm64.tar.gz ghost-termux-arm64.tar.gz.sha256
```

#### 4. Install the Termux launcher wrapper

Ghost's ARM64 build targets `musl`, while Termux runs on Android Bionic. Unsetting `LD_PRELOAD`, passing `--library-path "$HOME/.ghost"`, and pointing `SSL_CERT_FILE` at Termux's CA bundle prevents loader and TLS errors.

```bash
cat <<'WRAP' > "$PREFIX/bin/ghost"
#!/data/data/com.termux/files/usr/bin/sh
unset LD_PRELOAD
export GHOST_DISABLE_CHANNEL_DB=1
export GHOST_DISABLE_AUTOUPDATE=1
export SSL_CERT_FILE="$PREFIX/etc/tls/cert.pem"
exec "$HOME/.ghost/ld-musl-aarch64.so.1" --library-path "$HOME/.ghost" "$HOME/.ghost/ghost" "$@"
WRAP
chmod +x "$PREFIX/bin/ghost"
```

#### 5. Confirm `PATH` and verify installation

`$PREFIX/bin` is normally on `PATH` in Termux. If `command -v ghost` fails, add `export PATH="$PREFIX/bin:$PATH"` to your `~/.bashrc` or `~/.zshrc` and restart your shell.

```bash
command -v ghost
ghost --version
```

> [!NOTE]
> The wrapper sets `GHOST_DISABLE_AUTOUPDATE=1` because Ghost does not auto-update from upstream OpenCode. To upgrade, repeat steps 2–3 with the newer release tarball.

### Option 2: Build from source

See [Building from source](#building-from-source) below.

---

## First-run tutorial

1. **Choose a provider and export your API key** in `~/.bashrc` or `~/.zshrc` (example with DeepSeek):
   ```bash
   export DEEPSEEK_API_KEY="sk-..."
   # Optional: enable free NVIDIA compaction offloading
   export NVIDIA_API_KEY="nvapi-..."
   ```
   Reload your shell (`source ~/.bashrc` or `source ~/.zshrc`).
2. **Enter any project directory** and launch Ghost:
   ```bash
   cd ~/my-project
   ghost
   ```
3. **Or specify a model directly:**
   ```bash
   ghost -m deepseek/deepseek-flash
   ```
4. **Try useful built-in commands inside the TUI:**
   - `/help` — show usage and actions
   - `/btw <question>` — ask a quick side question
   - `/goal <objective>` — run an autonomous goal prompt template
5. **Run a headless check** (verify CLI without starting the TUI):
   ```bash
   ghost --help
   ```

> **Screenshot placement:** Terminal UI screenshots captured from a real Android/Termux session should be added at `docs/assets/ghost-termux-tui.png` and embedded here once captured.

---

## Provider configuration

Ghost supports the upstream provider catalog and configuration schema (`ghost.json` / `ghost.jsonc`), plus legacy `opencode.json` / `opencode.jsonc`.

### Free NVIDIA compaction offloading (optional)

When normal coding turns achieve high KV-cache hit rates, uncached compaction calls can become a noticeable share of session spend. Ghost automatically offloads auto-compaction to a free NVIDIA model when an API key is detected:

1. Create an API key at [build.nvidia.com](https://build.nvidia.com/settings/api-keys).
2. Add it to your shell config (or export it):
   ```bash
   export NVIDIA_API_KEY="nvapi-..."
   ```
3. Even if `NVIDIA_API_KEY` is not exported in the current shell or written into `ghost.json`, Ghost performs a read-only check of `~/.zshrc` and `~/.bashrc` and autoloads the `nvidia` provider using `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` for compaction.

**Resolution priority:**
1. `GHOST_COMPACT_MODEL` env var (`provider/model`, or `main` / `off` / `none` to disable offloading)
2. `agent.compaction.model` in `ghost.json`
3. Auto-default: `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` when `NVIDIA_API_KEY` is found
4. **Automatic fallback:** If no NVIDIA key is present—or if the override returns an error, times out, or produces an empty summary—Ghost removes the partial message and retries compaction with your main session model.

### Hosted OpenCode services notice

Ghost retains compatibility with OpenCode Zen, OpenCode Go (provider ID `opencode`), and the OpenCode models catalog. Those are third-party services operated by the OpenCode team; their terms apply and may restrict non-OpenCode clients. Other providers (such as DeepSeek, Anthropic, OpenAI, Google, NVIDIA, and local endpoints) operate independently.

---

## Configuration reference

Ghost searches configuration in this order (later files override earlier ones):

- Global config: `opencode.json`, `opencode.jsonc`, `ghost.json`, `ghost.jsonc` inside the global config directory
- Project directory: `.ghost/` and legacy `.opencode/` (agents, commands, skills, plugins, tools, themes)
- Explicit overrides: `GHOST_CONFIG`, `GHOST_CONFIG_DIR`, `GHOST_CONFIG_CONTENT`

Example `ghost.json`:

```json
{
  "autoupdate": false,
  "agent": {
    "compaction": {
      "model": "nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b"
    }
  }
}
```

To disable auto-compaction offloading completely in config, use `GHOST_COMPACT_MODEL=main` (or `off` / `none`) at runtime.

---

## Environment variables

All Ghost-specific variables use the `GHOST_` prefix. Legacy `OPENCODE_*` variables are automatically mapped to `GHOST_*` at startup when the `GHOST_*` variable is unset (`packages/opencode/src/ghost-env.ts`).

### Optimization & compaction controls

| Variable | Default | Source | Description |
| :--- | :--- | :--- | :--- |
| `GHOST_MAX_CONTEXT` | `64000` | `packages/opencode/src/session/overflow.ts`, `packages/core/src/session/compaction.ts` | Maximum context window ceiling (tokens) |
| `GHOST_COMPACT_AT` | `48000` | `packages/opencode/src/session/overflow.ts`, `packages/core/src/session/compaction.ts` | Token threshold triggering auto-compaction |
| `GHOST_MAX_TOOL_CHARS` | `8000` | `packages/opencode/src/tool/truncate.ts` | Max characters retained per tool output after hooks |
| `GHOST_MAX_INSTRUCTION_CHARS` | `6000` | `packages/opencode/src/session/instruction.ts` | Max characters kept per loaded instruction file (`AGENTS.md`, `CLAUDE.md`) |
| `GHOST_DISABLE_THINKING` | `false` | `packages/opencode/src/provider/transform.ts` | Set `1` or `true` to omit interleaved reasoning content |
| `GHOST_COMPACT_MODEL` | auto (`nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` if key found) | `packages/opencode/src/session/compaction.ts` | Override compaction model (`provider/model`) or disable offload (`main`, `off`, `none`) |

### Runtime, config, and server flags

| Variable | Default | Source | Description |
| :--- | :--- | :--- | :--- |
| `GHOST_DISABLE_AUTOUPDATE` | `false` | `packages/core/src/flag/flag.ts` | Disable update checks (recommended in Termux wrapper) |
| `GHOST_DISABLE_CHANNEL_DB` | `false` | `packages/core/src/database/database.ts` | Set `1`/`true` to skip channel-suffixed DB naming |
| `GHOST_DISABLE_PROJECT_CONFIG` | `false` | `packages/core/src/flag/flag.ts` | Ignore project-local config and instruction files |
| `GHOST_CONFIG` | unset | `packages/core/src/flag/flag.ts` | Path to a custom config file |
| `GHOST_CONFIG_DIR` | unset | `packages/core/src/flag/flag.ts` | Path to a custom config directory |
| `GHOST_CONFIG_CONTENT` | unset | `packages/core/src/flag/flag.ts` | Inline JSON config string |
| `GHOST_SERVER_PASSWORD` | unset | `packages/core/src/flag/flag.ts` | Enables HTTP Basic Auth for `ghost serve` / `ghost web` |
| `GHOST_SERVER_USERNAME` | `opencode` (CLI default) | `packages/opencode/src/cli/cmd/run.ts`, `attach.ts` | Basic Auth username for server/client commands |
| `GHOST_DISABLE_AUTOCOMPACT` | `false` | `packages/core/src/flag/flag.ts` | Disable auto-compaction via flag |
| `GHOST_DISABLE_PRUNE` | `false` | `packages/core/src/flag/flag.ts` | Disable pruning flag |

---

## Usage examples

```bash
# Default mode (64K max context, 48K compaction trigger, 8K tool output cap)
ghost -m deepseek/deepseek-flash

# Tighter context profile (matches the historical v0.1.1 benchmark settings)
GHOST_MAX_CONTEXT=32000 GHOST_COMPACT_AT=24000 ghost -m deepseek/deepseek-flash

# Lower-latency mode without reasoning_content
GHOST_DISABLE_THINKING=1 ghost -m deepseek/deepseek-flash

# Force compaction to stay on your main session model
GHOST_COMPACT_MODEL=main ghost -m deepseek/deepseek-flash

# Start an authenticated headless server (always set a password)
GHOST_SERVER_PASSWORD="change-me" ghost serve --port 4096
```

---

## Benchmarks

Ghost's previously recorded Termux runs were measured with **`GHOST_COMPACT_AT=24000`** and **`GHOST_MAX_CONTEXT=32000`** (the defaults prior to commit `6d1981a4ad`, which raised defaults to **`48000` / `64000`**). No new benchmark has been executed at `48K / 64K` yet.

Summary of previously recorded runs (see [docs/benchmarks/README.md](docs/benchmarks/README.md) for methodology, measured vs. estimated numbers, and limitations):

| Run | Config | Turns / Compactions | KV-Cache Hit Rate | Notes |
| :--- | :--- | :--- | :--- | :--- |
| Pre-fix baseline | `24K / 32K`, `deepseek/deepseek-flash` | 37 / 4 | `81.8%` overall | Triggers ratcheted `24.8K -> 47.3K` |
| Post-fix (`v0.1.1-termux`) | `24K / 32K`, `deepseek/deepseek-flash` | 106 / 16 | `84.7%` overall | Triggers held steady at `24.0K–27.2K`; est. `$0.0859` off-peak |
| Live session (`v0.1.2-termux`) | `24K / 32K`, `deepseek/deepseek-flash` + NVIDIA `nemotron-3.5-super-vl-120b-a12b` | 348 turns | `84.5%` overall (`91–98%` post-compaction) | Compactions offloaded at `$0.0000` |

> [!WARNING]
> **Raw SQLite/WAL session logs are not committed to this repository**, so the figures above represent historical runs previously recorded in this repo's README and release notes. They are not re-verified automatically by CI. Cost figures are estimates based on off-peak provider pricing at the time of measurement.

---

## Building from source

Requires **Bun 1.3.14** (or compatible `1.3+`), **Git**, and **Python 3** (for native install scripts if needed).

```bash
git clone -b ghost-rebrand https://github.com/bello6234/ghost-agent.git ~/ghost-src
cd ~/ghost-src
bun install
```

Build the standalone Android/Termux (`linux-arm64-musl`) binary without the embedded web UI:

```bash
cd ~/ghost-src/packages/opencode
bun run script/build.ts --target=linux-arm64-musl --skip-embed-web-ui
```

Output binary path (the directory uses `pkg.name`, which remains `opencode` for fork compatibility):

```text
packages/opencode/dist/opencode-linux-arm64-musl/bin/ghost
```

For Termux packaging, runtime library bundling (`ld-musl-aarch64.so.1`, `libc.musl-aarch64.so.1`, `libgcc_s.so.1`, `libstdc++.so.6`), and checksums, see [docs/RELEASE.md](docs/RELEASE.md).

### Running in development

```bash
bun run dev           # Run CLI from source in packages/opencode
bun run dev <dir>     # Run against another directory
bun run lint          # Run oxlint
```

Run `bun typecheck` and `bun test` from inside a workspace package (for example `packages/opencode`). Root `bun test` is intentionally disabled.

---

## Troubleshooting

### `LD_PRELOAD` / Bionic symbol or dynamic-loader errors
Termux sets `LD_PRELOAD` to its Android Bionic shim (`libtermux-exec.so`), which breaks musl binaries. Ensure your `$PREFIX/bin/ghost` wrapper includes:
```sh
unset LD_PRELOAD
```

### Missing shared library (`libgcc_s.so.1`, `libstdc++.so.6`, `libc.musl-aarch64.so.1`)
Make sure the wrapper passes `--library-path "$HOME/.ghost"` to the musl loader and that you extracted the full release tarball (not just the `ghost` binary):
```sh
exec "$HOME/.ghost/ld-musl-aarch64.so.1" --library-path "$HOME/.ghost" "$HOME/.ghost/ghost" "$@"
```

### TLS / SSL certificate verification errors
On Android/Termux, musl binaries cannot automatically locate Android's certificate store. Install `ca-certificates` (`pkg install ca-certificates`) and ensure the wrapper exports:
```sh
export SSL_CERT_FILE="$PREFIX/etc/tls/cert.pem"
```

### `Permission denied` when running `ghost`
Ensure executable bits are set on the binary, loader, and wrapper:
```bash
chmod +x "$HOME/.ghost/ghost" "$HOME/.ghost/ld-musl-aarch64.so.1" "$PREFIX/bin/ghost"
```

### Compaction keeps using my main model instead of NVIDIA
- Verify `NVIDIA_API_KEY` is exported in your shell or present as an uncommented line in `~/.zshrc` or `~/.bashrc`.
- Ensure `GHOST_COMPACT_MODEL` is not set to `main`, `off`, or `none`.
- Check stderr for `[compaction] override ... failed (...)` messages—if the free endpoint returns an error, rate limit (`429`), or empty summary, Ghost intentionally falls back to your main model.

### Compaction triggers more or less often than expected
Defaults changed from `24000 / 32000` to `48000 / 64000` in commit `6d1981a4ad`. Override `GHOST_COMPACT_AT` and `GHOST_MAX_CONTEXT` explicitly if you want a tighter or wider window.

---

## Roadmap

See [ROADMAP.md](ROADMAP.md) for completed work, in-progress items, planned improvements, and items under consideration.

---

## Contributing

Contributions of all sizes are welcome—bug fixes, Termux/Android improvements, docs, tests, provider fixes, and benchmarks. Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

---

## Security

Ghost does **not** sandbox tool execution. See [SECURITY.md](SECURITY.md) for the threat model, server authentication, API key handling, MCP trust boundaries, and how to report vulnerabilities responsibly.

---

## License and attribution

- Original work: Copyright (c) 2025 opencode — MIT License.
- Modifications: Copyright (c) 2026 GHOST 👻 — MIT License.
- Full license text: [LICENSE](LICENSE).
- Ghost is an independent fork and is not affiliated with or endorsed by the OpenCode project or its authors.
- The OpenCode name, logo, and domains are not used as Ghost branding. Intentional upstream compatibility identifiers (such as `packages/opencode`, legacy `opencode.json`/`OPENCODE_*` loading, and certain package names) are kept only for technical compatibility.
