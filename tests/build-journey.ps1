param([ValidatePattern('^[A-HJ-NP-Z2-9]{8}$')][string]$InviteCode)
$ErrorActionPreference="Stop"
Set-Location (Join-Path $PSScriptRoot '..')
. ./tools/mirrors.ps1
New-Item -ItemType Directory -Force .tools | Out-Null
$index=(Resolve-Path frontend/dist-client/index.html).Path
$target="journey-preview"
$script=Get-Content -Raw tests/native-sync.js
if ($InviteCode) {
    $target="invite-preview"
    $script=(Get-Content -Raw tests/native-invite.js).Replace("__INVITE_CODE__", $InviteCode)
}
(Get-Content -Raw $index).Replace('</body>',"<script>$script</script></body>") | Set-Content .tools/${target}-index.html -Encoding utf8NoBOM
$mapping=@{}

# Keep scripted test sessions off the interactive desktop and tray.
$entry=(Resolve-Path apps/desktop/main.go).Path
$source=Get-Content -Raw $entry
if(!$source.Contains('Title: "小熊日程"') -or !$source.Contains('; go runTray(c)')){throw 'QA window setup needs review'}
$source.Replace('Title: "小熊日程"', 'StartHidden:true, Title:"小熊日程自动测试"').Replace('; go runTray(c)','') | Set-Content .tools/journey-main.go -Encoding utf8NoBOM
$mapping[$entry]=(Resolve-Path .tools/journey-main.go).Path
$mapping[$index]=(Resolve-Path .tools/${target}-index.html).Path
# Use independent profiles for the two QA windows, outside the real WebView cache.
$win=(Resolve-Path apps/desktop/platform_windows.go).Path
(Get-Content -Raw $win).Replace('WindowClassName: windowClass','WindowClassName: windowClass,WebviewUserDataPath:filepath.Join(os.Getenv("APPDATA"),"TestMain")').Replace('os.UserCacheDir()', 'os.UserConfigDir()')| Set-Content .tools/${target}-platform.go -Encoding utf8NoBOM
$mapping[$win]=(Resolve-Path .tools/${target}-platform.go).Path
@{Replace=$mapping} |ConvertTo-Json | Set-Content .tools/${target}.json -Encoding utf8NoBOM
go build -overlay .tools/${target}.json -tags desktop,production -ldflags "-s -w -H windowsgui -X main.instanceID=bear-qa-${target}" -o .tools/${target}.exe ./apps/desktop
if($LASTEXITCODE){throw 'QA compilation failed'}
