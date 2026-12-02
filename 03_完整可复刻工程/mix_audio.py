#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Portable master soundtrack builder (mix.wav) + QA-compliant <=17-char ASS subtitle generator (subs.ass).
Zero hardcoded user paths. Auto-discovers ffmpeg.
"""
import json, math, os, re, shutil, subprocess
from pathlib import Path
import numpy as np
from scipy import signal
from scipy.io import wavfile
from scipy.ndimage import maximum_filter1d

BASE = Path(__file__).resolve().parent
SR = 48000

def find_ffmpeg():
    p = os.environ.get("FFMPEG") or shutil.which("ffmpeg")
    if p:
        return p
    for cand in ("/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"):
        if os.path.exists(cand):
            return cand
    raise FileNotFoundError("Cannot find ffmpeg. Install ffmpeg and ensure it is in PATH.")

FFMPEG = find_ffmpeg()

def load_stereo_48k(path: Path) -> np.ndarray:
    p = subprocess.run([
        FFMPEG, "-v", "error", "-i", str(path),
        "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"
    ], capture_output=True, check=True)
    return np.frombuffer(p.stdout, dtype=np.float32).reshape(-1, 2).copy()

def load_mono_48k(path: Path) -> np.ndarray:
    sr, w = wavfile.read(str(path))
    assert sr == SR
    if w.dtype == np.int16:
        return w.astype(np.float32) / 32768.0
    return w.astype(np.float32)

def boom_sfx(dur=1.6, f0=86.0, f1=24.0):
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float32) / SR
    ph = 2.0 * np.pi * (f1 * t + (f0 - f1) * 0.22 * (1.0 - np.exp(-t / 0.22)))
    sub = np.sin(ph) * np.exp(-t / 0.52)
    rng = np.random.default_rng(42)
    nz = rng.standard_normal(n).astype(np.float32)
    b, a = signal.butter(2, 180.0 / (SR / 2), btype="low")
    rumble = signal.lfilter(b, a, nz) * np.exp(-t / 0.35) * 0.55
    w = np.tanh((sub + rumble) * 1.6) * 0.42
    return np.stack([w, w * 0.96], axis=-1)

def whoosh_sfx(dur=0.65):
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float32) / SR
    rng = np.random.default_rng(77)
    nz = rng.standard_normal(n).astype(np.float32)
    b, a = signal.butter(2, [220.0 / (SR / 2), 2400.0 / (SR / 2)], btype="band")
    flt = signal.lfilter(b, a, nz)
    env = np.sin(np.pi * (t / dur)) ** 2.2
    pan = np.linspace(0.25, 0.75, n, dtype=np.float32)
    w = flt * env * 0.22
    return np.stack([w * (1.0 - pan + 0.35), w * (pan + 0.35)], axis=-1)

def heartbeat_sfx():
    dur = 0.75
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float32) / SR
    def thump(t0, amp, f_start):
        dt = np.maximum(0.0, t - t0)
        mask = (t >= t0).astype(np.float32)
        ph = 2.0 * np.pi * (30.0 * dt + (f_start - 30.0) * 0.08 * (1.0 - np.exp(-dt / 0.08)))
        return mask * amp * np.sin(ph) * np.exp(-dt / 0.11)
    w = thump(0.0, 0.65, 68.0) + thump(0.24, 0.45, 56.0)
    b, a = signal.butter(2, 150.0 / (SR / 2), btype="low")
    w = signal.lfilter(b, a, w).astype(np.float32)
    return np.stack([w, w], axis=-1)

def add_at(buf: np.ndarray, clip: np.ndarray, t_sec: float, gain: float = 1.0):
    i0 = int(round(t_sec * SR))
    if i0 >= len(buf) or i0 + len(clip) <= 0:
        return
    s0 = max(0, -i0)
    d0 = max(0, i0)
    ln = min(len(clip) - s0, len(buf) - d0)
    if ln > 0:
        buf[d0:d0 + ln] += clip[s0:s0 + ln] * gain

PUNCT_SPLIT = re.compile(r"[。！？；：]")
SUB_SPLIT = re.compile(r"[，、]")

def clean_display(s: str) -> str:
    s = re.sub(r"[，。！？；：、“”‘’]", " ", s)
    return re.sub(r"\s+", " ", s).strip()

def split_chunks_17(text: str, maxc: int = 17) -> list[str]:
    raw_sents = [s.strip() for s in PUNCT_SPLIT.split(text) if s.strip()]
    pieces = []
    for sent in raw_sents:
        subs = [x.strip() for x in SUB_SPLIT.split(sent) if x.strip()]
        cur = ""
        for sub in subs:
            while len(sub) > maxc:
                cut = maxc
                for k in range(maxc - 1, 6, -1):
                    if sub[k] in "的了在把被向与和却只从到":
                        cut = k + 1
                        break
                if cur:
                    pieces.append(cur)
                    cur = ""
                pieces.append(sub[:cut])
                sub = sub[cut:]
            cand = (cur + " " + sub).strip() if cur else sub
            if len(cand) <= maxc:
                cur = cand
            else:
                if cur:
                    pieces.append(cur)
                cur = sub
        if cur:
            pieces.append(cur)

    merged = []
    for p in pieces:
        p = clean_display(p)
        if not p:
            continue
        if merged and len(p) <= 3 and len(merged[-1]) + 1 + len(p) <= maxc:
            merged[-1] = merged[-1] + " " + p
        else:
            merged.append(p)

    final = []
    for m in merged:
        while len(m) > maxc:
            final.append(m[:maxc].strip())
            m = m[maxc:].strip()
        if m:
            final.append(m)
    return final

def fmt_ass_time(sec: float) -> str:
    sec = max(0.0, sec)
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = sec % 60
    return f"{h}:{m:02d}:{s:05.2f}"

def main():
    meta = json.loads((BASE / "layout.json").read_text(encoding="utf-8"))
    total_dur = float(meta["total_duration"])
    lines = meta["lines"]
    N = int(round(total_dur * SR))

    print(f"Building {total_dur}s soundtrack ({N} samples @ 48kHz)...", flush=True)
    bgm = load_stereo_48k(BASE / "assets" / "bgm_orig.mp3")
    music = np.zeros((N, 2), dtype=np.float32)
    cut1 = min(len(bgm), int(284.0 * SR))
    xfade = int(6.0 * SR)
    music[:cut1] = bgm[:cut1]

    pos = max(0, cut1 - xfade)
    seg2_start = min(len(bgm) - xfade - 1, int(42.0 * SR))
    seg2 = bgm[seg2_start:]
    while pos < N:
        rem = N - pos
        take = seg2[:min(rem, len(seg2))].copy()
        ov = min(xfade, len(take), max(0, cut1 - pos))
        if ov > 0:
            alpha = np.linspace(0.0, 1.0, ov, dtype=np.float32)[:, None]
            music[pos:pos + ov] = music[pos:pos + ov] * np.cos(alpha * math.pi * 0.5) + take[:ov] * np.sin(alpha * math.pi * 0.5)
            music[pos + ov:pos + len(take)] = take[ov:]
        else:
            music[pos:pos + len(take)] = take
        pos += len(take)

    fi = int(1.2 * SR)
    fo = int(4.2 * SR)
    music[:fi] *= np.linspace(0.0, 1.0, fi, dtype=np.float32)[:, None]
    music[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)[:, None]

    t_axis = np.arange(N, dtype=np.float32) / SR
    a_hush = np.clip((t_axis - 344.7) * 8.0, -40.0, 40.0)
    b_hush = np.clip((t_axis - 347.5) * 7.0, -40.0, 40.0)
    hush = 1.0 - 0.88 * (1.0 / (1.0 + np.exp(-a_hush))) * (1.0 / (1.0 + np.exp(b_hush)))
    music *= hush[:, None]

    sfx = np.zeros((N, 2), dtype=np.float32)
    bm = boom_sfx()
    wh = whoosh_sfx()
    hb = heartbeat_sfx()

    for ts, g in [
        (0.6, 0.45), (78.6, 0.55), (98.0, 0.50), (141.5, 0.60),
        (168.4, 0.65), (218.0, 0.55), (240.2, 0.70), (324.4, 0.65),
        (347.4, 0.72), (370.8, 0.55), (399.8, 0.45),
    ]:
        add_at(sfx, wh, max(0.0, ts - 0.25), g * 0.8)
        add_at(sfx, bm, ts, g)

    for thb in (345.15, 346.05, 346.92):
        add_at(sfx, hb, thb, 1.05)

    narr = np.zeros(N, dtype=np.float32)
    for lid, start, dur, text, act in lines:
        w = load_mono_48k(BASE / "tts" / f"{lid}.wav")
        i0 = int(round(start * SR))
        ln = min(len(w), N - i0)
        if ln > 0:
            mf = min(int(0.015 * SR), ln // 4)
            w_c = w[:ln].copy()
            w_c[:mf] *= np.linspace(0.0, 1.0, mf, dtype=np.float32)
            w_c[-mf:] *= np.linspace(1.0, 0.0, mf, dtype=np.float32)
            narr[i0:i0 + ln] += w_c

    rng = np.random.default_rng(101)
    ir_len = int(0.9 * SR)
    ir_t = np.arange(ir_len, dtype=np.float32) / SR
    ir = rng.standard_normal(ir_len).astype(np.float32) * np.exp(-ir_t / 0.16)
    b_ir, a_ir = signal.butter(2, 3600.0 / (SR / 2), btype="low")
    ir = signal.lfilter(b_ir, a_ir, ir)
    ir /= (np.linalg.norm(ir) + 1e-9)
    narr_wet = signal.fftconvolve(narr, ir)[:N]
    narr = narr * 0.94 + narr_wet * 0.055
    narr /= (np.max(np.abs(narr)) + 1e-9)
    narr *= 0.88

    b_env1, a_env1 = signal.butter(2, 6.0 / (SR / 2), btype="low")
    env = signal.lfilter(b_env1, a_env1, np.abs(narr))
    env = np.clip(env / 0.045, 0.0, 1.0)
    env = maximum_filter1d(env, size=int(0.28 * SR))
    b_env2, a_env2 = signal.butter(2, 2.6 / (SR / 2), btype="low")
    env = np.clip(signal.lfilter(b_env2, a_env2, env), 0.0, 1.0)

    duck = 1.0 - 0.66 * env
    out = music * (duck[:, None] * 0.68) + sfx * 0.72 + narr[:, None] * 1.0
    peak = float(np.max(np.abs(out)))
    if peak > 0:
        out = out / peak * 0.92

    wav_int16 = np.clip(out * 32767.0, -32768, 32767).astype(np.int16)
    wavfile.write(str(BASE / "mix.wav"), SR, wav_int16)
    print(f"Saved mix.wav ({total_dur}s, peak={np.max(np.abs(out)):.3f})", flush=True)

    ass_header = """[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Sub,PingFang SC,44,&H00F6F6F6,&H000000FF,&H000E0E0E,&H8C000000,-1,0,0,0,100,100,2.2,0,1,3.2,1.6,2,80,80,36,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    ev_lines = []
    max_len_seen = 0
    for lid, start, dur, text, act in lines:
        cks = split_chunks_17(text, maxc=17)
        tot_chars = sum(max(1, len(c.replace(" ", ""))) for c in cks)
        cur_t = start
        for idx, ck in enumerate(cks):
            max_len_seen = max(max_len_seen, len(ck))
            w_char = max(1, len(ck.replace(" ", "")))
            seg_d = dur * (w_char / tot_chars)
            t0 = cur_t
            t1 = cur_t + seg_d + (0.28 if idx == len(cks) - 1 else 0.0)
            cur_t += seg_d
            fad = r"{\fad(110,140)}" if len(cks) == 1 else (
                r"{\fad(110,40)}" if idx == 0 else (r"{\fad(50,140)}" if idx == len(cks) - 1 else r"{\fad(50,40)}")
            )
            ev_lines.append(f"Dialogue: 0,{fmt_ass_time(t0)},{fmt_ass_time(t1)},Sub,,0,0,0,,{fad}{ck}")

    (BASE / "subs.ass").write_text(ass_header + "\n".join(ev_lines) + "\n", encoding="utf-8")
    print(f"Saved subs.ass ({len(ev_lines)} entries, max line length = {max_len_seen} <= 17).", flush=True)

if __name__ == "__main__":
    main()
