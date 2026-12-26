#!/bin/bash
# Builds build/Weissach.app. Needs only Apple's Command Line Tools, not Xcode.
set -euo pipefail
cd "$(dirname "$0")"

if ! xcrun --find swiftc >/dev/null 2>&1; then
  echo "Apple's Command Line Tools are missing. Install them with: xcode-select --install" >&2
  exit 1
fi

APP="build/Weissach.app"
rm -rf build
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

compile() {
  xcrun swiftc -O -swift-version 5 -target "$1-apple-macosx13.0" \
    -framework AppKit -framework WebKit -framework ServiceManagement -framework IOKit \
    app/main.swift -o "build/Weissach-$1"
}

compile "$(uname -m)"
if [ "${UNIVERSAL:-0}" = 1 ]; then
  if [ "$(uname -m)" = arm64 ]; then OTHER=x86_64; else OTHER=arm64; fi
  if compile "$OTHER"; then
    lipo -create build/Weissach-* -output "$APP/Contents/MacOS/Weissach"
  else
    echo "Could not build for $OTHER; this copy is $(uname -m) only." >&2
  fi
fi
[ -f "$APP/Contents/MacOS/Weissach" ] || cp "build/Weissach-$(uname -m)" "$APP/Contents/MacOS/Weissach"
rm -f build/Weissach-*

cp app/Info.plist "$APP/Contents/Info.plist"
cp app/Weissach.icns "$APP/Contents/Resources/"
cp -R web stills "$APP/Contents/Resources/"
cp LICENSE docs/CREDITS.md docs/QUOTES.md "$APP/Contents/Resources/"
cp -R docs/licenses "$APP/Contents/Resources/"
codesign --force --sign - "$APP"   # a local signature; no Apple account needed

echo "Built $APP"
