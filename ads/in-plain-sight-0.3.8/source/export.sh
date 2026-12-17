#!/bin/bash
set -eu
cd "$(dirname "$0")"
T=$(mktemp -d /private/tmp/linefilm.XXXXXXXX)
echo "$T"
mkdir -p ../video ../stills
BASE=../video/Liner-Code-In-Plain-Sight
pids=()
bounds=(0 420 840 1260)
export Q='ss=1.5&taps=96'
for i in 0 1 2; do
 node render.mjs video "$T/$i.mp4" 30 "${bounds[i]}" "${bounds[i+1]}" > "$T/$i.log" 2>&1 &
 pids+=($!)
 echo "file '$T/$i.mp4'" >> "$T/parts"
done
Q="short&$Q" node render.mjs video "$T/short.mp4" 30 > "$T/short.log" 2>&1 &
pids+=($!)
for pid in "${pids[@]}"; do wait "$pid" || { cat "$T"/*.log; exit 1; }; done
ffmpeg -loglevel error -y -f concat -safe 0 -i "$T/parts" -i song.wav -c:v copy -c:a aac -b:a 256k -movflags +faststart -metadata title="Liner Code | In Plain Sight" "$BASE-42s.mp4"
ffmpeg -loglevel error -y -i "$T/short.mp4" -i short.wav -c:v copy -c:a aac -b:a 256k -movflags +faststart -metadata title="Liner Code | In Plain Sight | 15s" "$BASE-15s.mp4"
ffmpeg -loglevel error -y -i "$BASE-42s.mp4" -vf "select='eq(n,109)+eq(n,225)+eq(n,314)+eq(n,453)+eq(n,557)+eq(n,695)+eq(n,846)+eq(n,960)+eq(n,1098)+eq(n,1200)'" -fps_mode vfr ../stills/%02d.png
