#!/bin/bash
# ./render-all.sh [name]   films the whole ad in four parts at once, joins them and lays the sound under it.
cd "$(dirname "$0")"
OUT=${1:-in-focus-16x9}; TMP=${TMPDIR:-/tmp}/in-focus-parts; mkdir -p "$TMP" ../video
N=3189; P=4; S=$(( (N + P - 1) / P ))
for i in 0 1 2 3; do node render.mjs video "$TMP/p$i.mp4" 60 $((i * S)) $(((i + 1) * S)) > "$TMP/p$i.log" 2>&1 & done
wait
printf "file '%s'\n" "$TMP/p0.mp4" "$TMP/p1.mp4" "$TMP/p2.mp4" "$TMP/p3.mp4" > "$TMP/list.txt"
ffmpeg -v error -y -f concat -safe 0 -i "$TMP/list.txt" -i song.wav -c:v copy -c:a aac -b:a 256k -movflags +faststart -shortest "../video/$OUT.mp4"
ffprobe -v error -show_entries format=duration,size -of default=nw=1 "../video/$OUT.mp4"
