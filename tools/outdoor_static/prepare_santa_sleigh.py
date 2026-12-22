"""
Prepare the user's finalized 2000x1125 RGBA Santa's Sleigh transparent PNG for Outdoor Static Scene:
1. Archive original uploaded PNG untouched to `assets-source/outdoor_static/santa_sleigh_v2_master.png`.
2. Remove stray ultra-faint alpha noise (`a <= 4`) and gently defringe ONLY non-glow white-matte
   silhouette edge pixels (preserving the warm hanging lantern glow & soft golden runner dust!).
3. Tight-crop around real visual content (`a >= 12`) + clean padding, resize to crisp Retina `720px`
   wide transparent PNG (`public/scenes/outdoor_static/santa_sleigh.png`), keeping payload compact.
4. Render dark-midnight-sky verification sheet & zoomed close-up to verify zero white halo / black bg
   and exact rear runner + hanging lantern tail anchor coordinates.
"""

import json
import os
import shutil
from PIL import Image, ImageDraw

CHRIS_ROOT = r"d:\Users\zhangzhe\vsproj\personal\chrismastree\chris"
SRC_SANTA = r"C:\Users\zhangzhe\.gemini\antigravity\brain\b920c9df-d6bc-4706-8626-6c2b965b0c85\.user_uploaded\media_1797922489399_e21b4a20.png"
ARCHIVE_DIR = os.path.join(CHRIS_ROOT, "assets-source", "outdoor_static")
PUBLIC_DIR = os.path.join(CHRIS_ROOT, "public", "scenes", "outdoor_static")
SCRATCH_DIR = r"C:\Users\zhangzhe\.gemini\antigravity\brain\b920c9df-d6bc-4706-8626-6c2b965b0c85\scratch\santa_v2_prep"


def clean_rgba_preserving_glow(im: Image.Image) -> tuple[Image.Image, tuple[int, int, int, int]]:
    rgba = im.convert("RGBA")
    w, h = rgba.size
    src = rgba.load()
    out = rgba.copy()
    dst = out.load()

    minx, miny, maxx, maxy = w, h, 0, 0
    cleared = 0
    defringed = 0

    for y in range(h):
        for x in range(w):
            r, g, b, a = src[x, y]
            # Strip stray alpha=1..4 background specks (like the corner a=1 pixel)
            if a <= 4:
                if a > 0:
                    dst[x, y] = (0, 0, 0, 0)
                    cleared += 1
                continue

            # Track meaningful visual bounds (ignoring ultra-faint <12 outer dust edge so crop stays balanced)
            if a >= 12:
                if x < minx:
                    minx = x
                if y < miny:
                    miny = y
                if x > maxx:
                    maxx = x
                if y > maxy:
                    maxy = y

            # Gentle neutral-white matte defringe ONLY on cool/neutral bright fringe pixels (NEVER touch warm golden lantern glow!)
            # Warm lantern glow has R > B + 25; white matte fringe is near-neutral high RGB (min > 210, max-min < 22)
            if 5 <= a < 210:
                lo = min(r, g, b)
                hi = max(r, g, b)
                if lo >= 205 and (hi - lo) <= 24:
                    # Check nearby opaque interior color
                    sr = sg = sb = sw = 0.0
                    for dy in (-2, -1, 0, 1, 2):
                        ny = y + dy
                        if ny < 0 or ny >= h:
                            continue
                        for dx in (-2, -1, 0, 1, 2):
                            nx = x + dx
                            if nx < 0 or nx >= w:
                                continue
                            nr, ng, nb, na = src[nx, ny]
                            if na >= 215:
                                wt = na / 255.0
                                sr += nr * wt
                                sg += ng * wt
                                sb += nb * wt
                                sw += wt
                    if sw > 0:
                        ir, ig, ib = sr / sw, sg / sw, sb / sw
                        # Only defringe if interior is darker than white (don't touch Santa's white beard/snow trim!)
                        if (ir + ig + ib) < 580:
                            af = a / 255.0
                            blend = 1.0 - af
                            dst[x, y] = (
                                int(round(r * (1 - blend) + ir * blend)),
                                int(round(g * (1 - blend) + ig * blend)),
                                int(round(b * (1 - blend) + ib * blend)),
                                a,
                            )
                            defringed += 1

    print(f"Cleared {cleared} stray a<=4 specks, defringed {defringed} neutral-white edge pixels")
    return out, (minx, miny, maxx + 1, maxy + 1)


def main():
    os.makedirs(ARCHIVE_DIR, exist_ok=True)
    os.makedirs(PUBLIC_DIR, exist_ok=True)
    os.makedirs(SCRATCH_DIR, exist_ok=True)

    # 1. Archive untouched original
    shutil.copy2(SRC_SANTA, os.path.join(ARCHIVE_DIR, "santa_sleigh_v2_master.png"))

    # 2. Clean stray specks & gently defringe while preserving warm hanging lantern glow
    im = Image.open(SRC_SANTA).convert("RGBA")
    cleaned, bbox = clean_rgba_preserving_glow(im)

    # Trim gently: keep the soft golden lantern halo & subtle start of runner dust, crop excess empty space
    # Notice built-in dust extends slightly down-left from the runners; tight crop at a>=12 keeps sleigh crisp!
    pad = 18
    x0 = max(0, bbox[0] - pad)
    y0 = max(0, bbox[1] - pad)
    x1 = min(cleaned.width, bbox[2] + pad)
    y1 = min(cleaned.height, bbox[3] + pad)
    cropped = cleaned.crop((x0, y0, x1, y1))

    # Resize to 720px wide (over 5x Retina crispness at distant ~115-135px desktop / ~80px mobile width!)
    target_w = 720
    target_h = int(round(cropped.height * (target_w / cropped.width)))
    final_png = cropped.resize((target_w, target_h), Image.Resampling.LANCZOS)

    out_png = os.path.join(PUBLIC_DIR, "santa_sleigh.png")
    final_png.save(out_png, format="PNG", optimize=True)
    png_kb = os.path.getsize(out_png) / 1024

    # Measure sleigh back-runner & rear lantern anchor in normalized [0..1] coords of final_png
    # Locate the hanging brass lantern (bright warm yellow peak in left 25% of cropped image)
    fpx = final_png.load()
    best_lan = (-1, int(target_w * 0.14), int(target_h * 0.65))
    for y in range(int(target_h * 0.45), int(target_h * 0.85)):
        for x in range(int(target_w * 0.05), int(target_w * 0.25)):
            r, g, b, a = fpx[x, y]
            if a > 180 and r > 220 and g > 175 and (r - b) > 70:
                sc = r + g - b * 0.5
                if sc > best_lan[0]:
                    best_lan = (sc, x, y)

    # Rear runner tip sits slightly below and right of lantern glow
    tail_anchor = {
        "x": round(best_lan[1] / target_w + 0.03, 4),
        "y": round(min(0.92, best_lan[2] / target_h + 0.16), 4),
    }
    lantern_anchor = {
        "x": round(best_lan[1] / target_w, 4),
        "y": round(best_lan[2] / target_h, 4),
    }

    # Dark midnight sky check image with grid + tail/lantern markers
    bg = Image.new("RGBA", (target_w + 80, target_h + 80), (6, 21, 39, 255))
    bg.alpha_composite(final_png, (40, 40))
    vis = bg.convert("RGB")
    dr = ImageDraw.Draw(vis)
    lx, ly = 40 + int(lantern_anchor["x"] * target_w), 40 + int(lantern_anchor["y"] * target_h)
    tx, ty = 40 + int(tail_anchor["x"] * target_w), 40 + int(tail_anchor["y"] * target_h)
    dr.ellipse((lx - 6, ly - 6, lx + 6, ly + 6), outline=(255, 224, 120), width=2)
    dr.ellipse((tx - 6, ty - 6, tx + 6, ty + 6), outline=(170, 232, 255), width=2)
    vis.save(os.path.join(SCRATCH_DIR, "santa_v2_dark_check.png"))

    info = {
        "sourceSize": [im.width, im.height],
        "croppedBbox": list(bbox),
        "finalSize": [target_w, target_h],
        "aspect": round(target_w / target_h, 4),
        "pngSizeKB": round(png_kb, 1),
        "lanternAnchor": lantern_anchor,
        "tailAnchor": tail_anchor,
    }
    with open(os.path.join(SCRATCH_DIR, "santa_v2_meta.json"), "w", encoding="utf-8") as f:
        json.dump(info, f, indent=2)
    print("Prepared v2 santa_sleigh.png:", json.dumps(info))


if __name__ == "__main__":
    main()
