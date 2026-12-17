# Ghost 👻

An open source AI coding agent for the terminal, built to run on Android (Termux, aarch64).

Ghost is a fork of [OpenCode](https://github.com/anomalyco/opencode) (originally sst/opencode), released under the MIT license.

## Status

Prebuilt Android/Termux ARM64 binaries are available on [GitHub Releases](https://github.com/bello6234/ghost-agent/releases/latest).

## Links

- Issues: https://github.com/bello6234/ghost-agent/issues

## Configuration

Ghost reads `ghost.json` / `ghost.jsonc` and a `.ghost/` directory (agents, commands, skills, plugins, tools, themes).
Legacy `opencode.json` and `.opencode/` files are still read, and old OpenCode data and config directories are copied on first launch.
Environment variables use the `GHOST_` prefix (`OPENCODE_` variables are still accepted).

## Attribution and licensing

- Original work: Copyright (c) 2025 opencode, MIT license.
- Modifications: Copyright (c) 2026 GHOST 👻, MIT license.
- The full license text is in [LICENSE](LICENSE). The upstream notice is kept as required.
- Ghost is not affiliated with or endorsed by the OpenCode project or its authors.
- The OpenCode name, logo and domains are not used as Ghost branding.

## Hosted services

Ghost can still connect to OpenCode Zen and OpenCode Go (provider id `opencode`) and to the OpenCode models catalog.
Those are third-party services run by the OpenCode team; their terms apply and may restrict non-OpenCode clients.
Other providers and local models work independently of them.

---

## Token, Context & KV-Cache Optimization

Standard CLI coding agents burn through tokens quickly on long sessions due to broken KV prefix caches, uncapped tool outputs, bloated instruction files, re-sent reasoning blocks, and runaway compaction loops.

**Ghost** ships with a DeepSeek-optimized context and token management layer baked directly into the binary—no external proxies or manual prompt trimming required.

### Summary of Impact

| Metric | Before | After |
| :--- | :--- | :--- |
| **KV Prefix Cache** | Invalidated frequently by dynamic dates, unsorted MCP schemas, and in-place message mutations | Byte-identical prefix preserved across turns for consistent DeepSeek cache hits (up to ~90% input cost reduction on cached tokens) |
| **Turn-1 Prompt Baseline** | ~14.7K–16.7K tokens (bloated by deprecated `CONTEXT.md`, verbose skill lists, and uncapped instructions) | Trimmed by dropping deprecated `CONTEXT.md` (~8K tokens), compacting skill indexing, and capping instruction files |
| **Multi-Turn Reasoning Overhead** | `reasoning_content` accumulated on every assistant turn indefinitely | Retained only for the active tool-call turn; stripped on completed older turns |
| **Tool Output Spikes** | Post-hook tool outputs could bypass truncation and blow up context | Hard-capped and sanitized immediately after `tool.execute.after` |
| **Auto-Compaction Stability** | Could collapse threshold to `0` and enter infinite compaction loops | Strictly clamped thresholds with a 2-turn cooldown and baseline growth guard |

---

### Architectural Changes

#### 1. KV Prefix Cache Protection
DeepSeek's automatic KV caching requires the prompt prefix (system prompt + tool definitions + earlier messages) to remain byte-for-byte identical between turns. Ghost eliminates every silent cache-buster in the pipeline:
* **Static System Prompts (`packages/opencode/src/session/system.ts`):** Removed dynamic timestamps/dates from the system prompt and disabled destructive history pruning that shifts earlier message indices.
* **Deterministic MCP Tool Ordering (`packages/opencode/src/session/tools.ts`):** Sorts MCP tool schemas alphabetically by name prior to serialization so fluctuating server registration order never invalidates the prefix cache.
* **Immutable Reminder Injection (`packages/opencode/src/session/reminders.ts`):** Replaced in-place `userMessage.parts.push()` mutations with a deduplicated shallow copy so historical user messages are never modified retroactively.

#### 2. Context Ceiling & Anti-Loop Compaction Guard
* **Clamped Compaction Thresholds (`packages/opencode/src/session/overflow.ts`, `compaction.ts`):** Enforces explicit context (`GHOST_MAX_CONTEXT`) and compaction (`GHOST_COMPACT_AT`) ceilings, fixing a calculation edge case where custom thresholds could collapse to `0`.
* **Compaction Loop Prevention (`packages/opencode/src/session/prompt.ts`, `compaction.ts`):** Added a **2-turn cooldown** after compaction, a **baseline growth check** (preventing re-compaction if token count hasn't meaningfully grown), and clean loop exits on text-only assistant responses.
* **Exit Crash Fix:** Resolved `err_96c23921` caused by an invalid `sessions.parts()` reference during session teardown.

#### 3. Input, Instruction & Tool Output Capping
* **Post-Hook Tool Sanitization (`packages/opencode/src/session/tools.ts`):** Runs `Truncate.sanitizeAndCap()` directly after `tool.execute.after` hooks so large command outputs, logs, or file reads cannot bypass the character ceiling.
* **Instruction File Budgeting (`packages/opencode/src/session/instruction.ts`):** Removed deprecated `CONTEXT.md` auto-injection and applied a strict character ceiling (`GHOST_MAX_INSTRUCTION_CHARS`) to both root `AGENTS.md` files and subdirectory `<system-reminder>` injections triggered during file reads.
* **Compact Skill Index (`packages/opencode/src/session/system.ts`):** Switched `Skill.fmt()` to `verbose: false`, replacing multi-line skill descriptions with a compact one-line index on Turn 1.

#### 4. Reasoning / Thinking Token Control
* **Turn-Scoped Reasoning Retention (`packages/opencode/src/provider/transform.ts`):** DeepSeek APIs require `reasoning_content` to remain intact for assistant messages within an active tool-call loop (`idx > lastUserIdx`), or the API returns a `400` error. Ghost preserves `reasoning_content` during the active turn and sends `""` for all completed older turns so thinking blocks do not compound across long conversations.
* **Optional Thinking Toggle:** Supports `GHOST_DISABLE_THINKING=1` to omit reasoning tokens entirely for faster, lower-latency CLI responses.

---

### Configuration (Environment Variables)

All defaults are compiled into the `ghost` binary and work out of the box. Override any limit per session or in your shell profile (`~/.zshrc` / `~/.bashrc`):

| Variable | Default | Scope / File | Description |
| :--- | :--- | :--- | :--- |
| `GHOST_MAX_CONTEXT` | `32000` | `session/overflow.ts` | Maximum context window ceiling (tokens) |
| `GHOST_COMPACT_AT` | `24000` | `session/overflow.ts` | Token threshold that triggers auto-compaction |
| `GHOST_MAX_TOOL_CHARS` | `8000` | `session/tools.ts` | Max characters kept per tool output after execution hooks |
| `GHOST_MAX_INSTRUCTION_CHARS` | `6000` | `session/instruction.ts` | Max characters per loaded instruction file (`AGENTS.md`, subdir `<system-reminder>`) |
| `GHOST_DISABLE_THINKING` | `false` | `provider/transform.ts` | Set to `1` or `true` to disable `reasoning_content` |

### Usage Examples

~~~bash
# Default optimized mode (32k max context, 24k compact trigger, 8k tool cap)
ghost -m deepseek/deepseek-flash

# Ultra-fast, low-latency mode (disable thinking/reasoning blocks)
GHOST_DISABLE_THINKING=1 ghost -m deepseek/deepseek-flash

# Heavy refactoring session (temporarily expand context & tool ceilings)
GHOST_MAX_CONTEXT=64000 GHOST_COMPACT_AT=48000 GHOST_MAX_TOOL_CHARS=16000 ghost
~~~

---

## Installation (Android / Termux ARM64)

### Option 1: Prebuilt Binary (Recommended)

Download the latest release (`ghost` + `ld-musl-aarch64.so.1`) and install the Termux launcher wrapper:

~~~bash
mkdir -p "$HOME/.ghost"
curl -fsSL https://github.com/bello6234/ghost-agent/releases/latest/download/ghost-termux-arm64.tar.gz \
  | tar -xz -C "$HOME/.ghost"
chmod +x "$HOME/.ghost/ghost" "$HOME/.ghost/ld-musl-aarch64.so.1"

cat <<'WRAP' > "$PREFIX/bin/ghost"
#!/data/data/com.termux/files/usr/bin/sh
exec "$HOME/.ghost/ld-musl-aarch64.so.1" "$HOME/.ghost/ghost" "$@"
WRAP
chmod +x "$PREFIX/bin/ghost"

ghost --version
~~~

### Option 2: Build from Source in Termux

Requires `git`, `bun`, and `python3` in Termux:

~~~bash
git clone -b ghost-rebrand https://github.com/bello6234/ghost-agent.git ~/ghost-src
cd ~/ghost-src/packages/opencode
bun run script/build.ts --target=linux-arm64-musl --skip-embed-web-ui
cp dist/opencode-linux-arm64-musl/bin/ghost "$HOME/.ghost/ghost"
chmod +x "$HOME/.ghost/ghost"
~~~

---

## Verified Benchmarks (Live Termux Runs)

Measured directly from Ghost's local SQLite WAL database on Android/Termux ARM64 (`deepseek/deepseek-flash`, off-peak pricing, `GHOST_COMPACT_AT=24000`, `GHOST_MAX_CONTEXT=32000`, `GHOST_MAX_TOOL_CHARS=8000`):

### Compaction Anti-Ratcheting Fix: Before vs. After

| Metric | Pre-Fix Run (37 Turns) | Post-Fix Run (106 Turns, `v0.1.1`) |
| :--- | :--- | :--- |
| **Total Turns / Compactions** | `37` turns / `4` compactions | `106` turns / `16` compactions |
| **Compaction Trigger Points** | Ratcheted `24.8K -> 30.4K -> 40.3K -> 47.3K` | Held steady at **`24.0K–27.2K`** across all 16 cycles (never breached `32K`) |
| **Compaction Input Size** | Climbed `3.8K -> 9.5K -> 11.2K -> 13.6K` | Stabilized (`3.0K–9.6K`, back down to `3.8K` on C16) |
| **KV Prefix Cache Hit Rate** | `81.8%` overall (`82.9%` T2+) | **`84.7%`** overall (**`84.6%`** T2+, peaking at **`99%`**) |
| **Input Tokens (Hit / Miss)** | `759.9K` hit / `168.5K` miss | **`1.67M`** hit / `301.1K` miss |
| **Output / Reasoning Tokens** | `9.4K` out / `7.4K` reas (`44.2%`) | `36.2K` out / `23.3K` reas (`39.1%`) |
| **Estimated Cost vs. Savings** | `$0.0376` spent · `$0.1117` saved (~75% off) | **`$0.0859`** spent · **`$0.2453`** saved (~74% off uncached `~$0.331`) |

### Cross-Session & Post-Compaction Cache Retention
* **Post-compaction prefix survival:** Every turn immediately following compaction consistently re-hit **`12.2K–12.3K`** cached tokens, confirming the static system prompt and sorted MCP tool schemas stay byte-identical across compactions.
* **Fresh session Turn-1 hit:** Starting a brand-new session in the same repo immediately hit **`98%`** cache (`12.0K` hit / `253` miss, `$0.0001`).
* **Subagent / swarm Turn-1 hit:** Spawned swarm workers inherited the main prefix immediately at **`97%`** cache hit (`10.2K` hit / `283` miss, `$0.0001`).

---

## Free Compaction Offloading (NVIDIA)

Because Ghost's KV-cache optimizations push normal turns to ~85% cache hit rates, uncached auto-compaction calls can make up ~35% of long-session spend. Ghost automatically offloads compaction to a free NVIDIA model while keeping your main model (e.g., DeepSeek) untouched for all normal coding turns.

### Quick Setup
1. Grab a free API key from [build.nvidia.com](https://build.nvidia.com/settings/api-keys).
2. Add it to your `~/.zshrc` or `~/.bashrc`:
   ```bash
   export NVIDIA_API_KEY="nvapi-..."
   ```
3. Run `ghost` normally. Even if `NVIDIA_API_KEY` isn't exported in the current shell or configured in `ghost.json`, Ghost performs a read-only check of `~/.zshrc` and `~/.bashrc`, autoloads NVIDIA, and routes auto-compaction to `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` at **$0**.

### Override Priority & Automatic Fallback
1. **`GHOST_COMPACT_MODEL` env var** (highest priority):
   - Set to any `"provider/model"` (e.g., `GHOST_COMPACT_MODEL="nvidia/poolside/laguna-xs-2.1" ghost`).
   - Set to `main`, `off`, or `none` to disable offloading and always compact with the main session model.
2. **`agent.compaction.model`** in `ghost.json`.
3. **Auto-default:** `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` whenever `NVIDIA_API_KEY` is found.
4. **Runtime fallback:** If no NVIDIA key is present—or if the compaction model hits a `429` rate limit, times out, errors out, or returns a blank summary—Ghost cleans up any partial message and automatically retries compaction with your main session model so autonomous loops never stall.

---

## Why Ghost CLI vs. Stock OpenCode

| Capability | Stock OpenCode | Ghost CLI (`v0.1.2-termux`) |
| :--- | :--- | :--- |
| **Long-Session KV Cache** | Cache frequently breaks on tool/context churn | **~84–85% sustained hit rate** (91–98% right after compaction) |
| **Compaction Cost** | Paid by main model (`$0.0014–$0.0027` per compaction, ~35% of spend) | **$0.0000** via automatic free NVIDIA offloading (`nemotron-3.5-super-vl-120b-a12b`) |
| **NVIDIA Key Setup** | Requires manual `ghost.json` provider config | **Zero-config**: read-only auto-detection from `~/.zshrc` / `~/.bashrc` |
| **Compaction Resilience** | Fails or stalls on free-tier 429/timeout | **Automatic runtime fallback** to main model with stale-message cleanup |
| **Context Ratcheting** | Can grow/loop aggressively on long runs | **Anti-ratcheting fix** keeps context tight across 300+ turns |
| **Android / Termux** | No official standalone Termux ARM64 build | **Prebuilt standalone ARM64 musl binary** (`releases/latest`) — no PC needed |

### Verified Live Benchmark (AutoCAD-CS, 348 Turns)
* **Main model:** `deepseek/deepseek-flash`
* **Auto-compactor:** `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` (**$0.0000** per compaction)
* **KV-cache hit rate:** **84.5%** overall (`91–98%` immediately after compaction)
* **Total spend:** **$0.2893** spent | **$0.8255** saved via caching & free compaction
