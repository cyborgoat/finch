#!/usr/bin/env bash
# Run from frontend on macOS or in a native Windows MSYS2 UCRT64 shell.
set -euo pipefail
dest="$PWD/src-tauri/bin"
mkdir -p "$dest"
source_dir="$(mktemp -d)"
archive="${1:-$source_dir/ffmpeg.tar.xz}"
if [[ ! -f "$archive" ]]; then
  curl -fsSL https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz -o "$archive"
fi
checksum=1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433
if command -v sha256sum >/dev/null; then
  echo "$checksum  $archive" | sha256sum --check -
else
  echo "$checksum  $archive" | shasum -a 256 -c -
fi
tar -xf "$archive" -C "$source_dir"
cd "$source_dir/ffmpeg-9.1"
if [[ $(uname -s) == Darwin ]]; then
  export MACOSX_DEPLOYMENT_TARGET=14.2
fi
./configure --disable-autodetect --disable-network --disable-doc --disable-debug \
  --disable-ffplay --disable-ffprobe --disable-devices --disable-x86asm \
  --disable-everything --enable-ffmpeg --enable-protocol=file,pipe \
  --enable-decoder='pcm*,aac,alac,flac,opus,vorbis,mp3*,mp2*,aac_latm,adpcm*' \
  --enable-demuxer=wav,mp3,flac,mov,matroska,ogg,aac --enable-encoder=pcm_s16le \
  --enable-muxer=wav --enable-parser=aac,aac_latm,flac,mpegaudio,opus,vorbis \
  --enable-filter=aresample,amix,atrim,silenceremove,asetpts,aformat,anull,volume,pan
make -j8
if [[ -e ffmpeg.exe ]]; then
  cp ffmpeg.exe "$dest/audio-ffmpeg.exe"
else
  cp ffmpeg "$dest/audio-ffmpeg"
fi
cp COPYING.LGPLv2.1 "$dest/FFmpeg-LGPL.txt"
