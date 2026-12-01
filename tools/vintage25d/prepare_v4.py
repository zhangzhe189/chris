"""V4 Engineering Integration & Feature Extraction Pipeline for Vintage Noel 2.5D Cabin (Desktop + Mobile).

Strictly preserves the approved V4 Natural Lived-In Desktop & Mobile Masters with ZERO color
re-grading or synthetic ornament addition:
1. Firebox Cavity Cleanplates (Desktop & Mobile): Removes ONLY the frozen painted bright upper
   flames inside each arched stone hearth opening (strictly protecting the leather armchair,
   knitted stockings, wrought-iron screen/grate & charred oak logs), replacing them with authentic
   recessed soot firebrick so our real-time procedural fire burns organically with ZERO ghosting!
2. Precision RGBA Window Mullion Occlusion (`cabin_desktop_mullions.webp` & `cabin_mobile_mullions.webp`):
   Extracts razor-sharp wooden mullions, emerald velvet curtains, brass desk lamp, frame/berries & sill.
3. Seamless Inpainted Classic Moonlit Vistas (`outdoor_moonlit_vista.webp` & `outdoor_mobile_moonlit.webp`):
   Inpainted mullion-free original V4 snowy pine forest panes so subtle 2.5D window parallax never
   shows dark mullion double-shadows.
4. Authentic V4 Tree Fairy Light Extraction (Desktop & Mobile): Detects exact normalized (x, y, r, s, w)
   of the actual fairy lights painted on BOTH V4 trees and emits `v4SceneFeatures.ts`.
"""
import json
import math
import os
import bpy
import numpy as np

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SRC_V4 = os.path.join(REPO_ROOT, "assets-source", "vintage25d", "v4")
PUB_DIR = os.path.join(REPO_ROOT, "public", "scenes", "vintage25d")
TS_OUT = os.path.join(REPO_ROOT, "src", "components", "cabin25d", "v4SceneFeatures.ts")
SCRATCH_DIR = r"C:\Users\zhangzhe\.gemini\antigravity\brain\d8d84173-2197-4143-b9fd-a66b1f13a250\scratch"

WINDOW_CROP_DESKTOP = (0.78, 0.00, 1.00, 0.58)
WINDOW_CROP_MOBILE = (0.73, 0.09, 1.00, 0.48)

# Pixel-calibrated on calib_v4_desktop_grid.png (1376x768)
FIREBOX_CAVITY_POLY_DESKTOP = [
    (0.270, 0.517),
    (0.296, 0.525),
    (0.314, 0.548),
    (0.322, 0.580),
    (0.322, 0.720),
    (0.270, 0.730),
    # Leather armchair armrest silhouette (hugging exact brown leather edge!)
    (0.275, 0.675),
    (0.265, 0.648),
    (0.246, 0.639),
    (0.222, 0.640),
    (0.220, 0.570),
    (0.238, 0.532),
]

TREE_FOLIAGE_POLY_DESKTOP = [
    (0.533, 0.118),
    (0.576, 0.195),
    (0.620, 0.340),
    (0.668, 0.540),
    (0.664, 0.678),
    (0.592, 0.720),
    (0.478, 0.712),
    (0.402, 0.660),
    (0.402, 0.565),
    (0.448, 0.355),
    (0.490, 0.195),
]

# Pixel-calibrated on calib_v4_mobile_grid.png (576x1024)
# Strictly traces inside the dark fireplace screen arch while respecting cream stocking toe & knit blanket!
FIREBOX_CAVITY_POLY_MOBILE = [
    (0.000, 0.456),
    (0.068, 0.453),
    (0.096, 0.464),
    (0.132, 0.464),
    (0.168, 0.457),
    (0.214, 0.467),
    (0.236, 0.486),
    (0.238, 0.586),
    (0.172, 0.592),
    (0.126, 0.578),
    (0.064, 0.572),
    (0.000, 0.571),
]

TREE_FOLIAGE_POLY_MOBILE = [
    (0.556, 0.218),
    (0.618, 0.296),
    (0.666, 0.392),
    (0.722, 0.495),
    (0.692, 0.585),
    (0.584, 0.596),
    (0.446, 0.593),
    (0.356, 0.564),
    (0.366, 0.482),
    (0.432, 0.375),
    (0.496, 0.286),
]


def load_rgba_topdown(filepath: str) -> np.ndarray:
    img = bpy.data.images.load(filepath, check_existing=False)
    w, h = img.size[0], img.size[1]
    arr = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(arr)
    bpy.data.images.remove(img)
    return arr.reshape((h, w, 4))[::-1].copy()


def save_webp_from_topdown(arr: np.ndarray, out_path: str, quality: int = 88, rgba: bool = False) -> int:
    h, w, _ = arr.shape
    flipped = np.clip(arr[::-1], 0.0, 1.0).astype(np.float32)
    img = bpy.data.images.new(os.path.basename(out_path), width=w, height=h, alpha=rgba)
    img.pixels.foreach_set(flipped.ravel())

    scene = bpy.context.scene
    scene.render.image_settings.file_format = "WEBP"
    scene.render.image_settings.color_mode = "RGBA" if rgba else "RGB"
    scene.render.image_settings.quality = quality
    img.save_render(out_path, scene=scene)
    bpy.data.images.remove(img)
    return os.path.getsize(out_path)


def save_png_from_topdown(arr: np.ndarray, out_path: str, rgba: bool = False) -> None:
    h, w, _ = arr.shape
    flipped = np.clip(arr[::-1], 0.0, 1.0).astype(np.float32)
    img = bpy.data.images.new(os.path.basename(out_path), width=w, height=h, alpha=rgba)
    img.pixels.foreach_set(flipped.ravel())

    scene = bpy.context.scene
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA" if rgba else "RGB"
    img.save_render(out_path, scene=scene)
    bpy.data.images.remove(img)


def resize_topdown(arr: np.ndarray, target_w: int, target_h: int) -> np.ndarray:
    h, w, _ = arr.shape
    if w == target_w and h == target_h:
        return arr
    img = bpy.data.images.new("TmpResize", width=w, height=h, alpha=True)
    img.pixels.foreach_set(arr[::-1].ravel())
    img.scale(target_w, target_h)
    out = np.empty(target_w * target_h * 4, dtype=np.float32)
    img.pixels.foreach_get(out)
    bpy.data.images.remove(img)
    return out.reshape((target_h, target_w, 4))[::-1].copy()


def box_blur_2d(arr2d: np.ndarray, radius: int = 1) -> np.ndarray:
    if radius <= 0:
        return arr2d
    pad = np.pad(arr2d, ((0, 0), (radius, radius)), mode="edge")
    cs = np.cumsum(np.pad(pad, ((0, 0), (1, 0)), mode="constant"), axis=1)
    horiz = (cs[:, 2 * radius + 1 :] - cs[:, : -(2 * radius + 1)]) / float(2 * radius + 1)
    pad2 = np.pad(horiz, ((radius, radius), (0, 0)), mode="edge")
    cs2 = np.cumsum(np.pad(pad2, ((1, 0), (0, 0)), mode="constant"), axis=0)
    vert = (cs2[2 * radius + 1 :, :] - cs2[: -(2 * radius + 1), :]) / float(2 * radius + 1)
    return vert.astype(np.float32)


def point_in_poly_mask(H: int, W: int, poly_norm: list[tuple[float, float]]) -> np.ndarray:
    yy, xx = np.mgrid[0:H, 0:W]
    nx = (xx + 0.5) / W
    ny = (yy + 0.5) / H
    inside = np.zeros((H, W), dtype=bool)
    n = len(poly_norm)
    for i in range(n):
        ax, ay = poly_norm[i]
        bx, by = poly_norm[(i + 1) % n]
        cond = ((ay > ny) != (by > ny)) & (nx < (bx - ax) * (ny - ay) / (by - ay + 1e-12) + ax)
        inside ^= cond
    return inside


def point_to_seg_dist(
    nx: np.ndarray,
    ny: np.ndarray,
    p0: tuple[float, float],
    p1: tuple[float, float],
    aspect: float,
) -> np.ndarray:
    x0, y0 = p0[0] * aspect, p0[1]
    x1, y1 = p1[0] * aspect, p1[1]
    px, py = nx * aspect, ny
    dx, dy = x1 - x0, y1 - y0
    l2 = dx * dx + dy * dy + 1e-12
    t = np.clip(((px - x0) * dx + (py - y0) * dy) / l2, 0.0, 1.0)
    return np.hypot(px - (x0 + t * dx), py - (y0 + t * dy))


def interp_x_of_y(ny: np.ndarray, pts: list[tuple[float, float]]) -> np.ndarray:
    return np.interp(ny, [p[1] for p in pts], [p[0] for p in pts]).astype(np.float32)


def interp_y_of_x(nx: np.ndarray, pts: list[tuple[float, float]]) -> np.ndarray:
    return np.interp(nx, [p[0] for p in pts], [p[1] for p in pts]).astype(np.float32)


def prepare_firebox_cleanplate(
    full_img: np.ndarray,
    poly_norm: list[tuple[float, float]],
    log_cut_y: float,
    ember_top_y: float,
    ember_bot_y: float,
    arch_top_y: float,
    center_x: float,
    half_width_x: float,
    preserve_iron_bars: bool = False,
) -> np.ndarray:
    """Replaces ONLY the frozen painted bright upper flames inside the stone hearth opening
    with realistic dark soot-stained recessed firebrick + warm ember base, while preserving
    the stone arch, foreground furniture/stockings, dark charred oak logs & wrought-iron grate!"""
    out = full_img.copy()
    H, W, _ = out.shape
    rgb = out[:, :, :3]
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    yy, xx = np.mgrid[0:H, 0:W]
    nx = (xx + 0.5) / W
    ny = (yy + 0.5) / H

    cavity = point_in_poly_mask(H, W, poly_norm)
    cavity_soft = box_blur_2d(cavity.astype(np.float32), radius=2)
    cavity_soft = np.where(cavity, cavity_soft, 0.0)

    upper_cavity_w = np.clip((log_cut_y - ny) / 0.032, 0.0, 1.0)
    bright_lick = np.clip((lum - 0.36) / 0.16, 0.0, 1.0) * np.clip((ember_bot_y - ny) / 0.025, 0.0, 1.0)
    bright_lick = box_blur_2d(bright_lick.astype(np.float32), radius=2)
    replace_w = np.clip(cavity_soft * np.maximum(upper_cavity_w, bright_lick), 0.0, 1.0)

    if preserve_iron_bars:
        # Preserve very dark vertical iron screen bars / handles in front of the fire cavity
        is_dark_iron = lum < 0.095
        replace_w = np.where(is_dark_iron, replace_w * 0.25, replace_w)

    brick_row = ny * 66.0
    row_idx = np.floor(brick_row)
    brick_col = (nx * 44.0) + (row_idx % 2) * 0.5
    mortar_h = np.abs(brick_row - np.round(brick_row)) < 0.065
    mortar_v = np.abs(brick_col - np.round(brick_col)) < 0.055
    is_mortar = (mortar_h | mortar_v).astype(np.float32)

    brick_seed = np.sin(row_idx * 12.9898 + np.floor(brick_col) * 78.233) * 43758.5453
    brick_var = (brick_seed - np.floor(brick_seed)) * 0.020
    px_seed = np.sin(xx * 0.613 + yy * 0.887) * 43758.5453
    grain = ((px_seed - np.floor(px_seed)) - 0.5) * 0.010

    bottom_warm = np.exp(-((np.maximum(0.0, ember_bot_y - ny)) / 0.088) ** 1.55)
    horiz_center = np.exp(-((nx - center_x) / max(0.02, half_width_x)) ** 2)
    ember_ambient = bottom_warm * (0.42 + 0.58 * horiz_center)

    brick_r = 0.062 + 0.145 * ember_ambient + brick_var + grain - 0.018 * is_mortar
    brick_g = 0.032 + 0.056 * ember_ambient + brick_var * 0.6 + grain * 0.6 - 0.012 * is_mortar
    brick_b = 0.020 + 0.018 * ember_ambient + brick_var * 0.4 + grain * 0.4 - 0.008 * is_mortar

    arch_rim_shade = np.clip((ny - arch_top_y) / 0.030, 0.35, 1.0)
    wall_shade = (0.68 + 0.32 * np.clip(1.0 - np.abs(nx - center_x) / max(0.02, half_width_x * 1.15), 0.0, 1.0)) * arch_rim_shade
    brick_rgb = np.stack([brick_r * wall_shade, brick_g * wall_shade, brick_b * wall_shade], axis=-1)
    brick_rgb = np.clip(brick_rgb, 0.012, 0.32)

    out[:, :, :3] = rgb * (1.0 - replace_w[:, :, None]) + brick_rgb * replace_w[:, :, None]

    ember_zone = cavity & (ny >= ember_top_y) & (ny <= ember_bot_y) & (lum > 0.40)
    ember_soft = box_blur_2d(ember_zone.astype(np.float32), radius=2) * cavity_soft
    cooled_ember = np.stack(
        [
            np.clip(out[:, :, 0] * 0.66, 0.0, 0.52),
            np.clip(out[:, :, 1] * 0.36, 0.0, 0.20),
            np.clip(out[:, :, 2] * 0.18, 0.0, 0.07),
        ],
        axis=-1,
    )
    out[:, :, :3] = out[:, :, :3] * (1.0 - ember_soft[:, :, None] * 0.88) + cooled_ember * (ember_soft[:, :, None] * 0.88)
    return out


def build_v4_mullions_and_moonlit_vista(
    full_img: np.ndarray,
    crop_norm: tuple[float, float, float, float],
    spec: dict,
) -> tuple[np.ndarray, np.ndarray]:
    """Builds BOTH razor-sharp RGBA window mullions/curtain/lamp occlusion overlay AND
    seamless mullion-free inpainted Classic Moonlit Winter Vista."""
    H, W, _ = full_img.shape
    aspect = W / float(H)
    x0, y0, x1, y1 = crop_norm
    px0, px1 = int(round(x0 * W)), int(round(x1 * W))
    py0, py1 = int(round(y0 * H)), int(round(y1 * H))
    crop = full_img[py0:py1, px0:px1].copy()
    ch, cw, _ = crop.shape

    yy, xx = np.mgrid[0:ch, 0:cw]
    nx = (px0 + xx + 0.5) / W
    ny = (py0 + yy + 0.5) / H

    left_bound = interp_x_of_y(ny, spec["curtain_edge"])
    top_bound = interp_y_of_x(nx, spec["top_header"])
    bottom_bound = interp_y_of_x(nx, spec["bottom_sill"])
    if isinstance(spec["right_jamb"], list):
        right_bound = interp_x_of_y(ny, spec["right_jamb"])
    else:
        right_bound = np.full_like(nx, float(spec["right_jamb"]))

    in_aperture = (nx > left_bound) & (nx < right_bound) & (ny > top_bound) & (ny < bottom_bound)

    r, g, b = crop[:, :, 0], crop[:, :, 1], crop[:, :, 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    in_bar_corridor = np.zeros((ch, cw), dtype=bool)
    for (p0, p1, half_thick) in spec["mullion_bars"]:
        in_bar_corridor |= point_to_seg_dist(nx, ny, p0, p1, aspect) <= half_thick
    is_mullion = in_bar_corridor & (lum < 0.38) & (r >= b - 0.042)

    fg_protect = np.zeros((ch, cw), dtype=bool)
    for box_key in ("lamp_box", "frame_box", "books_box", "berry_box"):
        if box_key not in spec:
            continue
        bx0, by0, bx1, by1 = spec[box_key]
        in_box = (nx >= bx0) & (nx <= bx1) & (ny >= by0) & (ny <= by1)
        if box_key == "berry_box":
            fg_protect |= in_box & ((r > b + 0.025) | (g > b + 0.015) | (lum < 0.28))
        else:
            fg_protect |= in_box & ((r > b + 0.032) | (lum < 0.26))

    glass = in_aperture & (~is_mullion) & (~fg_protect)
    alpha = 1.0 - box_blur_2d(glass.astype(np.float32), radius=1)
    alpha = np.where(in_aperture, alpha, 1.0)
    mullions_rgba = crop.copy()
    mullions_rgba[:, :, 3] = np.clip(alpha, 0.0, 1.0)

    # Erode glass mask before inpainting so dark wood bar borders never bleed into sky/trees
    erode_r = 4 if W < 800 else 5
    valid_glass = box_blur_2d(glass.astype(np.float32), radius=erode_r) > 0.92
    vista = crop[:, :, :3].copy()
    known = valid_glass.astype(np.float32)
    work = vista * known[:, :, None]
    w_map = known.copy()
    for rad in (14, 9, 6, 4, 2, 1):
        for _ in range(9):
            num_r = box_blur_2d(work[:, :, 0], radius=rad)
            num_g = box_blur_2d(work[:, :, 1], radius=rad)
            num_b = box_blur_2d(work[:, :, 2], radius=rad)
            den = box_blur_2d(w_map, radius=rad)
            filled = np.stack([num_r, num_g, num_b], axis=-1) / np.maximum(den[:, :, None], 1e-5)
            has_fill = (den > 1e-4) & (~valid_glass)
            work = np.where(has_fill[:, :, None], filled, work)
            w_map = np.where(has_fill, 1.0, w_map)
            work = np.where(valid_glass[:, :, None], vista, work)
            w_map = np.where(valid_glass, 1.0, w_map)

    moonlit_rgba = np.ones((ch, cw, 4), dtype=np.float32)
    moonlit_rgba[:, :, :3] = np.clip(work, 0.0, 1.0)
    return mullions_rgba, moonlit_rgba


def extract_real_v4_tree_lights(
    full_img: np.ndarray,
    poly_norm: list[tuple[float, float]],
    label: str,
    min_sep_px: float = 13.5,
    max_bulbs: int = 118,
) -> list[dict]:
    """Detects actual warm-white fairy light bulbs directly from the approved V4 artwork."""
    H, W, _ = full_img.shape
    rgb = full_img[:, :, :3]
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    tree_mask = point_in_poly_mask(H, W, poly_norm)
    bg_rad = 5 if W < 800 else 7
    local_bg = box_blur_2d(lum, radius=bg_rad)
    local_contrast = lum - local_bg
    lum_s = box_blur_2d(lum, radius=1)

    is_bulb_cand = (
        tree_mask
        & (lum_s > 0.48)
        & (local_contrast > 0.13)
        & (r > 0.60)
        & (g > 0.44)
        & (r >= b + 0.04)
    )

    cand_ys, cand_xs = np.where(is_bulb_cand)
    scores = lum_s[cand_ys, cand_xs] * 0.6 + local_contrast[cand_ys, cand_xs] * 0.8
    order = np.argsort(-scores)

    selected: list[dict] = []
    patch_r = 4 if W < 800 else 5

    for idx in order:
        cy = int(cand_ys[idx])
        cx = int(cand_xs[idx])
        if cy < 8 or cy >= H - 8 or cx < 8 or cx >= W - 8:
            continue

        patch = lum[cy - patch_r : cy + patch_r + 1, cx - patch_r : cx + patch_r + 1]
        bright_frac = float(np.mean(patch > (lum[cy, cx] * 0.78)))
        if bright_frac > 0.44:
            continue

        too_close = False
        for s in selected:
            dx = cx - s["_px"]
            dy = cy - s["_py"]
            if dx * dx + dy * dy < min_sep_px * min_sep_px:
                too_close = True
                break
        if too_close:
            continue

        pr, pg, pb = float(r[cy, cx]), float(g[cy, cx]), float(b[cy, cx])
        warmth = max(0.0, min(1.0, (pr - pb - 0.14) / 0.34))
        strength = max(0.45, min(1.0, float(local_contrast[cy, cx] / 0.40)))
        radius_norm = (0.0018 if W < 800 else 0.0020) + 0.0012 * min(1.0, bright_frac / 0.32)

        selected.append(
            {
                "x": round((cx + 0.5) / W, 4),
                "y": round((cy + 0.5) / H, 4),
                "r": round(radius_norm, 5),
                "s": round(strength, 3),
                "w": round(warmth, 3),
                "_px": cx,
                "_py": cy,
            }
        )
        if len(selected) >= max_bulbs:
            break

    selected.sort(key=lambda p: (p["y"], p["x"]))
    print(f"[V4 {label}] Extracted {len(selected)} genuine existing tree fairy lights")
    return selected


def plot_qa_detected_lights(full_img: np.ndarray, bulbs: list[dict], out_path: str) -> None:
    vis = full_img.copy()
    H, W, _ = vis.shape
    ring_r0, ring_r1 = (2.6, 3.9) if W < 800 else (3.4, 4.8)
    for b in bulbs:
        cx, cy = b["_px"], b["_py"]
        for dy in range(-5, 6):
            for dx in range(-5, 6):
                d = math.hypot(dx, dy)
                if ring_r0 <= d <= ring_r1:
                    y, x = cy + dy, cx + dx
                    if 0 <= y < H and 0 <= x < W:
                        vis[y, x, 0] = 0.15
                        vis[y, x, 1] = 0.96
                        vis[y, x, 2] = 0.98
    save_png_from_topdown(vis, out_path, rgba=False)


def emit_ts_features(
    desk_bulbs: list[dict],
    mob_bulbs: list[dict],
    has_dedicated_mobile: bool,
) -> None:
    clean_desk = [{"x": b["x"], "y": b["y"], "r": b["r"], "s": b["s"], "w": b["w"]} for b in desk_bulbs]
    clean_mob = [{"x": b["x"], "y": b["y"], "r": b["r"], "s": b["s"], "w": b["w"]} for b in mob_bulbs]

    ts = f"""/**
 * Auto-extracted real scene coordinates for Vintage Noel V4 (Desktop 1376x768 & Mobile 576x1024).
 * Generated by `tools/vintage25d/prepare_v4.py` directly from approved V4 masters.
 * Every fairy-light coordinate sits directly on an actual bulb painted in the V4 artwork.
 */
import type {{ NormalizedPoint }} from './types';

export interface ExtractedTreeBulb {{
  x: number;
  y: number;
  r: number;
  s: number;
  w: number;
}}

export interface CabinCandleAnchor {{
  id: string;
  x: number;
  y: number;
  scale: number;
  haloR: number;
}}

export interface CabinVariantSceneFeatures {{
  fireboxCrop: {{ x0: number; y0: number; x1: number; y1: number }};
  fireboxBounds: {{
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    logLineY: number;
    centerX: number;
    centerY: number;
  }};
  fireboxCavity: NormalizedPoint[];
  emberSpanX: [number, number];
  emberSpanY: [number, number];
  treeCrop: {{ x0: number; y0: number; x1: number; y1: number }};
  treeBulbs: ExtractedTreeBulb[];
  starTopper: {{ x: number; y: number }} | null;
  candles: CabinCandleAnchor[];
  cocoaSteam: {{ x: number; y: number; rimWidth: number; riseH: number }};
  dustZones: {{
    hearth: {{ x0: number; x1: number; y0: number; y1: number }};
    lamp: {{ x0: number; x1: number; y0: number; y1: number }};
  }};
}}

export const V4_HAS_DEDICATED_MOBILE_ART = {str(has_dedicated_mobile).lower()};

export const V4_FIREBOX_CAVITY_DESKTOP: NormalizedPoint[] = {json.dumps([[round(p[0], 4), round(p[1], 4)] for p in FIREBOX_CAVITY_POLY_DESKTOP])};
export const V4_FIREBOX_CAVITY_MOBILE: NormalizedPoint[] = {json.dumps([[round(p[0], 4), round(p[1], 4)] for p in FIREBOX_CAVITY_POLY_MOBILE])};

export const V4_FIREBOX_BOUNDS_DESKTOP = {{
  x0: 0.218,
  y0: 0.516,
  x1: 0.324,
  y1: 0.732,
  logLineY: 0.692,
  centerX: 0.276,
  centerY: 0.635,
}} as const;

export const V4_CANDLES_DESKTOP: CabinCandleAnchor[] = [
  {{ id: 'side-table-votive', x: 0.1032, y: 0.8585, scale: 1.0, haloR: 0.036 }},
  {{ id: 'bookcase-left', x: 0.4050, y: 0.2955, scale: 0.52, haloR: 0.019 }},
  {{ id: 'bookcase-right-upper', x: 0.6790, y: 0.2640, scale: 0.54, haloR: 0.020 }},
  {{ id: 'bookcase-right-lower', x: 0.6848, y: 0.4780, scale: 0.52, haloR: 0.019 }},
];

export const V4_COCOA_STEAM_ORIGIN_DESKTOP = {{
  x: 0.1315,
  y: 0.7840,
  rimWidth: 0.024,
}} as const;

export const V4_STAR_TOPPER_DESKTOP = {{
  x: 0.5335,
  y: 0.0885,
}} as const;

export const V4_TREE_BULBS_DESKTOP: ExtractedTreeBulb[] = {json.dumps(clean_desk, separators=(',', ':'))};
export const V4_TREE_BULBS_MOBILE: ExtractedTreeBulb[] = {json.dumps(clean_mob, separators=(',', ':'))};

export const V4_SCENE_FEATURES: Record<'desktop' | 'mobile', CabinVariantSceneFeatures> = {{
  desktop: {{
    fireboxCrop: {{ x0: 0.205, y0: 0.495, x1: 0.340, y1: 0.745 }},
    fireboxBounds: V4_FIREBOX_BOUNDS_DESKTOP,
    fireboxCavity: V4_FIREBOX_CAVITY_DESKTOP,
    emberSpanX: [0.258, 0.314],
    emberSpanY: [0.684, 0.720],
    treeCrop: {{ x0: 0.380, y0: 0.045, x1: 0.690, y1: 0.745 }},
    treeBulbs: V4_TREE_BULBS_DESKTOP,
    starTopper: V4_STAR_TOPPER_DESKTOP,
    candles: V4_CANDLES_DESKTOP,
    cocoaSteam: {{ x: 0.1315, y: 0.7840, rimWidth: 0.024, riseH: 0.084 }},
    dustZones: {{
      hearth: {{ x0: 0.16, x1: 0.40, y0: 0.44, y1: 0.78 }},
      lamp: {{ x0: 0.72, x1: 0.91, y0: 0.36, y1: 0.60 }},
    }},
  }},
  mobile: {{
    fireboxCrop: {{ x0: 0.000, y0: 0.435, x1: 0.258, y1: 0.608 }},
    fireboxBounds: {{
      x0: 0.000,
      y0: 0.452,
      x1: 0.242,
      y1: 0.592,
      logLineY: 0.556,
      centerX: 0.095,
      centerY: 0.525,
    }},
    fireboxCavity: V4_FIREBOX_CAVITY_MOBILE,
    emberSpanX: [0.015, 0.168],
    emberSpanY: [0.548, 0.576],
    treeCrop: {{ x0: 0.335, y0: 0.205, x1: 0.745, y1: 0.615 }},
    treeBulbs: V4_TREE_BULBS_MOBILE,
    starTopper: null,
    candles: [
      {{ id: 'side-table-votive', x: 0.036, y: 0.824, scale: 1.0, haloR: 0.032 }},
      {{ id: 'mantel-lantern', x: 0.020, y: 0.244, scale: 0.72, haloR: 0.026 }},
      {{ id: 'mantel-candle-left', x: 0.296, y: 0.238, scale: 0.62, haloR: 0.020 }},
      {{ id: 'mantel-candle-right', x: 0.327, y: 0.231, scale: 0.68, haloR: 0.022 }},
    ],
    cocoaSteam: {{ x: 0.196, y: 0.786, rimWidth: 0.056, riseH: 0.068 }},
    dustZones: {{
      hearth: {{ x0: 0.02, x1: 0.36, y0: 0.40, y1: 0.66 }},
      lamp: {{ x0: 0.74, x1: 0.96, y0: 0.36, y1: 0.56 }},
    }},
  }},
}};
"""
    with open(TS_OUT, "w", encoding="utf-8") as f:
        f.write(ts)
    print(f"[V4] Wrote dual-variant TypeScript scene features to {TS_OUT}")


def main() -> None:
    os.makedirs(PUB_DIR, exist_ok=True)
    os.makedirs(SCRATCH_DIR, exist_ok=True)

    desk_master_path = os.path.join(SRC_V4, "cabin_desktop_master.jpg")
    mob_master_path = os.path.join(SRC_V4, "cabin_mobile_master.jpg")
    out_aurora_path = os.path.join(SRC_V4, "outdoor_aurora_vista.jpg")
    has_dedicated_mobile = os.path.exists(mob_master_path)

    desk_raw = load_rgba_topdown(desk_master_path)
    out_raw = load_rgba_topdown(out_aurora_path)
    desk_h, desk_w = desk_raw.shape[0], desk_raw.shape[1]

    # --- DESKTOP V4 PIPELINE ---
    desk_bulbs = extract_real_v4_tree_lights(desk_raw, TREE_FOLIAGE_POLY_DESKTOP, "desktop", min_sep_px=13.5, max_bulbs=118)
    desk_clean = prepare_firebox_cleanplate(
        desk_raw,
        FIREBOX_CAVITY_POLY_DESKTOP,
        log_cut_y=0.680,
        ember_top_y=0.660,
        ember_bot_y=0.726,
        arch_top_y=0.516,
        center_x=0.275,
        half_width_x=0.052,
        preserve_iron_bars=False,
    )
    desktop_v4_window_spec = {
        "curtain_edge": [(0.844, 0.00), (0.836, 0.10), (0.822, 0.22), (0.812, 0.34), (0.814, 0.56)],
        "top_header": [(0.78, 0.080), (0.840, 0.036), (0.900, 0.000), (1.00, 0.000)],
        "right_jamb": 0.986,
        "bottom_sill": [(0.78, 0.515), (0.814, 0.520), (0.900, 0.538), (0.988, 0.553), (1.00, 0.556)],
        "mullion_bars": [
            ((0.865, 0.014), (0.865, 0.538), 0.0072),
            ((0.918, 0.000), (0.918, 0.548), 0.0074),
            ((0.832, 0.142), (0.988, 0.028), 0.0095),
            ((0.822, 0.281), (0.988, 0.214), 0.0075),
            ((0.815, 0.415), (0.988, 0.399), 0.0075),
        ],
        "lamp_box": (0.785, 0.402, 0.858, 0.565),
        "frame_box": (0.842, 0.518, 0.884, 0.580),
        "books_box": (0.964, 0.490, 1.000, 0.580),
    }
    desk_mull, desk_moonlit = build_v4_mullions_and_moonlit_vista(
        desk_raw, WINDOW_CROP_DESKTOP, desktop_v4_window_spec
    )
    out_aurora = resize_topdown(out_raw, 640, 860)
    out_aurora[:, :, :3] = np.clip(np.power(np.clip(out_aurora[:, :, :3], 1e-5, 1.0), 0.97), 0.0, 1.0)
    desk_lite = resize_topdown(desk_clean, 1024, int(round(1024 * desk_h / desk_w)))

    sizes = {}
    sizes["cabin_desktop_base.webp"] = save_webp_from_topdown(desk_clean, os.path.join(PUB_DIR, "cabin_desktop_base.webp"), quality=88, rgba=False)
    sizes["cabin_desktop_lite.webp"] = save_webp_from_topdown(desk_lite, os.path.join(PUB_DIR, "cabin_desktop_lite.webp"), quality=80, rgba=False)
    sizes["cabin_desktop_mullions.webp"] = save_webp_from_topdown(desk_mull, os.path.join(PUB_DIR, "cabin_desktop_mullions.webp"), quality=88, rgba=True)
    sizes["outdoor_moonlit_vista.webp"] = save_webp_from_topdown(desk_moonlit, os.path.join(PUB_DIR, "outdoor_moonlit_vista.webp"), quality=86, rgba=False)
    sizes["outdoor_aurora_vista.webp"] = save_webp_from_topdown(out_aurora, os.path.join(PUB_DIR, "outdoor_aurora_vista.webp"), quality=85, rgba=False)

    # --- MOBILE V4 PIPELINE ---
    mob_bulbs: list[dict] = []
    mob_w, mob_h = desk_w, desk_h
    if has_dedicated_mobile:
        mob_raw = load_rgba_topdown(mob_master_path)
        mob_h, mob_w = mob_raw.shape[0], mob_raw.shape[1]

        mob_bulbs = extract_real_v4_tree_lights(
            mob_raw, TREE_FOLIAGE_POLY_MOBILE, "mobile", min_sep_px=8.8, max_bulbs=92
        )
        mob_clean = prepare_firebox_cleanplate(
            mob_raw,
            FIREBOX_CAVITY_POLY_MOBILE,
            log_cut_y=0.546,
            ember_top_y=0.534,
            ember_bot_y=0.580,
            arch_top_y=0.453,
            center_x=0.088,
            half_width_x=0.115,
            preserve_iron_bars=True,
        )
        mobile_v4_window_spec = {
            "curtain_edge": [(0.774, 0.09), (0.770, 0.15), (0.768, 0.25), (0.768, 0.36), (0.766, 0.48)],
            "top_header": [
                (0.730, 0.150),
                (0.768, 0.141),
                (0.815, 0.125),
                (0.875, 0.115),
                (0.935, 0.113),
                (1.000, 0.122),
            ],
            "right_jamb": [(0.938, 0.10), (0.950, 0.18), (0.968, 0.28), (0.980, 0.38), (0.986, 0.48)],
            "bottom_sill": [(0.730, 0.450), (0.850, 0.450), (1.000, 0.450)],
            "mullion_bars": [
                ((0.810, 0.124), (0.805, 0.452), 0.0046),
                ((0.873, 0.115), (0.869, 0.452), 0.0048),
                ((0.946, 0.113), (0.944, 0.452), 0.0048),
                ((0.768, 0.206), (0.966, 0.190), 0.0046),
                ((0.766, 0.281), (0.976, 0.273), 0.0076),
                ((0.766, 0.365), (0.986, 0.362), 0.0048),
            ],
            "lamp_box": (0.802, 0.368, 0.934, 0.480),
            "berry_box": (0.916, 0.380, 1.000, 0.480),
        }
        mob_mull, mob_moonlit = build_v4_mullions_and_moonlit_vista(
            mob_raw, WINDOW_CROP_MOBILE, mobile_v4_window_spec
        )
        mob_lite = resize_topdown(mob_clean, 432, int(round(432 * mob_h / mob_w)))

        sizes["cabin_mobile_base.webp"] = save_webp_from_topdown(mob_clean, os.path.join(PUB_DIR, "cabin_mobile_base.webp"), quality=88, rgba=False)
        sizes["cabin_mobile_lite.webp"] = save_webp_from_topdown(mob_lite, os.path.join(PUB_DIR, "cabin_mobile_lite.webp"), quality=80, rgba=False)
        sizes["cabin_mobile_mullions.webp"] = save_webp_from_topdown(mob_mull, os.path.join(PUB_DIR, "cabin_mobile_mullions.webp"), quality=88, rgba=True)
        sizes["outdoor_mobile_moonlit.webp"] = save_webp_from_topdown(mob_moonlit, os.path.join(PUB_DIR, "outdoor_mobile_moonlit.webp"), quality=86, rgba=False)

        # Mobile visual QA outputs
        mfy0, mfy1 = int(0.41 * mob_h), int(0.63 * mob_h)
        mfx0, mfx1 = 0, int(0.32 * mob_w)
        save_png_from_topdown(mob_clean[mfy0:mfy1, mfx0:mfx1], os.path.join(SCRATCH_DIR, "qa_v4_mob_firebox_clean.png"), rgba=False)

        test_bg = resize_topdown(out_aurora, mob_mull.shape[1], mob_mull.shape[0])[:, :, :3]
        ma = mob_mull[:, :, 3:4]
        comp_test = np.ones_like(mob_mull)
        comp_test[:, :, :3] = test_bg * (1.0 - ma) + mob_mull[:, :, :3] * ma
        save_png_from_topdown(comp_test, os.path.join(SCRATCH_DIR, "qa_v4_mob_mullions_test.png"), rgba=False)
        save_png_from_topdown(mob_moonlit, os.path.join(SCRATCH_DIR, "qa_v4_mob_moonlit_inpaint.png"), rgba=False)
        plot_qa_detected_lights(mob_raw, mob_bulbs, os.path.join(SCRATCH_DIR, "qa_v4_mob_detected_lights.png"))

    emit_ts_features(desk_bulbs, mob_bulbs, has_dedicated_mobile)

    manifest = {
        "revision": "v4-natural-lived-in",
        "nativeSizes": {
            "desktop": [desk_w, desk_h],
            "mobile": [mob_w, mob_h],
        },
        "hasDedicatedMobileArt": has_dedicated_mobile,
        "pendingAssets": [],
        "extractedTreeBulbs": {
            "desktop": len(desk_bulbs),
            "mobile": len(mob_bulbs),
        },
        "windowCrops": {
            "desktop": WINDOW_CROP_DESKTOP,
            "mobile": WINDOW_CROP_MOBILE,
        },
        "filesKB": {k: round(v / 1024.0, 1) for k, v in sizes.items()},
        "totalDesktopActiveKB": round(
            (
                sizes["cabin_desktop_base.webp"]
                + sizes["cabin_desktop_mullions.webp"]
                + sizes["outdoor_moonlit_vista.webp"]
            )
            / 1024.0,
            1,
        ),
        "totalMobileActiveKB": round(
            (
                sizes.get("cabin_mobile_base.webp", 0)
                + sizes.get("cabin_mobile_mullions.webp", 0)
                + sizes.get("outdoor_mobile_moonlit.webp", 0)
            )
            / 1024.0,
            1,
        )
        if has_dedicated_mobile
        else None,
    }
    with open(os.path.join(PUB_DIR, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print("[V4] Manifest:", json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
