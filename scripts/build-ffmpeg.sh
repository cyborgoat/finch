#!/usr/bin/env bash
# Run from the repository root on macOS or in a native Windows MSYS2 UCRT64 shell.
set -euo pipefail
fetch_only=false
if [[ ${1:-} == --fetch-only ]]; then
  fetch_only=true
  shift
  : "${1:?Specify the FFmpeg archive path}"
fi
source_dir="$(mktemp -d)"
trap 'rm -rf "$source_dir"' EXIT
archive="${1:-$source_dir/ffmpeg.tar.xz}"
checksum=1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433
verify() {
  if command -v sha256sum >/dev/null; then
    echo "$checksum  $1" | sha256sum --check -
  else
    echo "$checksum  $1" | shasum -a 256 -c -
  fi
}

if [[ -f "$archive" ]]; then
  verify "$archive"
else
  # Keep incomplete downloads out of the artifact and retry connection resets.
  download="$source_dir/download.tar.xz"
  curl -fsSL --retry 4 --retry-all-errors --connect-timeout 15 --max-time 120 \
    https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz -o "$download"
  verify "$download"
  mv "$download" "$archive"
fi
if "$fetch_only"; then exit 0; fi

dest="$PWD/src-tauri/bin"
mkdir -p "$dest"
tar -xf "$archive" -C "$source_dir"
cd "$source_dir/ffmpeg-9.1"
if [[ $(uname -s) == Darwin ]]; then
  export MACOSX_DEPLOYMENT_TARGET=14.2
elif [[ ${MSYSTEM:-} == UCRT64 ]]; then
  # The installed app won't have MSYS2's runtime DLLs on its path.
  export LDFLAGS="-static ${LDFLAGS:-}"
fi
./configure --disable-autodetect --disable-network --disable-doc --disable-debug \
  --disable-ffplay --disable-ffprobe --disable-devices --disable-x86asm \
  --disable-everything --enable-ffmpeg --enable-protocol=file,pipe \
  --enable-decoder='pcm*,aac,alac,flac,opus,vorbis,mp3*,mp2*,aac_latm,adpcm*' \
  --enable-demuxer=wav,mp3,flac,mov,matroska,ogg,aac --enable-encoder=pcm_s16le \
  --enable-muxer=wav --enable-parser=aac,aac_latm,flac,mpegaudio,opus,vorbis \
  --enable-filter=aresample,amix,atrim,silenceremove,asetpts,aformat,anull,volume,pan
make -j8
cmp COPYING.LGPLv2.1 "$dest/../third-party/FFmpeg-LGPL.txt"
if [[ -e ffmpeg.exe ]]; then
  cp ffmpeg.exe "$dest/audio-ffmpeg.exe"
else
  cp ffmpeg "$dest/audio-ffmpeg"
fi
