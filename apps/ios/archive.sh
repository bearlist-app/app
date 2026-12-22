#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
team=$1
method=${2:-}
if [[ "$team" != --check ]]; then
  [[ "$team" =~ ^[A-Z0-9]{10}$ ]] || exit 2
  case "$method" in release-testing|app-store-connect|enterprise) ;; *) exit 2 ;; esac
fi
icons=Assets.xcassets/AppIcon.appiconset
mkdir -p "$icons"
echo '{"info":{"author":"xcode","version":1}}' > Assets.xcassets/Contents.json
echo '{"images":[{"filename":"AppIcon.png","idiom":"universal","platform":"ios","size":"1024x1024"}],"info":{"author":"xcode","version":1}}' > "$icons/Contents.json"
sips -z 1024 1024 -s format jpeg -s formatOptions best icon.png --out opaque.jpg >/dev/null
sips -s format png opaque.jpg --out "$icons/AppIcon.png" >/dev/null
plutil -lint Info.plist BearList.xcodeproj/project.pbxproj
build=(-project BearList.xcodeproj -scheme BearList -configuration Release -destination 'generic/platform=iOS')
if [[ "$team" == --check ]]; then
  # Compile the actual device target from the exported project without credentials.
  output=$(mktemp -d)
  xcodebuild "${build[@]}" -derivedDataPath "$output" CODE_SIGNING_ALLOWED=NO build
  app="$output/Build/Products/Release-iphoneos/BearList.app"
  test -x "$app/BearList"
  test -s "$app/Assets.car"
  test "$(plutil -extract CFBundleIcons.CFBundlePrimaryIcon.CFBundleIconName raw "$app/Info.plist")" = AppIcon
  lipo "$app/BearList" -verify_arch arm64
  for field in BearServer CFBundleIdentifier CFBundleShortVersionString CFBundleVersion; do
    value=$(plutil -extract "$field" raw "$app/Info.plist")
    case "$field" in
      BearServer) expected=$(plutil -extract BearServer raw Info.plist); [[ "$expected" == https://* ]] ;;
      CFBundleIdentifier) expected=$(awk '/^PRODUCT_BUNDLE_IDENTIFIER = / {print $3}' Release.xcconfig) ;;
      CFBundleShortVersionString) expected=$(awk '/^MARKETING_VERSION = / {print $3}' Release.xcconfig) ;;
      CFBundleVersion) expected=$(awk '/^CURRENT_PROJECT_VERSION = / {print $3}' Release.xcconfig) ;;
    esac
    [[ -n "$value" && "$value" == "$expected" ]] || { echo "Invalid $field" >&2; exit 1; }
  done
  exit 0
fi
signing=("DEVELOPMENT_TEAM=$team")
if [[ -n "${BEAR_IOS_PROFILE_NAME:-}" ]]; then
  signing+=(CODE_SIGN_STYLE=Manual "CODE_SIGN_IDENTITY=Apple Distribution" "PROVISIONING_PROFILE_SPECIFIER=$BEAR_IOS_PROFILE_NAME")
fi
xcodebuild "${build[@]}" -archivePath "$PWD/BearList.xcarchive" "${signing[@]}" archive
codesign --verify --strict BearList.xcarchive/Products/Applications/BearList.app
plutil -create xml1 ExportOptions.plist
plutil -insert method -string "$method" ExportOptions.plist
plutil -insert teamID -string "$team" ExportOptions.plist
if [[ -n "${BEAR_IOS_PROFILE_NAME:-}" ]]; then
  plutil -insert signingStyle -string manual ExportOptions.plist
  /usr/libexec/PlistBuddy -c "Add :provisioningProfiles dict" ExportOptions.plist
  /usr/libexec/PlistBuddy -c "Add :provisioningProfiles:$BEAR_IOS_ID string $BEAR_IOS_PROFILE_NAME" ExportOptions.plist
else
  plutil -insert signingStyle -string automatic ExportOptions.plist
fi
plutil -insert manageAppVersionAndBuildNumber -bool NO ExportOptions.plist
xcodebuild -exportArchive -archivePath "$PWD/BearList.xcarchive" -exportOptionsPlist "$PWD/ExportOptions.plist" -exportPath "$PWD/export"
