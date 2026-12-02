#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Bake high-resolution 3D Mediterranean relief textures (ZOOM=7 Terrarium + 1:10m Natural Earth),
12 soft territory masks (reg0..reg3.png), and a Rome / Porta Collina closeup texture (detail_rome.jpg).
Portable version: uses local ./data/ cache first and falls back to online download only if files are absent.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import json, math, os, subprocess, time
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

BASE = Path(__file__).resolve().parent
ASSETS = BASE / "assets"
DATA = BASE / "data"
ASSETS.mkdir(parents=True, exist_ok=True)
DATA.mkdir(parents=True, exist_ok=True)

LON0, LON1 = -9.0, 37.0
LAT0, LAT1 = 29.0, 50.0
W, H = 4608, 2104
HW, HH = 2304, 1052
RW, RH = 1152, 526

def fetch(url, path: Path):
    if path.exists() and path.stat().st_size > 100:
        return path
    path.parent.mkdir(parents=True, exist_ok=True)
    for i in range(4):
        try:
            data = subprocess.check_output(["curl", "-fLsS", "--max-time", "35", url])
            tmp = path.with_suffix(".tmp")
            tmp.write_bytes(data)
            tmp.replace(path)
            return path
        except Exception as e:
            if i == 3:
                raise RuntimeError(f"Failed fetching {url}: {e}")
            time.sleep(0.6 * (i + 1))

def load_geojson(name):
    url = f"https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/{name}.geojson"
    p = fetch(url, DATA / f"{name}.geojson")
    return json.loads(p.read_text(encoding="utf-8"))["features"]

def mx(lon, z):
    return (lon + 180.0) / 360.0 * 256.0 * (2 ** z)

def my(lat, z):
    latr = np.radians(lat)
    return (1.0 - np.arcsinh(np.tan(latr)) / np.pi) * 128.0 * (2 ** z)

def fetch_terrarium_grid(lon0, lon1, lat0, lat1, gw, gh, zoom):
    xa, xb = int(mx(lon0, zoom) // 256), int(mx(lon1, zoom) // 256)
    ya, yb = int(my(lat1, zoom) // 256), int(my(lat0, zoom) // 256)
    coords = [(x, y) for y in range(ya, yb + 1) for x in range(xa, xb + 1)]
    print(f"[DEM z={zoom}] loading {len(coords)} tiles (x={xa}..{xb}, y={ya}..{yb})...", flush=True)

    def get_tile(pair):
        x, y = pair
        url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{zoom}/{x}/{y}.png"
        p = fetch(url, DATA / "tiles" / f"{zoom}_{x}_{y}.png")
        return pair, np.asarray(Image.open(p).convert("RGB"), dtype=np.float32)

    mos = np.zeros(((yb - ya + 1) * 256, (xb - xa + 1) * 256), dtype=np.float32)
    with ThreadPoolExecutor(max_workers=16) as pool:
        for (x, y), arr in pool.map(get_tile, coords):
            elev_tile = arr[..., 0] * 256.0 + arr[..., 1] + arr[..., 2] / 256.0 - 32768.0
            mos[(y - ya) * 256:(y - ya + 1) * 256, (x - xa) * 256:(x - xa + 1) * 256] = elev_tile

    lon = lon0 + (np.arange(gw) + 0.5) / gw * (lon1 - lon0)
    lat = lat1 - (np.arange(gh) + 0.5) / gh * (lat1 - lat0)
    LON, LAT = np.meshgrid(lon, lat)
    px = mx(LON, zoom) - xa * 256.0 - 0.5
    py = my(LAT, zoom) - ya * 256.0 - 0.5
    elev = ndimage.map_coordinates(mos, [py, px], order=1, mode="nearest").astype(np.float32)
    return elev, LON, LAT

def ramp(h, stops):
    hs_ = [s[0] for s in stops]
    out = np.zeros(h.shape + (3,), np.float32)
    for c in range(3):
        out[..., c] = np.interp(h, hs_, [s[1][c] for s in stops])
    return out

def bake_main_map():
    elev, LON, LAT = fetch_terrarium_grid(LON0, LON1, LAT0, LAT1, W, H, zoom=7)
    print("Loading 1:10m Natural Earth land, lakes, rivers...", flush=True)
    land_feats = load_geojson("ne_10m_land")
    lake_feats = load_geojson("ne_10m_lakes")
    river_feats = load_geojson("ne_10m_rivers_lake_centerlines")

    SS = 2
    img = Image.new("L", (W * SS, H * SS), 0)
    dr = ImageDraw.Draw(img)

    def tp(pts):
        return [((p[0] - LON0) / (LON1 - LON0) * W * SS, (LAT1 - p[1]) / (LAT1 - LAT0) * H * SS) for p in pts]

    def ring_in_box(ring, m=2.5):
        xs = [p[0] for p in ring]
        ys = [p[1] for p in ring]
        return not (max(xs) < LON0 - m or min(xs) > LON1 + m or max(ys) < LAT0 - m or min(ys) > LAT1 + m)

    for feat, val in [(f, 255) for f in land_feats] + [(f, 0) for f in lake_feats]:
        g = feat["geometry"]
        if not g:
            continue
        polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        for poly in polys:
            if not poly or not ring_in_box(poly[0]):
                continue
            dr.polygon(tp(poly[0]), fill=val)
            for hole in poly[1:]:
                dr.polygon(tp(hole), fill=255 - val)

    land = np.asarray(img.resize((W, H), Image.Resampling.BOX), dtype=np.float32) / 255.0
    print(f"Main land fraction: {land.mean():.3f}", flush=True)

    rv = Image.new("L", (W * SS, H * SS), 0)
    rd = ImageDraw.Draw(rv)
    major_rivers = {"Tiber", "Tevere", "Po", "Rhône", "Rhone", "Rhine", "Danube", "Ebro", "Guadalquivir", "Tagus", "Nile", "Arno", "Rubicon"}
    for f in river_feats:
        g = f["geometry"]
        if not g:
            continue
        nm = str(f.get("properties", {}).get("name", "")) + " " + str(f.get("properties", {}).get("name_en", ""))
        is_maj = any(k.lower() in nm.lower() for k in major_rivers)
        lines = [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]
        for ln in lines:
            if len(ln) >= 2 and ring_in_box(ln):
                rd.line(tp(ln), fill=255 if is_maj else 170, width=4 if is_maj else 2)
    river = np.asarray(rv.resize((W, H), Image.Resampling.BOX), dtype=np.float32) / 255.0 * land

    print("Baking relief lighting & cast shadows...", flush=True)
    hl = np.where(land > 0.5, np.maximum(elev, 0.0), 0.0).astype(np.float32)
    hs = ndimage.gaussian_filter(hl, 1.0)
    degpx = (LON1 - LON0) / W
    kmpx = degpx * 111.0
    EX = 8.2
    gy, gx = np.gradient(hs * EX / 1000.0 / kmpx)
    nx, ny, nz = -gx, gy, np.ones_like(gx)
    nn = np.sqrt(nx * nx + ny * ny + nz * nz)
    nx /= nn; ny /= nn; nz /= nn
    az, alt = math.radians(315), math.radians(34)
    L = np.array([math.sin(az) * math.cos(alt), math.cos(az) * math.cos(alt), math.sin(alt)])
    lam = np.clip(nx * L[0] + ny * L[1] + nz * L[2], 0.0, 1.0)

    sh_ = np.ones_like(hs)
    hm = hs * EX / 1000.0 / kmpx
    dxs, dys = L[0], -L[1]
    tanA = math.tan(alt)
    for k in range(1, 140, 2):
        ox, oy = int(round(dxs * k)), int(round(dys * k))
        sh2 = np.roll(np.roll(hm, -oy, 0), -ox, 1)
        sh_ = np.minimum(sh_, np.clip(1.0 - (sh2 - (hm + k * tanA)) * 0.58, 0.0, 1.0))
    sh_ = ndimage.gaussian_filter(sh_, 1.2)
    ao = np.clip(1.0 + (hs - ndimage.gaussian_filter(hs, 12)) / 850.0, 0.58, 1.16)

    col = ramp(hl, [
        (0,    (0.39, 0.42, 0.28)),
        (250,  (0.49, 0.46, 0.33)),
        (800,  (0.51, 0.43, 0.32)),
        (1600, (0.45, 0.38, 0.31)),
        (2500, (0.43, 0.40, 0.38)),
        (3300, (0.72, 0.73, 0.75)),
        (4500, (0.94, 0.95, 0.97)),
    ])
    arid = np.clip((36.2 - LAT) / 5.5, 0.0, 1.0)[..., None] * np.clip((26.0 - np.abs(LON - 12.0)) / 26.0, 0.3, 1.0)[..., None]
    col = col * (1.0 - 0.52 * arid) + np.array([0.67, 0.55, 0.37]) * (0.52 * arid)

    green = np.clip(ndimage.gaussian_filter(river, 5) * 5.5, 0.0, 1.0)[..., None] * np.clip(1.0 - hl / 1400.0, 0.0, 1.0)[..., None]
    col = col * (1.0 - 0.38 * green) + np.array([0.27, 0.36, 0.21]) * (0.38 * green)

    light = (0.23 + 0.94 * lam * sh_) * ao
    landc = col * light[..., None]
    landc = landc * (1.0 - river[..., None] * 0.80) + np.array([0.11, 0.30, 0.44]) * (river[..., None] * 0.80)

    depth = np.clip(-elev, 0.0, 5000.0)
    dist_coast = ndimage.distance_transform_edt(land < 0.5)
    sea = ramp(depth, [
        (0,    (0.055, 0.195, 0.295)),
        (140,  (0.032, 0.115, 0.215)),
        (900,  (0.016, 0.058, 0.138)),
        (3600, (0.007, 0.026, 0.075)),
    ])
    sea *= (1.0 + 0.28 * np.exp(-dist_coast / 7.5))[..., None]

    out = landc * land[..., None] + sea * (1.0 - land[..., None])
    out = np.clip(out, 0.0, 1.0) ** (1.0 / 2.2)
    Image.fromarray((out * 255.0).astype(np.uint8)).save(ASSETS / "color.jpg", quality=94, subsampling=0)

    h2 = np.asarray(Image.fromarray(hl).resize((HW, HH), Image.Resampling.BILINEAR))
    land2 = np.asarray(Image.fromarray(land).resize((HW, HH), Image.Resampling.BILINEAR))
    q = (np.clip(h2, 0.0, 5500.0) / 5500.0 * 65535.0).astype(np.uint16)
    hp = np.stack([(q >> 8).astype(np.uint8), (q & 255).astype(np.uint8), (land2 * 255.0).astype(np.uint8)], -1)
    Image.fromarray(hp).save(ASSETS / "height.png")
    Image.fromarray((land2 * 255.0).astype(np.uint8)).save(ASSETS / "land.png")
    print("Saved color.jpg, height.png, land.png.", flush=True)

    def poly_mask(polys, blur=4.0):
        im = Image.new("L", (RW, RH), 0)
        d = ImageDraw.Draw(im)
        for pts in polys:
            d.polygon([((p[0] - LON0) / (LON1 - LON0) * RW, (LAT1 - p[1]) / (LAT1 - LAT0) * RH) for p in pts], fill=255)
        return np.asarray(im.filter(ImageFilter.GaussianBlur(blur)), dtype=np.float32) / 255.0

    ITALY_ALL = [(6.8,45.8),(10.5,46.2),(13.8,45.8),(14.2,43.8),(16.5,41.8),(18.6,40.2),(16.2,37.8),(15.5,36.6),(12.2,37.6),(12.5,38.5),(15.2,39.8),(13.5,41.1),(11.0,42.5),(9.8,44.1),(7.5,44.0)]
    ISLANDS_WEST = [[(8.0,41.2),(9.9,41.2),(9.9,38.8),(8.1,38.8)], [(8.4,43.1),(9.7,43.1),(9.6,41.3),(8.5,41.3)]]
    HISPANIA_PROV = [(-7.5,36.0),(-5.2,36.0),(-1.5,36.8),(0.8,38.8),(3.4,42.5),(1.2,43.0),(-2.5,41.5),(-5.5,38.8),(-7.2,37.2)]
    NARBO_CORR = [(2.5,42.4),(7.4,43.7),(6.8,45.2),(4.2,44.8),(1.8,43.4)]
    AFRICA_PROV = [(8.8,37.4),(11.4,37.2),(11.3,33.5),(9.0,33.8),(8.7,35.8)]

    NUMIDIA = [(2.2,37.1),(8.9,37.2),(9.1,33.6),(6.0,31.8),(1.8,32.5),(1.5,35.5)]
    MAURETANIA = [(-6.8,36.0),(2.3,36.8),(2.0,32.5),(-2.5,31.2),(-7.2,32.5)]
    CIMBRI_NORTH = [(1.5,49.8),(14.8,49.8),(14.2,46.2),(10.5,45.8),(6.8,45.5),(5.8,43.2),(3.5,43.4),(1.8,46.0)]
    CISALPINE = [(6.6,45.9),(13.8,46.2),(13.5,44.0),(9.8,44.1),(7.0,44.2)]

    ITALIA_REBELS = [(13.1,43.1),(14.4,42.9),(16.3,41.7),(16.9,40.4),(16.4,39.3),(15.1,39.8),(14.1,40.7),(13.3,41.5),(13.0,42.2)]
    SULLA_SOUTH_IT = [(13.5,41.6),(16.6,41.9),(18.6,40.3),(16.5,37.9),(15.2,39.5),(13.8,40.6)]

    MITHRIDATES = [(20.2,39.8),(23.5,41.6),(28.5,42.2),(36.8,42.2),(36.8,36.0),(27.5,35.8),(22.0,36.2),(20.5,38.0)]
    GREECE_WEST_ASIA = [(19.4,41.8),(26.8,41.6),(30.8,40.5),(30.5,36.2),(22.0,36.0),(19.5,38.5)]

    REG_POLYS = [
        [ITALY_ALL, HISPANIA_PROV, NARBO_CORR, AFRICA_PROV] + ISLANDS_WEST,
        [NUMIDIA],
        [MAURETANIA],
        [CIMBRI_NORTH],
        [CISALPINE],
        [ITALIA_REBELS],
        [SULLA_SOUTH_IT],
        [MITHRIDATES],
        [ITALY_ALL, HISPANIA_PROV, NARBO_CORR, AFRICA_PROV, NUMIDIA] + ISLANDS_WEST,
        [GREECE_WEST_ASIA],
        [ITALY_ALL] + ISLANDS_WEST,
        [ITALY_ALL, HISPANIA_PROV, NARBO_CORR, AFRICA_PROV, NUMIDIA, GREECE_WEST_ASIA] + ISLANDS_WEST,
    ]

    ms = []
    flat_polys = []
    for k, plist in enumerate(REG_POLYS):
        blur = 2.6 if k in (5, 6) else 4.0
        ms.append(poly_mask(plist, blur=blur))
        pts_union = []
        for sub in plist:
            pts_union.extend(sub)
        flat_polys.append(pts_union)

    for j in range(4):
        im = np.stack(ms[j * 3:j * 3 + 3], -1)
        Image.fromarray((np.clip(im, 0.0, 1.0) * 255.0).astype(np.uint8)).save(ASSETS / f"reg{j}.png")
    (ASSETS / "regions.json").write_text(json.dumps(flat_polys), encoding="utf-8")
    print("Saved reg0..reg3.png and regions.json.", flush=True)

def bake_rome_detail():
    L0, L1, B0, B1 = 11.80, 13.50, 41.35, 42.40
    DW, DH = 2304, 1664
    elev, LON, LAT = fetch_terrarium_grid(L0, L1, B0, B1, DW, DH, zoom=9)
    hs = ndimage.gaussian_filter(np.maximum(elev, 0.0), 1.2)

    degpx = (L1 - L0) / DW
    kmpx = degpx * 111.0
    EX = 5.5
    gy, gx = np.gradient(hs * EX / 1000.0 / kmpx)
    nx, ny, nz = -gx, gy, np.ones_like(gx)
    nn = np.sqrt(nx * nx + ny * ny + nz * nz)
    nx /= nn; ny /= nn; nz /= nn
    az, alt = math.radians(310), math.radians(32)
    L = np.array([math.sin(az) * math.cos(alt), math.cos(az) * math.cos(alt), math.sin(alt)])
    lam = np.clip(nx * L[0] + ny * L[1] + nz * L[2], 0.0, 1.0)
    ao = np.clip(1.0 + (hs - ndimage.gaussian_filter(hs, 16)) / 320.0, 0.65, 1.15)

    land = (elev > 0.5).astype(np.float32)
    land = ndimage.gaussian_filter(land, 1.5)
    col = ramp(hs, [
        (0,   (0.32, 0.36, 0.22)),
        (120, (0.42, 0.40, 0.27)),
        (450, (0.46, 0.39, 0.29)),
        (1100,(0.43, 0.38, 0.34)),
    ])
    lin = col * ((0.24 + 0.88 * lam) * ao)[..., None]

    yy, xx = np.mgrid[0:DH, 0:DW].astype(np.float32)
    ang = 0.38
    u = (xx * math.cos(ang) + yy * math.sin(ang)) / 24.0
    v = (-xx * math.sin(ang) + yy * math.cos(ang)) / 16.0
    cell = (np.floor(u) * 73.1 + np.floor(v) * 19.7)
    tone = (np.sin(cell) * 43758.5453) % 1.0
    edges = np.minimum(np.abs(u - np.round(u)), np.abs(v - np.round(v))) < 0.06
    fieldc = np.stack([0.24 + 0.09 * tone, 0.28 + 0.10 * tone, 0.15 + 0.05 * tone], -1)
    fieldc[edges] *= 0.65
    flat_plain = np.clip(1.0 - hs / 220.0, 0.0, 1.0) * (land > 0.7)
    lin = lin * (1.0 - 0.55 * flat_plain[..., None]) + fieldc * (0.55 * flat_plain[..., None])

    def px(lon, lat):
        return ((lon - L0) / (L1 - L0) * DW, (B1 - lat) / (B1 - B0) * DH)

    riv = Image.new("L", (DW, DH), 0)
    rd = ImageDraw.Draw(riv)
    tiber_pts = [
        (12.46, 42.38), (12.55, 42.22), (12.52, 42.06), (12.495, 41.95),
        (12.470, 41.910), (12.478, 41.890), (12.462, 41.855), (12.38, 41.80), (12.23, 41.74)
    ]
    aniene_pts = [(13.10, 41.98), (12.82, 41.96), (12.64, 41.93), (12.502, 41.938)]
    rd.line([px(*p) for p in tiber_pts], fill=255, width=13, joint="curve")
    rd.line([px(*p) for p in aniene_pts], fill=220, width=7, joint="curve")
    rv = np.asarray(riv, dtype=np.float32) / 255.0
    water = np.array([0.04, 0.13, 0.20])
    lin = lin * (1.0 - rv[..., None] * 0.9) + water * (rv[..., None] * 0.9)

    roads = Image.new("L", (DW, DH), 0)
    rdd = ImageDraw.Draw(roads)
    for rpts in [
        [(12.502, 41.908), (12.56, 42.02), (12.75, 42.18), (13.05, 42.35)],
        [(12.505, 41.892), (12.70, 41.86), (12.89, 41.84)],
        [(12.495, 41.875), (12.65, 41.74), (12.95, 41.52)],
    ]:
        rdd.line([px(*p) for p in rpts], fill=200, width=4)
    rm = np.asarray(roads, dtype=np.float32) / 255.0
    lin = lin * (1.0 - rm[..., None] * 0.55) + np.array([0.62, 0.54, 0.40]) * (rm[..., None] * 0.55)

    rome_ring = [
        (12.474, 41.902), (12.486, 41.911), (12.502, 41.909),
        (12.508, 41.896), (12.500, 41.881), (12.482, 41.878), (12.472, 41.888)
    ]
    city = Image.new("L", (DW, DH), 0)
    ImageDraw.Draw(city).polygon([px(*p) for p in rome_ring], fill=255)
    cm = np.asarray(city, dtype=np.float32) / 255.0
    blk = ((np.sin(np.floor(xx / 6.0) * 12.9 + np.floor(yy / 6.0) * 78.2) * 43758.5) % 1.0)
    cityc = np.array([0.55, 0.36, 0.24]) * (0.75 + 0.45 * blk[..., None])
    lin = lin * (1.0 - cm[..., None] * 0.88) + cityc * (cm[..., None] * 0.88)

    wall = Image.new("L", (DW, DH), 0)
    ImageDraw.Draw(wall).line([px(*p) for p in rome_ring + [rome_ring[0]]], fill=255, width=8)
    wm = np.asarray(wall, dtype=np.float32) / 255.0
    lin = lin * (1.0 - wm[..., None]) + np.array([0.82, 0.72, 0.54]) * wm[..., None]

    px_pr, py_pr = px(12.892, 41.840)
    pr_im = Image.new("L", (DW, DH), 0)
    ImageDraw.Draw(pr_im).polygon([(px_pr-18, py_pr-14), (px_pr+18, py_pr-14), (px_pr+15, py_pr+15), (px_pr-15, py_pr+15)], fill=255)
    prm = np.asarray(pr_im, dtype=np.float32) / 255.0
    lin = lin * (1.0 - prm[..., None] * 0.85) + np.array([0.68, 0.55, 0.38]) * (prm[..., None] * 0.85)

    sea = np.array([0.025, 0.095, 0.175])
    out = lin * land[..., None] + sea * (1.0 - land[..., None])
    out = np.clip(out, 0.0, 1.0) ** (1.0 / 2.2)
    Image.fromarray((out * 255.0).astype(np.uint8)).save(ASSETS / "detail_rome.jpg", quality=93, subsampling=0)

    CW, CH = 1536, 1108
    hc = np.asarray(Image.fromarray(np.maximum(elev, 0.0)).resize((CW, CH), Image.Resampling.BILINEAR))
    lc = np.asarray(Image.fromarray(land).resize((CW, CH), Image.Resampling.BILINEAR))
    qc = (np.clip(hc, 0.0, 2500.0) / 2500.0 * 65535.0).astype(np.uint16)
    hpc = np.stack([(qc >> 8).astype(np.uint8), (qc & 255).astype(np.uint8), (lc * 255.0).astype(np.uint8)], -1)
    Image.fromarray(hpc).save(ASSETS / "height_rome.png")
    print("Saved detail_rome.jpg and height_rome.png.", flush=True)

if __name__ == "__main__":
    bake_main_map()
    bake_rome_detail()
    print("ALL MAP BAKING COMPLETE!", flush=True)
