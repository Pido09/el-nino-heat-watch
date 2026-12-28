#!/usr/bin/env python3
"""
Builds pixel-accurate hazard map overlays (site/data/hazard-*.png) and
municipality/barangay disaster-exposure statistics (site/data/hazards.json)
from the 11 Camarines Norte PDRRMO / NAMRIA PDFs in "Hazard Exposure Map/".

All output PNGs share the exact SAT_BOX lon/lat projection (2048 x 1556)
used by site/js/map.js (2D SVG) and site/js/terrain3d.js (3D WebGL),
so they align 1:1 with town and barangay boundaries in both 2D and 3D views.
"""
import json, math, os
import numpy as np
import pymupdf
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt, label

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PDF_DIR = os.path.join(ROOT, 'Hazard Exposure Map')
DATA_DIR = os.path.join(ROOT, 'site', 'data')

TEX_W = 2048
BOX = {'x': -300.0, 'y': -228.0, 'w': 1600.0, 'h': 1216.0}
TEX_H = round(TEX_W * BOX['h'] / BOX['w'])  # 1556

TOWNS = [
    {'id': 'basud', 'name': 'Basud', 'psgc': 501601000},
    {'id': 'capalonga', 'name': 'Capalonga', 'psgc': 501602000},
    {'id': 'daet', 'name': 'Daet', 'psgc': 501603000},
    {'id': 'jose-panganiban', 'name': 'Jose Panganiban', 'psgc': 501605000},
    {'id': 'labo', 'name': 'Labo', 'psgc': 501606000},
    {'id': 'mercedes', 'name': 'Mercedes', 'psgc': 501607000},
    {'id': 'paracale', 'name': 'Paracale', 'psgc': 501608000},
    {'id': 'san-lorenzo-ruiz', 'name': 'San Lorenzo Ruiz', 'psgc': 501604000},
    {'id': 'san-vicente', 'name': 'San Vicente', 'psgc': 501609000},
    {'id': 'santa-elena', 'name': 'Santa Elena', 'psgc': 501610000},
    {'id': 'talisay', 'name': 'Talisay', 'psgc': 501611000},
    {'id': 'vinzons', 'name': 'Vinzons', 'psgc': 501612000},
]
PSGC_TO_TOWN = {t['psgc']: t['id'] for t in TOWNS}

# Exact legend classes sampled from each PDF
HAZARDS = [
    {
        'id': 'flood',
        'name': 'Flood',
        'category': 'Hydrometeorologic',
        'pdf': 'Flood Hazard Map.pdf',
        'source': 'CN-PPDO / PDRRMO (2025, 1:50,000) · NAMRIA · GeoRiskPH',
        'classes': [
            {'key': 'veryHigh', 'label': 'Very High', 'rgb': (0, 54, 145), 'high': True, 'weight': 4},
            {'key': 'high',     'label': 'High',      'rgb': (54, 131, 204), 'high': True, 'weight': 3},
            {'key': 'moderate', 'label': 'Moderate',  'rgb': (120, 54, 184), 'high': False, 'weight': 2},
            {'key': 'low',      'label': 'Low',       'rgb': (131, 127, 134), 'high': False, 'weight': 1},
        ],
    },
    {
        'id': 'landslide',
        'name': 'Rain-Induced Landslide',
        'category': 'Hydrometeorologic',
        'pdf': 'Rain-Induced Landslide Map.pdf',
        'source': 'CN-PPDO / PDRRMO (2025, 1:50,000) · NAMRIA · GeoRiskPH',
        'classes': [
            {'key': 'veryHigh',   'label': 'Very High Susceptibility', 'rgb': (142, 40, 42),  'high': True,  'weight': 4},
            {'key': 'high',       'label': 'High Susceptibility',      'rgb': (168, 16, 26),  'high': True,  'weight': 3},
            {'key': 'moderate',   'label': 'Moderate Susceptibility',  'rgb': (14, 89, 16),   'high': False, 'weight': 2},
            {'key': 'low',        'label': 'Low Susceptibility',       'rgb': (236, 222, 87), 'high': False, 'weight': 1},
            {'key': 'debrisFlow', 'label': 'Debris Flow / Accumulation', 'rgb': (226, 226, 226), 'high': True, 'weight': 3},
        ],
    },
    {
        'id': 'liquefaction',
        'name': 'Liquefaction',
        'category': 'Seismic',
        'pdf': 'Liquefaction Map.pdf',
        'source': 'CN-PPDO / PDRRMO (2025, 1:50,000) · NAMRIA · GeoRiskPH',
        'classes': [
            {'key': 'susceptible', 'label': 'Generally Susceptible', 'rgb': (254, 176, 36), 'high': True, 'weight': 3},
        ],
    },
    {
        'id': 'tsunami',
        'name': 'Tsunami',
        'category': 'Seismic',
        'pdf': 'Tsunami Hazard Map.pdf',
        'source': 'CN-PPDO / PDRRMO (2025, 1:50,000) · NAMRIA · GeoRiskPH',
        'classes': [
            {'key': 'gt6m',  'label': '> 6 meters',      'rgb': (168, 0, 0),     'high': True,  'weight': 5},
            {'key': '5to6m', 'label': '5 to 6 meters',   'rgb': (255, 0, 0),     'high': True,  'weight': 4},
            {'key': '4to5m', 'label': '4 to 4.99 meters','rgb': (169, 0, 230),   'high': True,  'weight': 3.5},
            {'key': '3to4m', 'label': '3 to 3.99 meters','rgb': (255, 115, 223), 'high': False, 'weight': 3},
            {'key': '2to3m', 'label': '2 to 2.99 meters','rgb': (255, 170, 0),   'high': False, 'weight': 2},
            {'key': '1to2m', 'label': '1 to 1.99 meters','rgb': (255, 255, 0),   'high': False, 'weight': 1.5},
            {'key': 'lt1m',  'label': '< 1 meter',       'rgb': (255, 234, 190), 'high': False, 'weight': 1},
        ],
    },
]


def load_projector():
    towns = json.load(open(os.path.join(DATA_DIR, 'towns.geojson'), 'r', encoding='utf-8'))
    MAP_W, MAP_H, MAP_PAD = 1000.0, 760.0, 30.0
    MAP_K = math.cos(14.1 * math.pi / 180.0)
    minX, maxX, minY, maxY = 1e9, -1e9, 1e9, -1e9
    for f in towns['features']:
        polys = [f['geometry']['coordinates']] if f['geometry']['type'] == 'Polygon' else f['geometry']['coordinates']
        for p in polys:
            for c in p[0]:
                x = c[0] * MAP_K
                minX = min(minX, x); maxX = max(maxX, x)
                minY = min(minY, c[1]); maxY = max(maxY, c[1])
    s = min((MAP_W - 2 * MAP_PAD) / (maxX - minX), (MAP_H - 2 * MAP_PAD) / (maxY - minY))
    ox = (MAP_W - (maxX - minX) * s) / 2.0
    oy = (MAP_H - (maxY - minY) * s) / 2.0

    def lonlat_to_tex(lon, lat):
        mx = ox + (lon * MAP_K - minX) * s
        my = oy + (maxY - lat) * s
        tx = (mx - BOX['x']) * TEX_W / BOX['w']
        ty = (my - BOX['y']) * TEX_H / BOX['h']
        return tx, ty

    def tex_to_lonlat(tx, ty):
        mx = BOX['x'] + (tx + 0.5) * BOX['w'] / TEX_W
        my = BOX['y'] + (ty + 0.5) * BOX['h'] / TEX_H
        lon = ((mx - ox) / s + minX) / MAP_K
        lat = maxY - (my - oy) / s
        return lon, lat

    return towns, lonlat_to_tex, tex_to_lonlat


def detect_grid_transform(arr, is_cpf=False):
    """
    Finds the exact linear mapping from (lon, lat) -> (px, py) in the rendered PDF image
    using the drawn graticule grid lines in the ocean area.
    """
    H, W, _ = arr.shape
    # Vertical grid lines in the upper Pacific Ocean band
    y0, y1 = int(H * 0.10), int(H * 0.22)
    x0, x1 = int(W * 0.06), int(W * 0.76)
    vb = arr[y0:y1, x0:x1].astype(float).mean(axis=(0, 2))
    vbg = np.median(vb)
    vcands = np.where(vb < vbg - 12)[0] + x0
    # Pick equally spaced grid lines (~793 px at 0.75x for 0.2 deg, or ~1167 px for 0.3 deg CPF)
    vcenters = []
    for x in vcands:
        if not vcenters or x - vcenters[-1][-1] > 5:
            vcenters.append([x])
        else:
            vcenters[-1].append(x)
    vcenters = [float(np.mean(g)) for g in vcenters if len(g) <= 6]
    # Find the arithmetic progression of length N (4 for 0.2 deg, 3 for 0.3 deg)
    n_want = 3 if is_cpf else 4
    expected_step = W * (0.22 if is_cpf else 0.149)
    best_seq = None
    best_err = 1e9
    for start in vcenters:
        seq = [start]
        for k in range(1, n_want):
            target = start + k * expected_step
            nearest = min(vcenters, key=lambda v: abs(v - target))
            if abs(nearest - target) < W * 0.015:
                seq.append(nearest)
        if len(seq) == n_want:
            diffs = np.diff(seq)
            err = float(np.std(diffs))
            if err < best_err:
                best_err = err
                best_seq = seq
    lons = [122.4, 122.7, 123.0] if is_cpf else [122.4, 122.6, 122.8, 123.0]
    best = best_seq if best_seq else vcenters[:n_want]

    # Horizontal grid lines in the left Pacific Ocean band
    hx0, hx1 = int(W * 0.08), int(W * 0.18)
    hy0, hy1 = int(H * 0.08), int(H * 0.40)
    hb = arr[hy0:hy1, hx0:hx1].astype(float).mean(axis=(1, 2))
    hbg = np.median(hb)
    hcands = np.where(hb < hbg - 12)[0] + hy0
    hcenters = []
    for y in hcands:
        if not hcenters or y - hcenters[-1][-1] > 5:
            hcenters.append([y])
        else:
            hcenters[-1].append(y)
    hcenters = [float(np.mean(g)) for g in hcenters if len(g) <= 6]

    # Fit linear ax * lon + bx = px, ay * lat + by = py
    ax, bx = np.polyfit(lons, best, 1)
    if is_cpf:
        # Topmost two in hy0..hy1 are 14.700 and 14.400
        lats = [14.7, 14.4][:len(hcenters)]
    else:
        lats = [14.6, 14.4][:len(hcenters)]
    if len(lats) >= 2:
        ay, by = np.polyfit(lats, hcenters[:len(lats)], 1)
    else:
        # Plate Carree: |ay| == ax
        ay = -ax
        by = hcenters[0] - ay * (14.7 if is_cpf else 14.6)

    return ax, bx, ay, by


def build_town_masks(towns, lonlat_to_tex):
    """Rasterizes each municipality polygon onto TEX_W x TEX_H."""
    masks = {}
    prov = np.zeros((TEX_H, TEX_W), dtype=bool)
    for f in towns['features']:
        tid = PSGC_TO_TOWN.get(f['properties']['adm3_psgc'])
        if not tid:
            continue
        img = Image.new('L', (TEX_W, TEX_H), 0)
        draw = ImageDraw.Draw(img)
        polys = [f['geometry']['coordinates']] if f['geometry']['type'] == 'Polygon' else f['geometry']['coordinates']
        for p in polys:
            for ring in p:
                pts = [lonlat_to_tex(c[0], c[1]) for c in ring]
                draw.polygon(pts, fill=255)
        m = np.array(img) > 127
        masks[tid] = m
        prov |= m
    return masks, prov


def build_barangay_masks(places, lonlat_to_tex):
    """Rasterizes each barangay polygon from places.json onto TEX_W x TEX_H."""
    q = places['q']
    bgy_list = []
    for idx, b in enumerate(places['bgy']):
        tid = PSGC_TO_TOWN.get(b['m'])
        if not tid:
            continue
        img = Image.new('L', (TEX_W, TEX_H), 0)
        draw = ImageDraw.Draw(img)
        for ring in b['p']:
            pts = []
            x, y = 0, 0
            for i in range(0, len(ring), 2):
                x += ring[i]
                y += ring[i + 1]
                pts.append(lonlat_to_tex(x / q, y / q))
            if len(pts) >= 3:
                draw.polygon(pts, fill=255)
        m = np.array(img) > 127
        bgy_list.append({'town': tid, 'name': b['n'], 'mask': m, 'area_px': int(m.sum())})
    return bgy_list


def process_hazard(hz, prov_mask, lon_grid, lat_grid):
    pdf_path = os.path.join(PDF_DIR, hz['pdf'])
    doc = pymupdf.open(pdf_path)
    page = doc[0]
    scale = 0.75  # ~5315 x 4252
    pix = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False)
    arr = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, 3)

    ax, bx, ay, by = detect_grid_transform(arr, is_cpf=False)
    print(f"[{hz['id']}] grid transform: ax={ax:.2f}, ay={ay:.2f} (ratio={abs(ay)/ax:.4f})")

    # Map every (TEX_H, TEX_W) pixel to (py, px) in the rendered PDF
    px = np.clip(np.round(ax * lon_grid + bx).astype(int), 0, arr.shape[1] - 1)
    py = np.clip(np.round(ay * lat_grid + by).astype(int), 0, arr.shape[0] - 1)
    warped = arr[py, px]  # (TEX_H, TEX_W, 3)

    # Classify pixels inside province
    cls_map = np.full((TEX_H, TEX_W), -1, dtype=np.int16)  # -1 = none/transparent
    palette = np.array([c['rgb'] for c in hz['classes']], dtype=np.float32)

    # Compute distance to each class color for pixels inside prov_mask
    wp = warped[prov_mask].astype(np.float32)  # (N, 3)
    dists = np.linalg.norm(wp[:, None, :] - palette[None, :, :], axis=2)  # (N, C)
    best_c = np.argmin(dists, axis=1)
    best_d = dists[np.arange(len(wp)), best_c]

    # Threshold: 36 RGB units (handles slight anti-aliasing/grid tint while rejecting white/black)
    valid = best_d < 36.0
    # Special check for white land (255,255,255) vs debrisFlow (226,226,226):
    # Ensure white (all channels > 242) is never classified as debrisFlow
    is_white = (wp[:, 0] > 242) & (wp[:, 1] > 242) & (wp[:, 2] > 242)
    valid &= ~is_white

    tmp = np.full(len(wp), -1, dtype=np.int16)
    tmp[valid] = best_c[valid]
    cls_map[prov_mask] = tmp

    # Clean thin black borders / text / gridlines inside hazard zones:
    # Fill pixels inside prov_mask that are currently -1 AND dark/gray (not pure white land)
    # from nearest classified hazard pixel within 3 px.
    is_dark_artifact = (
        prov_mask
        & (cls_map == -1)
        & ~((warped[:, :, 0] > 242) & (warped[:, :, 1] > 242) & (warped[:, :, 2] > 242))
    )
    if np.any(cls_map >= 0):
        dist_px, indices = distance_transform_edt(cls_map == -1, return_indices=True)
        fill_mask = is_dark_artifact & (dist_px <= 3.5)
        cls_map[fill_mask] = cls_map[indices[0][fill_mask], indices[1][fill_mask]]

    # Build crisp RGBA PNG
    rgba = np.zeros((TEX_H, TEX_W, 4), dtype=np.uint8)
    for idx, c in enumerate(hz['classes']):
        m = cls_map == idx
        rgba[m, 0] = c['rgb'][0]
        rgba[m, 1] = c['rgb'][1]
        rgba[m, 2] = c['rgb'][2]
        rgba[m, 3] = 220

    out_png = os.path.join(DATA_DIR, f"hazard-{hz['id']}.png")
    Image.fromarray(rgba, 'RGBA').save(out_png, optimize=True)
    print(f"  -> saved {out_png} ({os.path.getsize(out_png)//1024} KB)")
    return cls_map


def extract_lifelines(prov_mask, lon_grid, lat_grid):
    """Extracts the lifeline road network (National, Provincial, Barangay) from Lifeline Exposed to Liquefaction.pdf."""
    pdf_path = os.path.join(PDF_DIR, 'Lifeline Exposed to Liquefaction.pdf')
    doc = pymupdf.open(pdf_path)
    page = doc[0]
    pix = page.get_pixmap(matrix=pymupdf.Matrix(0.75, 0.75), alpha=False)
    arr = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, 3)
    ax, bx, ay, by = detect_grid_transform(arr, is_cpf=False)
    px = np.clip(np.round(ax * lon_grid + bx).astype(int), 0, arr.shape[1] - 1)
    py = np.clip(np.round(ay * lat_grid + by).astype(int), 0, arr.shape[0] - 1)
    warped = arr[py, px]

    # National roads are dark red (~168, 0, 0), Provincial are orange-gold, Barangay are dark gray
    rgba = np.zeros((TEX_H, TEX_W, 4), dtype=np.uint8)
    r, g, b = warped[:, :, 0].astype(int), warped[:, :, 1].astype(int), warped[:, :, 2].astype(int)
    # Red national roads (distinct from orange liquefaction #FFAA00)
    nat = prov_mask & (r > 120) & (g < 50) & (b < 50)
    rgba[nat] = [239, 68, 68, 245]
    out_png = os.path.join(DATA_DIR, 'hazard-lifelines.png')
    Image.fromarray(rgba, 'RGBA').save(out_png, optimize=True)
    print(f"  -> saved {out_png} ({os.path.getsize(out_png)//1024} KB)")


def extract_cpf(prov_mask, lon_grid, lat_grid, towns, lonlat_to_tex):
    """Extracts Critical Point Facilities (CPF) from CPF exposed to Liquefaction.pdf."""
    pdf_path = os.path.join(PDF_DIR, 'CPF exposed to Liquefaction.pdf')
    doc = pymupdf.open(pdf_path)
    page = doc[0]
    pix = page.get_pixmap(matrix=pymupdf.Matrix(0.75, 0.75), alpha=False)
    arr = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, 3)
    ax, bx, ay, by = detect_grid_transform(arr, is_cpf=True)
    print(f"[cpf] grid transform: ax={ax:.2f}, ay={ay:.2f} (ratio={abs(ay)/ax:.4f})")
    px = np.clip(np.round(ax * lon_grid + bx).astype(int), 0, arr.shape[1] - 1)
    py = np.clip(np.round(ay * lat_grid + by).astype(int), 0, arr.shape[0] - 1)
    warped = arr[py, px]

    # Build a mask of municipal border lines (so we don't mistake borders for facilities)
    bimg = Image.new('L', (TEX_W, TEX_H), 0)
    bdraw = ImageDraw.Draw(bimg)
    for f in towns['features']:
        polys = [f['geometry']['coordinates']] if f['geometry']['type'] == 'Polygon' else f['geometry']['coordinates']
        for p in polys:
            for ring in p:
                pts = [lonlat_to_tex(c[0], c[1]) for c in ring]
                bdraw.line(pts + [pts[0]], fill=255, width=7)
    border_mask = np.array(bimg) > 127

    # Also mask out the 122.4/122.7/123.0 and 13.8/14.1/14.4/14.7 graticule gridlines
    grid_mask = np.zeros((TEX_H, TEX_W), dtype=bool)
    for glon in [122.4, 122.7, 123.0]:
        grid_mask |= np.abs(lon_grid - glon) < 0.0015
    for glat in [13.8, 14.1, 14.4, 14.7]:
        grid_mask |= np.abs(lat_grid - glat) < 0.0015

    wf = warped.astype(np.float32)
    is_white = (wf[:, :, 0] > 238) & (wf[:, :, 1] > 238) & (wf[:, :, 2] > 238)
    is_liq = np.linalg.norm(wf - np.array([254.0, 176.0, 36.0]), axis=2) < 44.0
    cand = prov_mask & ~border_mask & ~grid_mask & ~is_white & ~is_liq

    # Connected components: keep icon-sized clusters and record their centroids
    labeled, ncomp = label(cand)
    rgba = np.zeros((TEX_H, TEX_W, 4), dtype=np.uint8)
    pts = []
    from scipy.ndimage import find_objects
    slices = find_objects(labeled)
    for idx, sl in enumerate(slices, start=1):
        if sl is None:
            continue
        h = sl[0].stop - sl[0].start
        w = sl[1].stop - sl[1].start
        sub = labeled[sl] == idx
        area = int(sub.sum())
        if area < 6 or h > 36 or w > 36:
            continue
        cy = int(round((sl[0].start + sl[0].stop - 1) / 2.0))
        cx = int(round((sl[1].start + sl[1].stop - 1) / 2.0))
        pts.append((cy, cx))
        # Draw crisp bright cyan-white pin dot (radius 3px with 1px dark halo) for high legibility on 2D & 3D
        y0, y1 = max(0, cy - 4), min(TEX_H, cy + 5)
        x0, x1 = max(0, cx - 4), min(TEX_W, cx + 5)
        yy, xx = np.ogrid[y0:y1, x0:x1]
        d2 = (yy - cy) ** 2 + (xx - cx) ** 2
        halo = d2 <= 12
        core = d2 <= 5
        rgba[y0:y1, x0:x1][halo] = [6, 18, 12, 230]
        rgba[y0:y1, x0:x1][core] = [56, 224, 255, 255]

    out_png = os.path.join(DATA_DIR, 'hazard-cpf.png')
    Image.fromarray(rgba, 'RGBA').save(out_png, optimize=True)
    print(f"  -> extracted {len(pts)} CPF markers, saved {out_png} ({os.path.getsize(out_png)//1024} KB)")
    cpf_map = np.zeros((TEX_H, TEX_W), dtype=bool)
    for cy, cx in pts:
        cpf_map[cy, cx] = True
    return cpf_map


def main():
    towns, lonlat_to_tex, tex_to_lonlat = load_projector()
    places = json.load(open(os.path.join(DATA_DIR, 'places.json'), 'r', encoding='utf-8'))

    xs = np.arange(TEX_W, dtype=np.float64)
    ys = np.arange(TEX_H, dtype=np.float64)
    gx, gy = np.meshgrid(xs, ys)
    lon_grid, lat_grid = tex_to_lonlat(gx, gy)

    town_masks, prov_mask = build_town_masks(towns, lonlat_to_tex)
    bgy_list = build_barangay_masks(places, lonlat_to_tex)
    print(f"Rasterized {len(town_masks)} towns, {len(bgy_list)} barangays onto {TEX_W}x{TEX_H}")

    cls_maps = {}
    for hz in HAZARDS:
        cls_maps[hz['id']] = process_hazard(hz, prov_mask, lon_grid, lat_grid)

    extract_lifelines(prov_mask, lon_grid, lat_grid)
    cpf_map = extract_cpf(prov_mask, lon_grid, lat_grid, towns, lonlat_to_tex)

    # Compute exact area exposure percentages and CPF counts per town and per barangay
    def summarize_mask(area_mask, area_px):
        if area_px == 0:
            return {}
        out = {}
        cpf_in_area = cpf_map & area_mask
        cpf_total = int(cpf_in_area.sum())
        for hz in HAZARDS:
            cm = cls_maps[hz['id']][area_mask]
            counts = {}
            exposed = 0
            high = 0
            score_sum = 0.0
            for idx, c in enumerate(hz['classes']):
                cnt = int(np.sum(cm == idx))
                pct = round(cnt * 100.0 / area_px, 1)
                if pct > 0:
                    counts[c['key']] = pct
                exposed += cnt
                if c['high']:
                    high += cnt
                score_sum += cnt * c['weight']
            cpf_exp = int(np.sum(cls_maps[hz['id']][cpf_in_area] >= 0)) if cpf_total else 0
            out[hz['id']] = {
                'exposed': round(exposed * 100.0 / area_px, 1),
                'high': round(high * 100.0 / area_px, 1),
                'score': round(score_sum * 100.0 / area_px, 1),
                'cpf': cpf_exp,
                'classes': counts,
            }
        out['_cpf'] = cpf_total
        return out

    town_stats = {}
    for t in TOWNS:
        m = town_masks[t['id']]
        st = summarize_mask(m, int(m.sum()))
        cpf_tot = st.pop('_cpf', 0)
        st['cpf'] = cpf_tot
        town_stats[t['id']] = st

    bgy_stats = []
    for b in bgy_list:
        hz_data = summarize_mask(b['mask'], b['area_px'])
        cpf_tot = hz_data.pop('_cpf', 0)
        # Overall multi-hazard risk index (sum of hazard scores)
        total_score = round(sum(hz_data[h]['score'] for h in hz_data), 1) if hz_data else 0.0
        max_exposed = round(max((hz_data[h]['exposed'] for h in hz_data), default=0.0), 1)
        bgy_stats.append({
            'town': b['town'],
            'name': b['name'],
            'cpf': cpf_tot,
            'score': total_score,
            'maxExposed': max_exposed,
            'hazards': hz_data,
        })

    out_json = {
        'source': 'CN-PPDO / PDRRMO (2025, 1:50,000), NAMRIA, GeoRiskPH',
        'layers': [
            {
                'id': hz['id'],
                'name': hz['name'],
                'category': hz['category'],
                'source': hz['source'],
                'classes': [{'key': c['key'], 'label': c['label'], 'color': f"#{c['rgb'][0]:02X}{c['rgb'][1]:02X}{c['rgb'][2]:02X}", 'high': c['high']} for c in hz['classes']],
            }
            for hz in HAZARDS
        ],
        'towns': town_stats,
        'barangays': bgy_stats,
    }
    json_path = os.path.join(DATA_DIR, 'hazards.json')
    with open(json_path, 'w', encoding='utf-8') as f:
        json.dump(out_json, f, separators=(',', ':'))
    print(f"Saved {json_path} ({os.path.getsize(json_path)//1024} KB)")


if __name__ == '__main__':
    main()
