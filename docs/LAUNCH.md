# Ghost Community Launch & Discovery Kit

Draft assets, competitive research, adoption metrics, and repository-owner recommendations for launching Ghost (`ghost-agent`) publicly. None of these GitHub settings or announcements have been applied or published automatically.

---

## Competitive Landscape & Positioning

Researched and verified against active, unarchived GitHub repositories (`2026-12-27`):

| Project | Focus | License | Strengths | How Ghost Differs |
| :--- | :--- | :--- | :--- | :--- |
| **OpenCode** (`anomalyco/opencode`) | Desktop/Linux/macOS terminal + desktop coding agent | MIT | Broad multi-provider BYOK harness, TUI, MCP, LSP | Ghost adds standalone Android/Termux ARM64 musl releases, `48K/64K` clamped compaction defaults, anti-loop guards, and optional NVIDIA compaction offloading |
| **Termux OpenCode ports** (`guysoft/opencode-termux`, `Spectra010s/opencode-termux`) | Native/cross-compiled OpenCode builds for Termux | MIT | Active Termux ARM64 packaging (`guysoft` uses cross-compiled Bun + WebKit/JSC; `Spectra010s` builds native Android) | Those repos focus on porting upstream OpenCode to Termux; Ghost modifies context/compaction behavior at source level and adds Alpine `v3.25` signature checks + SLSA build provenance |
| **Aider** (`Aider-AI/aider`) | Git-centric terminal pair programmer | Apache-2.0 | Mature automated Git commits and repo maps | Different architecture (Python loop vs. OpenCode's Bun/SolidJS TUI harness) |
| **Codex CLI** (`openai/codex`) | OpenAI terminal coding agent | Apache-2.0 | Sandboxed local execution and OpenAI ecosystem | OpenAI-centric and desktop/Linux oriented; Ghost does not sandbox execution |
| **Gemini CLI** (`google-gemini/gemini-cli`) | Google Gemini terminal agent | Apache-2.0 | Gemini integration and large-context workflows | Gemini-centric and desktop/Linux oriented |
| **Termux-native CLIs** (`AashooSharma/AashooAiAgentCLI`, `opensec-git/Pi-Bolt`) | Lightweight mobile/terminal coding agents | MIT | Small footprint; `Pi-Bolt` compiles Pi ahead-of-time for ARM64/Termux | Ghost builds on OpenCode's TUI/MCP/LSP codebase (note: MCP/LSP integrations on Termux need separate device verification) |

### Ghost's Honest Differentiation

> **An OpenCode fork (MIT) packaged for Android/Termux ARM64 (no PRoot) with source-level KV-prefix cache hygiene, anti-loop compaction guards, optional NVIDIA compaction offloading with main-model fallback, and CI builds carrying Alpine `v3.25` APK verification plus SLSA build provenance attestations.**

> [!IMPORTANT]
> **Provenance vs. security:** GitHub Artifact Attestations prove **who/what built the artifact** (repository, commit, and `.github/workflows/ghost-build.yml`), **not** that the code is free of vulnerabilities or sandboxed. Ghost does **not** sandbox shell/filesystem tool execution.

---

## Repository Description & Topics (For Owner Settings)

**Current description on GitHub:**
> Android/Termux-first AI coding CLI with ~85% KV-cache hit rates, anti-ratcheting context control, and free NVIDIA compaction offloading.

**Recommended description (source-aligned, verifiable, search-friendly without hype):**
> Open-source AI coding agent for Android/Termux ARM64 — OpenCode fork with standalone musl releases, KV-prefix cache hygiene, anti-loop compaction guards, and optional NVIDIA offloading.

**Recommended GitHub Topics (10 — project identity first, no single-provider skew):**
`ai-agent`, `coding-agent`, `agentic-coding`, `android`, `termux`, `arm64`, `cli`, `llm`, `open-source`, `developer-tools`

**Recommended Homepage URL:** leave empty until a docs site exists, or point to `https://github.com/bello6234/ghost-agent#installation-android--termux-arm64`.

---

## Recommended GitHub Labels

Already present: `bug`, `documentation`, `duplicate`, `enhancement`, `good first issue`, `help wanted`, `invalid`, `question`, `wontfix`, `accessibility`.

Recommended additions (referenced by `.github/ISSUE_TEMPLATE/`):
- `android` (`#3DDC84`) — Android OS compatibility & behavior
- `termux` (`#24292F`) — Termux environment, shell, wrapper, or packaging
- `arm64` (`#0E8A16`) — `aarch64` / ARM64 architecture builds & issues
- `performance` (`#FBCA04`) — Token usage, KV-cache hit rate, memory, or latency
- `compaction` (`#5319E7`) — Auto-compaction thresholds, guards, summary, or offloading
- `provider` (`#1D76DB`) — Model provider integrations & fallbacks
- `installation` (`#D93F0B`) — Download, checksum, loader, TLS, or build-from-source setup

---

## Recommended GitHub Discussions Categories

Currently `hasDiscussionsEnabled` is `false`. Enable at **Settings → General → Features → Discussions** and create:
- **Announcements** — Release announcements and maintainer updates (maintainers only)
- **General** — Open chat about Ghost and Termux workflows
- **Questions and Support** — Setup help, wrapper troubleshooting, provider questions
- **Ideas and Feature Requests** — Early design discussion before feature PRs
- **Show and Tell** — Real Termux setups, benchmarks, and projects built with Ghost

---

## Real Screenshots & Mobile Termux Demo Plan

Do **not** use mocked or AI-generated terminal screenshots. Capture on a real Android phone in Termux and save under `docs/assets/`:

1. **`docs/assets/ghost-termux-tui.png`** — Clean portrait/landscape Termux screenshot showing the `GHOST` banner and an active session answering a small question in a public repo (no API keys, no private paths).
2. **`docs/assets/ghost-install-verify.png`** — Clean output of `sha256sum -c`, `gh attestation verify`, and `ghost --version`.
3. **60-second demo recording (`docs/assets/ghost-demo.mp4` or GIF):**
   - `0–10s`: `uname -m && command -v ghost && ghost --version`
   - `10–25s`: Launch `ghost -m deepseek/deepseek-flash` in a sample public repo
   - `25–45s`: Run one small real edit + verify with the sample repo's test
   - `45–60s`: Run `/btw` for a quick side question; end with repo URL

### Social Preview Concept (1280×640 PNG)
- **Background:** `#0d1117` with subtle grid accent
- **Left:** `Ghost 👻` wordmark · *"Open-source AI coding agent for Android / Termux ARM64"* · 3 factual badges: `musl ARM64 binary` · `SLSA attested CI` · `MIT License`
- **Right:** Real cropped `ghost-termux-tui.png` screenshot
- **Footer:** `github.com/bello6234/ghost-agent`

---

## Launch Announcement Drafts (Do Not Post Until Release Is Verified & Approved)

### GitHub Discussions / Release Notes
> **Ghost `v0.2.0-termux` (Draft) — Verifiable Termux ARM64 Builds, Alpine `v3.25` Runtime & Community Launch**
>
> Ghost is an MIT-licensed fork of OpenCode built for **Android/Termux ARM64**, inheriting OpenCode's TUI, MCP, and LSP architecture directly on Termux without PRoot.
>
> **Highlights:**
> - **Verified CI & build provenance:** Every build passes frozen lockfile install (`bun@1.3.14`), mandatory `oxlint` and `tsgo`, compaction/truncation tests, cryptographic Alpine `v3.25` APK signature verification (`musl`, `libgcc`, `libstdc++`), SHA-256 verification, and SLSA GitHub Artifact Attestations (`gh attestation verify ghost-termux-arm64.tar.gz -R bello6234/ghost-agent` — verifies build origin, not sandboxing).
> - **Long-session context engineering:** Deterministic KV-prefix hygiene, post-hook tool output capping (`8K` chars), instruction budgeting (`6K` chars), turn-scoped reasoning retention, `48K / 64K` clamped compaction defaults with anti-loop guards, and optional NVIDIA compaction offloading with main-model fallback.
> - **Safer Termux installation:** New `script/install-termux.sh` verifies SHA-256 before extraction, strictly validates tar entries, backs up existing runtimes, preserves configs/history, and rolls back automatically on failed startup.
> - **Bug fixes:** Fixed `Effect.catch` defect swallowing and interrupt handling during compaction override lookup/execution, fixed `NotFoundError` typing in `compaction.ts`, and fixed a JSX backslash escape on the prompt input zero-width space.
>
> Feedback, Termux device reports, and PRs welcome!

### Reddit (`r/termux` / `r/LocalLLaMA`) & Hacker News (`Show HN`)
> **Show HN: Ghost – An OpenCode fork packaged and tuned for Android/Termux ARM64**
>
> I wanted to run an OpenCode-based coding agent natively on my Android phone in Termux (without a laptop or PRoot) and keep long-session token costs predictable. Ghost is an MIT-licensed fork of OpenCode with:
> - Standalone `linux-arm64-musl` builds paired with cryptographically verified Alpine `v3.25` runtime libs (`musl`, `libgcc`, `libstdc++`) and SLSA GitHub Artifact Attestations (`gh attestation verify` — proves build provenance, not security auditing/sandboxing)
> - A POSIX `sh` installer/upgrader that checks SHA-256 before extracting, validates archive entries, preserves configs, and rolls back on failed smoke tests
> - Source-level KV-prefix cache hygiene (static env prompts, sorted MCP tools, immutable reminders), post-hook tool output capping, `48K/64K` clamped compaction defaults with anti-loop guards, and optional NVIDIA compaction offloading with automatic fallback to the main model
>
> Honest caveats: Ghost does not sandbox tool execution, only Android/Termux ARM64 is actively tested, and our SQLite telemetry (`89.27%` cache-read ratio across 1,488 mixed-model turns) is operational data rather than a controlled single-model benchmark.
>
> Repo: `https://github.com/bello6234/ghost-agent`

---

## Adoption & Health Measurement Plan

Track genuine, verifiable signals monthly (no vanity metrics or artificial engagement):

| Signal | Source | What It Tells Us |
| :--- | :--- | :--- |
| **Release downloads** (`ghost-termux-arm64.tar.gz`) | GitHub Releases API (`download_count`) | Real Termux installs and upgrades |
| **Stars & forks** | GitHub repo insights | Discovery and fork interest |
| **Unique contributors & merged PRs** | GitHub Insights | Contributor onboarding health |
| **Issue volume & time-to-first-response** | GitHub Issues (`installation`, `bug`, `performance`) | Real-world friction points on devices |
| **Successful task / device reports** | Discussions (`Show and Tell`) + benchmark issues | Proof across diverse Android phones/SoCs |
| **CI pass rate & attestation checks** | GitHub Actions (`ghost-ci`) | Engineering and supply-chain reliability |
| **Search traffic & top referrers** | GitHub Insights → Traffic | Which keywords/communities bring real developers |
