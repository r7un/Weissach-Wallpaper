#!/bin/bash
# Double-click to remove Weissach and everything it saved.
osascript -e 'quit app id "io.github.weissach-wallpaper"' >/dev/null 2>&1
rm -rf "$HOME/Applications/Weissach.app"
defaults delete io.github.weissach-wallpaper >/dev/null 2>&1
rm -rf "$HOME/Library/Application Support/Weissach" "$HOME/Library/WebKit/io.github.weissach-wallpaper" "$HOME/Library/Caches/io.github.weissach-wallpaper"
echo "Weissach is gone. If you used a matching still, pick a new wallpaper in System Settings."
