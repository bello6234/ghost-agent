# Ghost Release Engineering Guide

This document describes Ghost's current release process, versioning, Android/Termux ARM64 build outputs, runtime library packaging, and verification checklist.

> [!NOTE]
> Do not create or overwrite public GitHub Releases without maintainer approval.

---

## Existing Releases & Tags

Published on [github.com/bello6234/ghost-agent/releases](https://github.com/bello6234/ghost-agent/releases):

| Tag | Title | Assets | Notes |
| :--- | :--- | :--- | :--- |
| `v0.1.2-termux` | Ghost v0.1.2 (Termux ARM64) (Latest) | `ghost-termux-arm64.tar.gz` (~67.8 MB), `.sha256` | NVIDIA compaction offloading, `GHOST_COMPACT_MODEL`, fallback |
| `v0.1.1-termux` | Ghost v0.1.1 (Termux ARM64) | `ghost-termux-arm64.tar.gz`, `.sha256` | Anti-ratcheting compaction fix *(release body contains a minor shell-expansion typo: `/data/data/com.termux/files/usr/bin/zsh.0859` instead of `$0.0859`)* |
| `v0.1.0-termux` | Ghost v0.1.0 (Termux ARM64) | `ghost-termux-arm64.tar.gz`, `.sha256` | Initial standalone ARM64 musl release |

Upstream OpenCode tags (such as `v1.19.3`) exist locally from fetching `upstream` and are **not** Ghost Termux release tags.

---

## Versioning Strategy

- **Release tags:** `v<major>.<minor>.<patch>-termux` (SemVer with `-termux` suffix distinguishing fork releases from inherited upstream package versions).
- **Source branch:** `ghost-rebrand` (default branch on `origin`).
- **Package `version` field:** `packages/opencode/package.json` currently keeps `1.19.3` (inherited from upstream OpenCode). `ghost --version` reflects the build script's generated channel/version string (e.g., `0.0.0-ghost-rebrand-<timestamp>` for local builds).
- **Backup tags:** Maintainers may keep internal tags such as `backup-before-compact-model`; do not confuse them with public releases.

---

## Building the Termux ARM64 Binary

```bash
bun install --frozen-lockfile
cd packages/opencode
bun run script/build.ts --target=linux-arm64-musl --skip-embed-web-ui
```

Output path (intentionally uses `pkg.name`, which remains `opencode` for fork compatibility):

```text
packages/opencode/dist/opencode-linux-arm64-musl/bin/ghost
```

Key build notes verified in `packages/opencode/script/build.ts`:
- Targets `bun` compile target `bun-linux-arm64-musl`
- `--skip-embed-web-ui` avoids building and embedding the full web UI bundle
- Compiles `GHOST_LIBC='musl'`, `FFF_LIBC='"musl"'`, and `OPENTUI_LIBC='"musl"'`
- Passes `execArgv` including `--user-agent=opencode/${Script.version}` and `--use-system-ca` (inherited upstream setting)

---

## Runtime Libraries & Archive Contents

Because Termux uses Android Bionic rather than musl, the release tarball (`ghost-termux-arm64.tar.gz`) must contain the standalone binary together with the musl loader and runtime libraries required on Termux. Verified with `readelf -d` on the installed ARM64 binary:

- `ghost` (`INTERP: /lib/ld-musl-aarch64.so.1`; `NEEDED`: `libstdc++.so.6`, `libc.musl-aarch64.so.1`)
- `ld-musl-aarch64.so.1` (executable musl dynamic loader)
- `libc.musl-aarch64.so.1` (symlink to `ld-musl-aarch64.so.1` in `package-termux-arm64.sh`; byte-identical copy on the pre-`v3.25` local Termux install with SHA-256 `55c6590cb062ec33cf76c2c68cb736e0f845945413651d8addec5f05cd5fcef7`)
- `libstdc++.so.6` (symlink to `libstdc++.so.6.runtime` with `SONAME: libstdc++.so.6`; `NEEDED`: `libc.musl-aarch64.so.1`, `libgcc_s.so.1`)
- `libgcc_s.so.1` (`SONAME: libgcc_s.so.1`; `NEEDED`: `libc.musl-aarch64.so.1`)

### Requirements for a Future Reliable Termux Installer

Before shipping a one-command installer script, it must:

1. Verify architecture (`uname -m` == `aarch64`) and Termux environment (`$PREFIX` set, `curl`, `tar`, `sha256sum`, `ca-certificates` present).
2. Download `ghost-termux-arm64.tar.gz` and `ghost-termux-arm64.tar.gz.sha256` into a temporary staging dir (never directly over the active `$HOME/.ghost/ghost`).
3. Verify `sha256sum -c ghost-termux-arm64.tar.gz.sha256` before extracting; abort on mismatch.
4. Preserve user config/data directories and back up the previous binary before replacing it atomically.
5. Verify all required runtime files exist (`ghost`, `ld-musl-aarch64.so.1`, `libc.musl-aarch64.so.1`, `libgcc_s.so.1`, `libstdc++.so.6`) and set `+x` on `ghost` and `ld-musl-aarch64.so.1`.
6. Write `$PREFIX/bin/ghost` with `unset LD_PRELOAD`, `GHOST_DISABLE_CHANNEL_DB=1`, `GHOST_DISABLE_AUTOUPDATE=1`, `SSL_CERT_FILE="$PREFIX/etc/tls/cert.pem"`, and `exec "$HOME/.ghost/ld-musl-aarch64.so.1" --library-path "$HOME/.ghost" "$HOME/.ghost/ghost" "$@"`.
7. Smoke-test `"$PREFIX/bin/ghost" --version` and restore the backup if it fails.

### Packaging Automation (`script/package-termux-arm64.sh`)

`.github/workflows/ghost-build.yml` invokes `script/package-termux-arm64.sh` (default Alpine `v3.25`, supported until `2028-11-01`) after compiling `linux-arm64-musl` to produce `dist/termux/ghost-termux-arm64.tar.gz` and `dist/termux/ghost-termux-arm64.tar.gz.sha256` using official Alpine `aarch64` packages (`musl`, `libgcc`, `libstdc++`) without copying host glibc/x64 libraries.

- **Cryptographic verification (fails closed):**
  1. Verifies `APKINDEX.tar.gz` RSA signature against the pinned official Alpine key in `script/alpine-keys/alpine-devel@lists.alpinelinux.org-616ae350.rsa.pub` (SHA-256 `d11f6b21c61b4274e182eb888883a8ba8acdbf820dcc7a6d82a7d9fc2fd2836d`) via `openssl dgst` before trusting metadata.
  2. Verifies each downloaded APK's `.SIGN.RSA*` signature over its compressed control stream, matches the `Q1` SHA-1 checksum from the verified `APKINDEX`, validates `.PKGINFO` (`pkgname`, `pkgver`, `arch = aarch64`), and verifies the compressed data stream SHA-256 against `.PKGINFO`'s `datahash`.
  3. Rejects unsigned APKs, unknown keys, invalid signatures, wrong architectures, path traversal, hard links, special files, and duplicates.
- **Provenance (`RUNTIME_MANIFEST.json`):** Records Ghost Git commit, target architecture, build target, Bun version, Alpine branch, APK names/versions/SHA-256 digests, signing key fingerprint, binary SHA-256, and UTC build timestamp. Build provenance is **not** a claim of bit-for-bit reproducibility (which has not been demonstrated).
- **Offline mode:** `--runtime-dir <dir>` packages pre-verified local ARM64 musl libraries and explicitly marks `runtime_source: "local_dir_unverified_signatures"`.

### Safe Termux Installer / Upgrader (`script/install-termux.sh`)

Use `script/install-termux.sh` with `--install` or `--upgrade` (and optionally `--archive` + `--checksum` for offline verified installs). It:
- Rejects non-ARM64 architectures, invalid paths, and shell metacharacters in launcher path overrides.
- Verifies SHA-256 **before** reading or extracting archive contents.
- Validates every tar member strictly in Python (no `../`, no absolute paths, no hard links, no special files, no duplicates, strict filename allowlist, restricted relative symlinks only, sanitized mode bits).
- Refuses to overwrite unrelated binaries at `$PREFIX/bin/ghost` and never touches user configs/history.
- Backs up existing runtime files into a collision-proof `.backup.<timestamp>.XXXXXX` directory before modifying live files.
- Uses per-file atomic `rename()` on the same filesystem (**not** a multi-file filesystem transaction), paired with `EXIT`/`INT`/`TERM` rollback (`set +e`) and automatic `--version` smoke-test verification.

---

## Checksum & Build Provenance Verification

Generate checksum:

```bash
sha256sum ghost-termux-arm64.tar.gz > ghost-termux-arm64.tar.gz.sha256
```

Verify checksum before uploading and in user docs:

```bash
sha256sum -c ghost-termux-arm64.tar.gz.sha256
```

### Independent Verification via GitHub Artifact Attestations

`.github/workflows/ghost-build.yml` generates SLSA build provenance using `actions/attest-build-provenance` (pinned commit `4d101475d8b20a2381f78447822ac1eab6504dd8` / `v4.2.2`), scoped strictly to `build-termux-arm64` (`id-token: write`, `attestations: write`, `contents: read`). No private signing keys are stored in the repository.

After downloading an attested release artifact, users can verify it independently of the `.sha256` file:

```bash
gh attestation verify ghost-termux-arm64.tar.gz -R bello6234/ghost-agent
```

> [!NOTE]
> Attestation generation requires a live run of `ghost-build.yml` on GitHub Actions. It is **not** retroactively active on prior releases (`v0.1.0-termux` through `v0.1.2-termux`).

---

## Pre-Release Verification Checklist

1. Confirm clean `git status` on `ghost-rebrand` and record exact commit SHA.
2. Run validation: `bun run lint`, `bun typecheck` (from `packages/opencode`), and targeted `bun test`.
3. Build `linux-arm64-musl` binary cleanly.
4. Package `ghost` + required musl loader/libraries into `ghost-termux-arm64.tar.gz` and generate `.sha256`.
5. Before testing an upgrade on a real Termux device, back up all three locations and test in a separate directory first:
   - `cp -a "$HOME/.ghost" "$HOME/.ghost.pre-rc-bak"`
   - `cp -a "$PREFIX/bin/ghost" "$PREFIX/bin/ghost.pre-rc-bak"`
   - `cp -a "$HOME/.local/share/ghost" "$HOME/.local/share/ghost.pre-rc-bak"`
   Verify the RC in an isolated `GHOST_HOME` / `GHOST_BIN_DIR` first, verify `gh attestation verify ghost-termux-arm64.tar.gz -R bello6234/ghost-agent` (for CI-attested releases) and `sha256sum -c ghost-termux-arm64.tar.gz.sha256`, verify `ghost --version` / `--help` / `ghost models`, and (after upgrading with approval) verify the SQLite database opens cleanly and previous sessions remain readable (`ghost session list` or read-only SQLite check).
6. Draft concise release notes covering:
   - Commit range since previous `-termux` tag
   - Default/config changes (e.g., `48K / 64K` threshold change in `6d1981a4ad`)
   - Known limitations
   - Avoid unescaped `$` inside double-quoted shell strings when calling `gh release create --notes "..."`! (Use a single-quoted heredoc or `--notes-file`.)
7. Obtain maintainer approval before publishing.
