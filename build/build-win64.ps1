# Construit l'executable Windows x64 dans dist\ (PowerShell 5.1 ou 7).
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
    throw "Le SDK .NET 8 est requis : https://dotnet.microsoft.com/download"
}

if (Test-Path 'out\win-x64') {
    Remove-Item 'out\win-x64' -Recurse -Force
}

dotnet publish 'src\PrimeVideoDesktop\PrimeVideoDesktop.csproj' `
    -c Release `
    -r win-x64 `
    --self-contained true `
    -p:PublishSingleFile=true `
    -p:EnableCompressionInSingleFile=true `
    -p:IncludeNativeLibrariesForSelfExtract=true `
    -p:PublishTrimmed=false `
    -o 'out\win-x64'

New-Item -ItemType Directory -Force -Path 'dist' | Out-Null
Copy-Item 'out\win-x64\PrimeVideoDesktop.exe' 'dist\PrimeVideoDesktop.exe' -Force

$hash = (Get-FileHash 'dist\PrimeVideoDesktop.exe' -Algorithm SHA256).Hash.ToLowerInvariant()
Set-Content 'dist\PrimeVideoDesktop.exe.sha256' "$hash  PrimeVideoDesktop.exe" -NoNewline

$check = Get-Content 'dist\PrimeVideoDesktop.exe.sha256'
$actual = "$((Get-FileHash 'dist\PrimeVideoDesktop.exe' -Algorithm SHA256).Hash.ToLowerInvariant())  PrimeVideoDesktop.exe"
if ($check -ne $actual) { throw 'La somme de contrôle ne correspond pas.' }

Get-Item 'dist\PrimeVideoDesktop.exe' | Format-List Name, Length, LastWriteTime
Write-Host 'Termine : dist\PrimeVideoDesktop.exe'
