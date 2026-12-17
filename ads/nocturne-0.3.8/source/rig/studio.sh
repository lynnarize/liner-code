#!/bin/bash
set -eu
cd "$(dirname "$0")/../../../.."
D=${D:-$(mktemp -d /private/tmp/linerfilm.XXXXXXXX)}
echo "D=$D"
mkdir -p "$D"/{tmp,xdg,home,codex,claude}
HOME="$D/tmp" PATH=/usr/bin:/bin:/usr/sbin:/sbin XDG_CONFIG_HOME="$D/xdg" CLAUDE_CONFIG_DIR="$D/claude" CODEX_HOME="$D/codex" TMPDIR="$D/tmp" LINER_HOME="$D/home" "$(command -v node)" engine/src/main.ts --port 7786 --dev &
PID=$!
trap 'kill "$PID"' EXIT
sleep 2
kill -0 "$PID"
LINER_ENGINE=http://127.0.0.1:7786 npm run dev -w ui -- --port 5786 --strictPort
