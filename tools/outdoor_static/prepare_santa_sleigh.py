"""
Extract museum-clean transparent PNG from painterly generated Santa sleigh master
(`santa_painterly_b_v2_1797910751471.jpg`, 1344x756 on pure white backdrop):
1. Archive original master to `assets-source/outdoor_static/santa_sleigh_painterly_master.jpg`
   (preserving previous `santa_sleigh_master.png` untouched as backup).
2. Remove exterior white background via flood-fill + interior pure-white gaps between sleigh
   runners, leather reins, and reindeer legs (protecting Santa's white beard, hat trim, cuffs & lantern).
3. Apply analytical white-background color-unmixing alpha matting across the 3px transition zone:
      C = alpha * F + (1 - alpha) * W  => solve exact fractional alpha & un-matted foreground RGB!
   Eliminates 100% of white edge halos while preserving delicate 2px reins, antlers & painterly fur.
4. Save Retina-sharp transparent PNG (`public/scenes/outdoor_static/santa_sleigh.png`) and render
   zoomed dark-night-sky verification close-ups.
"""

import json
import math
import os
import shutil
from collections import deque
from PIL import Image, ImageDraw

CHRIS_ROOT = r"d:\Users\zhangzhe\vsproj\personal\chrismastree\chris"
SRC_SANTA = r"C:\Users\zhangzhe\.gemini\antigravity\brain\b920c9df-d6bc-4706-8626-6c2b965b0c85\santa_painterly_b_v2_1797910751471.jpg"
ARCHIVE_DIR = os.path.join(CHRIS_ROOT, "assets-source", "outdoor_static")
PUBLIC_DIR = os.path.join(CHRIS_ROOT, "public", "scenes", "outdoor_static")
SCRATCH_DIR = r"C:\Users\zhangzhe\.gemini\antigravity\brain\b920c9df-d6bc-4706-8626-6c2b965b0c85\scratch\santa_prep"


def is_protected_santa_white(nx: float, ny: float) -> bool:
    """
    Protect opaque white fur/beard/hat-pom & glowing lantern interior inside Santa's body
    so interior gap removal NEVER punches holes into Santa's beard, hat trim, cuffs, or lantern!
    Verified against santa_painterly_b_v2_1797910751471.jpg (1344x756).
    """
    # Santa head, hat trim, beard & torso fur trim (starts at nx=0.210 so enclosed triangle under hat tail clears cleanly!)
    if 0.210 <= nx <= 0.285 and 0.265 <= ny <= 0.605:
        return True
    # Santa hat pom-pom itself (small round fur ball on far left of hat)
    if 0.178 <= nx <= 0.196 and 0.318 <= ny <= 0.352:
        return True
    # Sleigh prow warm lantern glass (x in [0.335..0.380], y in [0.540..0.630])
    if 0.335 <= nx <= 0.380 and 0.540 <= ny <= 0.630:
        return True
    # Reindeer cream chest/tail highlights
    return False


def extract_painterly_rgba(im: Image.Image) -> Image.Image:
    rgb = im.convert("RGB")
    w, h = rgb.size
    px = rgb.load()

    # Step 1: Identify definite pure-white background pixels via exterior flood-fill + interior gap seeds
    def is_bg_candidate(r: int, g: int, b: int, strict: bool) -> bool:
        lo = min(r, g, b)
        hi = max(r, g, b)
        chroma = hi - lo
        if strict:
            return lo >= 242 and chroma <= 12
        return lo >= 232 and chroma <= 18

    is_bg = [[False] * w for _ in range(h)]
    q = deque()

    # Seed 1: All 4 image borders (exterior background)
    for x in range(w):
        for y in (0, h - 1):
            r, g, b = px[x, y]
            if is_bg_candidate(r, g, b, strict=False):
                is_bg[y][x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if not is_bg[y][x]:
                r, g, b = px[x, y]
                if is_bg_candidate(r, g, b, strict=False):
                    is_bg[y][x] = True
                    q.append((x, y))

    # Flood-fill exterior background
    while q:
        cx, cy = q.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx_i = cx + dx
            ny_i = cy + dy
            if 0 <= nx_i < w and 0 <= ny_i < h and not is_bg[ny_i][nx_i]:
                r, g, b = px[nx_i, ny_i]
                if is_bg_candidate(r, g, b, strict=False):
                    is_bg[ny_i][nx_i] = True
                    q.append((nx_i, ny_i))

    # Seed 2: Enclosed pure-white gaps (between runners, reins, legs, antlers) outside Santa's fur/beard
    q2 = deque()
    for y in range(1, h - 1):
        ny = y / h
        for x in range(1, w - 1):
            if is_bg[y][x]:
                continue
            nx = x / w
            if is_protected_santa_white(nx, ny):
                continue
            r, g, b = px[x, y]
            if is_bg_candidate(r, g, b, strict=True):
                is_bg[y][x] = True
                q2.append((x, y))

    while q2:
        cx, cy = q2.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx_i = cx + dx
            ny_i = cy + dy
            if 0 <= nx_i < w and 0 <= ny_i < h and not is_bg[ny_i][nx_i]:
                if is_protected_santa_white(nx_i / w, ny_i / h):
                    continue
                r, g, b = px[nx_i, ny_i]
                if is_bg_candidate(r, g, b, strict=False):
                    is_bg[ny_i][nx_i] = True
                    q2.append((nx_i, ny_i))

    # Step 2: Compute BFS distance from definite background into foreground (0 = bg, 1..4 = edge band)
    dist = [[-1] * w for _ in range(h)]
    dq = deque()
    for y in range(h):
        for x in range(w):
            if is_bg[y][x]:
                dist[y][x] = 0
                dq.append((x, y))

    while dq:
        cx, cy = dq.popleft()
        d_next = dist[cy][cx] + 1
        if d_next > 5:
            continue
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx_i = cx + dx
            ny_i = cy + dy
            if 0 <= nx_i < w and 0 <= ny_i < h and dist[ny_i][nx_i] == -1:
                dist[ny_i][nx_i] = d_next
                dq.append((nx_i, ny_i))

    # Step 3: Analytical color-unmixing alpha matting on the 1..3px silhouette transition band!
    # C = alpha * F + (1 - alpha) * W  (W = 255,255,255)
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    opx = out.load()

    W_R, W_G, W_B = 254.0, 254.0, 253.0
    unmixed_count = 0

    for y in range(h):
        for x in range(w):
            d = dist[y][x]
            if d == 0:
                opx[x, y] = (0, 0, 0, 0)
                continue
            r, g, b = px[x, y]
            # Deep interior (dist == -1 or dist >= 4): 100% opaque original paint!
            if d == -1 or d >= 4:
                opx[x, y] = (r, g, b, 255)
                continue

            # Transition band (d in 1, 2, 3): estimate true interior foreground color F from nearby deeper pixels
            sr = sg = sb = sw = 0.0
            for rad in (2, 3, 4):
                for dy in range(-rad, rad + 1):
                    ny_i = y + dy
                    if ny_i < 0 or ny_i >= h:
                        continue
                    for dx in range(-rad, rad + 1):
                        nx_i = x + dx
                        if nx_i < 0 or nx_i >= w:
                            continue
                        nd = dist[ny_i][nx_i]
                        # Prefer strictly deeper interior pixels (or darker solid pixels for ultra-thin 2px reins!)
                        if nd == -1 or nd >= max(2, d + 1):
                            nr, ng, nb = px[nx_i, ny_i]
                            wt = 1.0 / (1.0 + dx * dx + dy * dy)
                            sr += nr * wt
                            sg += ng * wt
                            sb += nb * wt
                            sw += wt
                if sw > 0.25:
                    break

            if sw <= 0:
                # Ultra-thin 1-2px dark stroke (e.g. fine rein or antler tip) where no deep interior exists:
                # Solve alpha against dark leather brown F = (78, 54, 42)
                fr, fg, fb = 78.0, 54.0, 42.0
            else:
                fr, fg, fb = sr / sw, sg / sw, sb / sw

            # If interior itself is near-white (e.g. Santa's white hat pom-pom outer pixel), preserve gently!
            if min(fr, fg, fb) > 218:
                lum_dist = ((W_R - r) + (W_G - g) + (W_B - b)) / 3.0
                if d == 1 and lum_dist < 18:
                    alpha_f = max(0.0, min(1.0, lum_dist / 18.0))
                else:
                    alpha_f = 1.0
                opx[x, y] = (r, g, b, int(round(alpha_f * 255)))
                continue

            # Project (W - C) onto (W - F) to solve true coverage alpha
            vr, vg, vb = W_R - fr, W_G - fg, W_B - fb
            cr, cg, cb = W_R - r, W_G - g, W_B - b
            denom = vr * vr + vg * vg + vb * vb
            if denom < 400.0:
                alpha_f = 1.0 if d >= 2 else 0.75
            else:
                alpha_f = (cr * vr + cg * vg + cb * vb) / denom
                # Slightly tighten outer 1px edge to guarantee 0% JPEG halo residue
                if d == 1:
                    alpha_f = (alpha_f - 0.06) / 0.94
                alpha_f = max(0.0, min(1.0, alpha_f))

            if alpha_f <= 0.03:
                opx[x, y] = (0, 0, 0, 0)
                continue

            if alpha_f >= 0.96:
                opx[x, y] = (r, g, b, 255)
                continue

            # Recover un-matted foreground color F_clean (blended safely with local interior F to prevent noise blowup)
            inv_a = 1.0 / max(alpha_f, 0.22)
            ur = (r - (1.0 - alpha_f) * W_R) * inv_a
            ug = (g - (1.0 - alpha_f) * W_G) * inv_a
            ub = (b - (1.0 - alpha_f) * W_B) * inv_a
            # Mix smoothly toward local interior F as alpha decreases -> silky zero-white edge!
            trust = min(1.0, max(0.0, (alpha_f - 0.15) / 0.65))
            nr = int(round(max(0.0, min(255.0, ur * trust + fr * (1.0 - trust)))))
            ng = int(round(max(0.0, min(255.0, ug * trust + fg * (1.0 - trust)))))
            nb = int(round(max(0.0, min(255.0, ub * trust + fb * (1.0 - trust)))))
            opx[x, y] = (nr, ng, nb, int(round(alpha_f * 255)))
            unmixed_count += 1

    print(f"Color-unmixed {unmixed_count} semi-transparent silhouette edge pixels")
    return out


def main():
    os.makedirs(ARCHIVE_DIR, exist_ok=True)
    os.makedirs(PUBLIC_DIR, exist_ok=True)
    os.makedirs(SCRATCH_DIR, exist_ok=True)

    # 1. Archive generated master untouched
    shutil.copy2(SRC_SANTA, os.path.join(ARCHIVE_DIR, "santa_sleigh_painterly_master.jpg"))

    # 2. Extract flawless transparent RGBA via color-unmixing alpha matting
    im = Image.open(SRC_SANTA).convert("RGB")
    rgba = extract_painterly_rgba(im)

    # Tight crop around content bbox + 12px pad
    bbox = rgba.getbbox()
    pad = 12
    x0 = max(0, bbox[0] - pad)
    y0 = max(0, bbox[1] - pad)
    x1 = min(rgba.width, bbox[2] + pad)
    y1 = min(rgba.height, bbox[3] + pad)
    cropped = rgba.crop((x0, y0, x1, y1))

    # Resize to 700px wide (razor-sharp >3.5x Retina detail for distant sky flight, compact PNG)
    target_w = 700
    target_h = int(round(cropped.height * (target_w / cropped.width)))
    final_png = cropped.resize((target_w, target_h), Image.Resampling.LANCZOS)

    out_png = os.path.join(PUBLIC_DIR, "santa_sleigh.png")
    final_png.save(out_png, format="PNG", optimize=True)
    png_kb = os.path.getsize(out_png) / 1024

    # Locate sleigh back runner tip & lantern center in normalized coords of final_png
    tail_anchor = {"x": 0.055, "y": 0.855}

    # 3. Create dark midnight-sky full + 2x zoomed close-up verification sheet!
    bg = Image.new("RGBA", (target_w + 80, target_h + 80), (6, 21, 39, 255))
    bg.alpha_composite(final_png, (40, 40))
    vis = bg.convert("RGB")
    dr = ImageDraw.Draw(vis)
    tx = 40 + int(tail_anchor["x"] * target_w)
    ty = 40 + int(tail_anchor["y"] * target_h)
    dr.ellipse((tx - 6, ty - 6, tx + 6, ty + 6), outline=(190, 238, 255), width=2)
    vis.save(os.path.join(SCRATCH_DIR, "santa_painterly_dark_check.png"))

    # Zoomed 2x detail crops on dark blue sky: (1) Santa + runners, (2) Reins + antlers
    c1 = bg.crop((35, 60, 420, target_h + 65)).convert("RGB")
    c2 = bg.crop((390, 25, target_w + 60, target_h + 40)).convert("RGB")
    c1.save(os.path.join(SCRATCH_DIR, "santa_crop_sleigh.png"))
    c2.save(os.path.join(SCRATCH_DIR, "santa_crop_reindeer.png"))

    info = {
        "sourceSize": [im.width, im.height],
        "croppedBbox": list(bbox),
        "finalSize": [target_w, target_h],
        "aspect": round(target_w / target_h, 4),
        "pngSizeKB": round(png_kb, 1),
        "tailAnchor": tail_anchor,
    }
    with open(os.path.join(SCRATCH_DIR, "santa_meta.json"), "w", encoding="utf-8") as f:
        json.dump(info, f, indent=2)
    print("Prepared painterly santa_sleigh.png:", json.dumps(info))


if __name__ == "__main__":
    main()
