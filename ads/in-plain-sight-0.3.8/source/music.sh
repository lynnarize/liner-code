#!/bin/bash
set -eu
cd "$(dirname "$0")"
files=("$HOME"/Downloads/Lonely\ Loop\ -*New\ Jazz.m4a)
src=${1:-${files[0]}}
# Bring the strings into the last refrain. One bar is 80/39 seconds.
ffmpeg -v error -y -i "$src" -filter_complex \
"[0:a]atrim=start=8.85:end=12.56,asetpts=PTS-STARTPTS,afade=in:d=0.5[open];[0:a]atrim=start=177.056:end=216.396,asetpts=PTS-STARTPTS[chorus];[open][chorus]acrossfade=d=1.05:c1=qsin:c2=qsin,afade=out:st=40:d=2,volume=-8dB[mix]" -map '[mix]' -ar 48000 song.wav
# The short version uses the saxophone outro.
ffmpeg -v error -y -ss 201.065 -i "$src" -t 15 -af "afade=in:d=0.12,afade=out:st=13.35:d=1.65,volume=-8dB" -ar 48000 short.wav
