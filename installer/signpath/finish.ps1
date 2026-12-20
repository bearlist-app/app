$ErrorActionPreference = 'Stop'
Set-Location "$PSScriptRoot\..\.."
$version = (Get-Content -Raw frontend/package.json | ConvertFrom-Json).version
$name = "BearList-$version-windows-amd64.msi"
$signed = @(Get-ChildItem -LiteralPath build/signpath-out -File -Recurse -Force)
if ($signed.Count -ne 1 -or $signed[0].Name -cne $name) { throw 'Unexpected SignPath output' }

# Require valid timestamped signatures on the container and on its payload.
& ./installer/verify-windows.ps1 -Signed -PackagePath $signed[0].FullName
$packages = @(Get-ChildItem build/clients -Recurse -Filter $name -File)
if ($packages.Count -ne 1) { throw 'Expected a single Windows package' }
$dir = $packages[0].Directory.FullName
$manifest = Join-Path $dir clients.json
$m = Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json
function Get-BearDigest([string]$file) {
    return (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()
}
if ($m.version -cne $version -or $m.files.Count -ne 1 -or $m.files[0].name -cne $name -or
    $m.files[0].sha256 -cne (Get-BearDigest $packages[0].FullName) -or
    (Get-ChildItem -LiteralPath $dir -Force).Count -ne 3) {
    throw 'Inconsistent original manifest or existing update signature'
}
Copy-Item -LiteralPath $signed[0].FullName -Destination $packages[0].FullName -Force
$m.files[0].sha256 = Get-BearDigest $packages[0].FullName
[IO.File]::WriteAllText($manifest, ($m | ConvertTo-Json -Depth 12) + [char]10)
[IO.File]::WriteAllText((Join-Path $dir SHA256SUMS.txt),
    "$($m.files[0].sha256)  $name" + [char]10 + "$(Get-BearDigest $manifest)  clients.json" + [char]10)
