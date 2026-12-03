#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

version=2026.11.23
case "$(uname -s):$(uname -m)" in
  Darwin:arm64|Darwin:x86_64)
    asset=yt-dlp_macos
    sha=57654854886d0398a798895aadf5173e2749fbb5e249b9f3728022ab376e11fb
    ;;
  Linux:x86_64)
    asset=yt-dlp_linux
    sha=249ddb058234276bc449b9cd9492aad9f133bda5923c61a9e39983ae114ef17d
    ;;
  *) echo 'Unsupported platform for yt-dlp' >&2; exit 1 ;;
esac

mkdir -p public/vendor
if ! printf '%s  %s\n' "$sha" public/vendor/yt-dlp | shasum -a 256 -c --status; then
  temp=$(mktemp public/vendor/.yt-dlp.XXXXXX)
  trap 'rm -f "$temp"' EXIT
  curl -fsSL --retry 2 --max-time 180 "https://github.com/yt-dlp/yt-dlp/releases/download/$version/$asset" -o "$temp"
  printf '%s  %s\n' "$sha" "$temp" | shasum -a 256 -c
  chmod 755 "$temp"
  mv -f "$temp" public/vendor/yt-dlp
fi
curl -fsSL --retry 2 --max-time 30 "https://raw.githubusercontent.com/yt-dlp/yt-dlp/$version/THIRD_PARTY_LICENSES.txt" -o public/vendor/THIRD_PARTY_LICENSES.txt
curl -fsSL --retry 2 --max-time 30 "https://raw.githubusercontent.com/yt-dlp/yt-dlp/$version/LICENSE" -o public/vendor/yt-dlp.LICENSE
