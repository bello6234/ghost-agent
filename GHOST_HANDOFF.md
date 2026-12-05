# GHOST_HANDOFF: Rebrand OpenCode to Ghost
Rule: update this file after every step (mark STARTED before, DONE after). Never `git add -A`; use `git add -u`.
Keep untracked at repo root: HANDOFF.md, ghost-stage1.sh, ghost-stage2.sh, ghost-stage2b.sh, ghost-stage2c.sh, GHOST_HANDOFF.md.

## Environment
Android, Kali in Termux, zsh, Python 3.14, Node 26, micro. No bun on phone. No file downloads: heredocs only.
zsh "correct ... [nyae]?" prompts: answer n.

## Repo
~/ghost-src = sst/opencode v1.19.3, branch ghost-rebrand.
Commits: d66089c4 (s1), 1ca7b440 (s2a), 76021d1f (s2b-1), 38ae25f7 (s2c).

## Done
S1 scope @opencode-ai/* -> @ghost-ai/*. S2a CLI name "ghost", GHOST_ env + ghost-env.ts shim, global dirs migrate.
S2b-1/S2c .ghost + ghost.json(c) config lookups beside legacy opencode ones.

## In progress
S3a DONE 2026-12-05 (uncommitted until `git add -u && git commit -m 'ghost: stage 3a text'`): prompts/*.txt, initialize templates, tips-view, dialog-provider (ghost.json text), error-component (crash title/version), util/error.ts.
S3a committed (ghost: stage 3a text). S3b-1 DONE: terminal title, crash-screen text (commit 'ghost: stage 3b-1').
Deferred to S4: dialog-update.tsx, 'Update OpenCode' command, V2_ANNOUNCEMENT_URL. Kept: internal Opencode* identifiers, command ids opencode.status/debug/update, 'OpenCode Zen/Go' service text.
Needs user decision: Ghost repo/docs URL (replaces anomalyco/opencode issue + docs URLs in prompts, error-component.tsx:207-209, app.tsx:821).
S3b-2 DONE 2026-12-05 (commit 'ghost: stage 3b-2 cli text'): describe/help text in run, attach, mcp, providers, tui, serve, web, pr; permission.tsx text; tips for .ghost/tools + .ghost/plugins (loaders scan config dirs incl .ghost: verify at S5 runtime test).
S3b-2 left on purpose: *.internal base URLs, .well-known/opencode, opencode.ai/auth, basic-auth user 'opencode', mcp config candidates, Opencode* identifiers, serve.ts:20 'opencode server listening' (check SDK parses it), home.tsx OpenCode 2.0 text (S4).
S3b-3 DONE 2026-12-05 (commit 'ghost: stage 3b-3 run ui text'): run/ footer+permission+splash label+--mini resume hint, dialog-status hint, presentation.ts resume hint, attention title/pack name, clipboard tmp name, removed upstream $schema line from bundled themes.
S3b-3 kept: github.handler.ts (needs upstream GitHub app/api/action; leave or rebuild later), editor.ts/traits.ts client identity, provider id checks (dialog-model, footer.command, use-connected, session/index GO_UPSELL), dialog-retry-action GO_URL, sound pack id opencode.default, update-notification + dialog-update + home.tsx 2.0 text (S4), serve.ts:20 banner (SDK may parse it; check packages/sdk/js/src/server.ts first).
S3b-4 DONE 2026-12-05 (commit 'ghost: stage 3b-4 banner'): server banner now 'ghost server listening on' in cmd/serve.ts + sdk/js/src/server.ts + sdk/js/src/v2/server.ts (+ test comment). debug version line, sidebar footer text. RULE: banner string must stay identical in serve.ts and both SDK files.
S3b-4 kept: built-in theme id 'opencode' (+assets/opencode.json import), 'opencode-plain-text' filetype, models.ts provider sort, app.tsx 'Update OpenCode' (S4) and opencode.ai/docs openUrl (URL pass).
NEXT: check SDK/other code that SPAWNS the 'opencode' binary (sdk server.ts, cli pkg), then skill 'customize-opencode' rename, then logo/splash, README attribution, URL pass.
S3c DONE (commit 'ghost: stage 3c skill + sdk spawn'): skill name now customize-ghost (skill.ts, skill/index.ts, test); SDK createOpencodeServer spawns `ghost` (sdk/js server.ts + v2). Skill body: first pass wrongly protected .opencode/ and ~/.config/opencode/, fixed. 5 opencode.ai/config.json refs remain in skill body (URL pass). Earlier: core/src/plugin/skill/customize-opencode.md body text -> ghost (protected: URLs, "opencode" ids, opencode-go, opencode/<model>, anomalyco/opencode, @opencode-ai/*). S3d-1 DONE (commit 'ghost: stage 3d logo'; preview verified GHOST): skill description tails say ghost; packages/tui/src/logo.ts wordmark now GHOST (left 'Gho' muted, right 'st' bold; same mark chars _ ^ ~ ,). cli/logo.ts re-exports it. bg-pulse-render only imports `go` (unaffected); cli/ui.ts draws halves per row (non-TTY `wordmark` still to check); view it in the real TUI at S5.
S3e DONE (commit 'ghost: stage 3e license readme'): cli/ui.ts non-TTY wordmark now derived from glyphs (no duplicate ASCII art); LICENSE keeps upstream line + 'Copyright (c) 2026 GHOST 👻'; README.md rewritten as Ghost README with attribution + hosted-services note, no links. README.*.md translations (20 files) untouched and still OpenCode-branded: delete or keep (user decides).
OPEN: Ghost repo/docs URL (default = no links). Remaining URL refs: opencode.ai in skill body (5), error-component crash URL, prompts anomalyco URLs, app.tsx openUrl docs, config $schema hints. Then S4 (updater).
PUSH DONE: history unshallowed (15912 commits), pushed to origin in resumable 1500-commit steps. origin = https://github.com/bello6234/ghost-agent, branch ghost-rebrand is default. Upstream tags NOT pushed. NEXT: URL pass (issues/docs/crash links -> origin repo), then S4. ZSH GOTCHA: always write ${var}:text, never $var:text ($var:r etc. are zsh modifiers). Termux has no /tmp: use $HOME.
URL PASS DONE (commit 'ghost: url pass'): prompts feedback links, crash-report URL (no issue template; param renamed ghost-version), app.tsx docs shortcut -> repo README, README Links section. Kept on purpose: README upstream attribution link, opencode.ai/config.json $schema refs in skill body (the only published schema; Ghost config is identical), service links (zen/go/auth/console/api.opencode.ai), github.handler.ts. Stage 3 COMPLETE. NEXT: S4 updater.
URL pass pushed to origin (632b7da8). S4 STARTED 2026-12-05: goal = Ghost never contacts opencode.ai/npm(opencode-ai)/brew(anomalyco)/choco for updates and never reinstalls the OpenCode binary. Plan: neutralize at choke points (latest() -> current version, upgrade refuses, autoupdate default OFF, install/uninstall method tables), do not rewrite the module.
S4a DONE (commit 'ghost: stage 4a updater off'): Installation.UPSTREAM_UPDATES=false (installation/index.ts) gates latest() (returns current version), upgrade() and majorUpgrade() (refuse with Ghost message), and cli/upgrade.ts upgrade() returns undefined (no check, no TUI notification, avoids the 'OpenCode 2.0' offer). userAgent() still 'opencode/...' on purpose (service client identity). NOT YET HANDLED: upgradeMajor/cmd/upgrade.ts text, uninstall.ts, TUI update UI (update-notification, dialog-update, app.tsx opencode.update command, home.tsx 2.0 text), prompts' opencode.ai doc links, tests that assume latest() hits npm. Typecheck at S5 (off-phone).
S4b: applied=[prompt doc links; upgrade command refuses; tui update title; uninstall targets] skipped=[] (commit 'ghost: stage 4b'). Prompts now point to repo README; `ghost upgrade` refuses; uninstall targets ghost names/.ghost paths (protects the opencode fallback install). Left: TUI update UI code (dialog-update, update-notification, home.tsx 2.0 text) is inert because upgrade() returns undefined; check at S5 that /update never appears. NEXT: S5 build via GitHub Actions on origin (user has gh + workflow scope).
S5a STARTED 2026-12-05: upstream workflows moved to .github/workflows-upstream/ (inert); new .github/workflows/ghost-build.yml (workflow_dispatch only): bun from packageManager, typecheck non-blocking (log artifact), build --target=linux-arm64-musl --skip-embed-web-ui, artifact ghost-linux-arm64-musl. Run: gh workflow run ghost-build.yml -R bello6234/ghost-agent --ref ghost-rebrand; download: gh run download -R bello6234/ghost-agent -n ghost-linux-arm64-musl. NEXT: launcher + ~/.ghost runtime libs (S5b), then test.
S5a STARTED 2026-12-05: upstream workflows moved to .github/workflows-upstream/ (inert); new .github/workflows/ghost-build.yml (workflow_dispatch only): bun from packageManager, typecheck non-blocking (log artifact), build --target=linux-arm64-musl --skip-embed-web-ui, artifact ghost-linux-arm64-musl. Run: gh workflow run ghost-build.yml -R bello6234/ghost-agent --ref ghost-rebrand; download: gh run download -R bello6234/ghost-agent -n ghost-linux-arm64-musl. NEXT: launcher + ~/.ghost runtime libs (S5b), then test.
S3b STARTED: rest of ~/stage3-scan.txt (cli/cmd/*, tui app/keymap/dialog-update, skill/index.ts, customize-opencode.md, logo).
S3a left on purpose: anomalyco/opencode issue/repo URLs in prompts + crash-report URL (need Ghost repo URL), docker tip, /opencode GitHub trigger tips (github.handler.ts pass), 'OpenCode Zen/Go' service names, command id opencode.status, tips for .opencode/tools and .opencode/plugins (verify loaders read .ghost first), `opencode upgrade` tip (stage 4).

## Remaining
S3 text/prompts/logo/README attribution. S4 updater off (upgrade.ts, installation/index.ts, uninstall.ts).
S5 off-phone build (GitHub Actions/Colab) + own launcher + ~/.ghost runtime libs. S6 optional unscoped pkg rename.

## Kept on purpose
Provider id "opencode" (Zen), models catalog, X-Title/X-Source/originator headers, basic-auth user "opencode",
.opencode-version, sst-dev.opencode, plugin engines.opencode, built-in theme id "opencode", "@opencode/Global" ids.
User override: do NOT remove provided models.

## Legal
MIT. Keep upstream notice, add own copyright line + attribution. Rename branding, imply no affiliation.
