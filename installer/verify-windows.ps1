param([switch]$Signed, [string]$PackagePath)
$ErrorActionPreference = 'Stop'
function Assert-BearListSignature([string]$Path) {
    $signature = Get-AuthenticodeSignature -LiteralPath $Path
    if ($signature.Status -ne 'Valid' -or !$signature.SignerCertificate -or !$signature.TimeStamperCertificate) {
        throw "Missing or untrusted time-stamped signature on $Path ($($signature.Status))"
    }
    $name = $signature.SignerCertificate.GetNameInfo('SimpleName', $false)
    if ($name -ne 'SignPath Foundation') { throw "Unexpected publisher on $Path" }
    return $signature.SignerCertificate.Thumbprint
}
Set-Location "$PSScriptRoot\.."
$version = (Get-Content -Raw frontend/package.json | ConvertFrom-Json).version
$pkg = (Resolve-Path "build/BearList-$version-windows-amd64.msi").Path
if ($Signed) {
    $pkg = (Resolve-Path -LiteralPath $PackagePath).Path
    if ((Split-Path -Leaf $pkg) -cne "BearList-$version-windows-amd64.msi") {throw 'Signed MSI name mismatch'}
    $publisher = Assert-BearListSignature $pkg
} elseif ((Get-FileHash -LiteralPath $pkg).Hash -ne ((Get-Content "$pkg.sha256") -split ' ')[0]) {
    throw 'MSI checksum mismatch'
}
$dst = Join-Path $PWD ('build/msi-qa-' + [guid]::NewGuid().ToString('N'))
$log = "$dst.log"
$check = Start-Process -FilePath msiexec.exe -ArgumentList @('/a', ('"' + $pkg + '"'), '/qn', ('TARGETDIR="' + $dst + '"'), '/L*v', ('"' + $log + '"')) -WindowStyle Hidden -Wait -PassThru
if ($check.ExitCode) { throw "Administrative extraction failed. Check $log" }
$files = @(Get-ChildItem -LiteralPath $dst -Recurse -Filter '*.exe')
if ($files.Count -ne 1 -or $files[0].Name -ne '小熊清单.exe') {
    throw 'Unexpected desktop payload'
}
$exe = $files[0].FullName
foreach ($doc in 'LICENSE.txt', 'PRIVACY.md', 'THIRD-PARTY-NOTICES.txt') {
    $path = Join-Path $files[0].DirectoryName $doc
    $source = switch ($doc) {
        'LICENSE.txt' { 'LICENSE' }
        'PRIVACY.md' { 'PRIVACY.md' }
        default { 'build/installer/THIRD-PARTY-NOTICES.txt' }
    }
    if ((Get-FileHash -LiteralPath $path).Hash -ne (Get-FileHash -LiteralPath $source).Hash) {
        throw "Invalid bundled document: $doc"
    }
}
$info = $files[0].VersionInfo
if ($info.ProductName -cne '小熊清单' -or $info.ProductVersion -ne $version -or $info.FileVersion -ne $version) {
    throw "Unexpected EXE version or product: $($info.ProductName) $($info.ProductVersion)"
}
if ($Signed) {
    if ((Assert-BearListSignature $exe) -ne $publisher) {throw 'MSI and EXE certificates differ'}
} elseif ((Get-FileHash -LiteralPath $exe).Hash -ne (Get-FileHash build/installer/BearList.exe).Hash) {
    throw 'Unexpected desktop payload'
}
Write-Output "Verified $pkg"
