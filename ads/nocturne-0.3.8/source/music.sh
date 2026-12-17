#!/bin/bash
set -eu
cd "$(dirname "$0")"
files=("$HOME"/Downloads/Lonely\ Loop\ -*New\ Jazz.m4a)
src=${1:-${files[0]}}
# Strings over the pickup. The last downbeat at 211.315 lands on frame 1077.
ffmpeg -v error -y -i "$src" -filter_complex \
"[0:a]atrim=start=10.04:end=12.47,asetpts=PTS-STARTPTS,afade=in:d=0.36[open];[0:a]atrim=start=167.72:end=220.065,asetpts=PTS-STARTPTS[tail];[open][tail]acrossfade=d=1.15:c1=qsin:c2=qsin,afade=out:st=50:d=3.625,volume=-6dB[mix]" -map '[mix]' -ar 48000 song.wav
# The short version uses the saxophone outro.
ffmpeg -v error -y -ss 201.065 -i "$src" -t 15 -af "afade=in:d=0.12,afade=out:st=13.35:d=1.65,volume=-6dB" -ar 48000 short.wav
