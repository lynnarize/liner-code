#!/bin/bash
set -eu
cd "$(dirname "$0")"
T=$(mktemp -d /private/tmp/linefilm.XXXXXXXX)
echo "$T"
mkdir -p ../video ../stills
BASE=../video/Liner-Code-Nocturne
pids=()
bounds=(0 429 858 1287)
export Q='ss=1.5&taps=96'
for i in 0 1 2; do
 node render.mjs video "$T/$i.mp4" 24 "${bounds[i]}" "${bounds[i+1]}" > "$T/$i.log" 2>&1 &
 pids+=($!)
 echo "file '$T/$i.mp4'" >> "$T/parts"
done
Q="short&$Q" node render.mjs video "$T/short.mp4" 24 > "$T/short.log" 2>&1 &
pids+=($!)
for pid in "${pids[@]}"; do wait "$pid" || { cat "$T"/*.log; exit 1; }; done
ffmpeg -loglevel error -y -f concat -safe 0 -i "$T/parts" -i song.wav -c:v copy -c:a aac -b:a 256k -movflags +faststart -metadata title="Liner Code | Nocturne" "$BASE-54s.mp4"
ffmpeg -loglevel error -y -i "$T/short.mp4" -i short.wav -c:v copy -c:a aac -b:a 256k -movflags +faststart -metadata title="Liner Code | Nocturne | 15s" "$BASE-15s.mp4"
ffmpeg -loglevel error -y -i "$BASE-54s.mp4" -vf "select='eq(n,94)+eq(n,176)+eq(n,329)+eq(n,426)+eq(n,500)+eq(n,647)+eq(n,802)+eq(n,908)+eq(n,1036)+eq(n,1100)'" -fps_mode vfr ../stills/%02d.png
