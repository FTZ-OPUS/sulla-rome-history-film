#!/usr/bin/env bash
set -euo pipefail

BASE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$BASE"

echo "=== [1/5] Preparing Python venv & Node dependencies ==="
if [ ! -d "$BASE/.venv" ]; then
  python3 -m venv "$BASE/.venv"
fi
"$BASE/.venv/bin/pip" install -q -r "$BASE/requirements.txt"

if [ ! -d "$BASE/node_modules/three" ] || [ ! -d "$BASE/node_modules/puppeteer-core" ]; then
  npm install --no-audit --no-fund
fi

echo "=== [2/5] Verifying environment & offline assets ==="
"$BASE/.venv/bin/python" "$BASE/check_env.py"

echo "=== [3/5] Checking audio & subtitles (re-mixing from cached TTS if mix.wav absent) ==="
if [ "${REBUILD_MAP:-0}" = "1" ]; then
  "$BASE/.venv/bin/python" "$BASE/prep_map.py"
fi
if [ "${REBUILD_AUDIO:-0}" = "1" ] || [ ! -f "$BASE/mix.wav" ] || [ ! -f "$BASE/subs.ass" ]; then
  "$BASE/.venv/bin/python" "$BASE/tts_minimax.py"
  "$BASE/.venv/bin/python" "$BASE/mix_audio.py"
fi

echo "=== [4/5] Rendering all 13,815 frames (3-4 Chrome workers, resumable) & assembling MP4s ==="
chmod +x "$BASE/assemble.sh" "$BASE/orchestrate.py"
"$BASE/.venv/bin/python" "$BASE/orchestrate.py"

echo "=== [5/5] Complete! ==="
ls -lh "$BASE/out/"
