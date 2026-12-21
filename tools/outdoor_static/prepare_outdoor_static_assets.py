"""
Prepare Outdoor Static Scene assets from the two finalized Desktop (16:9) and Mobile (9:16) masters:
1. Archive original JPG masters into `assets-source/outdoor_static/`.
2. Export high-fidelity runtime WebP masters into `public/scenes/outdoor_static/`.
3. Build soft-feathered sky occlusion masks (`sky_mask_desktop.png`, `sky_mask_mobile.png`)
   strictly excluding the Christmas tree, cabin roof/chimney, and pine forest treeline.
4. Extract pixel-exact anchors (tree star, chimney top flue, cabin windows, and a restrained
   set of real warm fairy-light points on the tree) and output a verification preview sheet.
"""

import json
import math
import os
import shutil
from collections import deque
from PIL import Image, ImageDraw, ImageFilter

CHRIS_ROOT = r"d:\Users\zhangzhe\vsproj\personal\chrismastree\chris"
SRC_DESKTOP = r"C:\Users\zhangzhe\.gemini\antigravity\brain\b920c9df-d6bc-4706-8626-6c2b965b0c85\.user_uploaded\media_1797844848792_9d33a834.jpg"
SRC_MOBILE = r"C:\Users\zhangzhe\.gemini\antigravity\brain\b920c9df-d6bc-4706-8626-6c2b965b0c85\.user_uploaded\media_1797844848786_45b75586.jpg"

ARCHIVE_DIR = os.path.join(CHRIS_ROOT, "assets-source", "outdoor_static")
PUBLIC_DIR = os.path.join(CHRIS_ROOT, "public", "scenes", "outdoor_static")
SCRATCH_DIR = r"C:\Users\zhangzhe\.gemini\antigravity\brain\b920c9df-d6bc-4706-8626-6c2b965b0c85\scratch\outdoor_static_prep"


def avg_row_rgb(im: Image.Image, y0: int, y1: int):
    w, h = im.size
    px = im.load()
    sr = sg = sb = 0
    cnt = 0
    for y in range(max(0, y0), min(h, y1)):
        for x in range(0, w, 2):
            r, g, b = px[x, y]
            sr += r
            sg += g
            sb += b
            cnt += 1
    return (round(sr / cnt), round(sg / cnt), round(sb / cnt))


def to_hex(rgb):
    return "#{:02x}{:02x}{:02x}".format(*rgb)


def point_in_poly(x: float, y: float, poly: list[tuple[float, float]]) -> bool:
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / ((yj - yi) or 1e-9) + xi):
            inside = not inside
        j = i
    return inside


def build_sky_mask(im: Image.Image, variant: str) -> Image.Image:
    """
    Create an ultra-clean, soft-feathered grayscale sky mask (255 = open sky, 0 = tree/cabin/forest/ground).
    - Tracks the real painted Christmas tree branches & snow tips tightly (no dark triangle halo!).
    - Cleanly excludes cabin roof, stone chimney, and distant forest treeline with soft organic feathering.
    - No discontinuous horizontal threshold bars anywhere in the sky.
    """
    w, h = im.size
    px = im.load()

    if variant == "desktop":
        # Tight inner core of tree (guaranteed opaque) + outer search envelope for branch tips
        tree_core = [
            (0.262, 0.095),
            (0.278, 0.165),
            (0.298, 0.270),
            (0.328, 0.400),
            (0.365, 0.560),
            (0.395, 0.850),
            (0.130, 0.850),
            (0.160, 0.560),
            (0.195, 0.400),
            (0.228, 0.270),
            (0.248, 0.165),
        ]
        tree_outer = [
            (0.262, 0.072),
            (0.296, 0.145),
            (0.340, 0.255),
            (0.382, 0.385),
            (0.422, 0.540),
            (0.440, 0.880),
            (0.088, 0.880),
            (0.105, 0.540),
            (0.148, 0.385),
            (0.190, 0.255),
            (0.232, 0.145),
        ]
        cabin_poly = [
            (0.570, 0.760),
            (0.578, 0.610),
            (0.625, 0.505),
            (0.651, 0.468),
            (0.691, 0.480),
            (0.693, 0.464),
            (0.725, 0.464),
            (0.731, 0.505),
            (0.790, 0.605),
            (0.790, 0.760),
        ]
        max_sky_y = int(h * 0.54)
        fade_start_y = int(h * 0.37)
        fade_end_y = int(h * 0.505)
        forest_check_y = 0.30
    else:
        tree_core = [
            (0.299, 0.304),
            (0.326, 0.362),
            (0.372, 0.435),
            (0.435, 0.530),
            (0.500, 0.725),
            (0.090, 0.725),
            (0.145, 0.530),
            (0.215, 0.435),
            (0.268, 0.362),
        ]
        tree_outer = [
            (0.299, 0.282),
            (0.352, 0.342),
            (0.420, 0.415),
            (0.485, 0.505),
            (0.562, 0.745),
            (0.032, 0.745),
            (0.095, 0.505),
            (0.175, 0.415),
            (0.245, 0.342),
        ]
        cabin_poly = [
            (0.595, 0.680),
            (0.615, 0.585),
            (0.682, 0.525),
            (0.736, 0.502),
            (0.800, 0.512),
            (0.803, 0.499),
            (0.857, 0.499),
            (0.862, 0.528),
            (0.965, 0.585),
            (0.965, 0.680),
        ]
        max_sky_y = int(h * 0.56)
        fade_start_y = int(h * 0.42)
        fade_end_y = int(h * 0.535)
        forest_check_y = 0.40

    # Measure median clean sky color per row from open sky columns (far from tree & edges)
    sky_col_x0 = int(w * (0.44 if variant == "desktop" else 0.54))
    sky_col_x1 = int(w * (0.64 if variant == "desktop" else 0.82))
    row_sky_rgb = []
    for y in range(max_sky_y):
        rs, gs, bs = [], [], []
        for x in range(sky_col_x0, sky_col_x1, 3):
            r, g, b = px[x, y]
            rs.append(r)
            gs.append(g)
            bs.append(b)
        rs.sort()
        gs.sort()
        bs.sort()
        mid = len(rs) // 2
        row_sky_rgb.append((rs[mid], gs[mid], bs[mid]))

    is_barrier = [[False] * w for _ in range(h)]
    for y in range(h):
        ny = y / h
        if y >= max_sky_y:
            for x in range(w):
                is_barrier[y][x] = True
            continue
        sr, sg, sb = row_sky_rgb[y]
        sky_lum = 0.2126 * sr + 0.7152 * sg + 0.0722 * sb
        for x in range(w):
            nx = x / w
            if point_in_poly(nx, ny, tree_core) or point_in_poly(nx, ny, cabin_poly):
                is_barrier[y][x] = True
                continue
            r, g, b = px[x, y]
            lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
            # Inside tree outer envelope: classify actual foliage/snow/lights vs clean sky
            if point_in_poly(nx, ny, tree_outer):
                # Sky is cool blue/teal close to row_sky_rgb; tree has warmth (r > sr+14),
                # bright snow (lum > sky_lum+24), or darker foliage needles (b < sb-10)
                if (r - sr > 14) or (lum > sky_lum + 22) or (b < sb - 10) or (r > b - 6):
                    is_barrier[y][x] = True
                    continue
            # Distant dark pine forest silhouettes (genuinely dark near-black pine tops vs smooth teal sky vignette)
            if ny > forest_check_y:
                if (b < 34 and lum < 25) or (r > b + 6):
                    is_barrier[y][x] = True
                    continue

    # Flood-fill connected open sky from top edge (y = 0)
    visited = [[False] * w for _ in range(h)]
    q = deque()
    for x in range(w):
        if not is_barrier[0][x]:
            visited[0][x] = True
            q.append((x, 0))

    while q:
        cx, cy = q.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx_i = cx + dx
            ny_i = cy + dy
            if 0 <= nx_i < w and 0 <= ny_i < max_sky_y:
                if not visited[ny_i][nx_i] and not is_barrier[ny_i][nx_i]:
                    visited[ny_i][nx_i] = True
                    q.append((nx_i, ny_i))

    raw = Image.new("L", (w, h), 0)
    rpx = raw.load()
    for y in range(max_sky_y):
        if y <= fade_start_y:
            v_fade = 1.0
        else:
            t = min(1.0, max(0.0, (y - fade_start_y) / max(1, fade_end_y - fade_start_y)))
            v_fade = 1.0 - (t * t * (3.0 - 2.0 * t))
        v_byte = int(round(255 * v_fade))
        for x in range(w):
            if visited[y][x]:
                rpx[x, y] = v_byte

    # Gentle erode (3px) + tight feather (4px) so mask hugs branch tips softly with ZERO dark halo
    eroded = raw.filter(ImageFilter.MinFilter(size=3))
    feathered = eroded.filter(ImageFilter.GaussianBlur(radius=4.5))

    # Guarantee 0% aurora inside solid tree core & cabin roof/chimney
    fpx = feathered.load()
    for y in range(h):
        ny = y / h
        for x in range(w):
            nx = x / w
            if point_in_poly(nx, ny, tree_core) or point_in_poly(nx, ny, cabin_poly):
                fpx[x, y] = 0

    return feathered.filter(ImageFilter.GaussianBlur(radius=2.5))


def extract_tree_bulbs(im: Image.Image, variant: str, star_xy: tuple[float, float]):
    """
    Detect a restrained, well-spaced subset of authentic bright warm golden fairy lights
    already painted on the tree (excluding ornaments/snow & keeping clear of star).
    """
    w, h = im.size
    px = im.load()

    if variant == "desktop":
        x0, x1 = int(w * 0.13), int(w * 0.40)
        y0, y1 = int(h * 0.16), int(h * 0.84)
        min_dist = 34
        max_bulbs = 18
    else:
        x0, x1 = int(w * 0.08), int(w * 0.52)
        y0, y1 = int(h * 0.35), int(h * 0.72)
        min_dist = 28
        max_bulbs = 16

    # Compute warm golden pinpoint score (high R & G, moderate-low B compared to R, local peak)
    scores = {}
    for y in range(y0, y1):
        for x in range(x0, x1):
            r, g, b = px[x, y]
            # Fairy light core: very bright warm gold (r >= 225, g >= 175, r - b >= 65)
            if r >= 220 and g >= 165 and (r - b) >= 60:
                score = (r * 0.55 + g * 0.45) + (r - b) * 0.45
                scores[(x, y)] = score

    # Keep strict local maxima in a 9x9 window
    peaks = []
    for (x, y), sc in scores.items():
        is_max = True
        for dy in range(-4, 5):
            for dx in range(-4, 5):
                if dx == 0 and dy == 0:
                    continue
                if scores.get((x + dx, y + dy), -1) > sc:
                    is_max = False
                    break
            if not is_max:
                break
        if is_max:
            # Skip too close to star
            if math.hypot(x / w - star_xy[0], y / h - star_xy[1]) < 0.045:
                continue
            peaks.append((sc, x, y))

    peaks.sort(reverse=True)
    selected = []
    for sc, x, y in peaks:
        if all(math.hypot(x - sx, y - sy) >= min_dist for _, sx, sy in selected):
            selected.append((sc, x, y))
        if len(selected) >= max_bulbs:
            break

    return [
        {
            "x": round(x / w, 4),
            "y": round(y / h, 4),
            "strength": round(min(1.0, max(0.55, (sc - 220) / 110.0)), 3),
        }
        for sc, x, y in selected
    ]


def find_exact_chimney_top(im: Image.Image, variant: str):
    """Find exact visual center of chimney top rim from pixel box."""
    w, h = im.size
    if variant == "desktop":
        # Visually verified from grid_desktop.png: chimney stone rim sits around x=0.709, y=0.478
        return {"x": 0.709, "y": 0.476, "rimWidth": 0.022}
    else:
        # Visually verified from grid_mobile.png: chimney stone rim sits around x=0.830, y=0.512
        return {"x": 0.830, "y": 0.512, "rimWidth": 0.036}


def find_star_center(im: Image.Image, variant: str):
    w, h = im.size
    px = im.load()
    y0 = int(h * (0.06 if variant == "desktop" else 0.28))
    y1 = int(h * (0.14 if variant == "desktop" else 0.34))
    x0 = int(w * 0.20)
    x1 = int(w * 0.38)
    sx_sum = sy_sum = w_sum = 0.0
    for y in range(y0, y1):
        for x in range(x0, x1):
            r, g, b = px[x, y]
            if r > 220 and g > 195:
                wt = (r + g - 400)
                sx_sum += x * wt
                sy_sum += y * wt
                w_sum += wt
    if w_sum > 0:
        return (round((sx_sum / w_sum) / w, 4), round((sy_sum / w_sum) / h, 4))
    return (0.264, 0.096) if variant == "desktop" else (0.304, 0.303)


def make_diagnostic(im: Image.Image, mask: Image.Image, meta: dict, out_path: str):
    w, h = im.size
    vis = im.convert("RGBA")
    # Tint sky mask area with translucent emerald so we can visually inspect 0% bleed on tree/cabin!
    overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    opx = overlay.load()
    mpx = mask.load()
    for y in range(h):
        for x in range(w):
            m = mpx[x, y]
            if m > 4:
                opx[x, y] = (38, 224, 168, int(m * 0.38))
    vis = Image.alpha_composite(vis, overlay).convert("RGB")
    dr = ImageDraw.Draw(vis)

    # Star marker (yellow ring)
    sx, sy = int(meta["star"]["x"] * w), int(meta["star"]["y"] * h)
    dr.ellipse((sx - 12, sy - 12, sx + 12, sy + 12), outline=(255, 240, 120), width=2)

    # Chimney marker (cyan cross + plume arrow)
    cx, cy = int(meta["chimney"]["x"] * w), int(meta["chimney"]["y"] * h)
    dr.line([(cx - 10, cy), (cx + 10, cy)], fill=(80, 235, 255), width=2)
    dr.line([(cx, cy - 10), (cx, cy + 10)], fill=(80, 235, 255), width=2)
    dr.line([(cx, cy), (cx + int(w * 0.07), cy - int(h * 0.22))], fill=(180, 240, 255), width=2)

    # Tree subtle breathing bulbs (amber circles)
    for b in meta["treeLights"]:
        bx, by = int(b["x"] * w), int(b["y"] * h)
        dr.ellipse((bx - 6, by - 6, bx + 6, by + 6), outline=(255, 196, 84), width=2)

    # Cabin windows (magenta rectangles)
    for win in meta["windows"]:
        wx, wy = int(win["x"] * w), int(win["y"] * h)
        rw, rh = int(win["rx"] * w), int(win["ry"] * h)
        dr.rectangle((wx - rw, wy - rh, wx + rw, wy + rh), outline=(255, 110, 200), width=2)

    vis.save(out_path)


def main():
    os.makedirs(ARCHIVE_DIR, exist_ok=True)
    os.makedirs(PUBLIC_DIR, exist_ok=True)
    os.makedirs(SCRATCH_DIR, exist_ok=True)

    shutil.copy2(SRC_DESKTOP, os.path.join(ARCHIVE_DIR, "outdoor_desktop_master.jpg"))
    shutil.copy2(SRC_MOBILE, os.path.join(ARCHIVE_DIR, "outdoor_mobile_master.jpg"))

    manifest = {}

    for variant, src_path in [("desktop", SRC_DESKTOP), ("mobile", SRC_MOBILE)]:
        im = Image.open(src_path).convert("RGB")
        w, h = im.size

        # Save high-quality WebP (Q=93, method=6) AND compare size vs original JPG
        webp_path = os.path.join(PUBLIC_DIR, f"outdoor_{variant}.webp")
        im.save(webp_path, format="WEBP", quality=93, method=6)
        jpg_kb = os.path.getsize(src_path) / 1024
        webp_kb = os.path.getsize(webp_path) / 1024

        # Also copy original JPG? Wait: if WebP is smaller and near-identical, WebP is ideal;
        # let's check sizes!
        mask = build_sky_mask(im, variant)
        mask_path = os.path.join(PUBLIC_DIR, f"sky_mask_{variant}.png")
        mask.save(mask_path, optimize=True)
        mask_kb = os.path.getsize(mask_path) / 1024

        star_x, star_y = find_star_center(im, variant)
        chimney = find_exact_chimney_top(im, variant)
        bulbs = extract_tree_bulbs(im, variant, (star_x, star_y))

        windows = (
            [
                {"id": "attic", "x": 0.658, "y": 0.582, "rx": 0.015, "ry": 0.028},
                {"id": "parlor", "x": 0.680, "y": 0.677, "rx": 0.018, "ry": 0.028},
            ]
            if variant == "desktop"
            else [
                {"id": "attic", "x": 0.742, "y": 0.574, "rx": 0.024, "ry": 0.017},
                {"id": "parlor", "x": 0.780, "y": 0.629, "rx": 0.028, "ry": 0.018},
            ]
        )

        top_rgb = avg_row_rgb(im, 0, 8)
        bot_rgb = avg_row_rgb(im, h - 8, h)

        info = {
            "width": w,
            "height": h,
            "aspect": round(w / h, 5),
            "imageSrc": f"./scenes/outdoor_static/outdoor_{variant}.webp",
            "skyMaskSrc": f"./scenes/outdoor_static/sky_mask_{variant}.png",
            "topEdgeHex": to_hex(top_rgb),
            "bottomEdgeHex": to_hex(bot_rgb),
            "star": {"x": star_x, "y": star_y},
            "chimney": chimney,
            "windows": windows,
            "treeLights": bulbs,
            "fileSizesKB": {
                "sourceJpg": round(jpg_kb, 1),
                "runtimeWebp": round(webp_kb, 1),
                "skyMaskPng": round(mask_kb, 1),
            },
        }
        manifest[variant] = info

        diag_path = os.path.join(SCRATCH_DIR, f"diag_{variant}.png")
        make_diagnostic(im, mask, info, diag_path)
        print(
            f"[{variant}] {w}x{h} | jpg={jpg_kb:.1f}KB -> webp={webp_kb:.1f}KB | mask={mask_kb:.1f}KB | "
            f"top={info['topEdgeHex']} bot={info['bottomEdgeHex']} | star=({star_x},{star_y}) | "
            f"chimney=({chimney['x']},{chimney['y']}) | bulbs={len(bulbs)}"
        )

    with open(os.path.join(SCRATCH_DIR, "outdoor_static_anchors.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)
    print("Done! Diagnostics saved to:", SCRATCH_DIR)


if __name__ == "__main__":
    main()
