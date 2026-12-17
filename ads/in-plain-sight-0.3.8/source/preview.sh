#!/bin/bash
set -eu
cd "$(dirname "$0")"
T=$(mktemp -d /private/tmp/lineplates.XXXXXXXX)
echo "$T"
node still.mjs "ad.html?ss=1.25&taps=64&${2:-}" "$T/prev.png" "${1:-0.1,2.2,3.9,4.5,6.2,8,8.6,10.1,12.2,13.4,15.8,17.4,19.75,21.3,24.45,25.5,27.5,28.56,29.4,31.7,33.8,35.6,36.7,39.5}"
