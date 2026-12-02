#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Portable Pillow subtitle alpha-strip streamer for FFmpeg overlay=0:940 compositing.
Works even when FFmpeg lacks libass! Auto-detects CJK font across macOS / Linux / Windows.
"""
from pathlib import Path
import json, os, re, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

BASE = Path(__file__).resolve().parent
W, H = 1920, 140

FONT_CANDIDATES = [
    os.environ.get("SUB_FONT", ""),
    "/System/Library/Fonts/STHeiti Medium.ttc",
    "/System/Library/Fonts/PingFang.ttc",
    "/System/Library/Fonts/Hiragino Sans GB.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/truetype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/noto-cjk/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
    "C:/Windows/Fonts/msyhbd.ttc",
    "C:/Windows/Fonts/simhei.ttf",
]

def load_cjk_font():
    for fp in FONT_CANDIDATES:
        if fp and os.path.exists(fp):
            try:
                return ImageFont.truetype(fp, 44, index=0)
            except Exception:
                continue
    raise FileNotFoundError("No CJK TrueType font found. Set SUB_FONT=/path/to/font.ttc")

font = load_cjk_font()

TIME_RE = re.compile(r"^Dialogue:\s*\d+,(\d+):(\d+):(\d+\.\d+),(\d+):(\d+):(\d+\.\d+),[^,]*,[^,]*,\d+,\d+,\d+,[^,]*,(.*)$")
FAD_RE = re.compile(r"\{\\fad\((\d+),(\d+)\)\}")

def parse_time(h, m, s):
    return int(h) * 3600.0 + int(m) * 60.0 + float(s)

def render_strip(text: str) -> np.ndarray:
    sh = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh)
    bbox = sd.textbbox((0, 0), text, font=font, stroke_width=4)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    x = (W - tw) // 2 - bbox[0]
    y = 54 - th // 2 - bbox[1]
    sd.text((x + 2, y + 3), text, font=font, fill=(0, 0, 0, 210), stroke_width=5, stroke_fill=(0, 0, 0, 210))
    sh = sh.filter(ImageFilter.GaussianBlur(2.5))

    fg = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    fd = ImageDraw.Draw(fg)
    fd.text((x, y), text, font=font, fill=(246, 246, 246, 255), stroke_width=4, stroke_fill=(14, 14, 16, 255))

    return np.asarray(Image.alpha_composite(sh, fg), dtype=np.uint8)

def main():
    meta = json.loads((BASE / "layout.json").read_text(encoding="utf-8"))
    total_frames = int(round(float(meta["total_duration"]) * 30))

    events = []
    for line in (BASE / "subs.ass").read_text(encoding="utf-8").splitlines():
        m = TIME_RE.match(line.strip())
        if not m:
            continue
        t0 = parse_time(m.group(1), m.group(2), m.group(3))
        t1 = parse_time(m.group(4), m.group(5), m.group(6))
        raw_txt = m.group(7)
        fm = FAD_RE.search(raw_txt)
        fin = (int(fm.group(1)) / 1000.0) if fm else 0.08
        fout = (int(fm.group(2)) / 1000.0) if fm else 0.10
        clean_txt = re.sub(r"\{[^}]*\}", "", raw_txt).strip()
        if clean_txt:
            events.append((t0, t1, fin, fout, render_strip(clean_txt)))

    empty_bytes = bytes(W * H * 4)
    out = sys.stdout.buffer
    ev_idx = 0
    n_ev = len(events)

    for f in range(total_frames):
        t = (f + 0.5) / 30.0
        while ev_idx < n_ev and events[ev_idx][1] <= t:
            ev_idx += 1
        if ev_idx < n_ev and events[ev_idx][0] <= t < events[ev_idx][1]:
            t0, t1, fin, fout, arr = events[ev_idx]
            a_in = min(1.0, (t - t0) / max(0.01, fin)) if fin > 0 else 1.0
            a_out = min(1.0, (t1 - t) / max(0.01, fout)) if fout > 0 else 1.0
            alpha = max(0.0, min(1.0, min(a_in, a_out)))
            if alpha >= 0.995:
                out.write(arr.tobytes())
            elif alpha <= 0.005:
                out.write(empty_bytes)
            else:
                frame = arr.copy()
                frame[..., 3] = (frame[..., 3].astype(np.float32) * alpha).astype(np.uint8)
                out.write(frame.tobytes())
        else:
            out.write(empty_bytes)
    out.flush()

if __name__ == "__main__":
    main()
