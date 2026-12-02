#!/usr/bin/env bash
set -euo pipefail

BASE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$BASE"

PY="${PYTHON:-}"
if [ -z "$PY" ]; then
  if [ -x "$BASE/.venv/bin/python" ]; then
    PY="$BASE/.venv/bin/python"
  else
    PY="$(command -v python3)"
  fi
fi

FFMPEG="${FFMPEG:-$(command -v ffmpeg || echo /opt/homebrew/bin/ffmpeg)}"
FFPROBE="${FFPROBE:-$(command -v ffprobe || echo /opt/homebrew/bin/ffprobe)}"

if [ ! -x "$FFMPEG" ] || [ ! -x "$FFPROBE" ]; then
  echo "ERROR: ffmpeg/ffprobe not found. Please install ffmpeg."
  exit 1
fi

echo "=== [1/5] Linking 13,815 frames into frames_all and checking completeness ==="
"$PY" - << 'EOF'
import os, sys
from pathlib import Path

BASE = Path.cwd()
ALL = BASE / "frames_all"
ALL.mkdir(parents=True, exist_ok=True)

EDL = [
    (0,     450,   "frames_panel"),
    (450,   2352,  "frames_map"),
    (2352,  2904,  "frames_panel"),
    (2904,  6525,  "frames_map"),
    (6525,  7188,  "frames_panel"),
    (7188,  7854,  "frames_map"),
    (7854,  8298,  "frames_panel"),
    (8298,  9846,  "frames_map"),
    (9846,  10050, "frames_panel"),
    (10050, 11112, "frames_colline"),
    (11112, 11700, "frames_panel"),
    (11700, 13110, "frames_map"),
    (13110, 13815, "frames_panel"),
]

missing, corrupt = [], []
for f0, f1, folder in EDL:
    src_dir = BASE / folder
    for f in range(f0, f1):
        fn = f"f{f:05d}.jpg"
        src = src_dir / fn
        dst = ALL / fn
        if not src.exists():
            missing.append((f, folder))
            continue
        if src.stat().st_size <= 10000:
            corrupt.append((f, folder, src.stat().st_size))
            continue
        if dst.is_symlink() or dst.exists():
            dst.unlink()
        os.symlink(src, dst)

if missing or corrupt:
    print(f"ERROR: missing={len(missing)}, corrupt={len(corrupt)}")
    sys.exit(1)

print("VERIFIED: 13,815 / 13,815 frames present, >10KB, linked cleanly into frames_all!")
EOF

mkdir -p "$BASE/out"

echo "=== [2/5] Encoding Master 1080p30 Film (out/sulla_full.mp4, CRF 20, -14 LUFS) ==="
"$PY" "$BASE/stream_subs.py" | "$FFMPEG" -loglevel error -y \
  -framerate 30 -i "$BASE/frames_all/f%05d.jpg" \
  -i "$BASE/mix.wav" \
  -f rawvideo -pix_fmt rgba -s 1920x140 -framerate 30 -i - \
  -filter_complex "[0:v]scale=in_range=pc:out_range=tv[bg];[bg][2:v]overlay=0:940:format=auto,format=yuv420p[vout]" \
  -map "[vout]" -map 1:a \
  -color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 \
  -c:v libx264 -profile:v high -preset medium -crf 20 -maxrate 16M -bufsize 32M -threads 8 \
  -c:a aac -b:a 192k -af "loudnorm=I=-14:TP=-1.5:LRA=11" -ar 48000 \
  -shortest -movflags +faststart \
  "$BASE/out/sulla_full.tmp.mp4"
mv "$BASE/out/sulla_full.tmp.mp4" "$BASE/out/sulla_full.mp4"
ls -lh "$BASE/out/sulla_full.mp4"

echo "=== [3/5] Encoding <100MB Share Edition (out/sulla_share.mp4, 2-pass + hqdn3d) ==="
"$FFMPEG" -loglevel error -y -i "$BASE/out/sulla_full.mp4" \
  -vf "hqdn3d=2:1.5:3:3" \
  -c:v libx264 -preset medium -b:v 1480k -maxrate 3500k -bufsize 7000k \
  -pass 1 -passlogfile /tmp/sulla_x264 -an -f mp4 /dev/null

"$FFMPEG" -loglevel error -y -i "$BASE/out/sulla_full.mp4" \
  -vf "hqdn3d=2:1.5:3:3" \
  -c:v libx264 -preset medium -b:v 1480k -maxrate 3500k -bufsize 7000k \
  -pass 2 -passlogfile /tmp/sulla_x264 \
  -c:a copy -movflags +faststart \
  "$BASE/out/sulla_share.tmp.mp4"
mv "$BASE/out/sulla_share.tmp.mp4" "$BASE/out/sulla_share.mp4"
ls -lh "$BASE/out/sulla_share.mp4"

echo "=== [4/5] Generating QA Contact Sheet (out/contact_sheet.jpg) ==="
"$FFMPEG" -loglevel error -y -i "$BASE/out/sulla_full.mp4" \
  -vf "fps=1/9.6,scale=480:-1,tile=6x8" -frames:v 1 -update 1 -q:v 3 \
  "$BASE/out/contact_sheet.jpg"

echo "=== [5/5] Running QA Verification ==="
"$FFMPEG" -v error -i "$BASE/out/sulla_full.mp4" -f null - && echo "FULL_DECODE_OK"
"$FFMPEG" -v error -i "$BASE/out/sulla_share.mp4" -f null - && echo "SHARE_DECODE_OK"
"$FFPROBE" -v error -select_streams v:0 -show_entries stream=nb_frames,width,height,r_frame_rate,color_range -show_entries format=duration,size -of json "$BASE/out/sulla_full.mp4"
echo "=== DONE! Outputs in $BASE/out/ ==="
