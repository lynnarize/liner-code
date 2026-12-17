#!/bin/bash
set -eu
cd "$(dirname "$0")"
T=$(mktemp -d /private/tmp/linershort.XXXXXXXX)
echo "$T"
export Q='short&ss=1.5&taps=104'
OUT=../video/Liner-Code-v0.3.8-After-Midnight-15s.mp4
node render.mjs video "$T/short.mp4" 24
ffmpeg -loglevel error -y -i "$T/short.mp4" -i song.wav -filter_complex \
"[1:a]atrim=start=3.458333:end=15.958333,asetpts=PTS-STARTPTS,afade=in:st=0:d=0.25[main];[1:a]atrim=start=44.375:end=47.875,asetpts=PTS-STARTPTS[tag];[main][tag]acrossfade=d=1:curve1=tri:curve2=tri,afade=out:st=13.4:d=1.6,volume=1dB[mix]" \
-map 0:v -map '[mix]' -c:v copy -c:a aac -b:a 256k -movflags +faststart -metadata title="After Midnight | Liner Code v0.3.8 | 15s" "$OUT"
ffprobe -v error -show_entries stream=codec_name,nb_frames,duration:format=size "$OUT"
