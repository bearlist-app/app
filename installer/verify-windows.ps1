$ErrorActionPreference = 'Stop'
Set-Location "$PSScriptRoot\.."
$version = (Get-Content -Raw frontend/package.json | ConvertFrom-Json).version
$pkg = (Resolve-Path "build/BearList-$version-windows-amd64.msi").Path
if ((Get-FileHash -LiteralPath $pkg).Hash -ne ((Get-Content "$pkg.sha256") -split ' ')[0]) {
    throw 'MSI checksum mismatch'
}
$dst = Join-Path $PWD ('build/msi-qa-' + [guid]::NewGuid().ToString('N'))
$log = "$dst.log"
$check = Start-Process -FilePath msiexec.exe -ArgumentList @('/a', ('"' + $pkg + '"'), '/qn', ('TARGETDIR="' + $dst + '"'), '/L*v', ('"' + $log + '"')) -WindowStyle Hidden -Wait -PassThru
if ($check.ExitCode) { throw "Administrative extraction failed. Check $log" }
$files = @(Get-ChildItem -LiteralPath $dst -Recurse -Filter '*.exe')
if ($files.Count -ne 1 -or $files[0].Name -ne '小熊清单社区版.exe' -or (Get-FileHash -LiteralPath $files[0].FullName).Hash -ne (Get-FileHash build/installer/BearList.exe).Hash) {
    throw 'Unexpected desktop payload'
}
Write-Output "Verified $pkg"
