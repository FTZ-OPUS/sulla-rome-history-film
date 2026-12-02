#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Portable, resumable parallel Chrome frame scheduler with PID guard and live PROGRESS.md updates.
"""
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
import glob, os, shutil, subprocess, sys, time

BASE = Path(__file__).resolve().parent
PID_FILE = Path("/tmp/sulla_orch.pid")

def find_node():
    if os.environ.get("NODE") and os.path.exists(os.environ["NODE"]):
        return os.environ["NODE"]
    p = shutil.which("node")
    if p:
        return p
    cands = [
        "/opt/homebrew/bin/node",
        "/usr/local/bin/node",
        "/usr/bin/node",
        *sorted(glob.glob(str(Path.home() / ".nvm/versions/node/*/bin/node"))),
        *sorted(glob.glob(str(Path.home() / ".workbuddy/binaries/node/versions/*/bin/node"))),
    ]
    for c in cands:
        if os.path.exists(c):
            return c
    raise FileNotFoundError("Cannot find 'node'. Install Node.js 18+ or set NODE=/path/to/node")

NODE = find_node()

EDL = [
    ("panels.html",  "frames_panel",   0,     450),
    ("film.html",    "frames_map",     450,   2352),
    ("panels.html",  "frames_panel",   2352,  2904),
    ("film.html",    "frames_map",     2904,  6525),
    ("panels.html",  "frames_panel",   6525,  7188),
    ("film.html",    "frames_map",     7188,  7854),
    ("panels.html",  "frames_panel",   7854,  8298),
    ("film.html",    "frames_map",     8298,  9846),
    ("panels.html",  "frames_panel",   9846,  10050),
    ("colline.html", "frames_colline", 10050, 11112),
    ("panels.html",  "frames_panel",   11112, 11700),
    ("film.html",    "frames_map",     11700, 13110),
    ("panels.html",  "frames_panel",   13110, 13815),
]

TOTAL_FRAMES = 13815
CHUNK = int(os.environ.get("CHUNK", "450"))
WORKERS = int(os.environ.get("WORKERS", "3"))

def count_done():
    c = 0
    for _, folder, f0, f1 in EDL:
        d = BASE / folder
        for f in range(f0, f1):
            p = d / f"f{f:05d}.jpg"
            if p.exists() and p.stat().st_size > 10000:
                c += 1
    return c

def write_progress(t_start, status="RUNNING"):
    done = count_done()
    elapsed = max(0.1, time.time() - t_start)
    pct = done / TOTAL_FRAMES * 100.0
    txt = (
        f"# 渲染进度 (PROGRESS)\n\n"
        f"- 状态: **{status}**\n"
        f"- 已完成帧数: **{done} / {TOTAL_FRAMES}** (`{pct:.1f}%`)\n"
        f"- 已用时间: `{elapsed:.0f}s`\n"
        f"- 更新时间: `{time.strftime('%Y-%m-%d %H:%M:%S')}`\n"
    )
    (BASE / "PROGRESS.md").write_text(txt, encoding="utf-8")
    return done

def run_job(job):
    page, folder, s, e = job
    env = os.environ.copy()
    env["ROOT"] = str(BASE)
    env["PAGE"] = page
    p = subprocess.run(
        [NODE, str(BASE / "render.mjs"), str(s), str(e), str(BASE / folder), "1"],
        cwd=str(BASE),
        env=env,
        capture_output=True,
        text=True
    )
    if p.returncode != 0:
        raise RuntimeError(f"Job {page} {s}..{e} failed:\n{p.stderr}\n{p.stdout}")
    return f"{page} [{s}..{e}) OK"

def main():
    if PID_FILE.exists():
        try:
            old_pid = int(PID_FILE.read_text().strip())
            os.kill(old_pid, 0)
            print(f"Another orchestrate.py is already running (PID {old_pid}). Exiting.")
            sys.exit(0)
        except Exception:
            pass
    PID_FILE.write_text(str(os.getpid()))

    jobs = []
    for page, folder, f0, f1 in EDL:
        for s in range(f0, f1, CHUNK):
            e = min(f1, s + CHUNK)
            jobs.append((page, folder, s, e))

    t0 = time.time()
    init_done = write_progress(t0, "STARTING")
    print(f"Using node={NODE}, workers={WORKERS}, already done={init_done}/{TOTAL_FRAMES}...", flush=True)

    try:
        with ThreadPoolExecutor(max_workers=WORKERS) as pool:
            futs = {pool.submit(run_job, j): j for j in jobs}
            for idx, fut in enumerate(as_completed(futs), 1):
                msg = fut.result()
                done = write_progress(t0, "RENDERING")
                elapsed = time.time() - t0
                fps = (done - init_done) / max(0.1, elapsed)
                rem_s = (TOTAL_FRAMES - done) / max(1.0, fps)
                print(f"[{idx}/{len(jobs)}] {msg} | Total: {done}/{TOTAL_FRAMES} ({done/TOTAL_FRAMES*100:.1f}%) | {fps:.1f} fps | ETA {rem_s:.0f}s", flush=True)

        write_progress(t0, "ASSEMBLING")
        print("\nAll frames rendered! Running assemble.sh ...", flush=True)
        subprocess.run(["bash", str(BASE / "assemble.sh")], cwd=str(BASE), check=True)
        write_progress(t0, "COMPLETED")
        print("\nORCHESTRATION & MASTER ENCODING 100% COMPLETE!", flush=True)
    finally:
        if PID_FILE.exists():
            PID_FILE.unlink()

if __name__ == "__main__":
    main()
