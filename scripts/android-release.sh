#!/usr/bin/env bash
# GitNote Android Release 打包脚本（在 Linux / WSL 内执行）。
# 固定步骤：环境校验 -> 修复 CRLF/权限 -> 安装依赖 -> 构建签名 APK/AAB -> 校验 -> 导出。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="${TARGET:-aarch64}"
OUT_DIR="${OUT_DIR:-$ROOT/android-dist}"
SIGNING_ENV="${SIGNING_ENV:-$HOME/.gitnote-release/signing.env}"

log() { printf '[android-release] %s\n' "$*"; }
die() { printf '[android-release] ERROR: %s\n' "$*" >&2; exit 1; }

JAVA_HOME="${JAVA_HOME:-/usr/lib/jvm/java-17-openjdk-amd64}"
ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
if [ -z "${ANDROID_NDK_HOME:-}" ]; then
  ANDROID_NDK_HOME="$(find "$ANDROID_HOME/ndk" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | sort -V | tail -n 1)"
fi
export JAVA_HOME ANDROID_HOME ANDROID_NDK_HOME
export PATH="$HOME/.cargo/bin:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH"

[ -x "$JAVA_HOME/bin/java" ] || die "JAVA_HOME 无效: $JAVA_HOME"
JAVA_MAJOR="$("$JAVA_HOME/bin/java" -version 2>&1 | awk -F'"' '/version/ {print $2}' | cut -d. -f1)"
case "$JAVA_MAJOR" in
  17|18|19|20|21) ;;
  *) die "需要 JDK 17-21，当前为 $JAVA_MAJOR ($JAVA_HOME)" ;;
esac

[ -d "$ANDROID_HOME" ] || die "ANDROID_HOME 不存在: $ANDROID_HOME"
[ -n "$ANDROID_NDK_HOME" ] || die "未找到 NDK，请设置 ANDROID_NDK_HOME"
NDK_BIN="$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/linux-x86_64/bin"
[ -x "$NDK_BIN/llvm-ranlib" ] || die "NDK 缺少 llvm-ranlib: $NDK_BIN"

case "$TARGET" in
  aarch64|armv7|i686|x86_64)
    RUST_TARGET="$TARGET-linux-android"
    case "$TARGET" in
      armv7) RUST_TARGET="armv7-linux-androideabi" ;;
    esac
    ;;
  universal)
    RUST_TARGETS="aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android"
    ;;
  *) die "TARGET 仅支持 aarch64 / armv7 / i686 / x86_64 / universal" ;;
esac

[ -f "$SIGNING_ENV" ] || die "缺少签名配置: $SIGNING_ENV"
# shellcheck disable=SC1091
. "$SIGNING_ENV"
for key in ANDROID_KEYSTORE_PATH ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS ANDROID_KEY_PASSWORD; do
  [ -n "${!key:-}" ] || die "签名变量为空: $key"
done
[ -f "$ANDROID_KEYSTORE_PATH" ] || die "keystore 不存在: $ANDROID_KEYSTORE_PATH"

command -v node >/dev/null || die "缺少 node"
command -v pnpm >/dev/null || die "缺少 pnpm"
command -v perl >/dev/null || die "缺少 perl（OpenSSL 构建需要）"

if [ "$TARGET" = "universal" ]; then
  for target in $RUST_TARGETS; do
    rustup target list --installed | grep -qx "$target" || rustup target add "$target"
  done
else
  rustup target list --installed | grep -qx "$RUST_TARGET" || rustup target add "$RUST_TARGET"
fi

cd "$ROOT"
VERSION="$(node -p "require('./package.json').version")"

# Windows 工作副本可能带 CRLF；进入 Linux 构建前统一修正。
for file in scripts/openssl-src-perl-wrapper.sh src-tauri/gen/android/gradlew; do
  if [ -f "$file" ]; then
    tr -d '\r' < "$file" > "$file.tmp"
    mv "$file.tmp" "$file"
    chmod +x "$file"
  fi
done

if [ "${SKIP_INSTALL:-0}" != "1" ]; then
  log "安装前端依赖"
  pnpm install --frozen-lockfile
fi

log "构建 signed Release（target=$TARGET）"
# 清掉上次构建的产物与 jniLibs 符号链接，避免旧 crate 名的 .so 被一起打包。
rm -rf src-tauri/gen/android/app/build/outputs src-tauri/gen/android/app/src/main/jniLibs
pnpm android:build --ci --target "$TARGET" --apk --aab

APK="src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk"
AAB="src-tauri/gen/android/app/build/outputs/bundle/universalRelease/app-universal-release.aab"
UNSIGNED_APK="src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release-unsigned.apk"
[ -f "$APK" ] || die "未找到已签名 APK；若只生成 $UNSIGNED_APK，说明签名环境变量未生效"
[ -f "$AAB" ] || die "未找到 AAB: $AAB"

BUILD_TOOLS="$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -n 1)"
log "校验 APK 签名"
"$BUILD_TOOLS/apksigner" verify --print-certs "$APK" >/dev/null || die "APK 签名校验失败"
log "校验 AAB 签名"
"$JAVA_HOME/bin/jarsigner" -verify "$AAB" >/dev/null 2>&1 || die "AAB 签名校验失败"

mkdir -p "$OUT_DIR"
APK_NAME="GitNote-${VERSION}-${TARGET}-release.apk"
AAB_NAME="GitNote-${VERSION}-${TARGET}-release.aab"
cp "$APK" "$OUT_DIR/$APK_NAME"
cp "$AAB" "$OUT_DIR/$AAB_NAME"
(
  cd "$OUT_DIR"
  sha256sum "$APK_NAME" "$AAB_NAME" > SHA256SUMS.txt
)

log "完成：$OUT_DIR/$APK_NAME"
log "完成：$OUT_DIR/$AAB_NAME"
cat "$OUT_DIR/SHA256SUMS.txt"
