#!/usr/bin/env bash
# Construit l'exécutable Windows x64 dans dist/ (fonctionne sous Linux, macOS ou Windows avec WSL).
set -euo pipefail

cd "$(dirname "$0")/.."

command -v dotnet >/dev/null 2>&1 || export PATH="$HOME/.dotnet:$PATH"
command -v dotnet >/dev/null 2>&1 || { echo "Le SDK .NET 8 est requis : https://dotnet.microsoft.com/download" >&2; exit 1; }

rm -rf out/win-x64
dotnet publish src/PrimeVideoDesktop/PrimeVideoDesktop.csproj \
  -c Release \
  -r win-x64 \
  --self-contained true \
  -p:PublishSingleFile=true \
  -p:EnableCompressionInSingleFile=true \
  -p:IncludeNativeLibrariesForSelfExtract=true \
  -p:PublishTrimmed=false \
  -o out/win-x64

mkdir -p dist
cp out/win-x64/PrimeVideoDesktop.exe dist/PrimeVideoDesktop.exe

if command -v sha256sum >/dev/null 2>&1; then
  ( cd dist && sha256sum PrimeVideoDesktop.exe > PrimeVideoDesktop.exe.sha256 )
  ( cd dist && sha256sum -c PrimeVideoDesktop.exe.sha256 )
elif command -v shasum >/dev/null 2>&1; then
  ( cd dist && shasum -a 256 PrimeVideoDesktop.exe > PrimeVideoDesktop.exe.sha256 )
  ( cd dist && shasum -a 256 -c PrimeVideoDesktop.exe.sha256 )
fi

ls -lh dist/PrimeVideoDesktop.exe
echo "Terminé : dist/PrimeVideoDesktop.exe"
