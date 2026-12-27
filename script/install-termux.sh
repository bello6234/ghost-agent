#!/usr/bin/env sh
# Safe Android/Termux ARM64 installer and upgrader for Ghost.
#
# Security guarantees:
#   - Rejects non-ARM64 architectures and invalid Termux paths.
#   - Verifies archive SHA-256 BEFORE reading or extracting archive contents.
#   - Validates every archive member strictly in Python (no ../, no absolute
#     paths, no hard links, no special files, no duplicates, strict allowlist,
#     restricted relative symlink targets only, sanitized modes).
#   - Never overwrites unrelated binaries or user config/data directories.
#   - Backs up existing runtime files into a unique collision-proof directory.
#   - Atomicity note: POSIX rename() swaps individual files atomically, NOT a
#     multi-file set as one transaction. Backup + EXIT/INT/TERM rollback
#     recovers from interrupted or failed installs.

set -eu

REPO="bello6234/ghost-agent"
MODE="auto"
VERSION="latest"
LOCAL_ARCHIVE=""
LOCAL_CHECKSUM=""
INSTALL_DIR="${GHOST_HOME:-$HOME/.ghost}"
BIN_DIR="${GHOST_BIN_DIR:-${PREFIX:-}/bin}"
CERT_FILE="${GHOST_CERT_FILE:-${PREFIX:-}/etc/tls/cert.pem}"
LAUNCHER_MARKER="# ghost-agent termux launcher"

usage() {
  cat <<'EOF'
Usage: install-termux.sh [options]

Options:
  --install               Fresh install only (fails if Ghost is already installed)
  --upgrade               Upgrade existing install only (fails if not installed)
  --version TAG           Release tag to download (default: latest)
  --archive PATH          Use a local ghost-termux-arm64.tar.gz archive
  --checksum PATH         Use a local .sha256 file (required with --archive)
  -h, --help              Show this help
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --install) MODE="install"; shift ;;
    --upgrade) MODE="upgrade"; shift ;;
    --version) VERSION="${2:-}"; shift 2 ;;
    --archive) LOCAL_ARCHIVE="${2:-}"; shift 2 ;;
    --checksum) LOCAL_CHECKSUM="${2:-}"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "error: unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
done

fail() {
  echo "error: $1" >&2
  exit 1
}

# Reject shell-metacharacters/newlines in paths interpolated into the launcher wrapper.
for path_val in "$INSTALL_DIR" "$BIN_DIR" "$CERT_FILE"; do
  case "$path_val" in
    *'"'*|*'`'*|*'$'*|*'\\'*|*'
'*) fail "unsafe characters in path: $path_val" ;;
  esac
done

# 1. Detect Termux & Android ARM64.
ARCH="$(uname -m 2>/dev/null || echo unknown)"
case "$ARCH" in
  aarch64|arm64) ;;
  *) fail "unsupported architecture '$ARCH' (only Android/Termux ARM64 / aarch64 is supported)" ;;
esac

[ -n "${PREFIX:-}" ] || [ -n "${GHOST_BIN_DIR:-}" ] || fail "PREFIX is not set; run inside Termux"
[ -n "$BIN_DIR" ] && [ "$BIN_DIR" != "/bin" ] || fail "invalid launcher bin directory: $BIN_DIR"

for cmd in python3 sha256sum mkdir cp mv rm chmod mktemp awk; do
  command -v "$cmd" >/dev/null 2>&1 || fail "missing required command: $cmd"
done

if [ -z "$LOCAL_ARCHIVE" ]; then
  command -v curl >/dev/null 2>&1 || fail "missing required command: curl"
fi

# 2. Validate mode against existing state.
HAS_EXISTING=0
[ -e "$INSTALL_DIR/ghost" ] && HAS_EXISTING=1

if [ "$MODE" = "install" ] && [ "$HAS_EXISTING" -eq 1 ]; then
  fail "Ghost is already installed at $INSTALL_DIR/ghost (use --upgrade to update)"
fi
if [ "$MODE" = "upgrade" ] && [ "$HAS_EXISTING" -eq 0 ]; then
  fail "no existing Ghost installation found at $INSTALL_DIR/ghost (use --install)"
fi
if [ "$MODE" = "auto" ]; then
  if [ "$HAS_EXISTING" -eq 1 ]; then MODE="upgrade"; else MODE="install"; fi
fi

# Refuse to overwrite an unrelated binary at $BIN_DIR/ghost.
LAUNCHER="$BIN_DIR/ghost"
if [ -e "$LAUNCHER" ] && ! grep -qF "$LAUNCHER_MARKER" "$LAUNCHER" 2>/dev/null; then
  if ! grep -qF "ld-musl-aarch64.so.1" "$LAUNCHER" 2>/dev/null; then
    fail "refusing to overwrite unrelated existing file: $LAUNCHER"
  fi
fi

# 3. Prepare staging directory inside install dir so renames stay on same filesystem.
mkdir -p "$INSTALL_DIR" "$BIN_DIR"
STAGE="$(mktemp -d "${INSTALL_DIR}/.stage.XXXXXX")"
BACKUP_DIR=""
INSTALL_STARTED=0
INSTALL_DONE=0
INSTALLED_LIST="$STAGE/installed.list"
: > "$INSTALLED_LIST"

rollback() {
  set +e
  echo "warning: installation failed; rolling back..." >&2
  rm -f "$INSTALL_DIR"/.new.*.$$ 2>/dev/null
  rm -f "$BIN_DIR/.ghost.new.$$" 2>/dev/null
  rollback_err=0
  if [ -n "$BACKUP_DIR" ] && [ -d "$BACKUP_DIR" ]; then
    # Remove any newly written files that were not present in backup.
    if [ -f "$INSTALLED_LIST" ]; then
      while IFS= read -r rel; do
        [ -n "$rel" ] || continue
        if [ ! -e "$BACKUP_DIR/$rel" ] && [ ! -L "$BACKUP_DIR/$rel" ]; then
          rm -rf "$INSTALL_DIR/$rel" || rollback_err=1
        fi
      done < "$INSTALLED_LIST"
    fi
    for entry in "$BACKUP_DIR"/*; do
      [ -e "$entry" ] || [ -L "$entry" ] || continue
      base="$(basename "$entry")"
      [ "$base" = "launcher.sh" ] && continue
      rm -rf "$INSTALL_DIR/$base" || rollback_err=1
      cp -P "$entry" "$INSTALL_DIR/$base" || rollback_err=1
    done
    if [ -f "$BACKUP_DIR/launcher.sh" ]; then
      cp -p "$BACKUP_DIR/launcher.sh" "$LAUNCHER" || rollback_err=1
      chmod 755 "$LAUNCHER" || rollback_err=1
    fi
    if [ "$rollback_err" -eq 0 ]; then
      echo "Rollback complete from $BACKUP_DIR" >&2
    else
      echo "error: rollback encountered errors; inspect backup manually at $BACKUP_DIR" >&2
    fi
  else
    if [ -f "$INSTALLED_LIST" ]; then
      while IFS= read -r rel; do
        [ -n "$rel" ] || continue
        rm -f "$INSTALL_DIR/$rel"
      done < "$INSTALLED_LIST"
    fi
    rm -f "$LAUNCHER"
  fi
}

cleanup() {
  rc=$?
  set +e
  if [ "$INSTALL_STARTED" -eq 1 ] && [ "$INSTALL_DONE" -eq 0 ]; then
    rollback
  fi
  rm -rf "$STAGE" 2>/dev/null
  exit "$rc"
}
trap cleanup EXIT INT TERM

ARCHIVE_PATH="$STAGE/ghost-termux-arm64.tar.gz"
CHECKSUM_PATH="$STAGE/ghost-termux-arm64.tar.gz.sha256"

# 4. Obtain archive + checksum.
if [ -n "$LOCAL_ARCHIVE" ]; then
  [ -f "$LOCAL_ARCHIVE" ] || fail "local archive not found: $LOCAL_ARCHIVE"
  [ -n "$LOCAL_CHECKSUM" ] || fail "--checksum is required when using --archive"
  [ -f "$LOCAL_CHECKSUM" ] || fail "local checksum file not found: $LOCAL_CHECKSUM"
  cp "$LOCAL_ARCHIVE" "$ARCHIVE_PATH"
  cp "$LOCAL_CHECKSUM" "$CHECKSUM_PATH"
else
  if [ "$VERSION" = "latest" ]; then
    BASE_URL="https://github.com/${REPO}/releases/latest/download"
  else
    BASE_URL="https://github.com/${REPO}/releases/download/${VERSION}"
  fi
  echo "Downloading Ghost (${VERSION})..."
  curl -fsSL -o "$ARCHIVE_PATH" "${BASE_URL}/ghost-termux-arm64.tar.gz"
  curl -fsSL -o "$CHECKSUM_PATH" "${BASE_URL}/ghost-termux-arm64.tar.gz.sha256"
fi

# 5. Verify SHA-256 BEFORE extracting anything.
echo "Verifying SHA-256 checksum..."
EXPECTED_HASH="$(awk '{print $1}' "$CHECKSUM_PATH" | head -n 1)"
case "$EXPECTED_HASH" in
  [0-9a-fA-F]*) [ "${#EXPECTED_HASH}" -eq 64 ] || fail "checksum file has invalid SHA-256 length" ;;
  *) fail "checksum file is empty or malformed" ;;
esac
ACTUAL_HASH="$(sha256sum "$ARCHIVE_PATH" | awk '{print $1}')"
if [ "$EXPECTED_HASH" != "$ACTUAL_HASH" ]; then
  fail "SHA-256 mismatch (expected $EXPECTED_HASH, got $ACTUAL_HASH); aborting before extraction"
fi

# 6. Strictly validate and extract archive into staging directory using Python.
EXTRACT="$STAGE/extract"
mkdir -p "$EXTRACT"

python3 - "$ARCHIVE_PATH" "$EXTRACT" <<'PY'
import os, pathlib, re, shutil, sys, tarfile

archive_path, extract_dir_s = sys.argv[1], sys.argv[2]
extract_dir = pathlib.Path(extract_dir_s).resolve()

EXACT_FILES = {"ghost", "ld-musl-aarch64.so.1", "libgcc_s.so.1", "SHA256SUMS", "RUNTIME_MANIFEST.txt", "RUNTIME_MANIFEST.json"}
STDCXX_RE = re.compile(r"^libstdc\+\+\.so\.6(?:\.[A-Za-z0-9._-]+)?$")
REQUIRED = {"ghost", "ld-musl-aarch64.so.1", "libc.musl-aarch64.so.1", "libgcc_s.so.1", "libstdc++.so.6"}

seen = set()
extracted_names = set()
symlinks = {}

with tarfile.open(archive_path, "r:gz") as tf:
    for member in tf.getmembers():
        raw_name = member.name
        # Normalize leading ./ only; reject everything else with slashes, .., or control chars.
        if "\x00" in raw_name or "\n" in raw_name or "\r" in raw_name:
            raise SystemExit(f"error: control character in archive entry name: {raw_name!r}")
        if raw_name.startswith("/"):
            raise SystemExit(f"error: absolute path rejected in archive: {raw_name}")
        norm = raw_name[2:] if raw_name.startswith("./") else raw_name
        if norm in ("", "."):
            if not member.isdir():
                raise SystemExit(f"error: invalid root entry type in archive: {raw_name}")
            continue
        if "/" in norm or "\\" in norm or norm in (".", "..") or ".." in pathlib.PurePosixPath(raw_name).parts:
            raise SystemExit(f"error: path traversal or nested path rejected: {raw_name}")
        if norm in seen:
            raise SystemExit(f"error: duplicate archive entry rejected: {norm}")
        seen.add(norm)

        if member.islnk():
            raise SystemExit(f"error: hard link rejected in archive: {norm}")
        if member.isdir():
            raise SystemExit(f"error: unexpected subdirectory rejected in archive: {norm}")
        if not (member.isreg() or member.issym()):
            raise SystemExit(f"error: unexpected special file type rejected in archive: {norm}")

        allowed_file = (norm in EXACT_FILES) or bool(STDCXX_RE.match(norm))
        allowed_symlink = norm in ("libc.musl-aarch64.so.1", "libstdc++.so.6")
        if member.isreg() and not allowed_file and norm != "libc.musl-aarch64.so.1":
            raise SystemExit(f"error: unexpected file rejected in archive: {norm}")
        if member.issym() and not allowed_symlink:
            raise SystemExit(f"error: unexpected symlink rejected in archive: {norm}")

        dest = (extract_dir / norm).resolve()
        if dest.parent != extract_dir:
            raise SystemExit(f"error: entry escapes extraction dir: {norm}")

        if member.issym():
            target = member.linkname
            if "/" in target or "\\" in target or ".." in target or "\x00" in target or target == "":
                raise SystemExit(f"error: malicious symlink target rejected: {norm} -> {target}")
            if norm == "libc.musl-aarch64.so.1" and target != "ld-musl-aarch64.so.1":
                raise SystemExit(f"error: unexpected libc symlink target: {norm} -> {target}")
            if norm == "libstdc++.so.6" and not STDCXX_RE.match(target):
                raise SystemExit(f"error: unexpected libstdc++ symlink target: {norm} -> {target}")
            symlinks[norm] = target
            extracted_names.add(norm)
            continue

        # Reject unexpected executable bit on non-binary metadata/library files.
        is_exec = bool(member.mode & 0o111)
        if is_exec and norm not in ("ghost", "ld-musl-aarch64.so.1", "libc.musl-aarch64.so.1", "libgcc_s.so.1") and not STDCXX_RE.match(norm):
            raise SystemExit(f"error: unexpected executable file rejected in archive: {norm}")

        src = tf.extractfile(member)
        if src is None:
            raise SystemExit(f"error: unreadable regular file in archive: {norm}")
        with open(extract_dir / norm, "wb") as out:
            shutil.copyfileobj(src, out)
        # Apply strict sanitized modes (drop setuid/setgid/sticky).
        mode = 0o755 if norm in ("ghost", "ld-musl-aarch64.so.1") else 0o644
        os.chmod(extract_dir / norm, mode)
        extracted_names.add(norm)

missing = sorted(REQUIRED - extracted_names)
if missing:
    raise SystemExit(f"error: archive missing required runtime file: {missing[0]}")

for link_name, target in symlinks.items():
    target_path = extract_dir / target
    if not target_path.is_file() or target_path.is_symlink():
        raise SystemExit(f"error: broken or chained symlink in archive: {link_name} -> {target}")
    os.symlink(target, extract_dir / link_name)
PY

if [ ! -f "$CERT_FILE" ]; then
  echo "warning: TLS cert bundle not found at $CERT_FILE; run 'pkg install ca-certificates'" >&2
fi

# 7. Back up existing runtime files into a unique collision-proof directory.
# Backup happens BEFORE INSTALL_STARTED=1 so backup failure never triggers rollback.
RUNTIME_FILES="ghost ld-musl-aarch64.so.1 libc.musl-aarch64.so.1 libgcc_s.so.1 libstdc++.so.6"
if [ "$MODE" = "upgrade" ]; then
  BACKUP_DIR="$(mktemp -d "${INSTALL_DIR}/.backup.$(date +%Y%m%d%H%M%S).XXXXXX")"
  for f in $RUNTIME_FILES; do
    if [ -e "$INSTALL_DIR/$f" ] || [ -L "$INSTALL_DIR/$f" ]; then
      if [ -L "$INSTALL_DIR/$f" ]; then
        target="$(readlink "$INSTALL_DIR/$f")"
        ln -sf "$target" "$BACKUP_DIR/$f"
        case "$target" in
          /*|*..*|"") ;;
          *)
            if [ -f "$INSTALL_DIR/$target" ]; then
              cp -p "$INSTALL_DIR/$target" "$BACKUP_DIR/$target"
            fi
            ;;
        esac
      else
        cp -p "$INSTALL_DIR/$f" "$BACKUP_DIR/$f"
      fi
    fi
  done
  if [ -f "$LAUNCHER" ]; then
    cp -p "$LAUNCHER" "$BACKUP_DIR/launcher.sh"
  fi
fi

# 8. Install runtime files into $INSTALL_DIR using same-filesystem atomic rename per file.
# Note: POSIX rename() swaps individual files atomically, not a multi-file set as one
# transaction; backup + EXIT/INT/TERM rollback protects against interrupted installs.
INSTALL_STARTED=1
for entry in "$EXTRACT"/*; do
  [ -e "$entry" ] || [ -L "$entry" ] || continue
  base="$(basename "$entry")"
  case "$base" in
    SHA256SUMS|RUNTIME_MANIFEST.txt|RUNTIME_MANIFEST.json) continue ;;
  esac
  tmp_dest="$INSTALL_DIR/.new.${base}.$$"
  rm -rf "$tmp_dest"
  cp -P "$entry" "$tmp_dest"
  printf '%s\n' "$base" >> "$INSTALLED_LIST"
  mv -f "$tmp_dest" "$INSTALL_DIR/$base"
done

chmod 755 "$INSTALL_DIR/ghost" "$INSTALL_DIR/ld-musl-aarch64.so.1"

# 9. Write launcher wrapper atomically.
TMP_LAUNCHER="$BIN_DIR/.ghost.new.$$"
cat <<WRAP > "$TMP_LAUNCHER"
#!/data/data/com.termux/files/usr/bin/sh
$LAUNCHER_MARKER
unset LD_PRELOAD
export GHOST_DISABLE_CHANNEL_DB=1
export GHOST_DISABLE_AUTOUPDATE=1
export SSL_CERT_FILE="$CERT_FILE"
exec "$INSTALL_DIR/ld-musl-aarch64.so.1" --library-path "$INSTALL_DIR" "$INSTALL_DIR/ghost" "\$@"
WRAP
chmod 755 "$TMP_LAUNCHER"
mv -f "$TMP_LAUNCHER" "$LAUNCHER"

# 10. Smoke test startup; trap automatically rolls back on failure.
echo "Verifying installed binary..."
if ! VERSION_OUT="$("$LAUNCHER" --version 2>&1)"; then
  echo "$VERSION_OUT" >&2
  fail "smoke test failed ('ghost --version')"
fi
INSTALL_DONE=1

echo "Ghost ${MODE} succeeded: ${VERSION_OUT}"
echo "Binary dir: $INSTALL_DIR"
echo "Launcher:   $LAUNCHER"
if [ -n "$BACKUP_DIR" ]; then
  echo "Backup:     $BACKUP_DIR"
  echo "To rollback manually:"
  echo "  cp -P \"$BACKUP_DIR\"/* \"$INSTALL_DIR/\" && rm -f \"$INSTALL_DIR/launcher.sh\""
  [ -f "$BACKUP_DIR/launcher.sh" ] && echo "  cp -p \"$BACKUP_DIR/launcher.sh\" \"$LAUNCHER\" && chmod 755 \"$LAUNCHER\""
fi
