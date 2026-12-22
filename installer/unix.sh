#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source ./tools/mirrors.sh
version=$(sed -n 's/^  "version": "\([0-9.]*\)",/\1/p' < <(tr -d '\r' < frontend/package.json))
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
if [[ ${1:-} != --reuse-build ]]; then exec node installer/clients.mjs --targets desktop; fi
os=$(go env GOOS)
arch=$(go env GOARCH)
src="build/$os-$arch"
case "$os" in
  linux)
    case "$arch" in amd64|arm64) ;; *) exit 2 ;; esac
    stage=$(mktemp -d)
    trap 'rm -rf -- "$stage"' EXIT
    chmod 0755 "$stage"
    mkdir -p "$stage/DEBIAN" "$stage/usr/share/applications"
    install -Dm755 "$src/bearlist" "$stage/usr/bin/bearlist"
    install -Dm644 "$src/bearlist.png" "$stage/usr/share/pixmaps/bearlist.png"
    cat > "$stage/usr/share/applications/bearlist.desktop" <<'DESKTOP'
[Desktop Entry]
Name=BearList
Name[zh_CN]=小熊清单
Type=Application
Exec=/usr/bin/bearlist
Icon=bearlist
StartupWMClass=bearlist
Terminal=false
Categories=Office;ProjectManagement;
DESKTOP
    cat > "$stage/DEBIAN/control" <<CONTROL
Package: bearlist
Version: $version
Architecture: $arch
Maintainer: BearList
Section: utils
Priority: optional
Depends: libgtk-3-0 | libgtk-3-0t64, libwebkit2gtk-4.1-0, libayatana-appindicator3-1 | libappindicator3-1
Recommends: libgtk-layer-shell0, fonts-noto-cjk
Description: BearList desktop client
CONTROL
    out="build/BearList-$version-linux-$arch.deb"
    dpkg-deb --root-owner-group --build "$stage" "$out"
    dpkg-deb --info "$out"
    dpkg-deb --contents "$out"
    dpkg-deb --fsys-tarfile "$out" | tar -xOf - ./usr/share/pixmaps/bearlist.png | cmp - apps/desktop/resources/icon.png
    (cd build && sha256sum "$(basename "$out")") > "$out.sha256"
    ;;
  darwin)
    out="build/BearList-$version-macos-$arch.pkg"
    app="$src/小熊清单.app"
    icon=$(plutil -extract CFBundleIconFile raw "$app/Contents/Info.plist")
    test -s "$app/Contents/Resources/$icon"
    codesign --verify --strict "$app"
    pkgbuild --component "$app" --install-location /Applications --identifier org.bearlist.desktop --version "$version" "$out"
    pkgutil --payload-files "$out"
    (cd build && shasum -a 256 "$(basename "$out")") > "$out.sha256"
    ;;
  *) echo 'Unsupported platform' >&2; exit 2 ;;
esac
