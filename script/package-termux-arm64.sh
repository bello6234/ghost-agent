#!/usr/bin/env sh
# Package a self-contained Android/Termux ARM64 musl Ghost release tarball
# with strict Alpine v2 RSA signature, Q1 control hash, .PKGINFO arch, and
# datahash verification (fails closed on any missing/invalid signature).
#
# Never copies host glibc/x86_64 libraries.
# Output:
#   <out-dir>/ghost-termux-arm64.tar.gz
#   <out-dir>/ghost-termux-arm64.tar.gz.sha256
#
# Note: TLS CA certificates are NOT bundled statically; Termux maintains them
# via `ca-certificates` at $PREFIX/etc/tls/cert.pem, configured in the wrapper.

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
BINARY=""
RUNTIME_DIR=""
OUT_DIR="dist/termux"
ALPINE_BRANCH="v3.25"
ALPINE_MIRROR="https://dl-cdn.alpinelinux.org/alpine"
ALPINE_KEYS_DIR="${SCRIPT_DIR}/alpine-keys"

usage() {
  cat <<'EOF'
Usage: package-termux-arm64.sh --binary PATH [options]

Options:
  --binary PATH          Path to compiled linux-arm64-musl ghost binary (required)
  --runtime-dir DIR      Directory with pre-verified aarch64 musl runtime libs (offline)
  --out-dir DIR          Output directory (default: dist/termux)
  --alpine-branch VER    Alpine branch for musl/libgcc/libstdc++ (default: v3.25)
  --alpine-mirror URL    Alpine mirror base URL
  --alpine-keys-dir DIR  Directory of trusted Alpine *.rsa.pub keys
  -h, --help             Show this help
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --binary) BINARY="${2:-}"; shift 2 ;;
    --runtime-dir) RUNTIME_DIR="${2:-}"; shift 2 ;;
    --out-dir) OUT_DIR="${2:-}"; shift 2 ;;
    --alpine-branch) ALPINE_BRANCH="${2:-}"; shift 2 ;;
    --alpine-mirror) ALPINE_MIRROR="${2:-}"; shift 2 ;;
    --alpine-keys-dir) ALPINE_KEYS_DIR="${2:-}"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "error: unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
done

[ -n "$BINARY" ] || { echo "error: --binary is required" >&2; exit 2; }
[ -f "$BINARY" ] || { echo "error: binary not found: $BINARY" >&2; exit 1; }

for cmd in tar sha256sum python3; do
  command -v "$cmd" >/dev/null 2>&1 || { echo "error: missing required tool: $cmd" >&2; exit 1; }
done

if command -v readelf >/dev/null 2>&1; then
  readelf -h "$BINARY" 2>/dev/null | grep -q "AArch64" || { echo "error: binary is not ELF AArch64: $BINARY" >&2; exit 1; }
  readelf -l "$BINARY" 2>/dev/null | grep -q "/lib/ld-musl-aarch64.so.1" || { echo "error: binary does not target musl aarch64 loader: $BINARY" >&2; exit 1; }
fi

# Use TMPDIR when available (Termux may not provide /tmp).
BASE_TMP="${TMPDIR:-$HOME}"
STAGE="$(mktemp -d "${BASE_TMP%/}/ghost-pkg.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT INT TERM

BUNDLE="$STAGE/bundle"
mkdir -p "$BUNDLE" "$OUT_DIR"

cp "$BINARY" "$BUNDLE/ghost"
chmod 755 "$BUNDLE/ghost"

GIT_COMMIT="$(git rev-parse HEAD 2>/dev/null || echo unknown)"
BUN_VER="$(bun --version 2>/dev/null || echo unknown)"
BUILD_TS="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
BINARY_SHA256="$(sha256sum "$BUNDLE/ghost" | awk '{print $1}')"

fetch_alpine_runtime() {
  for cmd in curl openssl; do
    command -v "$cmd" >/dev/null 2>&1 || { echo "error: $cmd is required for verified Alpine packaging (failing closed)" >&2; exit 1; }
  done
  [ -d "$ALPINE_KEYS_DIR" ] || { echo "error: Alpine trusted keys directory not found: $ALPINE_KEYS_DIR (failing closed)" >&2; exit 1; }

  REPO_URL="${ALPINE_MIRROR%/}/${ALPINE_BRANCH}/main/aarch64"
  APKS="$STAGE/apks"
  EXT="$STAGE/ext"
  mkdir -p "$APKS" "$EXT"

  echo "Fetching Alpine APKINDEX from $REPO_URL"
  curl -fsSL "$REPO_URL/APKINDEX.tar.gz" -o "$APKS/APKINDEX.tar.gz"

  python3 - "$APKS/APKINDEX.tar.gz" "$REPO_URL" "$APKS" "$EXT" "$ALPINE_KEYS_DIR" "$ALPINE_BRANCH" "$GIT_COMMIT" "$BUN_VER" "$BUILD_TS" "$BINARY_SHA256" "$BUNDLE/RUNTIME_MANIFEST.json" <<'PY'
import base64, hashlib, io, json, pathlib, subprocess, sys, tarfile, tempfile, urllib.request, zlib

(
    index_path,
    repo_url,
    apks_dir_s,
    ext_dir_s,
    keys_dir_s,
    alpine_branch,
    git_commit,
    bun_ver,
    build_ts,
    binary_sha256,
    manifest_path,
) = sys.argv[1:]

apks_dir = pathlib.Path(apks_dir_s)
ext_dir = pathlib.Path(ext_dir_s)
keys_dir = pathlib.Path(keys_dir_s)
wanted = ("musl", "libgcc", "libstdc++")
expected_arch = "aarch64"

def split_gzip_streams(data: bytes):
    streams = []
    pos = 0
    while pos < len(data):
        if data[pos:pos+2] != b"\x1f\x8b":
            raise SystemExit("error: unexpected non-gzip trailing data in APK archive (failing closed)")
        dec = zlib.decompressobj(16 + zlib.MAX_WBITS)
        try:
            uncomp = dec.decompress(data[pos:])
        except zlib.error as exc:
            raise SystemExit(f"error: corrupt gzip stream in APK archive: {exc}")
        if not dec.eof:
            raise SystemExit("error: truncated gzip stream in APK archive")
        consumed = len(data) - pos - len(dec.unused_data)
        streams.append((data[pos:pos+consumed], uncomp))
        pos += consumed
    return streams

def verify_signature(sig_stream_uncomp: bytes, signed_compressed_bytes: bytes, label: str):
    with tarfile.open(fileobj=io.BytesIO(sig_stream_uncomp), mode="r:") as tf:
        sig_members = [m for m in tf.getmembers() if m.isfile() and m.name.startswith(".SIGN.RSA")]
        if not sig_members:
            raise SystemExit(f"error: {label} is unsigned (no .SIGN.RSA* member found; failing closed)")
        verified_key = None
        for member in sig_members:
            if member.name.startswith(".SIGN.RSA256."):
                key_name = member.name[len(".SIGN.RSA256."):]
                digest_flag = "-sha256"
            elif member.name.startswith(".SIGN.RSA."):
                key_name = member.name[len(".SIGN.RSA."):]
                digest_flag = "-sha1"
            else:
                continue
            # Reject path separators in key names to prevent traversal into arbitrary key files.
            if "/" in key_name or "\\" in key_name or ".." in key_name:
                raise SystemExit(f"error: unsafe signing key name in {label}: {key_name}")
            key_path = keys_dir / key_name
            if not key_path.is_file():
                continue
            sig_bytes = tf.extractfile(member).read()
            with tempfile.TemporaryDirectory() as td:
                sig_f = pathlib.Path(td) / "sig"
                dat_f = pathlib.Path(td) / "data"
                sig_f.write_bytes(sig_bytes)
                dat_f.write_bytes(signed_compressed_bytes)
                res = subprocess.run(
                    ["openssl", "dgst", digest_flag, "-verify", str(key_path), "-signature", str(sig_f), str(dat_f)],
                    capture_output=True,
                    text=True,
                )
                if res.returncode == 0:
                    verified_key = {
                        "name": key_name,
                        "digest": digest_flag.lstrip("-"),
                        "sha256": hashlib.sha256(key_path.read_bytes()).hexdigest(),
                    }
                    break
        if verified_key is None:
            raise SystemExit(
                f"error: {label} signature verification failed against trusted keys in {keys_dir} (failing closed)"
            )
        return verified_key

def safe_extract_data_tar(data_uncomp: bytes, dest_dir: pathlib.Path, label: str):
    base = dest_dir.resolve()
    seen = set()
    with tarfile.open(fileobj=io.BytesIO(data_uncomp), mode="r:") as tf:
        for member in tf.getmembers():
            norm = pathlib.PurePosixPath(member.name)
            if member.name.startswith("/") or ".." in norm.parts:
                raise SystemExit(f"error: unsafe path in {label}: {member.name}")
            if member.name in seen:
                raise SystemExit(f"error: duplicate entry in {label}: {member.name}")
            seen.add(member.name)
            if member.islnk():
                raise SystemExit(f"error: unexpected hard link in {label}: {member.name}")
            if not (member.isreg() or member.issym() or member.isdir()):
                raise SystemExit(f"error: unexpected special file in {label}: {member.name}")
            if member.issym():
                if member.linkname.startswith("/") or ".." in pathlib.PurePosixPath(member.linkname).parts:
                    raise SystemExit(f"error: unsafe symlink target in {label}: {member.name} -> {member.linkname}")
            target = (base / member.name).resolve()
            if base not in target.parents and target != base:
                raise SystemExit(f"error: path escapes extraction dir in {label}: {member.name}")
            # Sanitize modes: drop setuid/setgid/sticky bits.
            member.mode = member.mode & 0o777
            tf.extract(member, dest_dir)

# 1. Verify APKINDEX.tar.gz signature BEFORE trusting any metadata inside it.
idx_raw = pathlib.Path(index_path).read_bytes()
idx_streams = split_gzip_streams(idx_raw)
if len(idx_streams) != 2:
    raise SystemExit(f"error: expected 2 gzip streams in signed APKINDEX.tar.gz, got {len(idx_streams)} (failing closed)")
idx_key = verify_signature(idx_streams[0][1], idx_streams[1][0], "APKINDEX.tar.gz")
print(f"Verified APKINDEX.tar.gz with {idx_key['name']} ({idx_key['digest']})")

with tarfile.open(fileobj=io.BytesIO(idx_streams[1][1]), mode="r:") as tf:
    member = tf.extractfile("APKINDEX")
    if member is None:
        raise SystemExit("error: APKINDEX missing from verified archive")
    idx_text = member.read().decode("utf-8", errors="replace")

found = {}
for block in idx_text.strip().split("\n\n"):
    meta = {}
    for line in block.splitlines():
        if ":" in line:
            k, v = line.split(":", 1)
            meta[k] = v
    name = meta.get("P")
    if name in wanted and name not in found:
        found[name] = meta

missing = [p for p in wanted if p not in found]
if missing:
    raise SystemExit(f"error: required packages missing from verified APKINDEX: {missing}")

runtime_records = []

# 2. Download and cryptographically verify each required APK before extracting.
for name in wanted:
    meta = found[name]
    arch = meta.get("A", "")
    if arch != expected_arch:
        raise SystemExit(f"error: unexpected arch '{arch}' for {name} in APKINDEX (expected {expected_arch})")
    ver = meta["V"]
    cksum = meta.get("C", "")
    if not cksum.startswith("Q1"):
        raise SystemExit(f"error: unsupported or missing Q1 checksum for {name} in APKINDEX (failing closed)")
    filename = f"{name}-{ver}.apk"
    url = f"{repo_url}/{filename}"
    dest = apks_dir / filename
    print(f"Downloading {filename}")
    urllib.request.urlretrieve(url, dest)
    apk_raw = dest.read_bytes()
    apk_sha256 = hashlib.sha256(apk_raw).hexdigest()

    apk_streams = split_gzip_streams(apk_raw)
    if len(apk_streams) != 3:
        raise SystemExit(f"error: expected 3 gzip streams in signed APK {filename}, got {len(apk_streams)} (failing closed)")

    # 2a. Verify RSA signature over control stream (stream 1).
    pkg_key = verify_signature(apk_streams[0][1], apk_streams[1][0], filename)

    # 2b. Verify control stream matches Q1 SHA-1 from signature-verified APKINDEX.
    expected_q1 = base64.b64decode(cksum[2:])
    actual_q1 = hashlib.sha1(apk_streams[1][0]).digest()
    if actual_q1 != expected_q1:
        raise SystemExit(f"error: Q1 control hash mismatch for {filename} (failing closed)")

    # 2c. Verify .PKGINFO metadata and bind data stream (stream 2) via datahash SHA-256.
    with tarfile.open(fileobj=io.BytesIO(apk_streams[1][1]), mode="r:") as tf:
        pkginfo_member = tf.extractfile(".PKGINFO")
        if pkginfo_member is None:
            raise SystemExit(f"error: .PKGINFO missing from {filename}")
        pkginfo_text = pkginfo_member.read().decode("utf-8", errors="replace")
    pkginfo = {}
    for line in pkginfo_text.splitlines():
        if " = " in line:
            k, v = line.split(" = ", 1)
            pkginfo[k.strip()] = v.strip()
    if pkginfo.get("pkgname") != name:
        raise SystemExit(f"error: .PKGINFO pkgname mismatch in {filename}: {pkginfo.get('pkgname')}")
    if pkginfo.get("pkgver") != ver:
        raise SystemExit(f"error: .PKGINFO pkgver mismatch in {filename}: {pkginfo.get('pkgver')}")
    if pkginfo.get("arch") != expected_arch:
        raise SystemExit(f"error: .PKGINFO arch mismatch in {filename}: {pkginfo.get('arch')} (expected {expected_arch})")
    expected_datahash = pkginfo.get("datahash", "")
    if len(expected_datahash) != 64:
        raise SystemExit(f"error: missing or invalid datahash in {filename} .PKGINFO (failing closed)")
    actual_datahash = hashlib.sha256(apk_streams[2][0]).hexdigest()
    if actual_datahash != expected_datahash:
        raise SystemExit(f"error: data stream SHA-256 mismatch for {filename} (failing closed)")

    print(f"Verified {filename} (RSA={pkg_key['name']}, Q1=ok, datahash=ok, arch={expected_arch})")

    # 2d. Extract verified data stream safely.
    safe_extract_data_tar(apk_streams[2][1], ext_dir, filename)

    runtime_records.append({
        "name": name,
        "version": ver,
        "arch": arch,
        "apk_filename": filename,
        "apk_sha256": apk_sha256,
        "control_q1_b64": cksum,
        "data_sha256": actual_datahash,
        "signing_key": pkg_key,
    })

manifest = {
    "ghost_git_commit": git_commit,
    "target_arch": "aarch64",
    "build_target": "linux-arm64-musl",
    "bun_version": bun_ver,
    "build_timestamp_utc": build_ts,
    "binary_sha256": binary_sha256,
    "runtime_source": "alpine_verified",
    "alpine_branch": alpine_branch,
    "apkindex_sha256": hashlib.sha256(idx_raw).hexdigest(),
    "apkindex_signing_key": idx_key,
    "runtime_packages": runtime_records,
    "reproducibility": "provenance_recorded_not_bit_for_bit_verified",
}
pathlib.Path(manifest_path).write_text(json.dumps(manifest, indent=2) + "\n")
PY

  cp "$EXT/lib/ld-musl-aarch64.so.1" "$BUNDLE/ld-musl-aarch64.so.1"
  chmod 755 "$BUNDLE/ld-musl-aarch64.so.1"
  ln -sf ld-musl-aarch64.so.1 "$BUNDLE/libc.musl-aarch64.so.1"

  cp "$EXT/usr/lib/libgcc_s.so.1" "$BUNDLE/libgcc_s.so.1"
  chmod 644 "$BUNDLE/libgcc_s.so.1"

  real_stdcxx="$(find "$EXT/usr/lib" -maxdepth 1 -type f -name 'libstdc++.so.6.*' | head -n 1)"
  [ -n "$real_stdcxx" ] || { echo "error: libstdc++.so.6.* not found in verified Alpine libstdc++ package" >&2; exit 1; }
  stdcxx_base="$(basename "$real_stdcxx")"
  cp "$real_stdcxx" "$BUNDLE/$stdcxx_base"
  chmod 644 "$BUNDLE/$stdcxx_base"
  ln -sf "$stdcxx_base" "$BUNDLE/libstdc++.so.6"
}

copy_runtime_dir() {
  [ -d "$RUNTIME_DIR" ] || { echo "error: runtime dir not found: $RUNTIME_DIR" >&2; exit 1; }
  for req in ld-musl-aarch64.so.1 libgcc_s.so.1 libstdc++.so.6; do
    [ -e "$RUNTIME_DIR/$req" ] || { echo "error: missing required runtime file: $RUNTIME_DIR/$req" >&2; exit 1; }
  done

  cp "$RUNTIME_DIR/ld-musl-aarch64.so.1" "$BUNDLE/ld-musl-aarch64.so.1"
  chmod 755 "$BUNDLE/ld-musl-aarch64.so.1"
  ln -sf ld-musl-aarch64.so.1 "$BUNDLE/libc.musl-aarch64.so.1"

  cp "$RUNTIME_DIR/libgcc_s.so.1" "$BUNDLE/libgcc_s.so.1"
  chmod 644 "$BUNDLE/libgcc_s.so.1"

  if [ -L "$RUNTIME_DIR/libstdc++.so.6" ]; then
    target_rel="$(readlink "$RUNTIME_DIR/libstdc++.so.6")"
    case "$target_rel" in
      /*|*..*|"") echo "error: unsafe symlink target for libstdc++.so.6: $target_rel" >&2; exit 1 ;;
    esac
    target_file="$RUNTIME_DIR/$target_rel"
    [ -f "$target_file" ] || { echo "error: broken symlink $RUNTIME_DIR/libstdc++.so.6 -> $target_rel" >&2; exit 1; }
    target_base="$(basename "$target_file")"
    cp "$target_file" "$BUNDLE/$target_base"
    chmod 644 "$BUNDLE/$target_base"
    ln -sf "$target_base" "$BUNDLE/libstdc++.so.6"
  else
    cp "$RUNTIME_DIR/libstdc++.so.6" "$BUNDLE/libstdc++.so.6"
    chmod 644 "$BUNDLE/libstdc++.so.6"
  fi

  python3 - "$GIT_COMMIT" "$BUN_VER" "$BUILD_TS" "$BINARY_SHA256" "$BUNDLE" <<'PY'
import hashlib, json, pathlib, sys
git_commit, bun_ver, build_ts, binary_sha256, bundle_s = sys.argv[1:]
bundle = pathlib.Path(bundle_s)
files = {}
for name in ("ld-musl-aarch64.so.1", "libgcc_s.so.1", "libstdc++.so.6"):
    p = bundle / name
    files[name] = hashlib.sha256(p.read_bytes()).hexdigest()
manifest = {
    "ghost_git_commit": git_commit,
    "target_arch": "aarch64",
    "build_target": "linux-arm64-musl",
    "bun_version": bun_ver,
    "build_timestamp_utc": build_ts,
    "binary_sha256": binary_sha256,
    "runtime_source": "local_dir_unverified_signatures",
    "runtime_files_sha256": files,
    "reproducibility": "provenance_recorded_not_bit_for_bit_verified",
}
(bundle / "RUNTIME_MANIFEST.json").write_text(json.dumps(manifest, indent=2) + "\n")
PY
}

if [ -n "$RUNTIME_DIR" ]; then
  copy_runtime_dir
else
  fetch_alpine_runtime
fi

if command -v readelf >/dev/null 2>&1; then
  for lib in "$BUNDLE/ld-musl-aarch64.so.1" "$BUNDLE/libgcc_s.so.1" "$BUNDLE/libstdc++.so.6"; do
    readelf -h "$lib" 2>/dev/null | grep -q "AArch64" || { echo "error: not ELF AArch64: $lib" >&2; exit 1; }
  done
fi

(cd "$BUNDLE" && sha256sum ghost ld-musl-aarch64.so.1 libgcc_s.so.1 libstdc++.so.6 > SHA256SUMS)

ARCHIVE_NAME="ghost-termux-arm64.tar.gz"
tar -czf "$OUT_DIR/$ARCHIVE_NAME" -C "$BUNDLE" .
(cd "$OUT_DIR" && sha256sum "$ARCHIVE_NAME" > "${ARCHIVE_NAME}.sha256")

echo "Packaged: $OUT_DIR/$ARCHIVE_NAME"
echo "Checksum: $OUT_DIR/${ARCHIVE_NAME}.sha256"
cat "$OUT_DIR/${ARCHIVE_NAME}.sha256"
