#!/bin/zsh
set -euo pipefail
ROOT="${0:A:h:h:h}"
MACOS_DIR="$ROOT/apps/macos"
DIST_DIR="$ROOT/apps/desktop/dist"
RUNTIME_DIR="$ROOT/packages/runtime"
APP_BUNDLE="${1:?Informe o pacote temporário}"
[[ ! -e "$APP_BUNDLE" && ! -L "$APP_BUNDLE" ]] || exit 1

if [[ ! -d "$DIST_DIR" ]]; then
  echo "Erro: execute 'vite build' antes de empacotar o Bordo.app" >&2
  exit 1
fi

mkdir -p "$APP_BUNDLE/Contents/MacOS" "$APP_BUNDLE/Contents/Resources/runtime"
cp "$MACOS_DIR/Info.plist" "$APP_BUNDLE/Contents/Info.plist"
cp "$MACOS_DIR/Bordo.icns" "$APP_BUNDLE/Contents/Resources/"
cp -R "$DIST_DIR" "$APP_BUNDLE/Contents/Resources/dist"
cp "$RUNTIME_DIR"/*.py "$APP_BUNDLE/Contents/Resources/runtime/"
cp "$RUNTIME_DIR"/{live,requests}.mjs "$APP_BUNDLE/Contents/Resources/runtime/"

swiftc -swift-version 5 -module-cache-path /tmp/bordo-swift-cache \
  "$MACOS_DIR/Sources/Destinos.swift" \
  "$MACOS_DIR/Sources/main.swift" \
  -o "$APP_BUNDLE/Contents/MacOS/Bordo" \
  -framework AppKit -framework WebKit -framework Carbon -framework Quartz

