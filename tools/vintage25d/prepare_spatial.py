"""Spatial 2.5D Experimental Asset Pipeline for Vintage Noel V4 Desktop (1376x768 -> HD 2048x1144).

Generates cleanly separated multi-depth RGBA layers, occlusion-inpainted room background,
and smooth continuous depth maps for Three.js Camera-Projected Spatial 2.5D rendering:
  1. `spatial_room_bg.webp` (RGBA): Continuous 3D Room Architecture Shell with:
     - Transparent window glass panes (alpha=0) so deep 3D winter world & snow parallax behind mullions
     - Clean soot-firebrick hearth cavity (ready for real Mantaflow looping fire video)
     - Seamlessly inpainted occlusion margins behind Layer 3 (armchair/table), Layer 2 (tree/teddy/gifts),
       and Layer 3b (right desk chair) using shelf-aligned bookcase cloning & texture-matched stone/rug fill!
  2. `spatial_room_depth.png` (16-bit/8-bit smooth continuous room depth map in [0..1]):
     - Encodes true architectural room perspective: back walnut bookcases (far), side walls & hearth,
       receding Persian rug floor, receding ceiling beams, right window wall & study desk.
  3. `spatial_chair_fg.webp` (RGBA) + `spatial_chair_depth.png`:
     - Separated foreground left leather armchair, chunky cable-knit blanket, plaid pillow, round side table,
       books, votive candle & hot cocoa mug with smooth 3D curved depth relief.
  4. `spatial_tree_fg.webp` (RGBA) + `spatial_tree_depth.png`:
     - Color-guided feathery pine-needle matte separating the Christmas tree, matte star, vintage teddy bear
       and 6 under-tree gifts from the recessed dark walnut bookcases, paired with a smooth 3D conical
       volumetric relief depth map (zero flat-cardboard cutout feel!).
  5. `spatial_deskchair_fg.webp` (RGBA):
     - Separated foreground right wooden desk chair & draped tartan throw framing the room symmetrically.

Does NOT modify any existing V4 assets or color grading! Outputs strictly under `public/scenes/vintage25d/spatial/`.
"""
import json
import math
import os
import bpy
import numpy as np

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SRC_V4 = os.path.join(REPO_ROOT, "assets-source", "vintage25d", "v4")
OUT_DIR = os.path.join(REPO_ROOT, "public", "scenes", "vintage25d", "spatial")
SCRATCH_DIR = r"C:\Users\zhangzhe\.gemini\antigravity\brain\d8d84173-2197-4143-b9fd-a66b1f13a250\scratch"

# Target spatial texture resolution (crisp 2K widescreen matching exact 1376:768 aspect ratio -> 2064x1152!)
SPATIAL_SCALE = 1.5

# ---------------------------------------------------------------------------
# PIXEL-CALIBRATED V4 DESKTOP SILHOUETTE POLYGONS (verified on calib_v4_desktop_grid.png)
# ---------------------------------------------------------------------------

# Layer 3: Foreground Left Armchair + Knit Blanket + Plaid Pillow + Foreground Round Side Table & Hot Cocoa
CHAIR_FG_POLY = [
    (0.000, 0.440),
    (0.042, 0.442),
    (0.072, 0.454),
    (0.095, 0.474),
    (0.125, 0.484),
    (0.150, 0.512),
    (0.168, 0.546),
    (0.188, 0.548),
    (0.194, 0.590),
    (0.206, 0.635),
    (0.246, 0.635),
    (0.268, 0.646),
    (0.278, 0.678),
    (0.276, 0.728),
    (0.282, 0.752),
    (0.278, 0.858),
    (0.289, 0.922),
    (0.296, 0.968),
    (0.260, 0.985),
    (0.186, 0.999),
    (0.000, 1.000),
]

# Layer 2: Christmas Tree + Star Topper + Teddy Bear + Under-Tree Gifts
TREE_CORE_POLY = [
    # Matte star topper
    (0.533, 0.044),
    (0.556, 0.072),
    (0.550, 0.108),
    # Right spruce branches (generous margin for color-guided feathery pine matting!)
    (0.594, 0.190),
    (0.632, 0.305),
    (0.658, 0.445),
    (0.684, 0.578),
    (0.675, 0.675),
    # Right kraft & green gift boxes
    (0.676, 0.725),
    (0.676, 0.822),
    (0.656, 0.848),
    (0.586, 0.872),
    (0.562, 0.854),
    (0.502, 0.862),
    # Teddy bear & left kraft gifts
    (0.470, 0.842),
    (0.402, 0.848),
    (0.352, 0.818),
    (0.350, 0.720),
    (0.376, 0.692),
    # Left spruce branches
    (0.390, 0.650),
    (0.392, 0.560),
    (0.422, 0.435),
    (0.448, 0.305),
    (0.486, 0.190),
    (0.516, 0.108),
    (0.510, 0.072),
]

# Tight inner solid core for teddy bear, gifts, ribbon & star (always alpha=1.0, never eroded by needle matting!)
TREE_SOLID_PROPS_POLY = [
    # Teddy bear + all 6 under-tree gift boxes
    (0.352, 0.722),
    (0.375, 0.684),
    (0.408, 0.666),
    (0.468, 0.666),
    (0.482, 0.708),
    (0.595, 0.710),
    (0.635, 0.696),
    (0.674, 0.715),
    (0.674, 0.818),
    (0.654, 0.845),
    (0.585, 0.868),
    (0.562, 0.848),
    (0.502, 0.858),
    (0.470, 0.838),
    (0.404, 0.844),
    (0.354, 0.814),
]

STAR_SOLID_POLY = [
    (0.533, 0.047),
    (0.556, 0.073),
    (0.548, 0.114),
    (0.533, 0.103),
    (0.518, 0.114),
    (0.511, 0.073),
]

# Layer 3b: Right Foreground Wooden Desk Chair + Folded Plaid Throw
DESKCHAIR_FG_POLY = [
    (0.682, 0.538),
    (0.742, 0.542),
    (0.755, 0.578),
    (0.764, 0.714),
    (0.842, 0.722),
    (0.862, 0.746),
    (0.858, 0.892),
    (0.846, 0.902),
    (0.822, 0.895),
    (0.816, 0.808),
    (0.768, 0.812),
    (0.758, 0.946),
    (0.740, 0.946),
    (0.728, 0.820),
    (0.698, 0.875),
    (0.680, 0.875),
    (0.674, 0.790),
    (0.674, 0.572),
]

FIREBOX_CAVITY_POLY = [
    (0.270, 0.517),
    (0.296, 0.525),
    (0.314, 0.548),
    (0.322, 0.580),
    (0.322, 0.720),
    (0.270, 0.730),
    (0.220, 0.730),
    (0.220, 0.570),
    (0.238, 0.532),
]


def load_rgba_topdown(filepath: str) -> np.ndarray:
    img = bpy.data.images.load(filepath, check_existing=False)
    w, h = img.size[0], img.size[1]
    arr = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(arr)
    bpy.data.images.remove(img)
    return arr.reshape((h, w, 4))[::-1].copy()


def save_webp_from_topdown(arr: np.ndarray, out_path: str, quality: int = 94, rgba: bool = False) -> int:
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


def save_png_from_topdown(arr: np.ndarray, out_path: str, rgba: bool = False) -> int:
    h, w, _ = arr.shape
    flipped = np.clip(arr[::-1], 0.0, 1.0).astype(np.float32)
    img = bpy.data.images.new(os.path.basename(out_path), width=w, height=h, alpha=rgba)
    img.pixels.foreach_set(flipped.ravel())
    scene = bpy.context.scene
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA" if rgba else "RGB"
    img.save_render(out_path, scene=scene)
    bpy.data.images.remove(img)
    return os.path.getsize(out_path)


def save_gray_png(gray2d: np.ndarray, out_path: str) -> int:
    h, w = gray2d.shape
    rgba = np.ones((h, w, 4), dtype=np.float32)
    g = np.clip(gray2d, 0.0, 1.0)
    rgba[:, :, 0] = g
    rgba[:, :, 1] = g
    rgba[:, :, 2] = g
    return save_png_from_topdown(rgba, out_path, rgba=False)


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


def _lanczos_weights_1d(src_len: int, dst_len: int, a: int = 3):
    scale = src_len / float(dst_len)
    support = a * max(1.0, scale)
    ksize = int(math.ceil(support)) * 2 + 1
    centers = (np.arange(dst_len, dtype=np.float64) + 0.5) * scale - 0.5
    left = np.floor(centers - support).astype(np.int32)
    offsets = np.arange(ksize, dtype=np.int32)[None, :]
    idx = left[:, None] + offsets
    x = (centers[:, None] - idx) / max(1.0, scale)
    w = np.where(np.abs(x) < a, np.sinc(x) * np.sinc(x / float(a)), 0.0)
    w = (w / np.maximum(np.sum(w, axis=1, keepdims=True), 1e-8)).astype(np.float32)
    return np.clip(idx, 0, src_len - 1), w


def resize_lanczos3(arr: np.ndarray, target_w: int, target_h: int) -> np.ndarray:
    h, w, c = arr.shape
    if w == target_w and h == target_h:
        return arr.copy()
    ix, wx = _lanczos_weights_1d(w, target_w, a=3)
    tmp = np.zeros((h, target_w, c), dtype=np.float32)
    for k in range(ix.shape[1]):
        tmp += arr[:, ix[:, k], :] * wx[None, :, k, None]
    iy, wy = _lanczos_weights_1d(h, target_h, a=3)
    out = np.zeros((target_h, target_w, c), dtype=np.float32)
    for k in range(iy.shape[1]):
        out += tmp[iy[:, k], :, :] * wy[:, None, k, None]
    return np.clip(out, 0.0, 1.0)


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


def point_to_seg_dist(nx, ny, p0, p1, aspect):
    x0, y0 = p0[0] * aspect, p0[1]
    x1, y1 = p1[0] * aspect, p1[1]
    px, py = nx * aspect, ny
    dx, dy = x1 - x0, y1 - y0
    l2 = dx * dx + dy * dy + 1e-12
    t = np.clip(((px - x0) * dx + (py - y0) * dy) / l2, 0.0, 1.0)
    return np.hypot(px - (x0 + t * dx), py - (y0 + t * dy))


def interp_x_of_y(ny, pts):
    return np.interp(ny, [p[1] for p in pts], [p[0] for p in pts]).astype(np.float32)


def interp_y_of_x(nx, pts):
    return np.interp(nx, [p[0] for p in pts], [p[1] for p in pts]).astype(np.float32)


def build_window_glass_mask(full_img: np.ndarray) -> np.ndarray:
    """Exact boolean glass-pane mask for V4 desktop right winter window."""
    H, W, _ = full_img.shape
    aspect = W / float(H)
    yy, xx = np.mgrid[0:H, 0:W]
    nx = (xx + 0.5) / W
    ny = (yy + 0.5) / H

    curtain = [(0.844, 0.00), (0.836, 0.10), (0.822, 0.22), (0.812, 0.34), (0.814, 0.56)]
    top_header = [(0.78, 0.080), (0.840, 0.036), (0.900, 0.000), (1.00, 0.000)]
    bottom_sill = [(0.78, 0.515), (0.814, 0.520), (0.900, 0.538), (0.988, 0.553), (1.00, 0.556)]
    mullion_bars = [
        ((0.865, 0.014), (0.865, 0.538), 0.0072),
        ((0.918, 0.000), (0.918, 0.548), 0.0074),
        ((0.832, 0.142), (0.988, 0.028), 0.0095),
        ((0.822, 0.281), (0.988, 0.214), 0.0075),
        ((0.815, 0.415), (0.988, 0.399), 0.0075),
    ]

    in_aperture = (
        (nx > interp_x_of_y(ny, curtain))
        & (nx < 0.986)
        & (ny > interp_y_of_x(nx, top_header))
        & (ny < interp_y_of_x(nx, bottom_sill))
    )
    r, g, b = full_img[:, :, 0], full_img[:, :, 1], full_img[:, :, 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    in_bar = np.zeros((H, W), dtype=bool)
    for p0, p1, ht in mullion_bars:
        in_bar |= point_to_seg_dist(nx, ny, p0, p1, aspect) <= ht
    is_mullion = in_bar & (lum < 0.38) & (r >= b - 0.042)

    fg_protect = np.zeros((H, W), dtype=bool)
    for bx0, by0, bx1, by1 in [
        (0.785, 0.402, 0.858, 0.565),  # lamp
        (0.842, 0.518, 0.884, 0.580),  # photo frame
        (0.964, 0.490, 1.000, 0.580),  # books
    ]:
        fg_protect |= (nx >= bx0) & (nx <= bx1) & (ny >= by0) & (ny <= by1) & ((r > b + 0.032) | (lum < 0.26))

    return in_aperture & (~is_mullion) & (~fg_protect)


def build_feathery_tree_matte(full_img: np.ndarray) -> np.ndarray:
    """Outside-in flood-carved feathery pine-needle alpha matte separating the Christmas tree,
    star, teddy bear & gifts from the recessed dark walnut bookcases — ZERO polygon scissor edges!"""
    H, W, _ = full_img.shape
    rgb = full_img[:, :, :3]
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    outer_mask = point_in_poly_mask(H, W, TREE_CORE_POLY)
    props_mask = point_in_poly_mask(H, W, TREE_SOLID_PROPS_POLY)
    star_mask = point_in_poly_mask(H, W, STAR_SOLID_POLY)

    # Narrow central spruce core so flood-fill never carves inside the dense tree body
    inner_trunk_poly = [
        (0.533, 0.125),
        (0.562, 0.210),
        (0.590, 0.340),
        (0.612, 0.490),
        (0.620, 0.625),
        (0.612, 0.705),
        (0.452, 0.705),
        (0.446, 0.625),
        (0.460, 0.490),
        (0.480, 0.340),
        (0.504, 0.210),
    ]
    inner_core = point_in_poly_mask(H, W, inner_trunk_poly)

    # Strict tree foreground detectors (spruce needles, bright warm fairy lights/gold baubles, deep burgundy ornaments)
    # Bookcases & leather book spines behind outer boughs are warm dull brown (g < r*0.79, lum < 0.33)!
    is_spruce = (g >= r * 0.79) & (g > b * 1.19) & (lum > 0.042)
    is_bright_gold_orn = (lum > 0.34) | ((r > 0.38) & (g > 0.28))
    is_rich_crimson = (r > 0.24) & (r > g * 2.05) & ((r - g) > 0.14) & (b < 0.11)
    fg_raw = (inner_core | props_mask | star_mask | is_spruce | is_bright_gold_orn | is_rich_crimson).astype(np.float32)
    # 2px morphological close bridges tiny dark needle shadows between branch tips and outer baubles
    # without touching wide dark-brown bookcase bays!
    is_tree_fg = (box_blur_2d(fg_raw, radius=2) > 0.26) | (fg_raw > 0.5)

    # Outside-in connected background carving: flood-fill inward ONLY from outside TREE_CORE_POLY
    # through dark brown bookcase/shelf pixels — carves cleanly around every individual outer pine bough!
    bg_candidate = outer_mask & (~is_tree_fg)
    carved_bg = ~outer_mask
    for _ in range(96):
        dil = carved_bg.copy()
        dil[1:, :] |= carved_bg[:-1, :]
        dil[:-1, :] |= carved_bg[1:, :]
        dil[:, 1:] |= carved_bg[:, :-1]
        dil[:, :-1] |= carved_bg[:, 1:]
        next_bg = carved_bg | (dil & bg_candidate)
        if np.array_equal(next_bg, carved_bg):
            break
        carved_bg = next_bg

    solid = outer_mask & (~carved_bg)

    # Remove tiny 1px brown fringe halo right along carved needle border for crisp blending over bookshelves
    border_dil = carved_bg.copy()
    border_dil[1:, :] |= carved_bg[:-1, :]
    border_dil[:-1, :] |= carved_bg[1:, :]
    border_dil[:, 1:] |= carved_bg[:, :-1]
    border_dil[:, :-1] |= carved_bg[:, 1:]
    brown_rim = solid & border_dil & (~props_mask) & (~star_mask) & (g < r * 0.78) & (lum < 0.22)
    solid = solid & (~brown_rim)

    alpha = box_blur_2d(solid.astype(np.float32), radius=1)
    alpha = np.where(outer_mask, np.clip((alpha - 0.06) / 0.88, 0.0, 1.0), 0.0)

    star_clean = star_mask & (lum > 0.14)
    star_a = box_blur_2d(star_clean.astype(np.float32), radius=1)
    alpha = np.where(star_mask, star_a, alpha)
    return np.clip(alpha, 0.0, 1.0)


def build_chair_matte(full_img: np.ndarray) -> np.ndarray:
    """Clean, anti-aliased foreground matte for left leather armchair, chunky knit blanket,
    tartan cushion, round side table, books, candle & hot cocoa mug."""
    H, W, _ = full_img.shape
    mask = point_in_poly_mask(H, W, CHAIR_FG_POLY).astype(np.float32)
    # Tight 1.5px optical anti-aliasing feather avoids hard jagged silhouette edges
    alpha = box_blur_2d(mask, radius=1)
    alpha = np.clip((alpha - 0.08) / 0.84, 0.0, 1.0)
    return alpha


def build_deskchair_matte(full_img: np.ndarray) -> np.ndarray:
    """Clean foreground matte for right wooden desk chair & draped plaid throw,
    punching transparent gaps cleanly between the wooden spindles & legs!"""
    H, W, _ = full_img.shape
    rgb = full_img[:, :, :3]
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    yy, xx = np.mgrid[0:H, 0:W]
    nx = (xx + 0.5) / W
    ny = (yy + 0.5) / H

    poly_m = point_in_poly_mask(H, W, DESKCHAIR_FG_POLY)
    # Keep plaid blanket + solid green seat + legs solid; let very bright carpet/floor patches between lower legs pass through
    in_leg_gap = poly_m & (ny > 0.80) & (nx > 0.705) & (nx < 0.835) & (r > 0.24) & (r > g * 1.45)
    solid = poly_m & (~in_leg_gap)
    alpha = box_blur_2d(solid.astype(np.float32), radius=1)
    alpha = np.clip((alpha - 0.10) / 0.82, 0.0, 1.0)
    return alpha


def inpaint_room_background(
    full_img: np.ndarray,
    chair_alpha: np.ndarray,
    tree_alpha: np.ndarray,
    deskchair_alpha: np.ndarray,
    window_glass: np.ndarray,
) -> np.ndarray:
    """Reconstructs clean occluded room background on Layer 1 so when foreground armchair,
    Christmas tree, or desk chair glide in 3D parallax, genuine stone, Persian rug, and
    aligned walnut bookshelves appear behind them — ZERO duplicate ghosts or stretched smear!"""
    H, W, _ = full_img.shape
    out = full_img.copy()

    yy, xx = np.mgrid[0:H, 0:W]
    nx = (xx + 0.5) / W
    ny = (yy + 0.5) / H

    # 1. Clean fireplace cavity (including behind the armchair armrest so sliding armchair NEVER reveals a ghost armrest!)
    cav = point_in_poly_mask(H, W, FIREBOX_CAVITY_POLY)
    chair_hole = (box_blur_2d((chair_alpha > 0.04).astype(np.float32), radius=5) > 0.02)
    cav_soft = box_blur_2d(cav.astype(np.float32), radius=2)
    cav_soft = np.where(cav, cav_soft, 0.0)
    upper_w = np.clip((0.680 - ny) / 0.036, 0.0, 1.0)
    lum = 0.299 * out[:, :, 0] + 0.587 * out[:, :, 1] + 0.114 * out[:, :, 2]
    bright_lick = box_blur_2d((np.clip((lum - 0.36) / 0.16, 0.0, 1.0) * np.clip((0.726 - ny) / 0.025, 0.0, 1.0)).astype(np.float32), 2)
    # Also replace the occluded leather armrest chunk inside the lower-left firebox cavity cleanly with dark ember-lit firebrick!
    armrest_in_cav = (cav & chair_hole).astype(np.float32)
    rep_w = np.clip(cav_soft * np.maximum(np.maximum(upper_w, bright_lick), armrest_in_cav), 0.0, 1.0)

    brick_row = ny * 64.0
    row_idx = np.floor(brick_row)
    brick_col = (nx * 46.0) + (row_idx % 2) * 0.5
    is_mortar = ((np.abs(brick_row - np.round(brick_row)) < 0.065) | (np.abs(brick_col - np.round(brick_col)) < 0.055)).astype(np.float32)
    bseed = np.sin(row_idx * 12.9898 + np.floor(brick_col) * 78.233) * 43758.5453
    bvar = (bseed - np.floor(bseed)) * 0.020
    bottom_warm = np.exp(-((np.maximum(0.0, 0.700 - ny)) / 0.095) ** 1.55)
    horiz_c = np.exp(-((nx - 0.275) / 0.052) ** 2)
    e_amb = bottom_warm * (0.42 + 0.58 * horiz_c)
    arch_shade = np.clip((ny - 0.516) / 0.032, 0.35, 1.0)
    w_shade = (0.68 + 0.32 * np.clip(1.0 - np.abs(nx - 0.275) / 0.058, 0.0, 1.0)) * arch_shade
    brick_rgb = np.clip(
        np.stack(
            [
                (0.062 + 0.145 * e_amb + bvar - 0.018 * is_mortar) * w_shade,
                (0.032 + 0.056 * e_amb + bvar * 0.6 - 0.012 * is_mortar) * w_shade,
                (0.020 + 0.018 * e_amb + bvar * 0.4 - 0.008 * is_mortar) * w_shade,
            ],
            axis=-1,
        ),
        0.012,
        0.32,
    )
    out[:, :, :3] = out[:, :, :3] * (1.0 - rep_w[:, :, None]) + brick_rgb * rep_w[:, :, None]

    # 2. Pure Shelf-Aligned Walnut Bookcase Reconstruction behind the Separated Christmas Tree!
    # Sample ONLY clean pure-bookshelf horizontal strips (x=0.698..0.746 — 100% real books & walnut shelves,
    # ZERO stockings, ZERO fireplace stone, ZERO plaid throw!) for y < 0.52, and dark shaded walnut cabinet paneling for 0.52..0.71!
    tree_hole = (box_blur_2d((tree_alpha > 0.04).astype(np.float32), radius=5) > 0.02)
    shelf_upper = tree_hole & (ny < 0.518)
    shelf_lower = tree_hole & (ny >= 0.518) & (ny < 0.715)
    if np.any(shelf_upper):
        bx0, bx1 = int(0.696 * W), int(0.744 * W)
        clean_strip = out[:, bx0:bx1, :3]
        tile_b = np.concatenate([clean_strip, clean_strip[:, ::-1, :]], axis=1)
        reps = (W // tile_b.shape[1]) + 2
        full_books = np.tile(tile_b, (1, reps, 1))[:, :W, :]
        # Realistic recessed dark-walnut ambient occlusion cast by the tree onto the bookshelves behind it
        tree_ao = 0.56 + 0.44 * np.clip(np.abs(nx - 0.535) / 0.155, 0.0, 1.0)
        shelf_fill = np.clip(full_books * tree_ao[:, :, None], 0.0, 1.0)
        sw = box_blur_2d(shelf_upper.astype(np.float32), radius=3)
        out[:, :, :3] = out[:, :, :3] * (1.0 - sw[:, :, None]) + shelf_fill * sw[:, :, None]

    if np.any(shelf_lower):
        # Lower bookcase warm walnut cabinet paneling (matches real dark walnut wood tone, avoiding pitch-black void!)
        stile = np.where((np.abs(((nx * 14.0) % 1.0) - 0.5) < 0.045), 0.78, 1.0).astype(np.float32)
        molding = np.where(np.abs(ny - 0.545) < 0.012, 1.18, 1.0).astype(np.float32)
        v_grad = (0.76 + 0.24 * np.clip((0.715 - ny) / 0.20, 0.0, 1.0)).astype(np.float32)
        panel_rgb = np.stack(
            [0.145 * stile * v_grad * molding, 0.082 * stile * v_grad * molding, 0.044 * stile * v_grad * molding],
            axis=-1,
        )
        lw_m = box_blur_2d(shelf_lower.astype(np.float32), radius=4)
        out[:, :, :3] = out[:, :, :3] * (1.0 - lw_m[:, :, None]) + panel_rgb * lw_m[:, :, None]

    # 3. Texture-Matched Stone & Persian Rug Inpainting behind Armchair, Lower Tree/Gifts & Desk Chair!
    # First mirror-clone REAL adjacent Persian rug weave horizontally under the lower tree/gifts & chair fringe
    # so revealed floor margins show authentic Persian carpet pattern instead of smooth brown blur!
    deskchair_hole = (box_blur_2d((deskchair_alpha > 0.04).astype(np.float32), radius=4) > 0.02)
    rug_tree_hole = tree_hole & (ny >= 0.715)

    # Copy real visible foreground Persian rug texture upward/sideways into occluded rug zones
    rug_inpaint = (rug_tree_hole | (chair_hole & (ny > 0.78)) | (deskchair_hole & (ny > 0.76)))
    if np.any(rug_inpaint):
        # Reference clean Persian rug band from visible front rug (ny in 0.86..0.98) tiled smoothly
        ry0, ry1 = int(0.865 * H), int(0.975 * H)
        rx0, rx1 = int(0.320 * W), int(0.665 * W)
        rug_patch = out[ry0:ry1, rx0:rx1, :3]
        rug_tile_x = np.concatenate([rug_patch, rug_patch[:, ::-1, :]], axis=1)
        rug_tile = np.concatenate([rug_tile_x, rug_tile_x[::-1, :, :]], axis=0)
        rug_full = np.tile(rug_tile, ((H // rug_tile.shape[0]) + 2, (W // rug_tile.shape[1]) + 2, 1))[:H, :W, :]
        # Soft natural shading directly under furniture/gifts (never pitch black!)
        rug_shaded = np.clip(rug_full * 0.80, 0.0, 1.0)
        rw = box_blur_2d(rug_inpaint.astype(np.float32), radius=5)
        out[:, :, :3] = out[:, :, :3] * (1.0 - rw[:, :, None]) + rug_shaded * rw[:, :, None]

    # Clone authentic textured fireplace stone downward along the occluded left-hearth stone pilaster
    # AND across the occluded stone hearth lip right under the firebox (so chair parallax reveals real stone!)
    stone_fill_mask = chair_hole & (nx >= 0.105) & (nx <= 0.288) & (ny >= 0.48) & (ny <= 0.785) & (~cav)
    if np.any(stone_fill_mask):
        # Sample 100% pure stone fireplace masonry right beneath the mantel (ny=0.415..0.505, nx=0.155..0.228)
        sy0, sy1 = int(0.415 * H), int(0.505 * H)
        sx0, sx1 = int(0.155 * W), int(0.228 * W)
        stone_patch = out[sy0:sy1, sx0:sx1, :3]
        stone_tile_y = np.concatenate([stone_patch, stone_patch[::-1, :, :]], axis=0)
        stone_tile = np.concatenate([stone_tile_y, stone_tile_y[:, ::-1, :]], axis=1)
        stone_full = np.tile(stone_tile, ((H // stone_tile.shape[0]) + 2, (W // stone_tile.shape[1]) + 2, 1))[:H, :W, :]
        # Warm shadow gradient deeper under chair edge
        stone_shade = (0.62 + 0.28 * np.clip((nx - 0.11) / 0.14, 0.0, 1.0))[:, :, None]
        sw_stone = box_blur_2d(stone_fill_mask.astype(np.float32), radius=4)
        out[:, :, :3] = out[:, :, :3] * (1.0 - sw_stone[:, :, None]) + np.clip(stone_full * stone_shade, 0.0, 1.0) * sw_stone[:, :, None]

    # Extend recessed warm walnut cabinet panel behind right desk chair upper back
    desk_wood_mask = deskchair_hole & (ny >= 0.52) & (ny <= 0.76)
    if np.any(desk_wood_mask):
        stile_r = np.where((np.abs(((nx * 14.0) % 1.0) - 0.5) < 0.045), 0.78, 1.0).astype(np.float32)
        molding_r = np.where(np.abs(ny - 0.545) < 0.012, 1.18, 1.0).astype(np.float32)
        wood_r = np.stack([0.145 * stile_r * molding_r, 0.082 * stile_r * molding_r, 0.044 * stile_r * molding_r], axis=-1)
        dw = box_blur_2d(desk_wood_mask.astype(np.float32), radius=4)
        out[:, :, :3] = out[:, :, :3] * (1.0 - dw[:, :, None]) + wood_r * dw[:, :, None]

    # Extend real vertical timber wood paneling downward behind the far-left chair backrest (nx < 0.115)
    # so even under aggressive Fireplace dolly, genuine wooden wall grain shows instead of smooth blur!
    left_wood_mask = chair_hole & (nx < 0.115) & (ny >= 0.42) & (ny <= 0.785)
    if np.any(left_wood_mask):
        wy0, wy1 = int(0.08 * H), int(0.32 * H)
        wx0, wx1 = 0, int(0.118 * W)
        wood_patch = out[wy0:wy1, wx0:wx1, :3]
        wood_tile_y = np.concatenate([wood_patch, wood_patch[::-1, :, :]], axis=0)
        wood_full = np.tile(wood_tile_y, ((H // wood_tile_y.shape[0]) + 2, 1, 1))[:H, :wx1, :]
        wood_full_pad = np.zeros_like(out[:, :, :3])
        wood_full_pad[:, :wx1, :] = wood_full * 0.72
        lw_w = box_blur_2d(left_wood_mask.astype(np.float32), radius=4)
        out[:, :, :3] = out[:, :, :3] * (1.0 - lw_w[:, :, None]) + wood_full_pad * lw_w[:, :, None]

    # Clean smooth stone/wood diffusion for any remaining edge sliver
    inpaint_mask = ((chair_hole & (ny <= 0.785) & (~stone_fill_mask) & (~left_wood_mask)) | (deskchair_hole & (ny < 0.52))) & (~cav)

    valid = (~inpaint_mask).astype(np.float32)
    work = out[:, :, :3] * valid[:, :, None]
    w_map = valid.copy()

    # Fast multi-scale directional diffusion seamlessly fills remaining left edge
    for rad in (26, 18, 12, 8, 5, 3, 2, 1):
        for _ in range(6):
            nr = box_blur_2d(work[:, :, 0], radius=rad)
            ng = box_blur_2d(work[:, :, 1], radius=rad)
            nb = box_blur_2d(work[:, :, 2], radius=rad)
            den = box_blur_2d(w_map, radius=rad)
            filled = np.stack([nr, ng, nb], axis=-1) / np.maximum(den[:, :, None], 1e-5)
            has_fill = (den > 1e-4) & inpaint_mask
            work = np.where(has_fill[:, :, None], filled, work)
            w_map = np.where(has_fill, 1.0, w_map)
            work = np.where(~inpaint_mask[:, :, None], out[:, :, :3], work)
            w_map = np.where(~inpaint_mask, 1.0, w_map)

    # Gentle, feathered ambient occlusion shadow under furniture & gifts (no harsh dark ring!)
    shadow = np.ones((H, W), dtype=np.float32)
    shadow = np.where(chair_hole & (ny > 0.74), shadow * 0.80, shadow)
    shadow = np.where(rug_tree_hole & (ny > 0.73), shadow * 0.82, shadow)
    shadow = np.where(deskchair_hole & (ny > 0.73), shadow * 0.85, shadow)
    shadow = box_blur_2d(box_blur_2d(shadow, 14), 10)

    out[:, :, :3] = np.clip(work * shadow[:, :, None], 0.0, 1.0)

    # 4. Punch transparent window glass panes on Layer 1 so Layer 0 deep winter world shines right behind mullions!
    glass_soft = box_blur_2d(window_glass.astype(np.float32), radius=1)
    out[:, :, 3] = np.clip(1.0 - glass_soft, 0.0, 1.0)
    return out


def build_room_depth_map(H: int, W: int) -> np.ndarray:
    """Builds a smooth, architecturally accurate continuous Room Depth Map in [0..1]:
    - 0.0 = farthest (back walnut bookcases at z = -6.6m)
    - 1.0 = nearest (foreground bottom rug / ceiling beam / right desk corner at z = -2.2m)
    Smooth analytical architectural planes guarantee ZERO rubber distortion or stair-step seams!"""
    yy, xx = np.mgrid[0:H, 0:W]
    nx = (xx + 0.5) / W
    ny = (yy + 0.5) / H

    # Start with back walnut bookcase wall plane (depth_norm ~ 0.06 -> z ~ -6.3m)
    d = np.full((H, W), 0.06, dtype=np.float32)

    # Left fireplace & timber wall receding smoothly forward toward left edge (nx: 0.36 -> 0.00)
    left_wall_t = np.clip((0.365 - nx) / 0.365, 0.0, 1.0)
    left_wall_d = 0.06 + 0.44 * (left_wall_t ** 1.08)
    # Recessed firebox arch cavity sits slightly deeper back than surrounding stone pilasters!
    cav = point_in_poly_mask(H, W, FIREBOX_CAVITY_POLY).astype(np.float32)
    cav_soft = box_blur_2d(box_blur_2d(cav, 6), 4)
    left_wall_d = left_wall_d - 0.14 * cav_soft

    # Right window & walnut curtain wall receding forward toward right edge (nx: 0.74 -> 1.00)
    right_wall_t = np.clip((nx - 0.735) / 0.265, 0.0, 1.0)
    right_wall_d = 0.06 + 0.48 * (right_wall_t ** 1.05)

    # Study desk protrudes closer into the room on lower-right (nx > 0.75, ny > 0.54)
    desk_x = np.clip((nx - 0.745) / 0.255, 0.0, 1.0)
    desk_y = np.clip((ny - 0.515) / 0.14, 0.0, 1.0)
    desk_d = 0.24 + 0.52 * desk_x * (0.65 + 0.35 * np.clip((ny - 0.54) / 0.46, 0.0, 1.0))
    right_wall_d = np.maximum(right_wall_d, desk_d * desk_y)

    # Combine side walls with back wall smoothly
    d = np.maximum(d, left_wall_d)
    d = np.maximum(d, right_wall_d)

    # Continuous perspective receding floor plane (Persian rug + hardwood floor, ny: 0.72 -> 1.00)
    # Real floor depth scales inversely with distance below horizon (ny_horizon ~ 0.44)
    floor_t = np.clip((ny - 0.715) / 0.285, 0.0, 1.0)
    floor_d = 0.14 + 0.78 * (floor_t ** 1.18)
    d = np.maximum(d, floor_d)

    # Continuous receding dark walnut ceiling beams (ny: 0.00 -> 0.11)
    ceil_t = np.clip((0.125 - ny) / 0.125, 0.0, 1.0)
    ceil_d = 0.06 + 0.56 * (ceil_t ** 1.25)
    d = np.maximum(d, ceil_d)

    # Smooth gently so mesh triangles transition with silky organic architectural curvature
    d = box_blur_2d(box_blur_2d(d, 10), 8)
    return np.clip(d, 0.0, 1.0)


def build_tree_depth_map(H: int, W: int) -> np.ndarray:
    """Builds a smooth 3D conical volumetric relief depth map for Layer 2 (Christmas Tree + Teddy + Gifts):
    - Center front spruce boughs bulge smoothly closer toward camera (~0.62)
    - Outer left/right branches curve naturally backward (~0.38) -> genuine 3D conical roundness!
    - Teddy bear & foreground red/green gift boxes step forward smoothly (~0.68..0.72) grounded on floor!"""
    yy, xx = np.mgrid[0:H, 0:W]
    nx = (xx + 0.5) / W
    ny = (yy + 0.5) / H

    # Conical spruce center axis at nx = 0.533, widening smoothly from ny=0.08 to ny=0.70
    cone_y = np.clip((ny - 0.075) / 0.625, 0.0, 1.0)
    half_r = 0.032 + 0.125 * (cone_y ** 0.92)
    dx_norm = np.clip(np.abs(nx - 0.533) / np.maximum(half_r, 0.02), 0.0, 1.25)
    # Semicircular 3D cylinder/cone bulge: sqrt(1 - u^2) gives true photographic cylindrical volume!
    bulge = np.sqrt(np.clip(1.0 - np.minimum(dx_norm, 1.0) ** 2, 0.0, 1.0))
    # Lower front boughs sit slightly closer than upper apex
    tree_d = 0.36 + 0.24 * bulge * (0.45 + 0.55 * cone_y)

    # Teddy bear & front gift boxes sit solidly in front of tree skirt (grounded on floor plane)
    teddy_r = np.hypot((nx - 0.432) / 0.068, (ny - 0.765) / 0.095)
    teddy_d = 0.60 + 0.14 * np.exp(-(teddy_r ** 2) * 1.4)

    gift_front_y = np.clip((ny - 0.695) / 0.17, 0.0, 1.0)
    gift_d = 0.46 + 0.24 * gift_front_y

    d = np.where(ny > 0.685, np.maximum(tree_d, np.maximum(teddy_d * (teddy_r < 1.3), gift_d)), tree_d)
    d = box_blur_2d(box_blur_2d(d.astype(np.float32), 10), 8)
    return np.clip(d, 0.0, 1.0)


def build_chair_depth_map(H: int, W: int) -> np.ndarray:
    """Smooth 3D curved depth relief for Layer 3 (Foreground Left Armchair, Blanket & Hot Cocoa Table):
    - Round wooden side table & hot cocoa mug closest to lens (~0.98)
    - Rolled leather front armrest & draping knit throw (~0.84..0.92)
    - Plaid pillow & chair backrest receding gently (~0.68..0.76)"""
    yy, xx = np.mgrid[0:H, 0:W]
    nx = (xx + 0.5) / W
    ny = (yy + 0.5) / H

    # Base armchair curve receding back & slightly right
    y_near = np.clip((ny - 0.44) / 0.56, 0.0, 1.0)
    x_near = np.clip((0.32 - nx) / 0.32, 0.0, 1.0)
    d = 0.66 + 0.22 * y_near + 0.08 * x_near

    # Foreground side table + cocoa mug bulge closest to lens (bottom-left corner)
    table_r = np.hypot((nx - 0.095) / 0.12, (ny - 0.88) / 0.16)
    d = np.maximum(d, 0.86 + 0.14 * np.exp(-(table_r ** 2) * 1.6))
    d = box_blur_2d(box_blur_2d(d.astype(np.float32), 12), 10)
    return np.clip(d, 0.0, 1.0)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(SCRATCH_DIR, exist_ok=True)

    desk_raw = load_rgba_topdown(os.path.join(SRC_V4, "cabin_desktop_master.jpg"))
    H, W, _ = desk_raw.shape
    hd_w = int(round(W * SPATIAL_SCALE))  # 2064
    hd_h = int(round(H * SPATIAL_SCALE))  # 1152

    window_glass = build_window_glass_mask(desk_raw)
    chair_alpha = build_chair_matte(desk_raw)
    tree_alpha = build_feathery_tree_matte(desk_raw)
    deskchair_alpha = build_deskchair_matte(desk_raw)

    # 1. Layer 1: Inpainted continuous 3D room background (with transparent window glass & clean hearth!)
    room_bg = inpaint_room_background(desk_raw, chair_alpha, tree_alpha, deskchair_alpha, window_glass)

    # 2. Layer 2: Separated Christmas Tree + Teddy Bear + Gifts RGBA
    tree_fg = desk_raw.copy()
    tree_fg[:, :, 3] = tree_alpha

    # 3. Layer 3: Separated Foreground Left Armchair + Blanket + Side Table RGBA
    chair_fg = desk_raw.copy()
    chair_fg[:, :, 3] = chair_alpha

    # 4. Layer 3b: Separated Foreground Right Wooden Desk Chair + Plaid Throw RGBA
    deskchair_fg = desk_raw.copy()
    deskchair_fg[:, :, 3] = deskchair_alpha

    # Tightly crop foreground layers (saves massive VRAM & bandwidth while preserving exact UV bounds!)
    def tight_crop_rgba(rgba: np.ndarray, pad: int = 8):
        ys, xs = np.where(rgba[:, :, 3] > 0.01)
        y0, y1 = max(0, int(ys.min()) - pad), min(H, int(ys.max()) + pad)
        x0, x1 = max(0, int(xs.min()) - pad), min(W, int(xs.max()) + pad)
        return rgba[y0:y1, x0:x1].copy(), (x0 / W, y0 / H, x1 / W, y1 / H)

    chair_crop, chair_rect = tight_crop_rgba(chair_fg, pad=6)
    tree_crop, tree_rect = tight_crop_rgba(tree_fg, pad=6)
    deskchair_crop, deskchair_rect = tight_crop_rgba(deskchair_fg, pad=6)

    # Build smooth architectural depth maps (compact 320x180 — vertex shader displaces 128x72 mesh cleanly!)
    room_depth = build_room_depth_map(180, 320)
    tree_depth = build_tree_depth_map(256, 256)
    chair_depth = build_chair_depth_map(256, 256)

    # Crop tree & chair depth maps to match exact tight layer UVs
    def crop_depth_to_rect(d2d: np.ndarray, rect: tuple[float, float, float, float]) -> np.ndarray:
        dh, dw = d2d.shape
        x0, y0, x1, y1 = rect
        return d2d[int(round(y0 * dh)) : int(round(y1 * dh)), int(round(x0 * dw)) : int(round(x1 * dw))].copy()

    tree_depth_crop = crop_depth_to_rect(tree_depth, tree_rect)
    chair_depth_crop = crop_depth_to_rect(chair_depth, chair_rect)

    # Lanczos-3 upscale color layers cleanly to crisp 2K HD
    room_bg_hd = resize_lanczos3(room_bg, hd_w, hd_h)
    chair_crop_hd = resize_lanczos3(chair_crop, int(round(chair_crop.shape[1] * SPATIAL_SCALE)), int(round(chair_crop.shape[0] * SPATIAL_SCALE)))
    tree_crop_hd = resize_lanczos3(tree_crop, int(round(tree_crop.shape[1] * SPATIAL_SCALE)), int(round(tree_crop.shape[0] * SPATIAL_SCALE)))
    deskchair_crop_hd = resize_lanczos3(deskchair_crop, int(round(deskchair_crop.shape[1] * SPATIAL_SCALE)), int(round(deskchair_crop.shape[0] * SPATIAL_SCALE)))

    sizes = {}
    sizes["spatial_room_bg.webp"] = save_webp_from_topdown(room_bg_hd, os.path.join(OUT_DIR, "spatial_room_bg.webp"), quality=93, rgba=True)
    sizes["spatial_chair_fg.webp"] = save_webp_from_topdown(chair_crop_hd, os.path.join(OUT_DIR, "spatial_chair_fg.webp"), quality=94, rgba=True)
    sizes["spatial_tree_fg.webp"] = save_webp_from_topdown(tree_crop_hd, os.path.join(OUT_DIR, "spatial_tree_fg.webp"), quality=94, rgba=True)
    sizes["spatial_deskchair_fg.webp"] = save_webp_from_topdown(deskchair_crop_hd, os.path.join(OUT_DIR, "spatial_deskchair_fg.webp"), quality=93, rgba=True)
    sizes["spatial_room_depth.png"] = save_gray_png(room_depth, os.path.join(OUT_DIR, "spatial_room_depth.png"))
    sizes["spatial_tree_depth.png"] = save_gray_png(tree_depth_crop, os.path.join(OUT_DIR, "spatial_tree_depth.png"))
    sizes["spatial_chair_depth.png"] = save_gray_png(chair_depth_crop, os.path.join(OUT_DIR, "spatial_chair_depth.png"))

    # Visual QA previews (inspect clean inpainted room bg, feathery tree cutout, chair cutout & room depth map!)
    save_png_from_topdown(room_bg, os.path.join(SCRATCH_DIR, "qa_spatial_room_bg.png"), rgba=False)
    # Composite tree cutout over deep midnight blue to verify clean feathery pine needles & zero brown halo!
    t_qa = np.ones_like(tree_crop)
    ta = tree_crop[:, :, 3:4]
    t_qa[:, :, :3] = np.array([0.07, 0.14, 0.28], np.float32) * (1.0 - ta) + tree_crop[:, :, :3] * ta
    save_png_from_topdown(t_qa, os.path.join(SCRATCH_DIR, "qa_spatial_tree_cutout.png"), rgba=False)
    c_qa = np.ones_like(chair_crop)
    ca = chair_crop[:, :, 3:4]
    c_qa[:, :, :3] = np.array([0.07, 0.14, 0.28], np.float32) * (1.0 - ca) + chair_crop[:, :, :3] * ca
    save_png_from_topdown(c_qa, os.path.join(SCRATCH_DIR, "qa_spatial_chair_cutout.png"), rgba=False)
    save_gray_png(room_depth, os.path.join(SCRATCH_DIR, "qa_spatial_room_depth.png"))

    meta = {
        "nativeSize": [hd_w, hd_h],
        "aspect": round(W / float(H), 6),
        "layerRects": {
            "chair": [round(v, 5) for v in chair_rect],
            "tree": [round(v, 5) for v in tree_rect],
            "deskChair": [round(v, 5) for v in deskchair_rect],
        },
        "filesKB": {k: round(v / 1024.0, 1) for k, v in sizes.items()},
        "totalSpatialLayersKB": round(sum(sizes.values()) / 1024.0, 1),
    }
    with open(os.path.join(OUT_DIR, "spatial_manifest.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)
    print("[SPATIAL] Built multi-layer plates & depth maps:", json.dumps(meta, indent=2))


if __name__ == "__main__":
    main()
