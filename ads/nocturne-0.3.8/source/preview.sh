#!/bin/bash
set -eu
cd "$(dirname "$0")"
T=$(mktemp -d /private/tmp/lineplates.XXXXXXXX)
echo "$T"
node still.mjs "ad.html?ss=1.25&taps=64&${2:-}" "$T/prev.png" "${1:-0.5,2.5,4.8,5.4,7.1,8.4,9.1,12,15.9,16.3,19.5,22.28,22.8,25.1,29.5,30.3,32.1,35.61,36.3,39.2,43.7,45.1,50.5,53.5}"
