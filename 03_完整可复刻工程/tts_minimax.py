#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Portable TTS synthesis + timeline scheduler (produces tts/*.wav & layout.json).
- If tts/{id}.mp3 already exists (>2KB) and FORCE_TTS!=1, reuses existing audio offline!
- If regenerating modified/new lines:
  1) If MINIMAX_API_KEY + MINIMAX_GROUP_ID are set in env, uses MiniMax T2A v2 API.
  2) Otherwise falls back cleanly to free edge-tts (zh-CN-YunjianNeural).
"""
import asyncio, binascii, json, os, shutil, ssl, subprocess, urllib.request
from pathlib import Path
from lines import LINES, VOICE_ID

BASE = Path(__file__).resolve().parent
TTS_DIR = BASE / "tts"
TTS_DIR.mkdir(parents=True, exist_ok=True)

def find_bin(name, extra_paths=()):
    p = os.environ.get(name.upper()) or shutil.which(name)
    if p:
        return p
    for cand in extra_paths:
        if os.path.exists(cand):
            return cand
    raise FileNotFoundError(f"Cannot find '{name}' in PATH. Please install {name}.")

FFMPEG = find_bin("ffmpeg", ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"])
FFPROBE = find_bin("ffprobe", ["/opt/homebrew/bin/ffprobe", "/usr/local/bin/ffprobe", "/usr/bin/ffprobe"])

def synth_minimax_official(text, voice_id, emotion, speed, out_mp3: Path):
    api_key = os.environ["MINIMAX_API_KEY"]
    group_id = os.environ["MINIMAX_GROUP_ID"]
    url = f"https://api.minimax.chat/v1/t2a_v2?GroupId={group_id}"
    payload = {
        "model": os.environ.get("MINIMAX_TTS_MODEL", "speech-02-hd"),
        "text": text,
        "stream": False,
        "voice_setting": {
            "voice_id": voice_id,
            "speed": float(speed),
            "vol": 1.0,
            "pitch": 0,
            "emotion": emotion
        },
        "audio_setting": {"sample_rate": 32000, "bitrate": 128000, "format": "mp3", "channel": 1}
    }
    ctx = ssl._create_unverified_context()
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
    )
    resp = json.loads(urllib.request.urlopen(req, timeout=60, context=ctx).read().decode("utf-8"))
    hex_audio = resp.get("data", {}).get("audio")
    if not hex_audio:
        raise RuntimeError(f"MiniMax TTS error: {resp}")
    out_mp3.write_bytes(binascii.unhexlify(hex_audio))

async def synth_edge_tts(text, out_mp3: Path):
    import edge_tts
    voice = os.environ.get("EDGE_TTS_VOICE", "zh-CN-YunjianNeural")
    await edge_tts.Communicate(text, voice, rate="+4%", pitch="-6Hz").save(str(out_mp3))

def main():
    force = os.environ.get("FORCE_TTS") == "1"
    todo = []
    for lid, anchor, act, emo, spd, text in LINES:
        mp3 = TTS_DIR / f"{lid}.mp3"
        if force or not (mp3.exists() and mp3.stat().st_size > 2048):
            todo.append((lid, anchor, act, emo, spd, text))

    if todo:
        use_mm = bool(os.environ.get("MINIMAX_API_KEY") and os.environ.get("MINIMAX_GROUP_ID"))
        backend = "MiniMax Official T2A v2" if use_mm else "edge-tts fallback (zh-CN-YunjianNeural)"
        print(f"Synthesizing {len(todo)} lines via {backend}...", flush=True)
        for lid, anchor, act, emo, spd, text in todo:
            mp3 = TTS_DIR / f"{lid}.mp3"
            if use_mm:
                synth_minimax_official(text, VOICE_ID, emo, spd, mp3)
            else:
                asyncio.run(synth_edge_tts(text, mp3))
            print(f"  saved {mp3.name} ({mp3.stat().st_size} bytes)", flush=True)
    else:
        print(f"All {len(LINES)} TTS audio files already cached in ./tts/; trimming & scheduling layout.json...", flush=True)

    layout = []
    prev_end = 0.0
    for lid, anchor, act, emo, spd, text in LINES:
        mp3 = TTS_DIR / f"{lid}.mp3"
        wav = TTS_DIR / f"{lid}.wav"
        if force or not (wav.exists() and wav.stat().st_size > 4096):
            subprocess.run([
                FFMPEG, "-loglevel", "error", "-y", "-i", str(mp3),
                "-af", "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse",
                "-ar", "48000", "-ac", "1", str(wav)
            ], check=True)
        dur = float(subprocess.check_output([
            FFPROBE, "-v", "error", "-show_entries", "format=duration",
            "-of", "csv=p=0", str(wav)
        ]).decode().strip())

        gap = 0.35
        if lid == "L37":
            gap = 2.55
        elif lid in ("L05", "L12", "L19", "L25", "L32", "L41"):
            gap = 1.10

        start = max(anchor, round(prev_end + gap, 3))
        layout.append([lid, round(start, 3), round(dur, 3), text, act])
        prev_end = start + dur

    total_dur = round(prev_end + 8.5, 1)
    (BASE / "layout.json").write_text(
        json.dumps({"total_duration": total_dur, "lines": layout}, ensure_ascii=False, indent=2),
        encoding="utf-8"
    )
    print(f"DONE! layout.json written. Total duration = {total_dur}s ({int(round(total_dur * 30))} frames).", flush=True)

if __name__ == "__main__":
    main()
