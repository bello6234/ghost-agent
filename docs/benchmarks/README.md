# Ghost Benchmarks

This directory documents Ghost's context-efficiency, KV-cache, compaction, and offloading observations with explicit separation between **measured values**, **estimated cost savings**, **theoretical benefits**, and **unverified areas**.

> [!WARNING]
> **Raw SQLite/WAL session logs are not committed to this repository.** Historical figures below are carried forward from earlier repository records (`README.md` commits `ae92918730` and `ceb622cdd1`, and GitHub Release notes for `v0.1.1-termux` and `v0.1.2-termux`). No automated CI benchmark currently re-runs these workloads.

---

## Status Matrix

| Optimization Area | Implementation Verified in Source | Historical Termux Run Recorded | Current `48K / 64K` Run Recorded |
| :--- | :--- | :--- | :--- |
| **KV-prefix cache preservation** (`system.ts`, `tools.ts`, `reminders.ts`) | Yes | Yes (`24K / 32K` runs) | **Not yet run** |
| **Compaction stability & anti-ratcheting** (`overflow.ts`, `prompt.ts`) | Yes | Yes (`v0.1.1-termux`, `24K / 32K`) | **Not yet run** |
| **Tool-output sanitization & post-hook cap** (`truncate.ts`, `tools.ts`) | Yes (`8,000` chars) | Indirectly (part of runs below) | **Not yet run** |
| **Instruction file budgeting** (`instruction.ts`) | Yes (`6,000` chars, `CONTEXT.md` dropped) | Indirectly (part of runs below) | **Not yet run** |
| **Turn-scoped reasoning retention** (`transform.ts`) | Yes (`GHOST_DISABLE_THINKING`) | Indirectly (part of runs below) | **Not yet run** |
| **NVIDIA compaction offloading** (`compaction.ts`, `provider.ts`) | Yes (`nemotron-3.5-super-vl-120b-a12b`) | Yes (`v0.1.2-termux`, 348-turn run) | **Not yet run** |
| **Main-model runtime fallback** (`compaction.ts`) | Yes (`session.removeMessage` + retry) | Not separately benchmarked | **Not yet run** |

---

## Historical Run 1 — Pre-Fix vs. Post-Fix Anti-Ratcheting (`v0.1.1-termux`)

Recorded from local SQLite WAL session databases on Android/Termux ARM64 prior to commit `6d1981a4ad`.

| Field | Value |
| :--- | :--- |
| **Test environment** | Android / Termux (`aarch64` / ARM64) |
| **Hardware** | Not recorded in repository logs |
| **OS / Android version** | Not recorded in repository logs |
| **Ghost version / commit** | Pre-fix vs. `v0.1.1-termux` (commit `8dda8703a6` / `ae92918730`) |
| **Provider / Main model** | `deepseek` / `deepseek/deepseek-flash` |
| **Compaction model** | Main session model (prior to NVIDIA offloading) |
| **Context configuration** | `GHOST_COMPACT_AT=24000`, `GHOST_MAX_CONTEXT=32000`, `GHOST_MAX_TOOL_CHARS=8000` *(note: historical defaults — current defaults in source are `48000 / 64000`)* |
| **Workload** | Multi-turn interactive coding sessions in Termux |
| **Measurement methodology** | Token hit/miss, output, reasoning, and compaction counts queried from Ghost's local SQLite WAL database; pricing estimated from DeepSeek off-peak rates at the time of measurement |

### Results (Measured vs. Estimated)

| Metric | Pre-Fix (37 Turns) | Post-Fix `v0.1.1-termux` (106 Turns) | Classification |
| :--- | :--- | :--- | :--- |
| Total turns / compactions | `37` / `4` | `106` / `16` | Previously measured |
| Compaction trigger points | `24.8K -> 30.4K -> 40.3K -> 47.3K` | `24.0K–27.2K` (all 16 cycles) | Previously measured |
| Compaction input size | `3.8K -> 9.5K -> 11.2K -> 13.6K` | `3.0K–9.6K` (`3.8K` on C16) | Previously measured |
| KV-prefix cache hit rate | `81.8%` overall (`82.9%` T2+) | `84.7%` overall (`84.6%` T2+, peak `99%`) | Previously measured |
| Input tokens (hit / miss) | `759.9K` / `168.5K` | `1.67M` / `301.1K` | Previously measured |
| Output / reasoning tokens | `9.4K` / `7.4K` (`44.2%`) | `36.2K` / `23.3K` (`39.1%`) | Previously measured |
| Post-compaction Turn-1 cache hit | Not recorded separately | `12.2K–12.3K` tokens re-hit | Previously measured |
| Fresh session Turn-1 cache hit | Not recorded | `98%` (`12.0K` hit / `253` miss) | Previously measured |
| Swarm subagent Turn-1 cache hit | Not recorded | `97%` (`10.2K` hit / `283` miss) | Previously measured |
| Cost spent / savings vs. uncached | `$0.0376` spent / `$0.1117` saved (~75%) | `$0.0859` spent / `$0.2453` saved (~74%) | **Estimated** (off-peak pricing) |

---

## Historical Run 2 — NVIDIA Compaction Offloading (`v0.1.2-termux`)

Recorded in commit `ceb622cdd1` (`README.md`).

| Field | Value |
| :--- | :--- |
| **Test environment** | Android / Termux (`aarch64` / ARM64) |
| **Hardware / OS version** | Not recorded in repository logs |
| **Ghost version / commit** | `v0.1.2-termux` (commit `9eb3a6345b` / `ceb622cdd1`) |
| **Provider / Main model** | `deepseek` / `deepseek/deepseek-flash` |
| **Compaction model** | `nvidia` / `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` |
| **Context configuration** | `24K / 32K` historical defaults |
| **Workload** | 348-turn session on `AutoCAD-CS` |
| **Measurement methodology** | Recorded in README prior to `6d1981a4ad`; exact token breakdown and compaction error/fallback count were not archived in this repo |

### Results

- **Turns:** `348` (previously recorded)
- **KV-cache hit rate:** `84.5%` overall (`91–98%` immediately post-compaction) (previously recorded)
- **Compaction cost:** `$0.0000` per compaction on NVIDIA free tier (provider pricing at time of run; subject to change)

---

## Theoretical / Architectural Benefits (Not Yet Isolated in Benchmarks)

- **Post-hook tool-output cap (`8,000` chars):** Prevents plugin hooks from injecting unbounded outputs into session history. No isolated A/B measurement is archived yet.
- **Instruction file cap (`6,000` chars) & dropping `CONTEXT.md`:** Reduces Turn-1 prompt baseline on repositories containing large instruction files or deprecated `CONTEXT.md`. Exact savings depend heavily on repository size.
- **Turn-scoped `reasoning_content` stripping:** Eliminates quadratic accumulation of old assistant reasoning tokens across long sessions while preserving active tool-call reasoning. No isolated A/B run is archived yet.
- **`48K / 64K` default ceiling (`6d1981a4ad`):** Reduces compaction frequency compared to `24K / 32K` and splits already-written vs. pending edits in summaries. **No benchmark has been run yet with `48K / 64K` defaults.**

---

## Limitations

1. **Missing raw data:** Exact SQLite exports, command logs, hardware model, and Android/Termux versions were not committed.
2. **Single primary model:** All recorded runs used `deepseek/deepseek-flash`; hit rates and cache mechanics differ on Anthropic, OpenAI, Google, and local models.
3. **Price sensitivity:** Cost estimates depend on provider pricing tiers and off-peak windows that may change.
4. **Free-tier availability:** NVIDIA's free compaction model availability and rate limits can change without notice.
5. **Default drift:** Recorded runs used `24K / 32K`, while current source defaults are `48K / 64K`.

---

## Reproducible Benchmark Procedure (`48K / 64K` Defaults)

No benchmark run has been executed at the current `48K / 64K` defaults yet. Use this standardized procedure to produce comparable, verifiable results without leaking prompts, source code, or API keys.

### 1. Freeze the test setup
Record:
- `ghost --version` and exact Git commit SHA (`git rev-parse HEAD`)
- Device SoC, RAM, Android version, Termux version (`uname -m`)
- Provider, main model ID, and compaction model ID (note whether `NVIDIA_API_KEY` is set or `GHOST_COMPACT_MODEL=main`)
- Exact `GHOST_*` env overrides (unset defaults = `GHOST_COMPACT_AT=48000`, `GHOST_MAX_CONTEXT=64000`, `GHOST_MAX_TOOL_CHARS=8000`, `GHOST_MAX_INSTRUCTION_CHARS=6000`)

### 2. Run a controlled, repeatable workload
Run at least two profiles side-by-side on the same public repository commit and prompt list (e.g., 20–40 turns spanning file reads, targeted edits, test execution, and at least 2 auto-compactions):

```bash
# Profile A: current defaults (48K compact / 64K max context)
ghost -m deepseek/deepseek-flash

# Profile B: historical tight ceiling (24K compact / 32K max context)
GHOST_COMPACT_AT=24000 GHOST_MAX_CONTEXT=32000 ghost -m deepseek/deepseek-flash

# Profile C: offloading disabled (isolate NVIDIA offload impact)
GHOST_COMPACT_MODEL=main ghost -m deepseek/deepseek-flash
```

Capture stderr to a local scratch file (never commit raw logs with private content) to count `[compaction] auto-compact triggered` and any `[compaction] override ... failed` fallback lines.

### 3. Mixed-Model Operational Telemetry (NOT a Controlled Benchmark)

> [!IMPORTANT]
> The **`89.27%` cache-read ratio** below is **mixed-model operational telemetry** across everyday sessions, **not** a controlled single-model benchmark. Do not cite it as an isolated `48K / 64K` benchmark claim.

Read-only aggregate metrics queried from the local Android/Termux SQLite database (`~/.local/share/ghost/opencode.db`) for messages recorded **after** the local `6d1981a4ad` build (`2026-12-17T21:50Z` through `2026-12-26`). No session IDs, prompts, source code, or paths were exported.

| Metric | Observed Aggregate (12 Sessions, Dec 17–26) | Caveats |
| :--- | :--- | :--- |
| **Turns / Compactions** | `1,488` normal turns / `81` compactions (~`18.4` turns/compaction) | All 81 compactions ran on `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` |
| **Input tokens (uncached)** | `5,606,693` | Across 5 mixed main models |
| **Cache-read tokens** | `46,639,072` (`89.27%` overall ratio — mixed-model telemetry) | Mixed models (`deepseek/deepseek-flash`, NVIDIA-hosted models, `opencode/deepseek-v4.1-flash-free`) |
| **Cache-write tokens** | `0` | Provider metadata reported `0` |
| **Output / Reasoning tokens** | `290,033` output / `476,899` reasoning | Real mixed workload |
| **Compaction latency** | Avg `25,343 ms` (min `8,198 ms`, max `102,527 ms`) | `time.completed - time.created` for `summary = 1` messages |
| **Recorded API cost** | `$0.709014` | As recorded in DB model metadata (actual billed invoices may differ) |
| **Assistant errors** | `29` (across `1,569` total assistant messages) | Not broken down by error class |
| **Task completion success** | **Not measured** | Requires controlled benchmark prompts with objective pass/fail checks |

> [!NOTE]
> Per-session environment overrides (`GHOST_COMPACT_AT` / `GHOST_MAX_CONTEXT`) are not persisted in SQLite, so these real-world sessions reflect mixed everyday usage after the `48K / 64K` default build rather than a single-model controlled A/B benchmark.

### 4. Reproducible `48K / 64K` A/B Benchmark Protocol

To produce a valid controlled benchmark (with objective task-success scoring):

1. **Pin inputs:** One public repo commit, one fixed list of 5–10 small coding tasks (each with an automated pass/fail test command), one exact Ghost commit/release, one device/OS, and **one single main model** (e.g., `deepseek/deepseek-flash`).
2. **Run paired profiles on clean clones:**
   - **Control (Profile A):** `GHOST_COMPACT_AT=24000 GHOST_MAX_CONTEXT=32000`
   - **Candidate (Profile B):** `GHOST_COMPACT_AT=48000 GHOST_MAX_CONTEXT=64000`
   - **Optional Profile C (offload isolation):** Profile B with `GHOST_COMPACT_MODEL=main`
3. **Score each task objectively:**
   - **Pass** only if: (a) the task's automated test/verification command exits `0`, (b) `git diff` contains only intended edits, and (c) the agent did not re-apply an already-written edit after compaction.
   - Record wall-clock time, turns, compactions, compaction latencies, uncached input, output, reasoning, cache-read/write tokens, and fallback stderr count.
4. **Report honestly:** Separate provider-reported billed costs from estimates, publish exact `GHOST_*` variables and model IDs, and report both passes and failures.

### 5. Reporting format
When submitting benchmark results in an issue or PR, attach only anonymized aggregate totals, per-cycle compaction trigger counts/latencies, and the exact model/env configuration (never upload session databases, prompts, source code, or API keys).
