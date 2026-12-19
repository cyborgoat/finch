#!/usr/bin/env bash
# Each native Tauri bundle contains one architecture of Finch and FFmpeg.
set -euo pipefail
tauri="$(cd "$(dirname "$0")/../src-tauri" && pwd)"
cd "$1"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
ditto -x -k macos-arm64.zip "$work/image"
ditto -x -k macos-x64.zip "$work/intel"
app="$work/image/Finch.app"
for name in finch ffmpeg; do
  binary="Contents/MacOS/$name"
  lipo -create "$app/$binary" "$work/intel/Finch.app/$binary" -output "$work/$name"
  lipo "$work/$name" -verify_arch arm64
  lipo "$work/$name" -verify_arch x86_64
  install -m 755 "$work/$name" "$app/$binary"
done
codesign --force --sign - "$app/Contents/MacOS/ffmpeg"
codesign --force --sign - --entitlements "$tauri/Entitlements.plist" "$app"

# Reuse Tauri's Finder layout without needing Finder automation on the release runner.
python3 - "$tauri" "$app" <<'PY'
import json
import subprocess
import sys
from pathlib import Path

from dmgbuild import build_dmg

tauri, app = map(Path, sys.argv[1:])
layout = json.loads((tauri / "tauri.conf.json").read_text())["bundle"]["macOS"]["dmg"]
size = layout["windowSize"]

def position(key):
    point = layout[key]
    return point["x"], point["y"]

def verify_app(mount, options):
    # Check the copy inside the image, including any metadata added during packaging.
    subprocess.run(["codesign", "--verify", "--deep", "--strict", "--all-architectures",
                    Path(mount) / app.name], check=True)

build_dmg("Finch.dmg", "Finch", settings={
    "format": "UDZO",
    "files": [str(app)],
    "create_hook": verify_app,
    "symlinks": {"Applications": "/Applications"},
    "icon": str(tauri / "icons/icon.icns"),
    "background": str(tauri / layout["background"]),
    "window_rect": ((100, 100), (size["width"], size["height"])),
    "icon_locations": {
        app.name: position("appPosition"),
        "Applications": position("applicationFolderPosition"),
    },
})
PY
hdiutil verify Finch.dmg
