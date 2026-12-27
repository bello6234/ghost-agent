# Ghost Roadmap

This roadmap tracks verified capabilities and planned improvements for Ghost (`ghost-agent`). No speculative release dates are promised; priorities shift based on maintainer capacity and community feedback.

---

## Completed

Only items implemented and present in this repository (`ghost-rebrand`) are listed here:

- [x] **OpenCode fork & Ghost rebrand foundation** — `ghost.json` / `ghost.jsonc` / `.ghost/` config support and `GHOST_*` env var prefix, with legacy `opencode.json` / `.opencode/` / `OPENCODE_*` compatibility (`packages/opencode/src/ghost-env.ts`).
- [x] **Android/Termux ARM64 standalone releases** — `v0.1.0-termux`, `v0.1.1-termux`, and `v0.1.2-termux` published on GitHub Releases with `ghost-termux-arm64.tar.gz` and `.sha256` checksums.
- [x] **KV-prefix cache protection** — Static env prompt without dynamic dates, sorted references and MCP tool schemas, immutable reminder injection, and compact skill index (`verbose: false`).
- [x] **Tool-output sanitization & caps** — ANSI/whitespace stripping and head/tail capping after `tool.execute.after` (`DEFAULT_MAX_TOOL_CHARS = 8_000`); shell metadata preview capped at `12_000` chars.
- [x] **Instruction file budgeting** — Removed deprecated `CONTEXT.md` auto-injection; capped `AGENTS.md`/`CLAUDE.md` reads at `DEFAULT_MAX_INSTRUCTION_CHARS = 6_000`.
- [x] **Turn-scoped reasoning retention** — Keeps interleaved reasoning content only on the active tool-call turn; adds `GHOST_DISABLE_THINKING`.
- [x] **Compaction loop & anti-ratchet guards** — Threshold clamping, 2-turn cooldown (`MIN_TURNS_BETWEEN_COMPACTIONS = 2`), skipping reordered pre-compaction tail messages, baseline growth check, and clean exit on text-only turns.
- [x] **Raised default context ceiling** — Updated defaults to `48_000` compact / `64_000` max context and split already-written vs. pending edits in compaction summaries (`6d1981a4ad`).
- [x] **Optional NVIDIA compaction offloading** — Auto-offloads compaction to `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` with read-only `~/.zshrc`/`~/.bashrc` key lookup, `GHOST_COMPACT_MODEL` override/opt-out, partial-message cleanup, and main-model fallback.
- [x] **Extra workflow commands** — `/goal`, `/btw`, `/swarm`, and `/teamwork` commands added.
- [x] **Community launch documentation** — Updated `README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `docs/benchmarks/`, `docs/RELEASE.md`, and GitHub issue/PR templates.

---

## In Progress

- [ ] **Automated CI checks on PRs and pushes** — Expanding `.github/workflows/ghost-build.yml` / CI workflow for lint, typecheck, targeted tests, and ARM64 build validation (requires live run verification on GitHub).
- [ ] **Documentation accuracy after `48K / 64K` default change** — Aligning all docs and collecting fresh `48K / 64K` benchmark measurements.
- [ ] **Community repository configuration** — Enabling GitHub Discussions, private vulnerability reporting, topics, and custom labels (manual repository-owner actions where required).

---

## Planned

- [ ] **Reproducible benchmark harness** — Safe script to export anonymized metrics (hit rate, trigger tokens, compaction count, latency) from local session SQLite DBs without leaking prompts or file paths.
- [ ] **Fresh `48K / 64K` Termux benchmark run** — Measure KV-cache hit rate, compaction cadence, and summary fidelity against the earlier `24K / 32K` baseline.
- [ ] **One-command Termux installer script** — Ghost-native Termux install/upgrade script verifying `.sha256`, unpacking runtime libs, and writing the `LD_PRELOAD`/`SSL_CERT_FILE` wrapper safely (separate from upstream `install`).
- [ ] **Automated release packaging workflow** — Tag-triggered workflow that builds `linux-arm64-musl`, bundles the musl loader and runtime libs, generates `.sha256`, and drafts a GitHub Release.
- [ ] **Focused unit tests for Ghost forks** — Dedicated test coverage for `canAutoCompact`, `sanitizeAndCap`, `GHOST_MAX_INSTRUCTION_CHARS`, `GHOST_DISABLE_THINKING`, `readShellRcKey`, and compaction fallback.
- [ ] **Real Termux screenshots** — Capture verified TUI screenshots on Android/Termux and add them to `docs/assets/`.

---

## Under Consideration

- [ ] **Expanded provider compatibility matrix** — Document and verify additional low-cost and free-tier compaction providers alongside NVIDIA.
- [ ] **Periodic upstream OpenCode sync guide** — Document a lightweight rebase/cherry-pick checklist to pull upstream bug fixes while preserving Ghost patches.
- [ ] **Linux (`x64` / `arm64`) non-Termux builds** — Evaluate demand for glibc/musl desktop Linux release artifacts.
- [ ] **Configurable compaction summary format** — Evaluate whether users need presets beyond the default written-vs-pending template.
- [ ] **Clean up inherited `opencode.ai` provider headers** — Evaluate switching optional attribution headers (such as in the `nvidia` loader) to Ghost identifiers without breaking provider behavior.

---

Want to help with an item? Check [CONTRIBUTING.md](CONTRIBUTING.md) or open an issue on [GitHub Issues](https://github.com/bello6234/ghost-agent/issues).
