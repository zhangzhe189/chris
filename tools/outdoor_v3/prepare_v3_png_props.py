"""
Outdoor V3 — Transparent PNG Prop Preprocessor & Edge Defringer

Safely cleans the three transparent outdoor foreground PNG assets WITHOUT modifying the originals
and WITHOUT applying naive white-threshold matting (preserving 100% of snowman snow, frost & highlights!):
  - Inputs (preserved untouched):
      assets-source/outdoor_v3/props_raw/{snowman_raw, sled_gifts_raw, gift_cluster_raw}.png
  - Outputs (trimmed, stray-free, color-decontaminated RGBA PNGs):
      public/scenes/outdoor_v3/props/{snowman_clean, sled_gifts_clean, gift_cluster_clean}.png
      public/scenes/outdoor_v3/props/manifest.json
  - Visual QA Before/After comparison sheets saved to artifact directory.
"""

import json
import os
from collections import deque
import numpy as np
from PIL import Image, ImageFilter

PROJECT_ROOT = r"d:\Users\zhangzhe\vsproj\personal\chrismastree\chris"
RAW_DIR = os.path.join(PROJECT_ROOT, "assets-source", "outdoor_v3", "props_raw")
OUT_DIR = os.path.join(PROJECT_ROOT, "public", "scenes", "outdoor_v3", "props")
QA_DIR = r"C:\Users\zhangzhe\.gemini\antigravity\brain\b920c9df-d6bc-4706-8626-6c2b965b0c85\outdoor_v3_png_integration"
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(QA_DIR, exist_ok=True)

ASSETS = [
    {
        "key": "snowman",
        "raw": "snowman_raw.png",
        "out": "snowman_clean.png",
        "zoomCrop": (320, 26, 704, 290),  # hat + twigs + face snow edge zoom
    },
    {
        "key": "sled_gifts",
        "raw": "sled_gifts_raw.png",
        "out": "sled_gifts_clean.png",
        "zoomCrop": (100, 48, 680, 520),  # runners + rope + pine sprig zoom
    },
    {
        "key": "gift_cluster",
        "raw": "gift_cluster_raw.png",
        "out": "gift_cluster_clean.png",
        "zoomCrop": (60, 148, 520, 505),  # left/front pine sprigs + bows + edges zoom
    },
]


def keep_main_connected_components(mask: np.ndarray, min_area: int = 120) -> np.ndarray:
    """Fast 8-connected BFS component filter keeping only substantial subject regions."""
    h, w = mask.shape
    visited = np.zeros((h, w), dtype=bool)
    kept = np.zeros((h, w), dtype=bool)
    ys, xs = np.where(mask)
    for sy, sx in zip(ys.tolist(), xs.tolist()):
        if visited[sy, sx]:
            continue
        q = deque([(sy, sx)])
        visited[sy, sx] = True
        comp = [(sy, sx)]
        while q:
            cy, cx = q.popleft()
            y0, y1 = max(0, cy - 1), min(h - 1, cy + 1)
            x0, x1 = max(0, cx - 1), min(w - 1, cx + 1)
            for ny in range(y0, y1 + 1):
                for nx in range(x0, x1 + 1):
                    if mask[ny, nx] and not visited[ny, nx]:
                        visited[ny, nx] = True
                        q.append((ny, nx))
                        comp.append((ny, nx))
        if len(comp) >= min_area:
            for cy, cx in comp:
                kept[cy, cx] = True
    return kept


def binary_dilate(mask: np.ndarray, radius: int) -> np.ndarray:
    u8 = (mask.astype(np.uint8)) * 255
    im = Image.fromarray(u8, mode="L")
    for _ in range(radius):
        im = im.filter(ImageFilter.MaxFilter(3))
    return np.array(im) > 127


def propagate_interior_rgb(rgb: np.ndarray, seed_mask: np.ndarray, iterations: int = 14) -> np.ndarray:
    """
    Iteratively bleeds clean interior foreground RGB outward into semi-transparent boundary pixels
    and surrounding transparent gutter pixels -> eliminates BOTH white matte halos on dark edges
    AND black WebGL bilinear filtering halos on white snow edges!
    """
    h, w, _ = rgb.shape
    cur_rgb = rgb.copy()
    valid = seed_mask.copy()

    for _ in range(iterations):
        # Compute 3x3 average of currently valid neighbors using zero-padded shifts
        pad_r = np.pad(cur_rgb * valid[..., None], ((1, 1), (1, 1), (0, 0)), mode="constant")
        pad_v = np.pad(valid.astype(np.float32), ((1, 1), (1, 1)), mode="constant")

        sum_rgb = np.zeros_like(cur_rgb)
        sum_w = np.zeros((h, w), dtype=np.float32)
        for dy in (0, 1, 2):
            for dx in (0, 1, 2):
                if dy == 1 and dx == 1:
                    continue
                w_k = 1.0 if (dy == 1 or dx == 1) else 0.707
                sum_rgb += pad_r[dy:dy + h, dx:dx + w] * w_k
                sum_w += pad_v[dy:dy + h, dx:dx + w] * w_k

        fill_now = (~valid) & (sum_w > 0.01)
        if not np.any(fill_now):
            break
        cur_rgb[fill_now] = sum_rgb[fill_now] / sum_w[fill_now, None]
        valid[fill_now] = True

    return cur_rgb


def clean_single_asset(spec: dict) -> dict:
    raw_path = os.path.join(RAW_DIR, spec["raw"])
    out_path = os.path.join(OUT_DIR, spec["out"])

    im_raw = Image.open(raw_path).convert("RGBA")
    arr_raw = np.array(im_raw, dtype=np.float32)
    h, w, _ = arr_raw.shape
    rgb_raw = arr_raw[..., :3]
    a_raw = arr_raw[..., 3]

    raw_low_px = int(((a_raw > 0) & (a_raw <= 40)).sum())
    raw_semi_px = int(((a_raw > 0) & (a_raw < 250)).sum())

    # 1. Alpha-only main subject mask (never thresholds RGB white -> 100% snow/frost safe!)
    # Core threshold 42 keeps ultra-delicate twigs & pine needles connected to the main subject
    core_mask = keep_main_connected_components(a_raw >= 42, min_area=120)
    # 4px protective zone around main body keeps legitimate soft anti-aliased silhouettes intact
    valid_zone = binary_dilate(core_mask, radius=4)
    # Tight 1px support around alpha>=90 to strip wispy detached fog inside the 4px zone
    near_solid = binary_dilate(core_mask & (a_raw >= 90), radius=2)

    a_clean = a_raw.copy()
    # Zero ALL stray scattered alpha residues outside the main subject protective zone
    a_clean[~valid_zone] = 0.0
    # Smoothly fade faint residual haze (A <= 22) that isn't directly hugging a solid edge
    weak_fog = (a_clean > 0) & (a_clean <= 22) & (~near_solid)
    a_clean[weak_fog] = 0.0

    # Gentle anti-halo tightening ONLY on outer fringe pixels that were bright-matted against white
    # (check if a low-alpha pixel is markedly brighter than the nearby interior color!)
    # First build interior RGB bleed field from reliable foreground pixels:
    # - Primary seeds: opaque interior (A >= 242)
    # - Secondary seeds: solid thin twigs/needles (A >= 165 inside core_mask that aren't near-white matte)
    lum_raw = 0.299 * rgb_raw[..., 0] + 0.587 * rgb_raw[..., 1] + 0.114 * rgb_raw[..., 2]
    reliable_seeds = (a_clean >= 242) | (core_mask & (a_clean >= 165) & (lum_raw < 215))
    rgb_bleed = propagate_interior_rgb(rgb_raw, reliable_seeds, iterations=14)

    # Decontaminate semi-transparent edge pixels (1 <= A < 242) WITHOUT altering any opaque interior pixel!
    rgb_clean = rgb_raw.copy()
    semi_mask = (a_clean >= 1) & (a_clean < 242)
    if np.any(semi_mask):
        # Smooth decontamination weight: stronger at low alpha, 0 at opaque interior
        t_defringe = np.clip((242.0 - a_clean[semi_mask]) / 205.0, 0.0, 1.0)
        # If edge pixel is noticeably brighter than its true interior bleed color (white matte contamination!),
        # pull harder toward interior bleed color AND softly tighten wispy low alpha
        bleed_lum = (
            0.299 * rgb_bleed[semi_mask, 0]
            + 0.587 * rgb_bleed[semi_mask, 1]
            + 0.114 * rgb_bleed[semi_mask, 2]
        )
        bright_excess = np.clip((lum_raw[semi_mask] - bleed_lum - 14.0) / 80.0, 0.0, 1.0)
        mix_w = np.clip(t_defringe * 0.78 + bright_excess * 0.35, 0.0, 0.96)[..., None]
        rgb_clean[semi_mask] = rgb_raw[semi_mask] * (1.0 - mix_w) + rgb_bleed[semi_mask] * mix_w

        # Gently suppress very faint white-contaminated outer fringe (A < 90 & strong bright excess)
        alpha_trim = 1.0 - bright_excess * np.clip((105.0 - a_clean[semi_mask]) / 105.0, 0.0, 1.0) * 0.45
        a_clean[semi_mask] = a_clean[semi_mask] * alpha_trim

    # Fill fully transparent gutter (A == 0 within 10px of subject) with bled edge RGB
    # so Three.js LinearFilter / mipmaps NEVER bleed black (0,0,0) onto white snowman edges!
    gutter_zone = binary_dilate(a_clean >= 1, radius=10) & (a_clean < 1)
    rgb_clean[gutter_zone] = rgb_bleed[gutter_zone]
    far_bg = (~gutter_zone) & (a_clean < 1)
    rgb_clean[far_bg] = 0.0

    # Assemble full-frame cleaned RGBA for 1:1 Before/After QA comparison
    arr_clean_full = np.concatenate([np.clip(rgb_clean, 0, 255), np.clip(a_clean[..., None], 0, 255)], axis=-1).astype(np.uint8)

    # Tightly crop around cleaned subject with 16px safe padding for WebGL texture efficiency
    ys, xs = np.where(arr_clean_full[..., 3] > 0)
    pad = 16
    x0 = max(0, int(xs.min()) - pad)
    y0 = max(0, int(ys.min()) - pad)
    x1 = min(w, int(xs.max()) + 1 + pad)
    y1 = min(h, int(ys.max()) + 1 + pad)
    cropped = arr_clean_full[y0:y1, x0:x1]

    # Measure bottom contact baseline inside cropped image (lowest solid row)
    c_ys, c_xs = np.where(cropped[..., 3] >= 128)
    bottom_margin_frac = float((cropped.shape[0] - 1 - int(c_ys.max())) / max(1, cropped.shape[0]))
    center_x_frac = float((int(c_xs.min()) + int(c_xs.max())) * 0.5 / max(1, cropped.shape[1]))

    Image.fromarray(cropped, mode="RGBA").save(out_path, optimize=True)

    # Generate high-visibility Before vs After QA comparison image:
    # Top row: Raw (left) vs Cleaned (right) composited over twilight dark navy (#0d182b)
    # Bottom row: Raw Alpha Heatmap (left) vs Cleaned Alpha Heatmap (right)
    bg_dark = np.array([13.0, 24.0, 43.0], dtype=np.float32)[None, None, :]

    def make_dark_comp(rgba_u8):
        f = rgba_u8.astype(np.float32)
        al = f[..., 3:4] / 255.0
        return np.clip(f[..., :3] * al + bg_dark * (1.0 - al), 0, 255).astype(np.uint8)

    def make_alpha_map(rgba_u8):
        au = rgba_u8[..., 3]
        out = np.zeros((au.shape[0], au.shape[1], 3), dtype=np.uint8)
        out[au >= 241] = [232, 238, 244]
        out[(au > 60) & (au < 241)] = [40, 210, 232]
        out[(au >= 1) & (au <= 60)] = [255, 42, 182]
        return out

    # Use same clean bounding box + extra margin to expose stray background residues around Raw vs Cleaned!
    qx0 = max(0, int(xs.min()) - 64)
    qy0 = max(0, int(ys.min()) - 48)
    qx1 = min(w, int(xs.max()) + 65)
    qy1 = min(h, int(ys.max()) + 49)

    raw_u8 = arr_raw.astype(np.uint8)
    top_l = make_dark_comp(raw_u8[qy0:qy1, qx0:qx1])
    top_r = make_dark_comp(arr_clean_full[qy0:qy1, qx0:qx1])
    bot_l = make_alpha_map(raw_u8[qy0:qy1, qx0:qx1])
    bot_r = make_alpha_map(arr_clean_full[qy0:qy1, qx0:qx1])

    sep_v = np.full((top_l.shape[0], 4, 3), [70, 90, 120], dtype=np.uint8)
    top_row = np.concatenate([top_l, sep_v, top_r], axis=1)
    bot_row = np.concatenate([bot_l, sep_v, bot_r], axis=1)
    sep_h = np.full((4, top_row.shape[1], 3), [70, 90, 120], dtype=np.uint8)
    qa_sheet = np.concatenate([top_row, sep_h, bot_row], axis=0)
    qa_path = os.path.join(QA_DIR, f"edge_compare_{spec['key']}.png")
    Image.fromarray(qa_sheet, mode="RGB").save(qa_path, optimize=True)

    removed_stray = int(((a_raw > 0) & (arr_clean_full[..., 3] == 0)).sum())
    clean_low_px = int(((arr_clean_full[..., 3] > 0) & (arr_clean_full[..., 3] <= 40)).sum())
    clean_semi_px = int(((arr_clean_full[..., 3] > 0) & (arr_clean_full[..., 3] < 250)).sum())

    stats = {
        "key": spec["key"],
        "rawFile": f"assets-source/outdoor_v3/props_raw/{spec['raw']}",
        "cleanFile": f"public/scenes/outdoor_v3/props/{spec['out']}",
        "url": f"./scenes/outdoor_v3/props/{spec['out']}",
        "rawSize": [w, h],
        "rawBytes": os.path.getsize(raw_path),
        "cleanSize": [int(cropped.shape[1]), int(cropped.shape[0])],
        "cleanBytes": os.path.getsize(out_path),
        "cleanKB": round(os.path.getsize(out_path) / 1024.0, 2),
        "aspect": round(float(cropped.shape[1]) / max(1.0, float(cropped.shape[0])), 4),
        "cropBbox": [x0, y0, x1, y1],
        "bottomMarginFrac": round(bottom_margin_frac, 4),
        "centerXFrac": round(center_x_frac, 4),
        "strayPixelsRemoved": removed_stray,
        "rawLowAlphaPx": raw_low_px,
        "cleanLowAlphaPx": clean_low_px,
        "rawSemiAlphaPx": raw_semi_px,
        "cleanSemiAlphaPx": clean_semi_px,
        "qaCompareImage": qa_path,
    }
    print(
        f"[{spec['key']}] {w}x{h} ({stats['rawBytes']//1024}KB) -> "
        f"{stats['cleanSize'][0]}x{stats['cleanSize'][1]} ({stats['cleanKB']}KB) | "
        f"removedStray={removed_stray}px | lowAlpha {raw_low_px}->{clean_low_px}"
    )
    return stats


def main():
    manifest = {}
    for spec in ASSETS:
        manifest[spec["key"]] = clean_single_asset(spec)
    manifest_path = os.path.join(OUT_DIR, "manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(f"\nSaved cleaned PNG props manifest -> {manifest_path}")


if __name__ == "__main__":
    main()

