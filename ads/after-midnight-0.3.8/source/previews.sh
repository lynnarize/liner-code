#!/bin/bash
set -eu
cd "$(dirname "$0")"
T=$(mktemp -d /private/tmp/linerpreview.XXXXXXXX)
node still.mjs "ad.html?ss=1.25&taps=64" "$T/prev.png" "0,2.5,5,5.6,7.7,9,12.5,15.7,16.5,19.5,22.2,23.5,25.6,29.3,31,32.7,35.9,36.5,38,40,43.8,47"
echo "$T"
