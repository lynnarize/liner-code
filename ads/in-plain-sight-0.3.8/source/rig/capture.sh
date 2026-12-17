#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
export DPR=3
node rig/take.mjs clear
for mode in moon ridges aurora; do node rig/take.mjs "$mode" dark & done
wait
node rig/take.mjs active
node rig/take.mjs layout dark & node rig/take.mjs layout light & wait
