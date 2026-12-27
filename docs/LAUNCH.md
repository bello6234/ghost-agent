# Ghost Community Launch & Discovery Kit

Draft assets and repository-owner recommendations for launching Ghost (`ghost-agent`) publicly. None of these settings have been applied to GitHub automatically where manual owner review is preferred.

---

## Repository Description (Proposed)

Current description on GitHub:
> Android/Termux-first AI coding CLI with ~85% KV-cache hit rates, anti-ratcheting context control, and free NVIDIA compaction offloading.

More conservative, source-aligned alternative:
> Open-source AI coding agent for Android/Termux ARM64 with KV-prefix cache hygiene, anti-loop compaction guards, and optional NVIDIA compaction offloading.

---

## Recommended GitHub Topics

- `ai-agent`
- `coding-agent`
- `android`
- `termux`
- `arm64`
- `llm`
- `cli`
- `open-source`
- `deepseek`
- `developer-tools`

---

## Recommended GitHub Labels

Already present on `bello6234/ghost-agent`:
`bug`, `documentation`, `duplicate`, `enhancement`, `good first issue`, `help wanted`, `invalid`, `question`, `wontfix`, `accessibility`

Recommended additions (referenced by our new issue forms):
- `android` — Android OS compatibility & behavior
- `termux` — Termux environment, shell, wrapper, or packaging
- `arm64` — `aarch64` / ARM64 architecture builds & issues
- `performance` — Token usage, KV-cache hit rate, memory, or latency
- `compaction` — Auto-compaction thresholds, guards, summary, or offloading
- `provider` — Model provider integrations & fallbacks
- `installation` — Download, checksum, loader, TLS, or build-from-source setup

---

## Recommended GitHub Discussions Categories

Currently `hasDiscussionsEnabled` is `false` on `bello6234/ghost-agent`. To enable: **Settings → General → Features → Discussions**, then create:

- **Announcements** — Release announcements and maintainer updates (maintainers only)
- **General** — Open chat about Ghost and Termux workflows
- **Questions and Support** — Setup help, wrapper troubleshooting, provider questions
- **Ideas and Feature Requests** — Early discussion before opening feature PRs
- **Show and Tell** — Community setups, benchmarks, and projects built with Ghost

---

## Social Preview Concept (1280×640)

Design brief (create with a real terminal screenshot when available—do not fake UI output):
- **Background:** Dark slate (`#0d1117`) with subtle terminal grid accent
- **Left side:** Ghost 👻 wordmark, tagline: *"AI coding agent built for Android / Termux ARM64"*, 3 concise chips: `musl ARM64 binary` · `KV-cache hygiene` · `Compaction guards`
- **Right side:** Real cropped Termux screenshot showing `ghost --version` and a clean TUI session (redacted API keys)
- **Footer:** `github.com/bello6234/ghost-agent` · `MIT License`

---

## Product Introduction (Short)

> **Ghost 👻** is an open-source AI coding agent for **Android/Termux ARM64**, forked from OpenCode (MIT). It ships standalone `linux-arm64-musl` releases with verified SHA-256 checksums and adds source-level optimizations for long-running sessions: deterministic KV-prefix caching, post-hook tool-output sanitization, instruction budgeting, turn-scoped reasoning retention, anti-ratcheting compaction guards, and optional NVIDIA compaction offloading with automatic fallback to your main model.

---

## Short Demonstration Script (~60 seconds)

For recording a genuine Termux screen capture:

1. Show Termux environment: `uname -m && command -v ghost && ghost --version`
2. Show the clean wrapper setup briefly (do **not** display `~/.zshrc`, `~/.bashrc`, or any API keys)
3. Start Ghost in a sample public repo: `ghost -m deepseek/deepseek-flash`
4. Ask a concrete small question (e.g., explain the project layout or fix a tiny typo in a demo file)
5. Demonstrate `/btw` for a quick side question without cluttering context
6. Close with a link to `github.com/bello6234/ghost-agent`

---

## Release Announcement Draft (Template — Do Not Publish Without Approval)

> **Ghost Community Launch V1** — Documentation, Contributor Guide & CI Modernization
>
> Ghost is an open-source AI coding agent forked from OpenCode (MIT) and packaged for **Android/Termux ARM64**.
>
> Highlights in this update:
> - Updated `README.md` with accurate current defaults (`GHOST_COMPACT_AT=48000`, `GHOST_MAX_CONTEXT=64000`), verified Termux installation steps (including `LD_PRELOAD`, `--library-path`, and `SSL_CERT_FILE`), and troubleshooting
> - Ghost-specific `CONTRIBUTING.md`, `SECURITY.md`, and `ROADMAP.md`
> - Structured issue forms (bug, feature, installation, performance), PR template, and updated CI workflow
> - Honest benchmark documentation (`docs/benchmarks/README.md`) separating historical `24K/32K` runs from current `48K/64K` defaults
> - Release engineering guide (`docs/RELEASE.md`) documenting ARM64 musl packaging and checksum verification
>
> Latest prebuilt Termux ARM64 release: `https://github.com/bello6234/ghost-agent/releases/latest`
> Issues & contributions welcome!
