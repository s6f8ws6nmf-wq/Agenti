#!/bin/sh
# Zabalí priečinok app/ do app.asar a vloží ho do existujúcich .app balíkov.
# Použitie: scripts/pack.sh "/cesta/k/Agenti"   (priečinok s oboma .app)
set -e
DIR="${1:?Zadaj priečinok, v ktorom sú Agenti (Apple Silicon).app a Agenti (Intel).app}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
[ -d node_modules/@electron/asar ] || npm i --no-save @electron/asar
npx asar pack app dist/app.asar
HASH="$(node scripts/asar-hash.js dist/app.asar)"
VERSION="$(node -p "require('./app/package.json').version")"
for APP in "$DIR"/*.app; do
  cp dist/app.asar "$APP/Contents/Resources/app.asar"
  PLIST="$APP/Contents/Info.plist"
  # ElectronAsarIntegrity musí sedieť s hlavičkou app.asar, inak sa appka nespustí.
  perl -0pi -e "s#(<key>Resources/app.asar</key>.*?<key>hash</key>\s*<string>)[0-9a-f]+#\${1}$HASH#s" "$PLIST"
  perl -0pi -e "s#(<key>CFBundle(Short)?VersionString</key>\s*<string>)[^<]+#\${1}$VERSION#g; s#(<key>CFBundleVersion</key>\s*<string>)[^<]+#\${1}$VERSION#g" "$PLIST"
  echo "OK: $APP ($VERSION, $HASH)"
done
