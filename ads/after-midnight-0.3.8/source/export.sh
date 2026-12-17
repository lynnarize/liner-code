#!/bin/bash
set -eu
cd "$(dirname "$0")"
T=$(mktemp -d /private/tmp/linerexport.XXXXXXXX)
echo "$T"
mkdir -p ../video ../stills
OUT=../video/Liner-Code-v0.3.8-After-Midnight.mp4
export Q='ss=1.5&taps=104'
pids=()
bounds=(0 388 720 1077 1287)
for i in 0 1 2 3; do
 node render.mjs video "$T/$i.mp4" 24 "${bounds[i]}" "${bounds[i+1]}" > "$T/$i.log" 2>&1 &
 pids+=($!)
 echo "file '$T/$i.mp4'" >> "$T/parts"
done
for pid in "${pids[@]}"; do wait "$pid" || { cat "$T"/*.log; exit 1; }; done
ffmpeg -loglevel error -y -f concat -safe 0 -i "$T/parts" -i song.wav -c:v copy -c:a aac -b:a 256k -af 'volume=1.5dB' -movflags +faststart -metadata title="After Midnight | Liner Code v0.3.8" "$OUT"
ffprobe -v error -show_entries stream=codec_name,nb_frames,duration:format=size "$OUT"
