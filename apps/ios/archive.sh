#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
team=$1
method=$2
[[ "$team" =~ ^[A-Z0-9]{10}$ ]] || exit 2
case "$method" in release-testing|app-store-connect|enterprise) ;; *) exit 2 ;; esac
icons=Assets.xcassets/AppIcon.appiconset
mkdir -p "$icons"
echo '{"info":{"author":"xcode","version":1}}' > Assets.xcassets/Contents.json
echo '{"images":[{"filename":"AppIcon.png","idiom":"universal","platform":"ios","size":"1024x1024"}],"info":{"author":"xcode","version":1}}' > "$icons/Contents.json"
sips -z 1024 1024 -s format jpeg -s formatOptions best icon.png --out opaque.jpg >/dev/null
sips -s format png opaque.jpg --out "$icons/AppIcon.png" >/dev/null
plutil -lint Info.plist BearList.xcodeproj/project.pbxproj
signing=()
if [[ -n "${BEAR_IOS_PROFILE_NAME:-}" ]]; then
  signing+=(CODE_SIGN_STYLE=Manual "CODE_SIGN_IDENTITY=Apple Distribution" "PROVISIONING_PROFILE_SPECIFIER=$BEAR_IOS_PROFILE_NAME")
fi
xcodebuild -project BearList.xcodeproj -scheme BearList -configuration Release -destination 'generic/platform=iOS' -archivePath "$PWD/BearList.xcarchive" DEVELOPMENT_TEAM="$team" "${signing[@]}" archive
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
