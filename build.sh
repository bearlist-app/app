#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
source ./tools/mirrors.sh
: "${BEAR_RELEASE_ORIGIN:?Use installer/clients.mjs}"
test -f frontend/dist-client/index.html
os=$(go env GOOS)
arch=$(go env GOARCH)
tags=desktop,production
case "$os" in
  linux) tags+=,webkit2_41 ;;
  darwin) ;;
  *) echo "Windows 请运行 node installer/clients.mjs --targets desktop" >&2; exit 1 ;;
esac
export CGO_ENABLED=1
out="build/$os-$arch"
mkdir -p "$out"
flags="-s -w"
tags+=,clientrelease
flags+=" -X main.releaseCloudURL=$BEAR_RELEASE_ORIGIN -X main.releaseUpdateURL=$BEAR_UPDATE_ORIGIN"
if [[ "$os-$arch" == darwin-arm64 && $(go env GOHOSTARCH) == amd64 ]]; then
  # Execute native tests, then compile the same suite and the release binary for Apple silicon.
  GOARCH=amd64 go test -tags "$tags" ./apps/desktop
  export CC=clang CXX=clang++
  go test -c -tags "$tags" -o "$out/desktop.test" ./apps/desktop
  lipo "$out/desktop.test" -verify_arch arm64
else
  go test -tags "$tags" ./apps/desktop
fi
if [[ $os == linux ]]; then
  go build -trimpath -tags "$tags" -ldflags "$flags" -o "$out/bearlist" ./apps/desktop
  cp apps/desktop/resources/icon.png "$out/bearlist.png"
else
  app="$out/小熊日程.app/Contents"
  mkdir -p "$app/MacOS" "$app/Resources"
  go build -trimpath -tags "$tags" -ldflags "$flags" -o "$app/MacOS/BearList" ./apps/desktop
  if [[ "$arch" == arm64 ]]; then lipo "$app/MacOS/BearList" -verify_arch arm64; fi
  cp apps/desktop/resources/Info.plist "$app/"
  icons="build/BearList.iconset"
  mkdir -p "$icons"
  for n in 16 32 128 256 512; do
    sips -z "$n" "$n" apps/desktop/resources/icon.png --out "$icons/icon_${n}x${n}.png" >/dev/null
    sips -z "$((n*2))" "$((n*2))" apps/desktop/resources/icon.png --out "$icons/icon_${n}x${n}@2x.png" >/dev/null
  done
  iconutil -c icns "$icons" -o "$app/Resources/BearList.icns"
  plutil -lint "$app/Info.plist"
  codesign --force --sign - "$out/小熊日程.app"
  codesign --verify --strict "$out/小熊日程.app"
fi
