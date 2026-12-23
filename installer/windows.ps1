param([string]$Wix="$PSScriptRoot\..\.tools\wix",[switch]$ReuseBuild)
$ErrorActionPreference='Stop'
Set-Location "$PSScriptRoot\.."
. ./tools/mirrors.ps1
$version=(Get-Content -Raw frontend/package.json | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$'){throw 'Expected numeric package version'}
if (!(Test-Path "$Wix\light.exe")){throw 'Install WiX v3.14.1 and pass -Wix <bin directory>'}
function Assert-InstallerStep {if($LASTEXITCODE -ne 0){throw "Packaging failed ($LASTEXITCODE)"}}
New-Item -ItemType Directory -Force build/installer | Out-Null
if (!$ReuseBuild){
    $env:BEAR_WIX = (Resolve-Path -LiteralPath $Wix).Path
    $env:BEAR_PWSH = (Get-Process -Id $PID).Path
    node installer/clients.mjs --targets desktop
    Assert-InstallerStep
    return
}
node installer/windows-notices.mjs
Assert-InstallerStep
$out="build/BearList-$version-windows-amd64.msi"
& "$Wix\candle.exe" -nologo -ext "$Wix\WixUtilExtension.dll" -arch x64 "-dVersion=$version" -out build/installer/BearList.wixobj installer/BearList.wxs
Assert-InstallerStep
& "$Wix\light.exe" -nologo -ext "$Wix\WixUIExtension.dll" -ext "$Wix\WixUtilExtension.dll" -cultures:zh-cn -sval -spdb -out $out build/installer/BearList.wixobj
Assert-InstallerStep
$hash=(Get-FileHash -LiteralPath $out).Hash
"$hash  $(Split-Path -Leaf $out)" | Set-Content -Encoding ascii "$out.sha256"
Get-Item $out
