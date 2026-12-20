#!/usr/bin/env bash
set -euo pipefail
source ./tools/mirrors.sh

# Bootstrap the pinned Go toolchain through the checked module proxy.
version=$(awk '/^go / { print $2; exit }' go.mod)
goroot=$(GOTOOLCHAIN="go$version" go env GOROOT | tr -d '\r')
case "$RUNNER_OS" in
  Windows) echo "$goroot\\bin" >> "$GITHUB_PATH"; os=win; ext=zip ;;
  macOS) echo "$goroot/bin" >> "$GITHUB_PATH"; os=darwin; ext=tar.gz ;;
  Linux) echo "$goroot/bin" >> "$GITHUB_PATH"; os=linux; ext=tar.gz ;;
  *) exit 1 ;;
esac

case "$RUNNER_ARCH" in
  X64) arch=x64 ;;
  ARM64) arch=arm64 ;;
  *) exit 1 ;;
esac
v=v24.9.0
name=node-$v-$os-$arch
archive=$name.$ext
work=$(mktemp -d)
cd "$work"
for file in SHASUMS256.txt "$archive"; do
  curl --fail --silent --show-error --location --proto '=https' --retry 3 "$NODEJS_ORG_MIRROR/$v/$file" -o "$file"
done
awk -v archive="$archive" '$2==archive {print}' SHASUMS256.txt > checksum
if command -v sha256sum >/dev/null; then
  sha256sum -c checksum
else
  shasum -a 256 -c checksum
fi
if [[ $os == win ]]; then
  unzip -q "$archive"
  cygpath -w "$work/$name" >> "$GITHUB_PATH"
else
  tar xzf "$archive"
  echo "$work/$name/bin" >> "$GITHUB_PATH"
fi
