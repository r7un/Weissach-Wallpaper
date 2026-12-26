#!/bin/bash
# Double-click to build Weissach, put it in your Applications folder and start it.
set -euo pipefail
cd "$(dirname "$0")"
bash build.sh
DEST="$HOME/Applications"
mkdir -p "$DEST"
osascript -e 'quit app id "io.github.weissach-wallpaper"' >/dev/null 2>&1 || true
rm -rf "$DEST/Weissach.app"
ditto build/Weissach.app "$DEST/Weissach.app"
open "$DEST/Weissach.app"
echo
echo "Weissach is running. Look for the little car in the menu bar."
