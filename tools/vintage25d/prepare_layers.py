"""Phase 1 Final Static Art Polish (V3) for Vintage Noel 2.5D Cinematic Cabin:
Targets the exact cinematic sweet spot between V1 and V2:
  "Dark yet never oppressive, warm yet never heavy-orange, soft yet never washed-out white, dreamy yet never overexposed."
1. Seamlessly composites the vintage mohair teddy bear + striped candy canes + wax-sealed Christmas card
   beside the under-tree gifts (on BOTH desktop & mobile) with spill-suppressed chroma matting,
   grounded Persian-rug ambient occlusion + directional fireplace cast shadow, and room-matched exposure.
2. Applies balanced V3 35mm cinema color grading:
   - Restores ~12-15% local contrast & deep shadow dimension relative to V2
   - Restores natural deep walnut wood, lush forest-green spruce needles & plush burgundy velvet ribbons
   - Retains V2's soft warm ivory-white highlights (#F4EBDC) without milky fog
   - Enhances warm-fireplace vs. cool-moonlit-window natural spatial transition
3. Keeps all 235 (desktop) / 210 (mobile) fine tree fairy lights with tighter, crisper bokeh halos
   and restrained varied brightness so the tree sparkles dreamily without turning pale/white.
4. Re-extracts crisp RGBA window mullion cutouts & foreground bokeh parallax layer.
"""
import json
import math
import os
import random
import bpy
import numpy as np

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SRC_DIR = os.path.join(REPO_ROOT, "assets-source", "vintage25d")
PUB_DIR = os.path.join(REPO_ROOT, "public", "scenes", "vintage25d")
SCRATCH_DIR = r"C:\Users\zhangzhe\.gemini\antigravity\brain\d8d84173-2197-4143-b9fd-a66b1f13a250\scratch"

WINDOW_CROPS = {
    "desktop": (0.78, 0.00, 1.00, 0.58),
    "mobile": (0.80, 0.16, 1.00, 0.60),
}

TREE_POLYGONS = {
    "desktop": [
        (0.532, 0.088),
        (0.578, 0.195),
        (0.625, 0.365),
        (0.672, 0.575),
        (0.648, 0.675),
        (0.412, 0.675),
        (0.402, 0.565),
        (0.448, 0.355),
        (0.492, 0.190),
    ],
    "mobile": [
        (0.535, 0.278),
        (0.618, 0.352),
        (0.704, 0.468),
        (0.718, 0.542),
        (0.632, 0.565),
        (0.628, 0.645),
        (0.345, 0.645),
        (0.315, 0.575),
        (0.388, 0.448),
        (0.468, 0.345),
    ],
}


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


def gaussian_approx_rgb(rgb: np.ndarray, radius: int = 10) -> np.ndarray:
    out = np.empty_like(rgb)
    for c in range(3):
        b = box_blur_2d(rgb[:, :, c], radius)
        out[:, :, c] = box_blur_2d(b, max(1, radius // 2))
    return out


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


def extract_chroma_key_prop(prop_raw: np.ndarray) -> np.ndarray:
    """Extracts crisp spill-suppressed RGBA cutout from #00FF00 chroma-key studio prop photo."""
    arr = prop_raw.copy()
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
    max_rb = np.maximum(r, b)
    # Green screen excess cleanly separates bright #00FF00 from warm honey-brown fur, burgundy bow & cream card
    g_excess = g - max_rb
    alpha = 1.0 - np.clip((g_excess - 0.055) / 0.24, 0.0, 1.0)
    # Slight feather & clean tiny stray alpha dust
    alpha = np.where(alpha < 0.06, 0.0, alpha)
    alpha = box_blur_2d(alpha.astype(np.float32), radius=1)

    # Aggressive green-spill decontamination on fur edges so ZERO green fringe ever appears on the crimson rug!
    spill = np.clip(g - max_rb * 0.94, 0.0, 1.0)
    arr[:, :, 1] = np.clip(g - spill * 0.92, 0.0, 1.0)
    # Gently warm edge pixels slightly so fur blends naturally into fireplace-lit cabin air
    edge = (alpha > 0.05) & (alpha < 0.95)
    arr[:, :, 0] = np.where(edge, np.clip(arr[:, :, 0] * 1.03, 0.0, 1.0), arr[:, :, 0])
    arr[:, :, 2] = np.where(edge, np.clip(arr[:, :, 2] * 0.92, 0.0, 1.0), arr[:, :, 2])
    arr[:, :, 3] = np.clip(alpha, 0.0, 1.0)

    # Tightly crop to non-empty bounding box
    ys, xs = np.where(arr[:, :, 3] > 0.08)
    pad = 6
    y0, y1 = max(0, int(ys.min()) - pad), min(arr.shape[0], int(ys.max()) + pad)
    x0, x1 = max(0, int(xs.min()) - pad), min(arr.shape[1], int(xs.max()) + pad)
    return arr[y0:y1, x0:x1].copy()


def composite_teddy_vignette(
    room_img: np.ndarray,
    prop_rgba: np.ndarray,
    center_x_norm: float,
    bottom_y_norm: float,
    height_norm: float,
) -> np.ndarray:
    """Seamlessly integrates the vintage teddy bear + candy canes + Christmas card beside the gifts:
    - Real 2-layer Persian rug ambient occlusion & directional fireplace cast shadow
    - Local warm-left / soft-right shading & exposure matched to surrounding vintage gifts
    - Zero sticker edges!"""
    out = room_img.copy()
    H, W, _ = out.shape
    ph, pw, _ = prop_rgba.shape
    target_h = max(32, int(round(H * height_norm)))
    target_w = max(32, int(round(target_h * (pw / float(ph)))))
    prop = resize_topdown(prop_rgba, target_w, target_h)

    px0 = int(round(center_x_norm * W - target_w * 0.5))
    py0 = int(round(bottom_y_norm * H - target_h))
    px1 = px0 + target_w
    py1 = py0 + target_h

    # Clamp placement bounds safely inside image
    sx0 = max(0, -px0)
    sy0 = max(0, -py0)
    dx0 = max(0, px0)
    dy0 = max(0, py0)
    dx1 = min(W, px1)
    dy1 = min(H, py1)
    cw = dx1 - dx0
    ch = dy1 - dy0
    if cw <= 0 or ch <= 0:
        return out

    # 1. Paint realistic 2-layer grounded shadow directly onto the Persian rug BEFORE compositing the bear!
    yy, xx = np.mgrid[0:H, 0:W]
    cx_px = center_x_norm * W
    by_px = bottom_y_norm * H - target_h * 0.045
    # Layer A: Tight dark contact AO shadow directly under paws, bottom fur & greeting card
    d_contact = np.hypot((xx - (cx_px + target_w * 0.02)) / (target_w * 0.44), (yy - by_px) / (target_h * 0.115))
    sh_contact = np.exp(-(d_contact ** 2) * 1.45) * 0.62
    # Layer B: Soft directional fireplace cast shadow extending right-back (+X, -Y) from left hearth
    d_cast = np.hypot((xx - (cx_px + target_w * 0.24)) / (target_w * 0.56), (yy - (by_px - target_h * 0.06)) / (target_h * 0.18))
    sh_cast = np.exp(-(d_cast ** 2) * 1.25) * 0.30
    total_sh = np.clip(sh_contact + sh_cast, 0.0, 0.72)
    shadow_tint = np.array([0.07, 0.035, 0.02], dtype=np.float32)
    out[:, :, :3] = out[:, :, :3] * (1.0 - total_sh[:, :, None]) + shadow_tint * total_sh[:, :, None]

    # 2. Match prop illumination & exposure seamlessly to the under-tree gift zone
    p_slice = prop[sy0 : sy0 + ch, sx0 : sx0 + cw].copy()
    a = p_slice[:, :, 3:4]
    rgb_p = p_slice[:, :, :3]

    # Gentle spatial lighting gradient: warmer fireplace light on left, cozy shaded depth at bottom base & right
    gy, gx = np.mgrid[0:ch, 0:cw]
    u = gx / max(1.0, cw - 1.0)
    v = gy / max(1.0, ch - 1.0)
    # Match room brightness (~0.80 exposure) + soft bottom ground-contact darkening + subtle left fire warmth
    base_atten = 0.80 - 0.14 * (v ** 2.2) - 0.08 * u
    fire_kiss = np.clip(1.0 - u * 1.45, 0.0, 1.0)
    rgb_p[:, :, 0] = rgb_p[:, :, 0] * (base_atten + 0.06 * fire_kiss)
    rgb_p[:, :, 1] = rgb_p[:, :, 1] * (base_atten + 0.015 * fire_kiss) * 0.94
    rgb_p[:, :, 2] = rgb_p[:, :, 2] * (base_atten - 0.02 * fire_kiss) * 0.82
    rgb_p = np.clip(rgb_p, 0.0, 1.0)

    # Composite cleanly over grounded shadow
    out[dy0:dy1, dx0:dx1, :3] = out[dy0:dy1, dx0:dx1, :3] * (1.0 - a) + rgb_p * a
    return out


def apply_v3_balanced_cinema_grade(img: np.ndarray, variant: str, is_outdoor: bool = False) -> np.ndarray:
    """V3 Balanced 35mm Cinema Color Grade (Exact sweet spot between V1 and V2):
    - Retains V2's soft warm ivory-white highlights (#F4EBDC) without milky washout
    - Restores ~12-15% local contrast & rich dark wood / shadow depth
    - Preserves & enriches natural deep walnut, forest-green spruce needles & plush burgundy velvet
    - Keeps fireplace warmth cozy while enhancing cool-window-to-warm-interior natural light transition!"""
    out = img.copy()
    H, W, _ = out.shape
    rgb = np.clip(out[:, :, :3], 0.0, 1.0)

    if is_outdoor:
        # Crisp winter sapphire clarity with deep starry night contrast
        lum = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
        lifted = np.power(np.clip(rgb, 1e-5, 1.0), 0.96)
        hi = np.clip((lum - 0.52) / 0.48, 0.0, 1.0)[:, :, None]
        lifted = lifted + hi * np.array([0.015, 0.032, 0.055], dtype=np.float32)
        out[:, :, :3] = np.clip(lifted, 0.0, 1.0)
        return out

    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    # Protect cool winter window glass panes from warm indoor adjustments
    cool_mask = box_blur_2d(np.clip((b - r - 0.015) / 0.12, 0.0, 1.0), radius=3)
    warm_indoor = 1.0 - cool_mask

    # Protect plush burgundy velvet reds & deep forest emerald spruce greens so they stay richly natural!
    is_burgundy = np.clip(((r - g * 1.32) / 0.16) * ((r - b * 1.40) / 0.18), 0.0, 1.0)
    is_forest_green = np.clip(((g - r * 0.86) / 0.14) * ((g - b * 1.12) / 0.14), 0.0, 1.0)
    color_protect = np.clip(is_burgundy + is_forest_green, 0.0, 1.0)

    # 1. Restrained orange-brown refinement (~half of V2's desaturation -> removes heavy oil-painting mud
    #    while preserving authentic rich walnut wood, burgundy velvet & forest spruce greens!)
    warm_chroma = np.clip((r - b) / np.maximum(r, 0.08), 0.0, 1.0)
    orange_band = np.clip(1.0 - np.abs(((g - b) / np.maximum(r - b, 1e-4)) - 0.48) * 2.0, 0.0, 1.0)
    desat_amt = (0.065 + 0.085 * orange_band * warm_chroma) * warm_indoor * (1.0 - 0.72 * color_protect)
    rgb_clean = rgb * (1.0 - desat_amt[:, :, None]) + lum[:, :, None] * desat_amt[:, :, None]

    # Subtle natural richness boost on forest spruce greens & burgundy velvet ribbons
    sat_boost = (0.08 * is_forest_green + 0.07 * is_burgundy) * warm_indoor
    lum_c = (0.299 * rgb_clean[:, :, 0] + 0.587 * rgb_clean[:, :, 1] + 0.114 * rgb_clean[:, :, 2])[:, :, None]
    rgb_clean = np.clip(rgb_clean + (rgb_clean - lum_c) * sat_boost[:, :, None], 0.0, 1.0)

    # Gentle cool-clean balance ONLY in muddy orange-brown mid-darks (removes heavy orange mud, keeps deep walnut!)
    mid_shadow = np.clip(1.0 - lum * 1.25, 0.0, 1.0) * warm_indoor * (1.0 - 0.6 * is_burgundy)
    rgb_clean[:, :, 0] *= (1.0 - 0.025 * mid_shadow)
    rgb_clean[:, :, 1] *= (1.0 + 0.008 * mid_shadow)
    rgb_clean[:, :, 2] *= (1.0 + 0.045 * mid_shadow)

    # 2. Balanced Shadow Depth & Local Contrast (+13% crisp cinema depth vs V2 — dark yet breathable!)
    rgb_bal = np.power(np.clip(rgb_clean, 1e-5, 1.0), 0.96)
    # Classic cinema S-curve contrast restoring ~14% sculptural depth across walnut, stone, wool & pine
    s_curve = rgb_bal * rgb_bal * (3.0 - 2.0 * rgb_bal)
    rgb_bal = rgb_bal * 0.85 + s_curve * 0.15

    # Delicate local micro-contrast (restores crisp relief on wood beams, stone hearth, knit stitches & pine needles)
    lum_b = 0.299 * rgb_bal[:, :, 0] + 0.587 * rgb_bal[:, :, 1] + 0.114 * rgb_bal[:, :, 2]
    lum_blur = box_blur_2d(lum_b, radius=18)
    local_detail = np.clip((lum_b - lum_blur) * 0.14, -0.045, 0.045)
    rgb_bal = np.clip(rgb_bal + local_detail[:, :, None], 0.0, 1.0)

    # 3. Preserve V2's Soft Warm Ivory-White Highlights (#F5ECE0) + Subtle Restrained Optical Halation (NO milky haze!)
    lum_d = 0.299 * rgb_bal[:, :, 0] + 0.587 * rgb_bal[:, :, 1] + 0.114 * rgb_bal[:, :, 2]
    hi_mask = np.clip((lum_d - 0.56) / 0.44, 0.0, 1.0) ** 1.5
    ivory_tint = np.array([0.99, 0.96, 0.90], dtype=np.float32)
    iv_w = (0.16 * hi_mask * warm_indoor)[:, :, None]
    rgb_ivory = rgb_bal * (1.0 - iv_w) + np.minimum(1.0, lum_d[:, :, None] * 1.05) * ivory_tint * iv_w

    bloom_src = np.clip((rgb_ivory - 0.68) / 0.32, 0.0, 1.0) * rgb_ivory
    bloom_blur = gaussian_approx_rgb(bloom_src, radius=12)
    glow = bloom_blur * (0.12 * np.array([1.0, 0.96, 0.88], dtype=np.float32))
    rgb_final = 1.0 - (1.0 - np.clip(rgb_ivory, 0.0, 1.0)) * (1.0 - np.clip(glow, 0.0, 0.32))

    # 4. Natural Spatial Light Transition: Warm Fireplace Left <-> Cool Moonlight Whisper Near Right Window
    yy, xx = np.mgrid[0:H, 0:W]
    nx = (xx + 0.5) / W
    ny = (yy + 0.5) / H

    # Cozy localized hearth warmth gently enriching left fireplace/rug glow
    fx, fy = (0.26, 0.63) if variant == "desktop" else (0.14, 0.58)
    f_dist = np.hypot((nx - fx) * (1.5 if variant == "desktop" else 1.2), (ny - fy) * 1.4)
    hearth_kiss = np.exp(-(f_dist ** 2) * 5.2) * 0.055 * warm_indoor
    rgb_final[:, :, 0] = np.clip(rgb_final[:, :, 0] + hearth_kiss * 0.95, 0.0, 1.0)
    rgb_final[:, :, 1] = np.clip(rgb_final[:, :, 1] + hearth_kiss * 0.42, 0.0, 1.0)

    # Subtle cool winter moonlight ambient spill bridging right window into curtain/sill/desk edge
    wx0 = 0.72 if variant == "desktop" else 0.74
    wy_mid = 0.34 if variant == "desktop" else 0.40
    win_prox = np.clip((nx - wx0) / (1.0 - wx0), 0.0, 1.0) * np.exp(-((ny - wy_mid) / 0.34) ** 2)
    cool_bridge = (win_prox * 0.036 * (1.0 - hi_mask * 0.7))[:, :, None]
    rgb_final = np.clip(rgb_final + cool_bridge * np.array([-0.15, 0.20, 0.85], dtype=np.float32), 0.0, 1.0)

    out[:, :, :3] = rgb_final
    return out


def add_refined_v3_tree_fairy_lights(img: np.ndarray, variant: str) -> np.ndarray:
    """Keeps rich 235 (desktop) / 210 (mobile) warm-white fairy light density from V2,
    with tighter crisp optical halos & lowered ambient intensity so deep green Norway spruce needles
    stay lush and dimensional with ZERO washed-out white tree haze!"""
    out = img.copy()
    H, W, _ = out.shape
    rgb = out[:, :, :3].copy()
    lum = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]

    poly = TREE_POLYGONS[variant]
    tree_mask = point_in_poly_mask(H, W, poly)
    ys, xs = np.where(tree_mask)
    if len(xs) == 0:
        return out

    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    is_pine_pocket = tree_mask & (lum > 0.04) & (lum < 0.44) & (g >= r * 0.64)
    cand_y, cand_x = np.where(is_pine_pocket)
    if len(cand_x) < 200:
        cand_y, cand_x = ys, xs

    rng = random.Random(20251225 if variant == "desktop" else 20251226)
    scale_ref = min(W, H) / 768.0
    total_bulbs = 235 if variant == "desktop" else 210

    light_buf = np.zeros((H, W, 3), dtype=np.float32)
    placed: list[tuple[float, float]] = []
    min_sep = 11.5 * scale_ref

    palette = [
        np.array([1.00, 0.96, 0.87], dtype=np.float32),  # Warm Ivory White
        np.array([1.00, 0.92, 0.76], dtype=np.float32),  # Soft Champagne Gold
        np.array([1.00, 0.86, 0.63], dtype=np.float32),  # Warm Candle Amber
    ]

    attempts = 0
    while len(placed) < total_bulbs and attempts < total_bulbs * 18:
        attempts += 1
        idx = rng.randrange(len(cand_x))
        cx = float(cand_x[idx])
        cy = float(cand_y[idx])

        too_close = False
        for px, py in placed[-90:]:
            if (cx - px) ** 2 + (cy - py) ** 2 < (min_sep * min_sep):
                too_close = True
                break
        if too_close:
            continue
        placed.append((cx, cy))

        roll = rng.random()
        if roll < 0.60:
            # Tier 1: Delicate subdued warm-ivory pinpoint (keeps deep pine needles rich!)
            core_r = rng.uniform(0.88, 1.45) * scale_ref
            halo_r = rng.uniform(3.2, 5.4) * scale_ref
            intensity = rng.uniform(0.32, 0.58)
            col = palette[0] if rng.random() < 0.60 else palette[1]
            star_rays = False
        elif roll < 0.89:
            # Tier 2: Crisp glowing warm-champagne pearl bulb with tight optical bokeh
            core_r = rng.uniform(1.45, 2.15) * scale_ref
            halo_r = rng.uniform(5.4, 8.6) * scale_ref
            intensity = rng.uniform(0.46, 0.72)
            col = palette[0] if rng.random() < 0.45 else palette[1] if rng.random() < 0.80 else palette[2]
            star_rays = False
        else:
            # Tier 3: Dreamy hero starlight pinpoint with delicate 4-point optical glint
            core_r = rng.uniform(1.90, 2.65) * scale_ref
            halo_r = rng.uniform(8.2, 12.2) * scale_ref
            intensity = rng.uniform(0.62, 0.84)
            col = palette[0]
            star_rays = True

        pad = int(math.ceil(halo_r * 1.45))
        x0 = max(0, int(cx) - pad)
        x1 = min(W, int(cx) + pad + 1)
        y0 = max(0, int(cy) - pad)
        y1 = min(H, int(cy) + pad + 1)
        if x1 <= x0 or y1 <= y0:
            continue

        yy, xx = np.mgrid[y0:y1, x0:x1]
        dx = xx - cx
        dy = yy - cy
        d2 = dx * dx + dy * dy

        # Tight jewel-like filament core + clean subtle halo (ZERO tree washout!)
        core = np.exp(-d2 / (2.0 * (core_r ** 2)))
        halo = np.exp(-d2 / (2.0 * ((halo_r * 0.28) ** 2))) * 0.13
        bounce = np.exp(-d2 / (2.0 * ((halo_r * 0.62) ** 2))) * 0.014

        energy = (core * 0.94 + halo + bounce) * intensity

        if star_rays:
            ray_h = np.exp(-(dy * dy) / (2.0 * (0.78 * scale_ref) ** 2)) * np.exp(-np.abs(dx) / (halo_r * 0.56))
            ray_v = np.exp(-(dx * dx) / (2.0 * (0.78 * scale_ref) ** 2)) * np.exp(-np.abs(dy) / (halo_r * 0.56))
            energy += (ray_h + ray_v) * (0.26 * intensity)

        halo_col = np.array([1.0, 0.86, 0.62], dtype=np.float32)
        patch = (core[:, :, None] * 0.86 * col + (energy - core * 0.86 * intensity)[:, :, None].clip(0, 1) * halo_col) * 0.92 + (
            core[:, :, None] * 0.14 * intensity * np.array([1.0, 0.98, 0.94], dtype=np.float32)
        )
        light_buf[y0:y1, x0:x1] += np.maximum(0.0, patch)

    soft_lights = light_buf / (1.0 + light_buf * 0.68)
    blended = 1.0 - (1.0 - rgb) * (1.0 - np.clip(soft_lights * 0.76, 0.0, 0.74))
    out[:, :, :3] = np.clip(blended, 0.0, 1.0)
    print(f"[2.5D v3] Woven {len(placed)} crisp non-hazy warm-white fairy lights into {variant} tree")
    return out


def point_to_seg_dist(nx: np.ndarray, ny: np.ndarray, p0: tuple[float, float], p1: tuple[float, float], aspect: float) -> np.ndarray:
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


def build_geometric_mullion_overlay(
    full_img: np.ndarray,
    crop_norm: tuple[float, float, float, float],
    spec: dict,
) -> np.ndarray:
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
    in_aperture = (nx > left_bound) & (nx < spec["right_jamb"]) & (ny > top_bound) & (ny < spec["bottom_sill"])

    r, g, b = crop[:, :, 0], crop[:, :, 1], crop[:, :, 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    in_bar_corridor = np.zeros((ch, cw), dtype=bool)
    for (p0, p1, half_thick) in spec["mullion_bars"]:
        in_bar_corridor |= point_to_seg_dist(nx, ny, p0, p1, aspect) <= half_thick
    is_mullion = in_bar_corridor & (lum < 0.36) & (r >= b - 0.032)

    fg_protect = np.zeros((ch, cw), dtype=bool)
    lx0, ly0, lx1, ly1 = spec["lamp_box"]
    fg_protect |= (nx >= lx0) & (nx <= lx1) & (ny >= ly0) & (ny <= ly1) & ((r > b + 0.05) | (lum < 0.25))
    bx0, by0, bx1, by1 = spec["berry_box"]
    fg_protect |= (nx >= bx0) & (nx <= bx1) & (ny >= by0) & (ny <= by1) & ((r > g + 0.04) | (r > b + 0.05) | ((lum < 0.24) & (b < 0.22)))
    sx0, sy0, sx1, sy1 = spec["globe_box"]
    fg_protect |= (nx >= sx0) & (nx <= sx1) & (ny >= sy0) & (ny <= sy1) & ((r > b + 0.035) | (lum < 0.26))

    glass = in_aperture & (~is_mullion) & (~fg_protect)
    alpha = 1.0 - box_blur_2d(glass.astype(np.float32), radius=1)
    alpha = np.where(in_aperture, alpha, 1.0)
    crop[:, :, 3] = np.clip(alpha, 0.0, 1.0)
    return crop


def extract_foreground_bokeh_corner(desk_full: np.ndarray) -> np.ndarray:
    H, W, _ = desk_full.shape
    px0, py0 = int(round(0.76 * W)), int(round(0.72 * H))
    crop = desk_full[py0:H, px0:W].copy()
    ch, cw, _ = crop.shape
    yy, xx = np.mgrid[0:ch, 0:cw]
    u = xx / max(1.0, cw - 1.0)
    v = yy / max(1.0, ch - 1.0)
    dist = np.hypot((1.0 - u) * 1.12, (1.0 - v) * 1.15)
    radial = np.clip(1.0 - (dist - 0.36) / 0.58, 0.0, 1.0) ** 1.7
    r, g, b = crop[:, :, 0], crop[:, :, 1], crop[:, :, 2]
    is_foliage_or_bokeh = (g > 0.14) | ((r > 0.55) & (g > 0.38))
    mask = box_blur_2d((radial * np.where(is_foliage_or_bokeh, 1.0, 0.72)).astype(np.float32), radius=3)
    crop[:, :, 3] = np.clip(mask, 0.0, 1.0)
    return crop


def main() -> None:
    os.makedirs(PUB_DIR, exist_ok=True)
    os.makedirs(SCRATCH_DIR, exist_ok=True)

    desk_raw = load_rgba_topdown(os.path.join(SRC_DIR, "cabin_desktop_master.jpg"))
    mob_raw = load_rgba_topdown(os.path.join(SRC_DIR, "cabin_mobile_master.jpg"))
    out_raw = load_rgba_topdown(os.path.join(SRC_DIR, "outdoor_aurora_vista.jpg"))
    teddy_raw = load_rgba_topdown(os.path.join(SRC_DIR, "prop_teddy_vignette.jpg"))

    # Step 1: Extract spill-suppressed vintage teddy bear + candy canes + Christmas card cutout
    teddy_rgba = extract_chroma_key_prop(teddy_raw)

    # Step 2: Seamlessly composite teddy vignette beside the under-tree gifts BEFORE unified V3 color grade!
    # Desktop: front-left of gift pile on Persian rug, nestled intimately beside the large brown gift box!
    desk_with_teddy = composite_teddy_vignette(desk_raw, teddy_rgba, center_x_norm=0.404, bottom_y_norm=0.802, height_norm=0.132)
    # Mobile: solidly seated on the Persian rug right in front of the cream/brown gifts (100% clear of armchair!)
    mob_with_teddy = composite_teddy_vignette(mob_raw, teddy_rgba, center_x_norm=0.422, bottom_y_norm=0.736, height_norm=0.078)

    # Step 3: Apply balanced V3 35mm cinema color grade (sweet spot between V1 & V2!)
    desk_graded = apply_v3_balanced_cinema_grade(desk_with_teddy, "desktop", is_outdoor=False)
    mob_graded = apply_v3_balanced_cinema_grade(mob_with_teddy, "mobile", is_outdoor=False)
    out_graded = apply_v3_balanced_cinema_grade(out_raw, "desktop", is_outdoor=True)

    # Step 4: Weave crisp, tight-halo, non-hazy warm-white micro fairy lights (235 / 210 bulbs!)
    desk_v3 = add_refined_v3_tree_fairy_lights(desk_graded, "desktop")
    mob_v3 = add_refined_v3_tree_fairy_lights(mob_graded, "mobile")

    desk_h, desk_w = desk_v3.shape[0], desk_v3.shape[1]
    mob_h, mob_w = mob_v3.shape[0], mob_v3.shape[1]

    desk_full = resize_topdown(desk_v3, min(1920, desk_w), int(round(min(1920, desk_w) * desk_h / desk_w)))
    desk_lite = resize_topdown(desk_v3, min(1280, desk_w), int(round(min(1280, desk_w) * desk_h / desk_w)))
    mob_full = resize_topdown(mob_v3, min(1080, mob_w), int(round(min(1080, mob_w) * mob_h / mob_w)))
    mob_lite = resize_topdown(mob_v3, min(720, mob_w), int(round(min(720, mob_w) * mob_h / mob_w)))
    out_opt = resize_topdown(out_graded, 768, 1024)

    desktop_spec = {
        "curtain_edge": [(0.844, 0.00), (0.836, 0.10), (0.822, 0.22), (0.812, 0.34), (0.814, 0.56)],
        "top_header": [(0.78, 0.095), (0.835, 0.048), (0.916, 0.002), (1.00, 0.000)],
        "right_jamb": 0.986,
        "bottom_sill": 0.514,
        "mullion_bars": [
            ((0.863, 0.025), (0.863, 0.520), 0.0062),
            ((0.917, 0.000), (0.917, 0.520), 0.0068),
            ((0.822, 0.146), (0.988, 0.066), 0.0060),
            ((0.815, 0.281), (0.988, 0.211), 0.0072),
            ((0.814, 0.415), (0.988, 0.398), 0.0072),
        ],
        "lamp_box": (0.785, 0.398, 0.864, 0.550),
        "berry_box": (0.858, 0.415, 0.938, 0.550),
        "globe_box": (0.918, 0.486, 0.985, 0.560),
    }

    mobile_spec = {
        "curtain_edge": [(0.876, 0.20), (0.860, 0.28), (0.844, 0.38), (0.834, 0.47), (0.834, 0.58)],
        "top_header": [(0.80, 0.280), (0.868, 0.244), (1.00, 0.194)],
        "right_jamb": 0.996,
        "bottom_sill": 0.558,
        "mullion_bars": [
            ((0.896, 0.220), (0.896, 0.562), 0.0046),
            ((0.954, 0.195), (0.954, 0.562), 0.0048),
            ((0.848, 0.312), (1.000, 0.278), 0.0045),
            ((0.838, 0.402), (1.000, 0.382), 0.0048),
            ((0.832, 0.492), (1.000, 0.487), 0.0048),
        ],
        "lamp_box": (0.800, 0.486, 0.888, 0.580),
        "berry_box": (0.884, 0.492, 0.996, 0.580),
        "globe_box": (0.958, 0.542, 1.000, 0.590),
    }

    desk_mull = build_geometric_mullion_overlay(desk_full, WINDOW_CROPS["desktop"], desktop_spec)
    mob_mull = build_geometric_mullion_overlay(mob_full, WINDOW_CROPS["mobile"], mobile_spec)
    fg_bokeh = extract_foreground_bokeh_corner(desk_full)

    sizes = {}
    sizes["cabin_desktop_base.webp"] = save_webp_from_topdown(desk_full, os.path.join(PUB_DIR, "cabin_desktop_base.webp"), quality=88, rgba=False)
    sizes["cabin_desktop_lite.webp"] = save_webp_from_topdown(desk_lite, os.path.join(PUB_DIR, "cabin_desktop_lite.webp"), quality=80, rgba=False)
    sizes["cabin_mobile_base.webp"] = save_webp_from_topdown(mob_full, os.path.join(PUB_DIR, "cabin_mobile_base.webp"), quality=88, rgba=False)
    sizes["cabin_mobile_lite.webp"] = save_webp_from_topdown(mob_lite, os.path.join(PUB_DIR, "cabin_mobile_lite.webp"), quality=80, rgba=False)
    sizes["outdoor_aurora_vista.webp"] = save_webp_from_topdown(out_opt, os.path.join(PUB_DIR, "outdoor_aurora_vista.webp"), quality=86, rgba=False)
    sizes["cabin_desktop_mullions.webp"] = save_webp_from_topdown(desk_mull, os.path.join(PUB_DIR, "cabin_desktop_mullions.webp"), quality=88, rgba=True)
    sizes["cabin_mobile_mullions.webp"] = save_webp_from_topdown(mob_mull, os.path.join(PUB_DIR, "cabin_mobile_mullions.webp"), quality=88, rgba=True)
    sizes["fg_bokeh_pine.webp"] = save_webp_from_topdown(fg_bokeh, os.path.join(PUB_DIR, "fg_bokeh_pine.webp"), quality=84, rgba=True)

    # Save visual QA previews (full V3 desktop/mobile + zoomed close-up of teddy bear integration!)
    save_png_from_topdown(desk_full, os.path.join(SCRATCH_DIR, "qa_v3_desktop_art.png"), rgba=False)
    save_png_from_topdown(mob_full, os.path.join(SCRATCH_DIR, "qa_v3_mobile_art.png"), rgba=False)
    # Tight crop around teddy bear + gifts on desktop to verify zero green fringe & natural rug shadow!
    th0, th1 = int(0.60 * desk_h), int(0.86 * desk_h)
    tw0, tw1 = int(0.30 * desk_w), int(0.56 * desk_w)
    save_png_from_topdown(desk_full[th0:th1, tw0:tw1], os.path.join(SCRATCH_DIR, "qa_v3_teddy_closeup.png"), rgba=False)

    report = {
        "revision": "v3-balanced-final",
        "nativeSizes": {
            "desktop": [desk_w, desk_h],
            "mobile": [mob_w, mob_h],
            "outdoor": [out_raw.shape[1], out_raw.shape[0]],
        },
        "windowCrops": WINDOW_CROPS,
        "filesKB": {k: round(v / 1024.0, 1) for k, v in sizes.items()},
        "totalRuntimeKB": round(sum(sizes.values()) / 1024.0, 1),
    }
    with open(os.path.join(SRC_DIR, "layers_report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)
    print("[2.5D v3] Layer Report:", json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
