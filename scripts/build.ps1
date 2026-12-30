<#
.SYNOPSIS
  Empacotador oficial Windows PowerShell do PlainSOP (Edge / Opera + Firefox AMO).
.DESCRIPTION
  Gera:
    - dist/edge_staging    -> dist/plainsop-edge.zip    (Microsoft Edge + Opera / Opera GX + futuro Chrome)
    - dist/firefox_staging -> dist/plainsop-firefox.zip (Mozilla Firefox AMO)
  Garante que manifest.json fique estritamente na RAIZ de cada arquivo .zip e que
  apenas os arquivos runtime de src/ sejam empacotados (excluindo docs/, scripts/ e .md).
#>

$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$DistDir = Join-Path $ProjectRoot "dist"
$SrcDir = Join-Path $ProjectRoot "src"

$EdgeStaging = Join-Path $DistDir "edge_staging"
$FirefoxStaging = Join-Path $DistDir "firefox_staging"
$EdgeZip = Join-Path $DistDir "plainsop-edge.zip"
$FirefoxZip = Join-Path $DistDir "plainsop-firefox.zip"

Write-Host "[PlainSOP Build] Project root: $ProjectRoot"

# 1. Limpa e recria as pastas de staging e zips anteriores
if (Test-Path $EdgeStaging) { Remove-Item -Recurse -Force $EdgeStaging }
if (Test-Path $FirefoxStaging) { Remove-Item -Recurse -Force $FirefoxStaging }
if (Test-Path $EdgeZip) { Remove-Item -Force $EdgeZip }
if (Test-Path $FirefoxZip) { Remove-Item -Force $FirefoxZip }

New-Item -ItemType Directory -Force -Path $EdgeStaging | Out-Null
New-Item -ItemType Directory -Force -Path $FirefoxStaging | Out-Null

# 2. Copia apenas src/ (HTML, CSS, JS e icones PNG) para cada pasta de staging
Copy-Item -Recurse -Force -Path $SrcDir -Destination (Join-Path $EdgeStaging "src")
Copy-Item -Recurse -Force -Path $SrcDir -Destination (Join-Path $FirefoxStaging "src")

# 3. Copia os manifests correspondentes como manifest.json na RAIZ de cada staging
Copy-Item -Force -Path (Join-Path $ProjectRoot "manifest.edge.json") -Destination (Join-Path $EdgeStaging "manifest.json")
Copy-Item -Force -Path (Join-Path $ProjectRoot "manifest.firefox.json") -Destination (Join-Path $FirefoxStaging "manifest.json")

# 4. Compacta garantindo manifest.json na raiz e barras "/" padrao ZIP (ideal para Firefox AMO)
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

function New-CleanExtensionZip {
    param(
        [string]$SourceFolder,
        [string]$ZipPath
    )
    $zip = [System.IO.Compression.ZipFile]::Open($ZipPath, [System.IO.Compression.ZipArchiveMode]::Create)
    try {
        $baseLen = $SourceFolder.TrimEnd('\', '/').Length + 1
        $files = Get-ChildItem -Path $SourceFolder -Recurse -File
        foreach ($f in $files) {
            $entryName = $f.FullName.Substring($baseLen).Replace('\', '/')
            [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $zip,
                $f.FullName,
                $entryName,
                [System.IO.Compression.CompressionLevel]::Optimal
            ) | Out-Null
        }
    } finally {
        $zip.Dispose()
    }
}

New-CleanExtensionZip -SourceFolder $EdgeStaging -ZipPath $EdgeZip
New-CleanExtensionZip -SourceFolder $FirefoxStaging -ZipPath $FirefoxZip

Write-Host "[PlainSOP Build] OK: $EdgeZip"
Write-Host "[PlainSOP Build] OK: $FirefoxZip"
