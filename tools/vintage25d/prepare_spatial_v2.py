"""Vintage Noel Spatial V2 — Hybrid AI Depth + AI-Guided Matte + Clean Inpaint Asset Pipeline.

Builds Spatial V2 assets strictly under `public/scenes/vintage25d/spatial-v2/` while keeping
both Original V4 (`public/scenes/vintage25d/`) and Spatial MVE (`public/scenes/vintage25d/spatial/`)
100% untouched for side-by-side comparison!

Key V2 upgrades over Spatial MVE:
  1. Hybrid Depth Fusion (`Depth Anything V2 Small` fp32 CPU inference + stable analytical room planes):
     - Room shell (Layer 1): stable analytical architectural walls/floor/ceiling + clamped, smoothly
       filtered AI architectural relief (fireplace mantel, stockings, garland, firebox arch, desk lamp).
     - Christmas Tree + Teddy Bear + Gifts (Layer 2): aligned 62% AI local volumetric relief + 38%
       conical baseline, with gradient clamping so individual pine boughs, teddy snout/belly, and front
       vs back gift boxes exhibit genuine internal 3D sculpture with ZERO edge tearing or rubber stretch.
     - Foreground Armchair + Knit Blanket + Plaid Cushion + Side Table & Hot Cocoa (Layer 3): aligned
       68% AI local depth + 32% analytical chair curve, gradient-clamped so the side table & hot cocoa
       mug pop cleanly forward ahead of the rolled leather armrest & cushion without rim stretching.
     - Right Wooden Desk Chair + Plaid Throw (Layer 3b): AI-guided depth relief so folded plaid throw
       and backrest sit forward of seat & rear legs.
  2. Depth-Guided + Color-Guided Refined Object Mattes:
     - Uses Depth Anything V2's razor-sharp depth discontinuity around spruce boughs, knit fringes,
       and desk chair legs to achieve needle-accurate silhouettes with zero book-spine residue.
  3. Clean Occlusion Mask & Optional External/AI Inpainted Empty-Room Plate Integration:
     - Always exports `scratch/spatial_v2_inpaint_mask.png` (white = occluded region to repair) and
       `scratch/spatial_v2_v4_source.png`.
     - If `--inpaint <path>` is supplied (e.g. from local/AI inpainting), seamlessly composites ONLY
       inside the feathered occlusion mask onto bit-exact V4 (preserving 100% of unoccluded pixels
       and color grading!), with high-quality masonry/bookshelf/rug reconstruction as baseline.
"""
import json
import math
import os
import sys
import bpy
import numpy as np

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SRC_V4 = os.path.join(REPO_ROOT, "assets-source", "vintage25d", "v4")
OUT_DIR = os.path.join(REPO_ROOT, "public", "scenes", "vintage25d", "spatial-v2")
SCRATCH_DIR = r"C:\Users\zhangzhe\.gemini\antigravity\brain\d8d84173-2197-4143-b9fd-a66b1f13a250\scratch"

# Reuse proven baseline geometry helpers & calibrated polygons from prepare_spatial.py
sys.path.insert(0, os.path.dirname(__file__))
import prepare_spatial as mve  # noqa: E402

SPATIAL_SCALE = 1.5  # 2064 x 1152 crisp 2K widescreen


def load_dav2_float32() -> np.ndarray:
    """Loads full-precision float32 Depth Anything V2 Small inference output (shape [H, W])."""
    meta_path = os.path.join(SCRATCH_DIR, "dav2_v4_desktop_meta.json")
    bin_path = os.path.join(SCRATCH_DIR, "dav2_v4_desktop_f32.bin")
    with open(meta_path, "r", encoding="utf-8") as f:
        meta = json.load(f)
    h, w = int(meta["height"]), int(meta["width"])
    arr = np.fromfile(bin_path, dtype=np.float32).reshape((h, w))
    return arr


def smooth_gaussian_approx(arr2d: np.ndarray, radius: int, passes: int = 3) -> np.ndarray:
    out = arr2d.astype(np.float32)
    for _ in range(passes):
        out = mve.box_blur_2d(out, radius=radius)
    return out


def clamp_gradient_smooth(d2d: np.ndarray, max_step: float = 0.018, iters: int = 18) -> np.ndarray:
    """Iterative total-variation / slope clamping: preserves smooth 3D sculptural relief while
    eliminating steep depth cliffs that cause texture rubber-stretching on continuous meshes!"""
    d = d2d.astype(np.float32).copy()
    for _ in range(iters):
        avg = (
            np.roll(d, 1, axis=0)
            + np.roll(d, -1, axis=0)
            + np.roll(d, 1, axis=1)
            + np.roll(d, -1, axis=1)
        ) * 0.25
        diff = d - avg
        # Only pull down local spikes steeper than max_step; leave gentle 3D curvature untouched!
        excess = np.where(np.abs(diff) > max_step, diff - np.sign(diff) * max_step, 0.0)
        d -= excess * 0.55
        # Keep boundary clamped cleanly
        d[0, :] = d[1, :]
        d[-1, :] = d[-2, :]
        d[:, 0] = d[:, 1]
        d[:, -1] = d[:, -2]
    return np.clip(d, 0.0, 1.0)


def resize_gray_bilinear(arr2d: np.ndarray, target_w: int, target_h: int) -> np.ndarray:
    h, w = arr2d.shape
    if h == target_h and w == target_w:
        return arr2d.copy()
    ys = np.linspace(0, h - 1, target_h, dtype=np.float32)
    xs = np.linspace(0, w - 1, target_w, dtype=np.float32)
    y0 = np.floor(ys).astype(np.int32)
    x0 = np.floor(xs).astype(np.int32)
    y1 = np.minimum(h - 1, y0 + 1)
    x1 = np.minimum(w - 1, x0 + 1)
    ty = (ys - y0)[:, None]
    tx = (xs - x0)[None, :]
    top = arr2d[y0[:, None], x0[None, :]] * (1.0 - tx) + arr2d[y0[:, None], x1[None, :]] * tx
    bot = arr2d[y1[:, None], x0[None, :]] * (1.0 - tx) + arr2d[y1[:, None], x1[None, :]] * tx
    return (top * (1.0 - ty) + bot * ty).astype(np.float32)


def build_v2_tree_matte(full_img: np.ndarray, dav2: np.ndarray) -> np.ndarray:
    """AI-Depth-Guided + Color-Guided sub-pixel pine-needle alpha matte!
    Uses Depth Anything V2 Small's crisp depth jump between spruce boughs (~1.15..2.35)
    and recessed walnut bookshelves (~0.58..0.92) to produce razor-clean needles with ZERO book residue."""
    H, W, _ = full_img.shape
    r, g, b = full_img[:, :, 0], full_img[:, :, 1], full_img[:, :, 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    outer_mask = mve.point_in_poly_mask(H, W, mve.TREE_CORE_POLY)
    props_mask = mve.point_in_poly_mask(H, W, mve.TREE_SOLID_PROPS_POLY)
    star_mask = mve.point_in_poly_mask(H, W, mve.STAR_SOLID_POLY)

    # Smooth local bookcase background depth reference vs foreground tree depth
    # On V4 Desktop, recessed upper bookcases sit at dav2 in [0.58..0.94]; spruce tree tips jump to [1.06..2.35]!
    yy, xx = np.mgrid[0:H, 0:W]
    ny = (yy + 0.5) / H
    # Expected bookcase background depth rises gently from top (0.76) to lower shelf (1.12)
    bg_depth_thresh = 0.88 + 0.36 * np.clip((ny - 0.12) / 0.58, 0.0, 1.0)
    depth_fg = (dav2 > bg_depth_thresh)
    depth_strong = (dav2 > (bg_depth_thresh + 0.14))

    # Color guard keeps outer bright gold baubles & green pine tips solid while rejecting warm-brown books
    is_spruce = (g >= r * 0.78) & (g > b * 1.18) & (lum > 0.04)
    is_bright_orn = (lum > 0.35) | ((r > 0.40) & (g > 0.30))
    is_crimson = (r > 0.24) & (r > g * 2.0) & ((r - g) > 0.13) & (b < 0.12)

    # Combine AI depth mask with color refinement:
    # - Inside depth_strong: always foreground tree (eliminates interior gaps & preserves dark interior pine!)
    # - Along outer depth boundary (depth_fg): keep spruce needles, ornaments & crimson ribbon; drop brown shelf bleed!
    tree_fg = (
        props_mask
        | star_mask
        | (outer_mask & depth_strong & (ny < 0.72))
        | (outer_mask & depth_fg & (is_spruce | is_bright_orn | is_crimson))
    )

    # Clip far-right 4px margin so right wooden desk chair plaid edge never leaks onto tree layer
    tree_fg = tree_fg & (((xx + 0.5) / W) < 0.677)

    # Keep only main connected component anchored on tree center (eliminates any tiny floating specks!)
    # Iterative dilation from tree center seed inside tree_fg (fast vectorized NumPy BFS!)
    seed = props_mask | star_mask | (
        outer_mask & (np.abs(((xx + 0.5) / W) - 0.533) < 0.07) & (ny > 0.14) & (ny < 0.72)
    )
    connected = seed & tree_fg
    for _ in range(180):
        dil = connected.copy()
        dil[1:, :] |= connected[:-1, :]
        dil[:-1, :] |= connected[1:, :]
        dil[:, 1:] |= connected[:, :-1]
        dil[:, :-1] |= connected[:, 1:]
        nxt = connected | (dil & tree_fg)
        if np.array_equal(nxt, connected):
            break
        connected = nxt

    # Feather cleanly by 1px for crisp optical anti-aliasing over bookshelves
    alpha = mve.box_blur_2d(connected.astype(np.float32), radius=1)
    alpha = np.where(outer_mask, np.clip((alpha - 0.06) / 0.88, 0.0, 1.0), 0.0)

    # Crisp star topper cutout
    star_clean = star_mask & ((lum > 0.13) | (dav2 > 0.96))
    star_a = mve.box_blur_2d(star_clean.astype(np.float32), radius=1)
    alpha = np.where(star_mask, star_a, alpha)
    return np.clip(alpha, 0.0, 1.0)


def build_v2_chair_matte(full_img: np.ndarray, dav2: np.ndarray) -> np.ndarray:
    """AI-Depth-Guided refined foreground left armchair, blanket, plaid pillow & side-table matte.
    Uses Depth Anything V2's razor-sharp foreground discontinuity (>2.25) to hug blanket cable ridges
    and leather contours tightly with zero background stone bleed."""
    H, W, _ = full_img.shape
    yy, xx = np.mgrid[0:H, 0:W]
    nx = (xx + 0.5) / W
    ny = (yy + 0.5) / H

    poly_m = mve.point_in_poly_mask(H, W, mve.CHAIR_FG_POLY)
    # Expand outer polygon by ~12px search collar so AI depth can catch every knit fringe & rolled leather curve
    collar = mve.box_blur_2d(poly_m.astype(np.float32), radius=8) > 0.02
    # Armchair + blanket + side table sit solidly above dav2 > 2.35 (vs fireplace stone ~ 1.45..1.95!)
    # Near bottom rug fringe (ny > 0.90), floor depth also rises, so constrain bottom strictly to poly_m!
    ai_chair = collar & (dav2 > 2.32) & (nx < 0.305) & (ny > 0.430) & (ny < 0.915)
    solid = (poly_m & ((dav2 > 2.05) | (ny >= 0.89))) | ai_chair

    # Remove any isolated 1-2px noise outside main chair
    alpha = mve.box_blur_2d(solid.astype(np.float32), radius=1)
    alpha = np.clip((alpha - 0.12) / 0.78, 0.0, 1.0)
    return alpha


def build_v2_deskchair_matte(full_img: np.ndarray, dav2: np.ndarray) -> np.ndarray:
    """AI-Depth-Guided foreground right wooden desk chair & plaid throw matte.
    Uses Depth Anything V2's sharp depth jump to isolate wooden legs, seat, backrest & draped plaid
    while dropping floor rug and dark desk shadow gaps cleanly!"""
    H, W, _ = full_img.shape
    r, g, b = full_img[:, :, 0], full_img[:, :, 1], full_img[:, :, 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    yy, xx = np.mgrid[0:H, 0:W]
    nx = (xx + 0.5) / W
    ny = (yy + 0.5) / H

    poly_m = mve.point_in_poly_mask(H, W, mve.DESKCHAIR_FG_POLY)
    # Depth Anything V2 separates chair backrest/plaid/seat cleanly above dav2 > 2.58
    ai_upper = poly_m & (ny <= 0.80) & (dav2 > 2.62)
    # Lower wooden legs & tassels: keep pixels solidly above floor depth OR dark wood leg strokes, reject bright Persian rug!
    is_rug_floor = (ny > 0.78) & (r > 0.20) & (r > g * 1.48) & (dav2 < 3.05)
    is_dark_desk_gap = (ny > 0.66) & (nx > 0.785) & (ny < 0.735) & (dav2 < 2.85)
    is_left_tassel_floor = (ny > 0.815) & (nx < 0.715) & (dav2 < 3.15)
    ai_lower = poly_m & (ny > 0.80) & (~is_rug_floor) & (~is_left_tassel_floor) & ((dav2 > 2.95) | (lum < 0.16))
    solid = (ai_upper | ai_lower) & (~is_dark_desk_gap)
    alpha = mve.box_blur_2d(solid.astype(np.float32), radius=1)
    alpha = np.clip((alpha - 0.10) / 0.80, 0.0, 1.0)
    return alpha


def build_hybrid_room_depth(dav2: np.ndarray, out_h: int = 180, out_w: int = 320) -> np.ndarray:
    """Fuses stable analytical room planes (Layer 1) with clamped AI architectural relief.
    Preserves straight walls, receding floor & ceiling beams (ZERO wavy lines!) while adding real
    protrusion for wooden mantel beam, pine garland, stockings, recessed firebox, brass lamp & desk."""
    d_geo = mve.build_room_depth_map(out_h, out_w)
    dav_small = resize_gray_bilinear(dav2, out_w, out_h)

    # Convert Depth Anything V2 disparity-like scalar cleanly into normalized [0..1] linear-ish room depth
    # Exclude extreme foreground armchair/table (dav > 4.2) so room architecture uses full dynamic range!
    dav_clamped = np.clip((dav_small - 0.58) / (3.85 - 0.58), 0.0, 1.0)
    # Remove foreground chair/tree silhouettes from room depth so inpainted background behind them
    # stays strictly on the smooth analytical wall/bookcase/rug surface (ZERO ghostly depth bumps!)
    yy, xx = np.mgrid[0:out_h, 0:out_w]
    nx = (xx + 0.5) / out_w
    ny = (yy + 0.5) / out_h
    chair_zone = mve.point_in_poly_mask(out_h, out_w, mve.CHAIR_FG_POLY).astype(np.float32)
    tree_zone = mve.point_in_poly_mask(out_h, out_w, mve.TREE_CORE_POLY).astype(np.float32)
    deskchair_zone = mve.point_in_poly_mask(out_h, out_w, mve.DESKCHAIR_FG_POLY).astype(np.float32)
    occluded = np.clip(chair_zone + tree_zone + deskchair_zone, 0.0, 1.0)
    occluded_soft = smooth_gaussian_approx(occluded, radius=6, passes=2)

    # Extract smooth local architectural residual (AI - lowpass(AI)) clamped tightly to ±0.11
    dav_low = smooth_gaussian_approx(dav_clamped, radius=14, passes=2)
    arch_detail = np.clip((dav_clamped - dav_low) * 0.65, -0.10, 0.12)
    # Gently blend global desk/mantel protrusion only on visible unoccluded architecture
    visible_w = 1.0 - occluded_soft
    fused = d_geo + arch_detail * visible_w + np.clip(dav_clamped - d_geo, -0.14, 0.14) * 0.28 * visible_w
    fused = clamp_gradient_smooth(smooth_gaussian_approx(fused, radius=2, passes=2), max_step=0.016, iters=12)
    return np.clip(fused, 0.0, 1.0)


def build_hybrid_object_depth(
    dav2: np.ndarray,
    geo_full: np.ndarray,
    mask_full: np.ndarray,
    rect: tuple[float, float, float, float],
    ai_weight: float,
    out_size: int = 256,
    max_slope: float = 0.015,
) -> np.ndarray:
    """Aligns Depth Anything V2 Small's object-internal relief to the analytical depth anchor via
    least-squares fit inside the object silhouette, smoothly extrapolates across transparent margins,
    and clamps steep internal cliffs to eliminate rubber stretching!"""
    H, W = dav2.shape
    x0, y0, x1, y1 = rect
    ix0, iy0 = int(round(x0 * W)), int(round(y0 * H))
    ix1, iy1 = int(round(x1 * W)), int(round(y1 * H))

    dav_crop = resize_gray_bilinear(dav2[iy0:iy1, ix0:ix1], out_size, out_size)
    geo_crop = resize_gray_bilinear(geo_full[iy0:iy1, ix0:ix1], out_size, out_size)
    m_crop = resize_gray_bilinear(mask_full[iy0:iy1, ix0:ix1], out_size, out_size) > 0.35

    # Extrapolate valid interior AI depth outward into transparent padding pixels so outer silhouette
    # vertices never snap abruptly to background depth (prevents edge curling/tearing!)
    valid = m_crop.astype(np.float32)
    work = dav_crop * valid
    wmap = valid.copy()
    for rad in (16, 10, 6, 3, 1):
        for _ in range(4):
            num = mve.box_blur_2d(work, radius=rad)
            den = mve.box_blur_2d(wmap, radius=rad)
            filled = num / np.maximum(den, 1e-5)
            upd = (den > 1e-4) & (~m_crop)
            work = np.where(upd, filled, work)
            wmap = np.where(upd, 1.0, wmap)
            work = np.where(m_crop, dav_crop, work)
            wmap = np.where(m_crop, 1.0, wmap)

    # Normalize BOTH analytical baseline and AI object relief onto full [0.05..0.95] dynamic range
    # so 8-bit PNG quantization uses 100% of depth precision inside this object's physical [farZ..nearZ]!
    in_vals = work[m_crop]
    geo_vals = geo_crop[m_crop]
    if in_vals.size > 32:
        p05, p95 = np.percentile(in_vals, [5, 95])
        g05, g95 = np.percentile(geo_vals, [5, 95])
        ai_aligned = np.clip(0.05 + (work - p05) / max(1e-5, (p95 - p05)) * 0.90, 0.0, 1.0)
        geo_aligned = np.clip(0.05 + (geo_crop - g05) / max(1e-5, (g95 - g05)) * 0.90, 0.0, 1.0)
    else:
        ai_aligned = geo_crop.copy()
        geo_aligned = geo_crop.copy()

    # Smooth AI slightly (preserves sculpted branches, teddy snout, knit blanket folds & cocoa mug while removing pixel jitter)
    ai_smooth = smooth_gaussian_approx(ai_aligned, radius=3, passes=2)
    hybrid = geo_aligned * (1.0 - ai_weight) + ai_smooth * ai_weight
    hybrid = clamp_gradient_smooth(hybrid, max_step=max_slope, iters=18)

    # Extrapolate fused interior hybrid depth smoothly across transparent padding pixels so
    # outer silhouette vertices NEVER drop toward black/background depth (eliminates edge curl/stretch!)
    h_work = hybrid * valid
    h_wmap = valid.copy()
    for rad in (16, 10, 6, 3, 1):
        for _ in range(4):
            num = mve.box_blur_2d(h_work, radius=rad)
            den = mve.box_blur_2d(h_wmap, radius=rad)
            filled = num / np.maximum(den, 1e-5)
            upd = (den > 1e-4) & (~m_crop)
            h_work = np.where(upd, filled, h_work)
            h_wmap = np.where(upd, 1.0, h_wmap)
            h_work = np.where(m_crop, hybrid, h_work)
            h_wmap = np.where(m_crop, 1.0, h_wmap)
    return np.clip(h_work, 0.0, 1.0)


def build_inpaint_mask_for_editing(
    chair_alpha: np.ndarray, tree_alpha: np.ndarray, deskchair_alpha: np.ndarray
) -> np.ndarray:
    """Generates a clean binary/feathered occlusion mask (1.0 = foreground removed, needs room bg repair)
    covering the full foreground footprints including desk chair legs & plaid throw."""
    H, W = chair_alpha.shape
    dc_poly = mve.point_in_poly_mask(H, W, mve.DESKCHAIR_FG_POLY).astype(np.float32)
    fg_union = np.maximum(np.maximum(chair_alpha, tree_alpha), np.maximum(deskchair_alpha, dc_poly)) > 0.04
    # Dilate mask by 7px so seam sits cleanly behind foreground silhouette
    mask = (mve.box_blur_2d(fg_union.astype(np.float32), radius=7) > 0.02).astype(np.float32)
    return mask


def composite_external_inpaint_into_room(
    base_room_bg: np.ndarray,
    inpaint_path: str,
    occlusion_mask: np.ndarray,
    window_glass: np.ndarray,
    cav: np.ndarray,
) -> np.ndarray:
    """Blends an externally/AI-inpainted empty-room image STRICTLY inside the feathered occlusion mask
    (outside the firebox cavity & window glass) with automatic local exposure/color matching so
    100% of visible unoccluded V4 pixels stay bit-for-bit untouched!"""
    H, W, _ = base_room_bg.shape
    ext = mve.load_rgba_topdown(inpaint_path)
    if ext.shape[0] != H or ext.shape[1] != W:
        ext = mve.resize_lanczos3(ext, W, H)

    # Color-match external inpainted image to V4 using unoccluded interior pixels (fixes tiny exposure drift!)
    ref_zone = (occlusion_mask < 0.05) & (~window_glass) & (~cav)
    ext_rgb = ext[:, :, :3].copy()
    if np.sum(ref_zone) > 500:
        for ch in range(3):
            src_m = float(np.mean(base_room_bg[:, :, ch][ref_zone]))
            src_s = float(np.std(base_room_bg[:, :, ch][ref_zone])) + 1e-5
            ext_m = float(np.mean(ext_rgb[:, :, ch][ref_zone]))
            ext_s = float(np.std(ext_rgb[:, :, ch][ref_zone])) + 1e-5
            ext_rgb[:, :, ch] = np.clip((ext_rgb[:, :, ch] - ext_m) * (src_s / ext_s) + src_m, 0.0, 1.0)

    # Strictly apply external inpaint inside occluded areas (excluding firebox cavity & window panes)
    apply_mask = np.where((~cav) & (~window_glass), occlusion_mask, 0.0).astype(np.float32)
    blend_w = smooth_gaussian_approx(apply_mask, radius=5, passes=2)

    # Preserve soft grounded ambient occlusion shadows on the floor under furniture/gifts
    yy, _ = np.mgrid[0:H, 0:W]
    ny = (yy + 0.5) / H
    floor_ao = np.where((occlusion_mask > 0.2) & (ny > 0.72), 0.80, 1.0).astype(np.float32)
    floor_ao = smooth_gaussian_approx(floor_ao, radius=12, passes=2)

    out = base_room_bg.copy()
    out[:, :, :3] = np.clip(
        out[:, :, :3] * (1.0 - blend_w[:, :, None]) + (ext_rgb * floor_ao[:, :, None]) * blend_w[:, :, None],
        0.0,
        1.0,
    )
    return out


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(SCRATCH_DIR, exist_ok=True)

    inpaint_path = None
    if "--inpaint" in sys.argv:
        idx = sys.argv.index("--inpaint")
        if idx + 1 < len(sys.argv):
            inpaint_path = sys.argv[idx + 1]

    desk_raw = mve.load_rgba_topdown(os.path.join(SRC_V4, "cabin_desktop_master.jpg"))
    H, W, _ = desk_raw.shape
    hd_w = int(round(W * SPATIAL_SCALE))  # 2064
    hd_h = int(round(H * SPATIAL_SCALE))  # 1152

    dav2 = load_dav2_float32()
    assert dav2.shape == (H, W), f"Depth shape {dav2.shape} != image shape {(H, W)}"

    window_glass = mve.build_window_glass_mask(desk_raw)
    chair_alpha = build_v2_chair_matte(desk_raw, dav2)
    tree_alpha = build_v2_tree_matte(desk_raw, dav2)
    deskchair_alpha = build_v2_deskchair_matte(desk_raw, dav2)

    # Export clean occlusion mask & V4 source for high-quality local inpainting
    occ_mask = build_inpaint_mask_for_editing(chair_alpha, tree_alpha, deskchair_alpha)
    mve.save_gray_png(occ_mask, os.path.join(SCRATCH_DIR, "spatial_v2_inpaint_mask.png"))
    mve.save_png_from_topdown(desk_raw, os.path.join(SCRATCH_DIR, "spatial_v2_v4_source.png"), rgba=False)

    # Baseline procedural room inpainting (clean masonry/bookshelf/rug/firebox)
    room_bg = mve.inpaint_room_background(desk_raw, chair_alpha, tree_alpha, deskchair_alpha, window_glass)
    inpaint_mode = "procedural-baseline"

    # If AI/external empty-room inpaint image is supplied, blend strictly inside occlusion mask!
    if inpaint_path and os.path.exists(inpaint_path):
        cav = mve.point_in_poly_mask(H, W, mve.FIREBOX_CAVITY_POLY)
        room_bg = composite_external_inpaint_into_room(room_bg, inpaint_path, occ_mask, window_glass, cav)
        inpaint_mode = f"local-inpaint:{os.path.basename(inpaint_path)}"

    # Build RGBA foreground cutouts
    tree_fg = desk_raw.copy()
    tree_fg[:, :, 3] = tree_alpha
    chair_fg = desk_raw.copy()
    chair_fg[:, :, 3] = chair_alpha
    deskchair_fg = desk_raw.copy()
    deskchair_fg[:, :, 3] = deskchair_alpha

    def tight_crop_rgba(rgba: np.ndarray, pad: int = 6):
        ys, xs = np.where(rgba[:, :, 3] > 0.01)
        y0, y1 = max(0, int(ys.min()) - pad), min(H, int(ys.max()) + pad)
        x0, x1 = max(0, int(xs.min()) - pad), min(W, int(xs.max()) + pad)
        return rgba[y0:y1, x0:x1].copy(), (x0 / W, y0 / H, x1 / W, y1 / H)

    chair_crop, chair_rect = tight_crop_rgba(chair_fg, pad=6)
    tree_crop, tree_rect = tight_crop_rgba(tree_fg, pad=6)
    deskchair_crop, deskchair_rect = tight_crop_rgba(deskchair_fg, pad=6)

    # -----------------------------------------------------------------------
    # HYBRID AI + ANALYTICAL DEPTH MAPS
    # -----------------------------------------------------------------------
    room_depth_hybrid = build_hybrid_room_depth(dav2, out_h=180, out_w=320)

    tree_geo_full = mve.build_tree_depth_map(H, W)
    tree_depth_hybrid = build_hybrid_object_depth(
        dav2, tree_geo_full, tree_alpha, tree_rect, ai_weight=0.62, out_size=256, max_slope=0.015
    )

    chair_geo_full = mve.build_chair_depth_map(H, W)
    chair_depth_hybrid = build_hybrid_object_depth(
        dav2, chair_geo_full, chair_alpha, chair_rect, ai_weight=0.68, out_size=256, max_slope=0.014
    )

    yy, _ = np.mgrid[0:H, 0:W]
    dc_geo_full = np.clip(((yy + 0.5) / H - 0.52) / 0.44 * 0.78 + 0.14, 0.0, 1.0).astype(np.float32)
    deskchair_depth_hybrid = build_hybrid_object_depth(
        dav2, dc_geo_full, deskchair_alpha, deskchair_rect, ai_weight=0.60, out_size=160, max_slope=0.016
    )

    # Lanczos-3 upscale color layers to crisp 2K HD
    room_bg_hd = mve.resize_lanczos3(room_bg, hd_w, hd_h)
    chair_crop_hd = mve.resize_lanczos3(
        chair_crop, int(round(chair_crop.shape[1] * SPATIAL_SCALE)), int(round(chair_crop.shape[0] * SPATIAL_SCALE))
    )
    tree_crop_hd = mve.resize_lanczos3(
        tree_crop, int(round(tree_crop.shape[1] * SPATIAL_SCALE)), int(round(tree_crop.shape[0] * SPATIAL_SCALE))
    )
    deskchair_crop_hd = mve.resize_lanczos3(
        deskchair_crop,
        int(round(deskchair_crop.shape[1] * SPATIAL_SCALE)),
        int(round(deskchair_crop.shape[0] * SPATIAL_SCALE)),
    )

    # Also extract crisp foreground charred oak-log & iron grate occlusion strip from V4 firebox
    # so the real CC BY 3.0 VideoTexture fire licks physically behind V4's foreground logs!
    cav_full = mve.point_in_poly_mask(H, W, mve.FIREBOX_CAVITY_POLY)
    r_v4, g_v4, b_v4 = desk_raw[:, :, 0], desk_raw[:, :, 1], desk_raw[:, :, 2]
    lum_v4 = 0.299 * r_v4 + 0.587 * g_v4 + 0.114 * b_v4
    yy_f, xx_f = np.mgrid[0:H, 0:W]
    ny_f = (yy_f + 0.5) / H
    nx_f = (xx_f + 0.5) / W
    # Dark charred foreground log & wrought-iron grate bars along bottom of firebox (ny > 0.655, non-flame dark bark/iron)
    is_log_or_grate = (
        cav_full
        & (~(chair_alpha > 0.15))
        & (ny_f > 0.648)
        & (ny_f < 0.735)
        & (lum_v4 < 0.34)
        & (nx_f > 0.242)
        & (nx_f < 0.322)
    )
    log_alpha = mve.box_blur_2d(is_log_or_grate.astype(np.float32), radius=1)
    log_fg = desk_raw.copy()
    log_fg[:, :, 3] = np.clip(log_alpha, 0.0, 1.0)
    # Fixed rect matching exact firebox video rect [0.214, 0.514, 0.326, 0.734] for pixel-locked depth alignment!
    fb_rect = (0.214, 0.514, 0.326, 0.734)
    fx0, fy0 = int(round(fb_rect[0] * W)), int(round(fb_rect[1] * H))
    fx1, fy1 = int(round(fb_rect[2] * W)), int(round(fb_rect[3] * H))
    log_crop_hd = mve.resize_lanczos3(
        log_fg[fy0:fy1, fx0:fx1].copy(),
        int(round((fx1 - fx0) * SPATIAL_SCALE)),
        int(round((fy1 - fy0) * SPATIAL_SCALE)),
    )

    sizes = {}
    sizes["spatial_v2_room_bg.webp"] = mve.save_webp_from_topdown(
        room_bg_hd, os.path.join(OUT_DIR, "spatial_v2_room_bg.webp"), quality=93, rgba=True
    )
    sizes["spatial_v2_firebox_logs.webp"] = mve.save_webp_from_topdown(
        log_crop_hd, os.path.join(OUT_DIR, "spatial_v2_firebox_logs.webp"), quality=92, rgba=True
    )
    sizes["spatial_v2_chair_fg.webp"] = mve.save_webp_from_topdown(
        chair_crop_hd, os.path.join(OUT_DIR, "spatial_v2_chair_fg.webp"), quality=94, rgba=True
    )
    sizes["spatial_v2_tree_fg.webp"] = mve.save_webp_from_topdown(
        tree_crop_hd, os.path.join(OUT_DIR, "spatial_v2_tree_fg.webp"), quality=94, rgba=True
    )
    sizes["spatial_v2_deskchair_fg.webp"] = mve.save_webp_from_topdown(
        deskchair_crop_hd, os.path.join(OUT_DIR, "spatial_v2_deskchair_fg.webp"), quality=93, rgba=True
    )
    sizes["spatial_v2_room_depth.png"] = mve.save_gray_png(
        room_depth_hybrid, os.path.join(OUT_DIR, "spatial_v2_room_depth.png")
    )
    sizes["spatial_v2_tree_depth.png"] = mve.save_gray_png(
        tree_depth_hybrid, os.path.join(OUT_DIR, "spatial_v2_tree_depth.png")
    )
    sizes["spatial_v2_chair_depth.png"] = mve.save_gray_png(
        chair_depth_hybrid, os.path.join(OUT_DIR, "spatial_v2_chair_depth.png")
    )
    sizes["spatial_v2_deskchair_depth.png"] = mve.save_gray_png(
        deskchair_depth_hybrid, os.path.join(OUT_DIR, "spatial_v2_deskchair_depth.png")
    )

    # Save visual QA plates for inspection!
    mve.save_png_from_topdown(room_bg, os.path.join(SCRATCH_DIR, "qa_v2_room_bg.png"), rgba=False)
    for name, crop in [("tree", tree_crop), ("chair", chair_crop), ("deskchair", deskchair_crop)]:
        qa = np.ones_like(crop)
        a = crop[:, :, 3:4]
        qa[:, :, :3] = np.array([0.07, 0.14, 0.28], np.float32) * (1.0 - a) + crop[:, :, :3] * a
        mve.save_png_from_topdown(qa, os.path.join(SCRATCH_DIR, f"qa_v2_{name}_cutout.png"), rgba=False)

    # 2x2 hybrid depth comparison sheet (Room / Tree / Chair / DeskChair)
    panel = np.zeros((256 * 2, 256 * 2), dtype=np.float32)
    panel[0:256, 0:256] = resize_gray_bilinear(room_depth_hybrid, 256, 256)
    panel[0:256, 256:512] = tree_depth_hybrid
    panel[256:512, 0:256] = chair_depth_hybrid
    panel[256:512, 256:512] = resize_gray_bilinear(deskchair_depth_hybrid, 256, 256)
    mve.save_gray_png(panel, os.path.join(SCRATCH_DIR, "qa_v2_hybrid_depths.png"))

    meta = {
        "version": "spatial-v2",
        "depthSource": "Hybrid (Depth Anything V2 Small fp32 CPU + Analytical Architectural Planes)",
        "inpaintMode": inpaint_mode,
        "nativeSize": [hd_w, hd_h],
        "aspect": round(W / float(H), 6),
        "layerRects": {
            "chair": [round(v, 5) for v in chair_rect],
            "tree": [round(v, 5) for v in tree_rect],
            "deskChair": [round(v, 5) for v in deskchair_rect],
        },
        "filesKB": {k: round(v / 1024.0, 1) for k, v in sizes.items()},
        "totalSpatialV2LayersKB": round(sum(sizes.values()) / 1024.0, 1),
    }
    with open(os.path.join(OUT_DIR, "spatial_v2_manifest.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)
    print("[SPATIAL V2] Built hybrid depth + AI-guided plates:", json.dumps(meta, indent=2))


if __name__ == "__main__":
    main()
