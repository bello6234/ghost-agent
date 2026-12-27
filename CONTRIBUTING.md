# Contributing to Ghost 👻

Thanks for helping improve Ghost! Whether you are fixing a Termux quirk, tightening documentation, adding a test, or improving context management, contributions are welcome.

Ghost is a fork of [OpenCode](https://github.com/anomalyco/opencode) on the `ghost-rebrand` branch. You do **not** need to know the entire monorepo to contribute.

---

## What contributions are welcome

- **Android / Termux ARM64 fixes:** installation wrappers, loader/TLS behavior, terminal rendering, filesystem quirks
- **Documentation:** clearer guides, troubleshooting tips, verified benchmark write-ups
- **Tests:** unit tests for compaction, overflow guards, truncation, instruction budgeting, env mapping
- **Performance & context efficiency:** KV-cache preservation, token budgeting, compaction quality
- **Bug fixes & provider compatibility:** crashes, tool edge cases, provider quirks
- **Small refactors:** targeted cleanup that preserves upstream compatibility

> [!TIP]
> For large behavioral changes or changes to the core runtime, open an issue first so maintainers can align on scope before you invest significant time.

---

## Good places to start (beginner-friendly)

If this is your first contribution, check issues labeled:

- [`good first issue`](https://github.com/bello6234/ghost-agent/issues?q=is%3Aissue+state%3Aopen+label%3A%22good+first+issue%22)
- [`help wanted`](https://github.com/bello6234/ghost-agent/issues?q=is%3Aissue+state%3Aopen+label%3A%22help+wanted%22)
- [`documentation`](https://github.com/bello6234/ghost-agent/issues?q=is%3Aissue+state%3Aopen+label%3Adocumentation)
- [`termux`](https://github.com/bello6234/ghost-agent/issues?q=is%3Aissue+state%3Aopen+label%3Atermux)

Useful, self-contained files in this fork:

| Area | File(s) |
| :--- | :--- |
| Legacy env var mapping | `packages/opencode/src/ghost-env.ts` |
| Context ceiling & compaction guards | `packages/opencode/src/session/overflow.ts`, `packages/core/src/session/compaction.ts` |
| Compaction offloading & fallback | `packages/opencode/src/session/compaction.ts` |
| NVIDIA key lookup | `packages/opencode/src/provider/provider.ts` |
| Tool output sanitization & cap | `packages/opencode/src/tool/truncate.ts`, `packages/opencode/src/session/tools.ts` |
| Instruction file budgeting | `packages/opencode/src/session/instruction.ts` |
| Turn-scoped reasoning retention | `packages/opencode/src/provider/transform.ts` |
| Static prompt & compact skills | `packages/opencode/src/session/system.ts` |
| Immutable reminders | `packages/opencode/src/session/reminders.ts` |
| Shell preview cap | `packages/opencode/src/tool/shell.ts` |

---

## Reporting bugs & proposing features

Please use the issue forms in `.github/ISSUE_TEMPLATE/`:

- **Bug report** — runtime crashes, wrong behavior, regressions
- **Installation problem** — Termux download, checksum, loader, `LD_PRELOAD`, or `SSL_CERT_FILE` issues
- **Performance report** — token waste, KV-cache drops, compaction loops, high latency
- **Feature request** — new capabilities or enhancements

Include exact version (`ghost --version`), commit/release tag, model/provider (redact all API keys!), and minimal reproduction steps. Do not paste secrets, private logs, or giant walls of text.

---

## Development setup

### Requirements

- **Bun** `1.3.14` (see `packageManager` in root `package.json`)
- **Git**
- **Python 3** (needed by some native dependency install scripts)

### Clone and install

```bash
git clone -b ghost-rebrand https://github.com/bello6234/ghost-agent.git
cd ghost-agent
bun install
```

### Run from source

```bash
bun run dev              # Run CLI in packages/opencode
bun run dev <directory>  # Run against a different project directory
bun run dev serve        # Start headless HTTP server (port 4096)
bun run dev web          # Start server + web UI
```

---

## Verification commands

### Linting

```bash
bun run lint
```

### Typechecking

Always run `bun typecheck` from inside the affected package directory (never invoke `tsc` directly):

```bash
cd packages/opencode && bun typecheck
```

Or across packages via Turborepo:

```bash
bun run typecheck
```

### Testing

Tests **cannot** run from the repo root (root `bun test` exits intentionally). Run them inside the package directory:

```bash
cd packages/opencode
bun test test/session/compaction.test.ts
bun test test/tool/truncation.test.ts
```

To run the full `packages/opencode` suite:

```bash
cd packages/opencode && bun test
```

> [!NOTE]
> Running the entire test suite or `bun typecheck` on an Android phone may be slow or memory-constrained. Run targeted test files locally and let CI verify broader checks.

### Building Termux ARM64 binaries

```bash
cd packages/opencode
bun run script/build.ts --target=linux-arm64-musl --skip-embed-web-ui
```

The built binary is written to:

```text
packages/opencode/dist/opencode-linux-arm64-musl/bin/ghost
```

For full archive layout and checksum steps, see [docs/RELEASE.md](docs/RELEASE.md).

---

## Architecture & compatibility guardrails

Follow the repository rules in [AGENTS.md](AGENTS.md). Key points:

- **Base branch:** `ghost-rebrand` (do not target `dev` unless explicitly requested; `dev` tracks upstream OpenCode).
- **Do not blindly rename internal packages or paths:** `packages/opencode` and workspace packages are kept compatible with upstream architecture so fixes can be ported cleanly.
- **Dependency direction:** `schema` -> `core` / `protocol` -> `server`; `client` may depend on `schema` and `protocol` only (never `core` or `server`).
- **SDK regeneration:** If you change public Protocol or Server `HttpApi`, run `bun run generate` from `packages/client` (do not edit `src/generated` or `src/generated-effect` by hand). For the legacy JS SDK, run `./packages/sdk/js/script/build.ts`.
- **Keep runtime changes minimal:** Prefer targeted patches over broad rewrites.

### Coding conventions

Summarized from [AGENTS.md](AGENTS.md):

- Prefer `const` over `let`; use early returns and ternaries instead of `else` or reassignment.
- Avoid `any` and avoid unnecessary destructuring (use dot notation to preserve context).
- Avoid `try`/`catch` where possible; prefer Bun APIs (e.g., `Bun.file()`).
- Never alias imports (`import { a as b }`) or use star imports (`import * as X`).
- Prefer functional array methods (`map`, `filter`, `flatMap`) over loops when readable.
- Keep logic in one function unless extraction is reused or clearly improves readability.
- Avoid mocks in tests; test the real implementation.
- Preserve MIT license and upstream attribution headers.

---

## Branch names & commit messages

### Branch naming

Use a short branch name of at most **three words**, separated by hyphens. No slashes or type prefixes like `feat/` or `fix/`:

- Good: `termux-tls-fix`, `update-readme`, `compaction-guard`
- Avoid: `fix/termux-tls`, `feat/new-command`

### Commit messages & PR titles

Use conventional commit format: `type(scope): summary`

Valid types: `feat`, `fix`, `docs`, `chore`, `refactor`, `test`.

Examples:
- `fix(opencode): handle empty NVIDIA compaction summary`
- `docs(readme): clarify 48k/64k compaction defaults`
- `test(session): cover reordered tail messages in canAutoCompact`

---

## Pull request expectations

- Keep PRs small, focused, and easy to review.
- Fill out the PR template (`.github/pull_request_template.md`).
- Explain **what** changed, **why**, and **how you verified it** (exact commands and outputs; note any checks you could not run).
- Link the related issue when one exists (e.g., `Fixes #12`).
- Include screenshots when modifying TUI/UI behavior.
- Never commit API keys, credentials, private session databases, or personal logs.
- Write concise descriptions in your own words.

---

## Upstream providers

If you want to add a brand-new model provider catalog entry upstream, see [anomalyco/models.dev](https://github.com/anomalyco/models.dev). Provider integration quirks specific to Ghost can be submitted directly here.
