#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Portable character cutout & 256x256 map avatar pin generator (+ OpenAI-compatible image gen hook).
- Existing ./img/*.jpg and *_cut2.png / *_pin.jpg are already included in this bundle!
- If you replace or delete any raw portrait .jpg and set IMAGE_API_BASE + IMAGE_API_KEY + IMAGE_MODEL,
  this script can regenerate missing images, remove backgrounds via rembg (isnet-general-use),
  and crop 256x256 portrait tokens automatically.
"""
import base64, json, os, ssl, urllib.request
from pathlib import Path
import numpy as np
from PIL import Image

BASE = Path(__file__).resolve().parent
IMG = BASE / "img"
IMG.mkdir(parents=True, exist_ok=True)

PORTRAITS = [
    ("sulla_young", "Cinematic photorealistic historical portrait of young Lucius Cornelius Sulla at age 32, Roman Republican aristocratic officer, golden-blond wavy short hair, piercing icy blue eyes, pale complexion with subtle wine-red blotches on cheeks, cunning fearless expression, wearing historically accurate 1st century BCE Roman bronze muscle cuirass (lorica musculata) and crimson general cloak (paludamentum) pinned with gold fibula, 3/4 standing pose from thighs up, plain dark neutral charcoal studio backdrop for clean cutout, dramatic rim lighting, Ridley Scott Gladiator movie aesthetic, 3:4 portrait, no medieval plate armor, no text"),
    ("sulla_old", "Cinematic photorealistic historical portrait of Lucius Cornelius Sulla at age 56 as Roman Dictator, weathered stern aristocratic face with pale blotchy complexion and deep lines, cold piercing blue eyes, thinning golden-grey curly hair, wearing ornate Late Roman Republican bronze cuirass with embossed gorgoneion and heavy dark crimson-purple cloak, holding ivory-handled scroll, 3/4 standing pose from thighs up, plain dark neutral charcoal backdrop for clean cutout, dramatic chiaroscuro movie lighting, tragic grandeur, 3:4 portrait, no text"),
    ("marius", "Cinematic photorealistic historical portrait of Gaius Marius at age 62, rugged plebeian Roman general and seven-time consul, heavy furrowed brow, deep facial wrinkles like Republican veristic marble bust, cropped iron-grey hair, broad shoulders, wearing battle-scarred Roman Republican bronze cuirass and dark red wool military cloak, grim unforgiving gaze, 3/4 standing pose from thighs up, plain dark neutral charcoal backdrop for clean cutout, dramatic warm firelight and cold rim light, 3:4 portrait, no text"),
    ("jugurtha", "Cinematic photorealistic historical portrait of King Jugurtha of Numidia at age 48, North African Berber warrior monarch, weathered olive-bronze skin, dark curly hair and short trimmed beard, defiant proud royal eyes, wearing ornate Numidian embroidered tunic, bronze scale chest armor and lion-pelt shoulder mantle, heavy iron chains around wrists, 3/4 standing pose from thighs up, plain dark neutral charcoal backdrop for clean cutout, torchlit cinematic lighting, 3:4 portrait, no text"),
    ("young_marius", "Cinematic photorealistic historical portrait of Gaius Marius the Younger at age 26, fierce young Roman consul, strong jawline resembling elder Marius, dust and a streak of blood on cheek, wearing dented Roman Republican bronze armor and torn crimson cloak, gripping gladius hilt, tragic defiant expression, 3/4 standing pose from thighs up, plain dark neutral charcoal backdrop for clean cutout, smoky battlefield rim lighting, 3:4 portrait, no text"),
    ("telesinus", "Cinematic photorealistic historical portrait of Pontius Telesinus at age 45, Samnite rebel commander of Italia, fierce bearded Italic warrior, wearing historically accurate Samnite triple-disc bronze breastplate, leather subarmalis, and bronze Attic-Samnite helmet with dark horsehair crest, battle-hardened furious gaze, 3/4 standing pose from thighs up, plain dark neutral charcoal backdrop for clean cutout, night firelight rim glow, 3:4 portrait, no text"),
    ("pompey", "Cinematic photorealistic historical portrait of young Gnaeus Pompeius Magnus at age 23, charismatic youthful Roman Republican general, thick wavy brown-gold hair swept up at forehead like Alexander, gleaming bronze muscle cuirass and crimson-bordered cloak, confident ambitious expression, 3/4 standing pose from thighs up, plain dark neutral charcoal backdrop for clean cutout, golden hour cinematic lighting, 3:4 portrait, no text"),
    ("caesar", "Cinematic photorealistic historical portrait of young Julius Caesar at age 19 as a fugitive patrician youth in 82 BCE, lean aristocratic features, sharp dark intelligent eyes, dark wavy Roman short hair, wearing slightly loose-belted Roman tunic and dark travelling cloak in night wind, calm resolute gaze, 3/4 standing pose from thighs up, plain dark neutral charcoal backdrop for clean cutout, cool moonlight and warm torch rim light, 3:4 portrait, no text"),
]

BACKGROUNDS = [
    ("bg_villa_dusk", "Cinematic photorealistic wide shot of an ancient Roman Republican seaside villa colonnade terrace in Campania at dusk, blood-orange sunset sinking into the misty Tyrrhenian Sea, marble table in foreground with ancient wax writing tablets, bronze stylus, overturned silver goblet and a faint dark bloodstain on parchment, dark Mediterranean cypress trees, melancholic historical epic movie cinematography, shallow depth of field, no people, no text, 16:9"),
    ("bg_bocchus_tent", "Cinematic photorealistic wide interior of a grand ancient Mauretanian North African royal pavilion tent in the desert at night, flickering bronze oil braziers and torches, woven Berber carpets, spear shadows cast on tent cloth, sand wind outside the tent flap, tense ancient ambush atmosphere, movie still lighting, no modern items, no text, 16:9"),
    ("bg_march_rome", "Cinematic photorealistic historical epic wide shot of ancient Republican Rome streets burning at twilight in 88 BCE, terracotta tile roofs, classical stone temples on hills in background, thick smoke and glowing embers, rows of Roman legionary spears and eagle standards advancing along stone road through firelight, tragic fall of Republic atmosphere, Ridley Scott film look, no text, 16:9"),
    ("bg_carthage_ruins", "Cinematic painterly photorealistic wide shot of shattered ancient stone columns and sun-bleached ruins of Carthage by the stormy grey Mediterranean Sea, a solitary aged ragged Roman general in a faded torn red cloak sitting hunched on a fallen marble capital in the distance looking out at the waves, profound historical sorrow and desolation, overcast dramatic sky, no text, 16:9"),
    ("bg_colline_gate", "Cinematic photorealistic wide battlefield shot outside the massive ancient tufa-stone Servian Wall and Porta Collina gate of Republican Rome at night, flaming arrows streaking across smoky sky, clash of torches and dust clouds at the city gate, dramatic firelight against dark night clouds, epic historical war movie background, no text, 16:9"),
    ("bg_proscription_forum", "Cinematic photorealistic wide shot of the ancient Roman Forum at cold pale dawn, tall white marble tablets and wooden whitened boards on stone rostra inscribed with columns of Latin names stained with dark crimson streaks, abandoned Roman fasces bundles of birch rods on wet stone steps, eerie silent mist, solemn tragic atmosphere, no modern buildings, no text, 16:9"),
    ("bg_rubicon_epilogue", "Cinematic photorealistic atmospheric wide shot of the shallow misty Rubicon river stream in northern Italy at pale silver-gold dawn, autumn reeds on banks, a lone mounted Roman general silhouette in a red cloak pausing mid-stream looking back into the mist, poetic elegiac historical film ending, anamorphic lens flare, no text, 16:9"),
]

def generate_missing_images(items, size_str):
    base_url = os.environ.get("IMAGE_API_BASE", "").rstrip("/")
    api_key = os.environ.get("IMAGE_API_KEY", "")
    model = os.environ.get("IMAGE_MODEL", "gpt-image-1")
    missing = [it for it in items if not ((IMG / f"{it[0]}.jpg").exists() and (IMG / f"{it[0]}.jpg").stat().st_size > 10000)]
    if not missing:
        return
    if not (base_url and api_key):
        raise RuntimeError(f"Missing image(s) {[x[0] for x in missing]}. Provide IMAGE_API_BASE and IMAGE_API_KEY env vars to generate.")
    ctx = ssl._create_unverified_context()
    for name, prompt in missing:
        req = urllib.request.Request(
            f"{base_url}/images/generations",
            data=json.dumps({"model": model, "prompt": prompt, "size": size_str, "n": 1}).encode("utf-8"),
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
        )
        res = json.loads(urllib.request.urlopen(req, timeout=120, context=ctx).read().decode("utf-8"))
        item = res["data"][0]
        dest = IMG / f"{name}.jpg"
        if item.get("b64_json"):
            dest.write_bytes(base64.b64decode(item["b64_json"]))
        elif item.get("url"):
            u_req = urllib.request.Request(item["url"], headers={"User-Agent": "Mozilla/5.0"})
            dest.write_bytes(urllib.request.urlopen(u_req, timeout=60, context=ctx).read())
        print(f"Generated {dest.name}", flush=True)

def cutout_and_pins(force=False):
    session = None
    for name, _ in PORTRAITS:
        src_path = IMG / f"{name}.jpg"
        cut_path = IMG / f"{name}_cut2.png"
        pin_path = IMG / f"{name}_pin.jpg"
        im = Image.open(src_path).convert("RGB")
        if im.size != (864, 1152):
            im = im.resize((864, 1152), Image.Resampling.LANCZOS)
            im.save(src_path, quality=94)

        if force or not (cut_path.exists() and cut_path.stat().st_size > 20000):
            if session is None:
                from rembg import remove, new_session
                print("Loading rembg isnet-general-use session...", flush=True)
                session = new_session("isnet-general-use")
            from rembg import remove
            out_rgba = remove(im, session=session)
            arr = np.array(out_rgba)
            a = arr[..., 3].astype(np.float32) / 255.0
            a = np.clip((a - 0.12) / 0.82, 0.0, 1.0)
            arr[..., 3] = (a * 255.0).astype(np.uint8)
            Image.fromarray(arr).save(cut_path)
            print(f"  cutout saved: {cut_path.name}", flush=True)

        if force or not (pin_path.exists() and pin_path.stat().st_size > 4000):
            rgba = Image.open(cut_path)
            alpha = np.array(rgba)[..., 3]
            ys, xs = np.nonzero(alpha > 60)
            if len(ys) > 0:
                top_y = int(np.percentile(ys, 2))
                cx = int(np.median(xs))
            else:
                top_y, cx = 80, 432
            box_sz = 460
            x0 = max(0, min(864 - box_sz, cx - box_sz // 2))
            y0 = max(0, min(1152 - box_sz, max(0, top_y - 32)))
            crop = im.crop((x0, y0, x0 + box_sz, y0 + box_sz)).resize((256, 256), Image.Resampling.LANCZOS)
            crop.save(pin_path, quality=93)

    for name, _ in BACKGROUNDS:
        bp = IMG / f"{name}.jpg"
        im = Image.open(bp).convert("RGB")
        if im.size != (1920, 1080):
            im.resize((1920, 1080), Image.Resampling.LANCZOS).save(bp, quality=93)

    manifest = {
        "portraits": {k: v for k, v in PORTRAITS},
        "backgrounds": {k: v for k, v in BACKGROUNDS},
    }
    (IMG / "prompts.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print("ALL ART, CUTOUTS & MAP PINS READY!", flush=True)

if __name__ == "__main__":
    generate_missing_images(PORTRAITS, "864x1152")
    generate_missing_images(BACKGROUNDS, "1536x864")
    cutout_and_pins(force=os.environ.get("FORCE_CUTOUT") == "1")
