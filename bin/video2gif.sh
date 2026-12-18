#!/usr/bin/env bash
# video2gif.sh - convert a video to an optimized GIF, speeding it up as needed
# so the result fits within a maximum duration (e.g. for GitHub READMEs).
#
# Usage:
#   ./video2gif.sh input.mp4 [output.gif] [-d MAX_SECONDS] [-w WIDTH] [-f FPS] [-s MIN_SPEED]
#
# Defaults: max 30s, width 720px, 12 fps, min speed 1.0x
# Speed is auto-calculated: if the video is longer than MAX_SECONDS it is sped up
# just enough to fit; otherwise it is left at MIN_SPEED (use -s 1.15 to always speed up 15%).
#
# Requires: ffmpeg, ffprobe, awk

set -euo pipefail

MAX=30; WIDTH=720; FPS=12; MIN_SPEED=1.0

usage() { sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit "${1:-1}"; }

[[ $# -ge 1 ]] || usage
case "$1" in -h|--help) usage 0;; esac

IN="$1"; shift
OUT=""
if [[ $# -gt 0 && "$1" != -* ]]; then OUT="$1"; shift; fi
[[ -n "$OUT" ]] || OUT="${IN%.*}.gif"

while getopts "d:w:f:s:h" opt; do
  case $opt in
    d) MAX=$OPTARG;; w) WIDTH=$OPTARG;; f) FPS=$OPTARG;; s) MIN_SPEED=$OPTARG;;
    h) usage 0;; *) usage;;
  esac
done

command -v ffmpeg  >/dev/null || { echo "ffmpeg not found" >&2; exit 1; }
command -v ffprobe >/dev/null || { echo "ffprobe not found" >&2; exit 1; }
[[ -f "$IN" ]] || { echo "Input not found: $IN" >&2; exit 1; }

DUR=$(ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 "$IN")

# speed = max(MIN_SPEED, DUR/MAX), nudged up slightly so rounding never overshoots
SPEED=$(awk -v d="$DUR" -v m="$MAX" -v s="$MIN_SPEED" \
  'BEGIN{n=d/m; if(n<s)n=s; printf "%.3f", (n>s? n+0.005 : n)}')
NEW=$(awk -v d="$DUR" -v s="$SPEED" 'BEGIN{printf "%.1f", d/s}')

echo "Input: ${DUR}s -> speed ${SPEED}x -> ~${NEW}s, ${WIDTH}px, ${FPS}fps"

ffmpeg -v error -stats -y -i "$IN" -vf \
"setpts=PTS/${SPEED},fps=${FPS},scale=${WIDTH}:-1:flags=lanczos,split[a][b];\
[a]palettegen=max_colors=128:stats_mode=diff[p];\
[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle" \
  -loop 0 "$OUT"

SIZE=$(du -h "$OUT" | cut -f1)
echo "Done: $OUT ($SIZE)"
awk -v b="$(wc -c < "$OUT")" 'BEGIN{ if(b>10*1024*1024) print "Warning: over GitHub'"'"'s 10MB limit - try lower -w or -f" }'
