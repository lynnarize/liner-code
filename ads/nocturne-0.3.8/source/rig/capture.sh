#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
export DPR=3
node rig/take.mjs clear
node rig/take.mjs active
node rig/take.mjs layout dark
node rig/take.mjs clear
node rig/take.mjs menus
