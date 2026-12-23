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
$installer = New-Object -ComObject WindowsInstaller.Installer
$db = $installer.OpenDatabase($pkg, 0)
$view = $db.OpenView('SELECT `Shortcut_`, `PropertyKey`, `PropVariantValue` FROM `MsiShortcutProperty`')
$view.Execute()
$matched = @()
while ($row = $view.Fetch()) {
    if ($row.StringData(2) -ceq 'System.AppUserModel.ID' -and $row.StringData(3) -ceq 'BearList.Desktop') {
        $matched += $row.StringData(1)
    }
}
$view.Close()
if ('Start' -notin $matched -or 'Desktop' -notin $matched) { throw 'Unexpected shortcut AppUserModelID' }
# A resident tray process must be detected before Windows Installer removes the old product.
$view = $db.OpenView('SELECT `Action`, `Condition`, `Sequence` FROM `InstallExecuteSequence`')
$view.Execute()
$sequence = @{}
while ($row = $view.Fetch()) {
    $sequence[$row.StringData(1)] = $row.IntegerData(3)
    if ($row.StringData(1) -eq 'BlockRunningClient' -and $row.StringData(2) -notmatch 'BEARLIST_RUNNING') {
        throw 'Missing tray process condition'
    }
}
$view.Close()
if (!$sequence.WixCloseApplications -or $sequence.WixCloseApplications -ge $sequence.BlockRunningClient -or
    $sequence.BlockRunningClient -ge $sequence.InstallValidate -or $sequence.InstallValidate -ge $sequence.RemoveExistingProducts) {
    throw 'Invalid process check sequence'
}
$view = $db.OpenView('SELECT `Target`, `Attributes`, `Property` FROM `WixCloseApplication`')
$view.Execute()
$detected = $false
while ($row = $view.Fetch()) {
    if ($row.StringData(1) -cne '小熊清单.exe' -or $row.IntegerData(2) -notin 0,64) {
        throw 'Unexpected target or unsafe application close flags'
    }
    if ($row.StringData(3) -ceq 'BEARLIST_RUNNING') { $detected = $true }
}
$view.Close()
if (!$detected) { throw 'Missing tray process detector' }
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
