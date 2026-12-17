#!/usr/bin/env bash
# Each native Tauri bundle contains one architecture of Finch and FFmpeg.
set -euo pipefail
entitlements="$(cd "$(dirname "$0")/../src-tauri" && pwd)/Entitlements.plist"
cd "$1"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
ditto -x -k macos-arm64.zip "$work/image"
ditto -x -k macos-x64.zip "$work/intel"
app="$work/image/Finch.app"
for name in finch ffmpeg; do
  binary="Contents/MacOS/$name"
  lipo -create "$app/$binary" "$work/intel/Finch.app/$binary" -output "$work/$name"
  lipo "$work/$name" -verify_arch arm64 x86_64
  install -m 755 "$work/$name" "$app/$binary"
done
codesign --force --sign - "$app/Contents/MacOS/ffmpeg"
codesign --force --sign - --entitlements "$entitlements" "$app"
codesign --verify --deep --strict --all-architectures "$app"
ln -s /Applications "$work/image/Applications"
hdiutil create -volname Finch -srcfolder "$work/image" -fs HFS+ -format UDZO Finch.dmg
hdiutil verify Finch.dmg
