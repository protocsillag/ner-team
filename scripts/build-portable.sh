#!/usr/bin/env bash
# Hordozható csomag: a játék + beépített Node.js macOS-re, Windowsra és Linuxra.
# A kész zip-et bárki letöltheti és dupla kattintással elindíthatja, Node telepítése nélkül.
# Használat: scripts/build-portable.sh [kimeneti-mappa]   (alapértelmezés: dist/)
set -euo pipefail

NODE_VERSION="${NODE_VERSION:-v24.24.0}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-$ROOT/dist}"
NAME="NER-team"
WORK="$(mktemp -d)"
APP="$WORK/$NAME"
CACHE="${NODE_CACHE:-$ROOT/.node-cache}"
mkdir -p "$CACHE" "$OUT" "$APP/app" "$APP/runtime"

echo "» Játékfájlok másolása"
cd "$ROOT"
for f in server.js package.json package-lock.json src public content README.md; do
  cp -R "$f" "$APP/app/"
done
(cd "$APP/app" && npm ci --omit=dev --no-audit --no-fund --silent)

BASE="https://nodejs.org/dist/$NODE_VERSION"
curl -fsSL "$BASE/SHASUMS256.txt" -o "$CACHE/SHASUMS256-$NODE_VERSION.txt"
fetch() { # $1 = fájlnév
  if [ ! -f "$CACHE/$1" ]; then echo "» Letöltés: $1"; curl -fsSL "$BASE/$1" -o "$CACHE/$1"; fi
  (cd "$CACHE" && grep " $1\$" "SHASUMS256-$NODE_VERSION.txt" | sha256sum -c --quiet -)
}

echo "» Node.js $NODE_VERSION futtatókörnyezetek"
for arch in darwin-arm64 darwin-x64; do
  f="node-$NODE_VERSION-$arch.tar.gz"; fetch "$f"
  mkdir -p "$APP/runtime/$arch"
  tar -xzf "$CACHE/$f" -C "$WORK" "node-$NODE_VERSION-$arch/bin/node"
  mv "$WORK/node-$NODE_VERSION-$arch/bin/node" "$APP/runtime/$arch/node"
done
f="node-$NODE_VERSION-linux-x64.tar.xz"; fetch "$f"
mkdir -p "$APP/runtime/linux-x64"
tar -xJf "$CACHE/$f" -C "$WORK" "node-$NODE_VERSION-linux-x64/bin/node"
mv "$WORK/node-$NODE_VERSION-linux-x64/bin/node" "$APP/runtime/linux-x64/node"
f="node-$NODE_VERSION-win-x64.zip"; fetch "$f"
mkdir -p "$APP/runtime/win-x64"
unzip -q -j "$CACHE/$f" "node-$NODE_VERSION-win-x64/node.exe" -d "$APP/runtime/win-x64"

echo "» Indítófájlok"
cat > "$APP/Inditas-Mac.command" <<'EOF'
#!/bin/bash
# NER-team indítása macOS-en (dupla kattintás)
cd "$(dirname "$0")"
xattr -dr com.apple.quarantine . 2>/dev/null
if [ "$(uname -m)" = "arm64" ]; then NODE=runtime/darwin-arm64/node; else NODE=runtime/darwin-x64/node; fi
chmod +x "$NODE"
( sleep 2; open "http://localhost:${PORT:-3000}/" ) &
echo "NER-team fut. Leállítás: zárd be ezt az ablakot, vagy nyomj Ctrl+C-t."
exec "$NODE" app/server.js
EOF
cat > "$APP/Inditas-Linux.sh" <<'EOF'
#!/bin/bash
# NER-team indítása Linuxon:  ./Inditas-Linux.sh
cd "$(dirname "$0")"
chmod +x runtime/linux-x64/node
( sleep 2; xdg-open "http://localhost:${PORT:-3000}/" >/dev/null 2>&1 ) &
echo "NER-team fut. Leállítás: Ctrl+C."
exec runtime/linux-x64/node app/server.js
EOF
printf '%s\r\n' \
  '@echo off' \
  'chcp 65001 >nul' \
  'rem NER-team inditasa Windowson (dupla kattintas)' \
  'cd /d "%~dp0"' \
  'if "%PORT%"=="" set PORT=3000' \
  'start "" cmd /c "timeout /t 2 >nul & start http://localhost:%PORT%/"' \
  'echo NER-team fut. Leallitas: zard be ezt az ablakot.' \
  'runtime\win-x64\node.exe app\server.js' \
  'pause' > "$APP/Inditas-Windows.bat"
chmod +x "$APP/Inditas-Mac.command" "$APP/Inditas-Linux.sh" "$APP"/runtime/*/node

cat > "$APP/OLVASS-EL.txt" <<'EOF'
NER-team – hordozható változat (nem kell Node.js-t telepíteni)
===============================================================

1. Csomagold ki a zip-et (pl. az Asztalra).
2. Indítsd el a géped szerinti fájlt:
   • Mac:      Inditas-Mac.command   (dupla kattintás)
               Ha a Mac nem engedi megnyitni: jobb klikk → Megnyitás → Megnyitás.
               Vagy: Rendszerbeállítások → Adatvédelem és biztonság → „Megnyitás mindenképp”.
   • Windows:  Inditas-Windows.bat   (dupla kattintás)
               Ha a SmartScreen szól: „További információ” → „Futtatás mindenképp”.
   • Linux:    ./Inditas-Linux.sh
3. Megnyílik a böngészőben a kivetítő (http://localhost:3000/) a QR-kóddal.
4. A játékosok UGYANAZON a Wi-Fi-n beolvassák a QR-kódot a telefonjukkal.
5. Ha mindenki bent van (2–10 fő): Indítás!

Ha a telefon nem tud csatlakozni:
   • Az első indításkor a tűzfal rákérdez – engedélyezd (Windowson: „Magánhálózat”).
   • Ne vendég Wi-Fi legyen (ott a készülékek nem látják egymást).
   • Ha a QR-kódon rossz cím van (VPN, több hálózat), a terminálablak kiírja a többi címet.

Leállítás: zárd be a fekete terminálablakot.
Más port: PORT=4000 környezeti változóval.
Forráskód: https://github.com/protocsillag/ner-team
EOF

VER="$(cd "$ROOT" && git rev-parse --short HEAD 2>/dev/null || echo dev)"
ZIP="$OUT/$NAME-hordozhato.zip"
rm -f "$ZIP"
(cd "$WORK" && zip -q -r -X -9 "$ZIP" "$NAME")
rm -rf "$WORK"
echo "✔ Kész: $ZIP ($(du -h "$ZIP" | cut -f1), verzió: $VER, Node $NODE_VERSION)"
