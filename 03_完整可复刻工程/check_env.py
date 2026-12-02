#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Self-check diagnostic for anyone reproducing the Sulla documentary bundle on a new machine.
Checks Python deps, Node/Three/Puppeteer, Chrome/Chromium, FFmpeg, CJK font, and all cached assets.
"""
from pathlib import Path
import glob, os, shutil, subprocess, sys

BASE = Path(__file__).resolve().parent
ok = True

def check(label, cond, fix=""):
    global ok
    status = "OK  " if cond else "FAIL"
    print(f"[{status}] {label}" + ("" if cond or not fix else f"  -> {fix}"))
    if not cond:
        ok = False

print("=== 1. Runtime Tools ===")
for mod in ("numpy", "scipy", "PIL", "shapefile"):
    try:
        __import__(mod)
        check(f"Python package '{mod}'", True)
    except Exception:
        check(f"Python package '{mod}'", False, "pip install -r requirements.txt")

node = os.environ.get("NODE") or shutil.which("node") or next(
    (c for c in [
        "/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node",
        *sorted(glob.glob(str(Path.home() / ".nvm/versions/node/*/bin/node"))),
        *sorted(glob.glob(str(Path.home() / ".workbuddy/binaries/node/versions/*/bin/node"))),
    ] if os.path.exists(c)), None
)
check(f"Node.js ({node or 'missing'})", bool(node), "Install Node.js 18+")
check("node_modules (three & puppeteer-core)", (BASE / "node_modules/three").exists() and (BASE / "node_modules/puppeteer-core").exists(), "Run: npm install")

chrome_cands = [
    os.environ.get("CHROME_PATH", ""),
    str(Path.home() / ".agent-browser/browsers/chrome-153.0.8010.36/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"),
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
    shutil.which("google-chrome") or "", shutil.which("chromium") or "",
]
chrome = next((c for c in chrome_cands if c and os.path.exists(c)), None)
check(f"Chrome/Chromium ({chrome or 'missing'})", bool(chrome), "Install Chrome or set CHROME_PATH")

ffmpeg = os.environ.get("FFMPEG") or shutil.which("ffmpeg") or next((c for c in ("/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg") if os.path.exists(c)), None)
ffprobe = os.environ.get("FFPROBE") or shutil.which("ffprobe") or next((c for c in ("/opt/homebrew/bin/ffprobe", "/usr/local/bin/ffprobe", "/usr/bin/ffprobe") if os.path.exists(c)), None)
check(f"ffmpeg ({ffmpeg or 'missing'})", bool(ffmpeg), "Install ffmpeg (macOS: brew install ffmpeg)")
check(f"ffprobe ({ffprobe or 'missing'})", bool(ffprobe), "Install ffmpeg")

font_cands = [
    os.environ.get("SUB_FONT", ""),
    "/System/Library/Fonts/STHeiti Medium.ttc",
    "/System/Library/Fonts/PingFang.ttc",
    "/System/Library/Fonts/Hiragino Sans GB.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/truetype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/noto-cjk/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
]
font = next((f for f in font_cands if f and os.path.exists(f)), None)
check(f"CJK Subtitle Font ({font or 'missing'})", bool(font), "Install Noto Sans CJK or set SUB_FONT=/path/to/font.ttc")

print("\n=== 2. Offline Assets & Data Integrity ===")
req_assets = ["color.jpg", "height.png", "land.png", "reg0.png", "reg1.png", "reg2.png", "reg3.png", "regions.json", "detail_rome.jpg", "height_rome.png", "bgm_orig.mp3"]
check(f"Map & Audio Assets ({len(req_assets)} files)", all((BASE / "assets" / f).exists() for f in req_assets))
tile_count = len(list((BASE / "data/tiles").glob("*.png"))) if (BASE / "data/tiles").exists() else 0
geo_count = len(list((BASE / "data").glob("ne_10m_*.geojson")))
check(f"Offline DEM Tiles ({tile_count} PNGs) & Natural Earth ({geo_count} GeoJSONs)", tile_count >= 210 and geo_count == 3)
cut_count = len(list((BASE / "img").glob("*_cut2.png")))
pin_count = len(list((BASE / "img").glob("*_pin.jpg")))
bg_count = len(list((BASE / "img").glob("bg_*.jpg")))
check(f"Artwork Assets ({cut_count} cutouts, {pin_count} pins, {bg_count} backgrounds)", cut_count == 8 and pin_count == 8 and bg_count == 7)
wav_count = len(list((BASE / "tts").glob("L*.wav")))
check(f"Voiceover Clips ({wav_count}/45 WAVs) + mix.wav + subs.ass", wav_count == 45 and (BASE / "mix.wav").exists() and (BASE / "subs.ass").exists())

print("\nRESULT:", "READY TO REPRODUCE!" if ok else "SOME CHECKS FAILED (see above)")
sys.exit(0 if ok else 1)
