"""
Hidden Christmas Attic — Apple SHARP (`apple/ml-sharp`) Dual-Variant (Desktop 16:9 + Mobile 9:16)
3DGS Reconstruction + Metric 3D Anchor Extraction + Fairy Bulb Extraction + 2.5D / Window-Mask Prep.

Faithfully preserves both untouched final attic masters:
  - Desktop 16:9: `assets-source/attic/attic_desktop_master.jpg` (2000x1125)
  - Mobile  9:16: `assets-source/attic/attic_mobile_master.jpg`  (1125x2000)

Usage:
  python tools/attic/run_sharp_attic.py [desktop|mobile|all]
"""
import gc
import json
import os
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
import torch
import torch.nn.functional as F
from plyfile import PlyData, PlyElement

from sharp.models import PredictorParams, create_predictor
from sharp.utils import io
from sharp.utils.gaussians import save_ply, unproject_gaussians

REPO_ROOT = Path(r"d:\Users\zhangzhe\vsproj\personal\chrismastree\chris")
SRC_DIR = REPO_ROOT / "assets-source" / "attic"
CKPT = Path(
    r"C:\Users\zhangzhe\.gemini\antigravity\brain\d8d84173-2197-4143-b9fd-a66b1f13a250\scratch\sharp_work\sharp_2572gikvuh.pt"
)
WORK_OUT = Path(
    r"C:\Users\zhangzhe\.gemini\antigravity\brain\b920c9df-d6bc-4706-8626-6c2b965b0c85\scratch\sharp_attic_work\output"
)
PUB_ATTIC = REPO_ROOT / "public" / "scenes" / "attic"

# ============================================================================
# DESKTOP 16:9 (2000x1125) EXACT MEASURED ANCHORS
# ============================================================================
INTERACTIVE_UV_DESKTOP = {
    "desk-letter": (0.082, 0.585, 0.218, 0.715),
    "gift-cabinet-top": (0.802, 0.492, 0.866, 0.578),
    "gift-cabinet-front": (0.785, 0.558, 0.840, 0.630),
    "gift-floor": (0.722, 0.854, 0.794, 0.966),
    "photo-frame-main": (0.902, 0.484, 0.966, 0.642),
    "photo-frame-portrait": (0.838, 0.540, 0.888, 0.646),
    "desk-bouquet": (0.164, 0.386, 0.244, 0.598),
    "bench-book": (0.598, 0.692, 0.678, 0.746),
    "wall-wreath": (0.618, 0.268, 0.694, 0.422),
    "jewelry-box": (0.862, 0.602, 0.935, 0.684),
    "window-view": (0.415, 0.195, 0.588, 0.482),
}

STRUCTURAL_UV_DESKTOP = {
    "occ-desk-chair": (0.180, 0.615, 0.335, 0.985),
    "occ-bed-bench": (0.460, 0.695, 0.715, 0.935),
    "occ-credenza-front": (0.765, 0.650, 0.995, 0.985),
    "roof-beam-left": (0.12, 0.05, 0.36, 0.26),
    "roof-beam-right": (0.64, 0.05, 0.88, 0.26),
    "bed-center": (0.30, 0.52, 0.70, 0.76),
    "window-frame": (0.405, 0.185, 0.595, 0.495),
    "window-glass-tl": (0.425, 0.215, 0.492, 0.332),
    "window-glass-tr": (0.508, 0.215, 0.576, 0.332),
    "window-glass-bl": (0.425, 0.352, 0.492, 0.455),
    "window-glass-br": (0.508, 0.352, 0.576, 0.455),
    "rug-foreground": (0.28, 0.86, 0.70, 0.98),
}

LIGHTS_UV_DESKTOP = {
    "desk-lamp": (0.098, 0.478, 0.16),
    "sill-candle": (0.451, 0.466, 0.032),
    "sill-lantern": (0.568, 0.454, 0.048),
    "right-lantern": (0.962, 0.648, 0.068),
    "left-nook-candle": (0.255, 0.415, 0.030),
}

# ============================================================================
# MOBILE 9:16 (1125x2000) EXACT MEASURED ANCHORS
# Note: The 9:16 portrait composition has an unobstructed foreground vintage rug
# (no physical floor gift box), so only objects actually present in the 9:16
# artwork are spatially anchored; all 3 gifts remain browsable in AtticGiftModal.
# ============================================================================
INTERACTIVE_UV_MOBILE = {
    "desk-letter": (0.025, 0.600, 0.195, 0.665),
    "gift-cabinet-top": (0.862, 0.584, 0.916, 0.606),
    "gift-cabinet-front": (0.840, 0.598, 0.908, 0.630),
    "photo-frame-portrait": (0.906, 0.582, 0.968, 0.634),
    "photo-frame-main": (0.960, 0.554, 0.998, 0.625),
    "bench-book": (0.622, 0.654, 0.728, 0.684),
    "wall-wreath": (0.650, 0.452, 0.752, 0.530),
    "jewelry-box": (0.922, 0.616, 0.998, 0.654),
    "window-view": (0.386, 0.412, 0.615, 0.562),
}

STRUCTURAL_UV_MOBILE = {
    "occ-desk-chair": (0.105, 0.618, 0.320, 0.822),
    "occ-bed-bench": (0.448, 0.652, 0.772, 0.775),
    "occ-credenza-front": (0.820, 0.632, 0.998, 0.855),
    "roof-ridge-beam": (0.44, 0.04, 0.56, 0.33),
    "bed-center": (0.28, 0.56, 0.74, 0.69),
    "window-frame": (0.380, 0.408, 0.622, 0.566),
    "window-glass-tl": (0.402, 0.424, 0.492, 0.486),
    "window-glass-tr": (0.508, 0.424, 0.598, 0.486),
    "window-glass-bl": (0.402, 0.495, 0.492, 0.548),
    "window-glass-br": (0.508, 0.495, 0.598, 0.548),
    "rug-foreground": (0.12, 0.77, 0.88, 0.95),
}

LIGHTS_UV_MOBILE = {
    "desk-lamp": (0.095, 0.542, 0.16),
    "sill-candle": (0.436, 0.550, 0.030),
    "sill-lantern": (0.588, 0.543, 0.045),
    "left-nook-candle": (0.192, 0.520, 0.028),
}


def img_to_threejs(u: float, v: float, depth_m: float, f_px: float, w: int, h: int) -> list[float]:
    cx = ((u * w - w * 0.5) / f_px) * depth_m
    cy = ((v * h - h * 0.5) / f_px) * depth_m
    return [round(float(cx), 4), round(float(-cy), 4), round(float(-depth_m), 4)]


def box_to_3d_anchor(
    u: np.ndarray,
    v: np.ndarray,
    x: np.ndarray,
    y: np.ndarray,
    z: np.ndarray,
    opacity: np.ndarray,
    rect: tuple[float, float, float, float],
    f_px: float,
    w: int,
    h: int,
    quantile: float = 0.25,
):
    u0, v0, u1, v1 = rect
    mask = (u >= u0) & (u <= u1) & (v >= v0) & (v <= v1) & (opacity > 0.22) & (z > 0.25)
    cnt = int(mask.sum())
    if cnt < 12:
        mask = (u >= u0) & (u <= u1) & (v >= v0) & (v <= v1) & (z > 0.25)
        cnt = int(mask.sum())
    if cnt == 0:
        return None
    zs = z[mask]
    z_front = float(np.quantile(zs, quantile))
    z_med = float(np.median(zs))
    z_p10 = float(np.quantile(zs, 0.10))
    z_p90 = float(np.quantile(zs, 0.90))

    cu = 0.5 * (u0 + u1)
    cv = 0.5 * (v0 + v1)
    pos3 = img_to_threejs(cu, cv, z_front, f_px, w, h)
    span_w = abs((u1 - u0) * w / f_px * z_front)
    span_h = abs((v1 - v0) * h / f_px * z_front)
    span_d = max(0.14, min(0.55, (z_p90 - z_p10) * 0.65 + 0.12))

    return {
        "uvRect": [round(u0, 4), round(v0, 4), round(u1, 4), round(v1, 4)],
        "pos3": pos3,
        "size3": [round(float(span_w), 4), round(float(span_h), 4), round(float(span_d), 4)],
        "depthMeters": round(z_front, 3),
        "zP10": round(z_p10, 3),
        "zMedian": round(z_med, 3),
        "zP90": round(z_p90, 3),
        "count": cnt,
    }


def extract_fairy_string_bulbs(
    rgb_f: np.ndarray,
    u_g: np.ndarray,
    v_g: np.ndarray,
    z_g: np.ndarray,
    op_g: np.ndarray,
    f_px: float,
    is_mobile: bool,
) -> list[dict]:
    """Detects ONLY authentic painted warm amber fairy bulbs on the wooden beams/eaves."""
    H, W, _ = rgb_f.shape
    r, g, b = rgb_f[:, :, 0], rgb_f[:, :, 1], rgb_f[:, :, 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    yy, xx = np.mgrid[0:H, 0:W]
    nx = (xx + 0.5) / W
    ny = (yy + 0.5) / H

    if is_mobile:
        # Upper A-frame ceiling garland: draped V-arch under central ridge beam
        upper_expected_y = 0.205 + np.abs(nx - 0.50) * 0.25 + 0.015 * np.sin(np.abs(nx - 0.50) * 10.0)
        in_upper = (nx >= 0.18) & (nx <= 0.82) & (ny >= 0.195) & (ny <= 0.295) & (np.abs(ny - upper_expected_y) < 0.048)

        # Lower eaves garland: around window top and down left & right sloped walls
        lower_expected_y = np.where(
            nx < 0.36,
            0.392 + (0.36 - nx) * 0.52,
            np.where(nx > 0.64, 0.392 + (nx - 0.64) * 0.45, 0.390),
        )
        in_lower = (ny >= 0.375) & (ny <= 0.562) & (np.abs(ny - lower_expected_y) < 0.052)
        in_window = (nx >= 0.382) & (nx <= 0.620) & (ny >= 0.410) & (ny <= 0.568)
        in_lamp = (nx <= 0.160) & (ny >= 0.465)

        candidate_zone = (in_upper | in_lower) & (~in_window) & (~in_lamp)
        max_bulbs = 56
        min_dist_px = max(14.0, W * 0.018)
    else:
        in_band = (ny >= 0.115) & (ny <= 0.495)
        in_window = (nx >= 0.405) & (nx <= 0.598) & (ny >= 0.195) & (ny <= 0.505)
        in_lamp = (nx <= 0.150) & (ny >= 0.340)
        in_bouquet = (nx >= 0.155) & (nx <= 0.250) & (ny >= 0.375)
        in_right_lantern = (nx >= 0.920) & (ny >= 0.460)
        expected_y = np.where(
            nx < 0.39,
            0.145 + (0.39 - nx) * 0.85,
            np.where(nx > 0.61, 0.145 + (nx - 0.61) * 0.88, 0.145),
        )
        candidate_zone = (
            in_band
            & (np.abs(ny - expected_y) < 0.088)
            & (~in_window)
            & (~in_lamp)
            & (~in_bouquet)
            & (~in_right_lantern)
        )
        max_bulbs = 44
        min_dist_px = max(14.0, W * 0.011)

    warm_bright = candidate_zone & (r > 0.85) & (g > 0.65) & ((r - b) > 0.22) & (lum > 0.70)
    ys, xs = np.nonzero(warm_bright)
    if len(xs) == 0:
        return []
    scores = lum[ys, xs] + (r[ys, xs] - b[ys, xs]) * 0.5
    order = np.argsort(-scores)

    chosen: list[tuple[float, float, float]] = []
    for idx in order:
        py_i = float(ys[idx])
        px_i = float(xs[idx])
        if all((px_i - cx) ** 2 + (py_i - cy) ** 2 >= min_dist_px ** 2 for cx, cy, _ in chosen):
            chosen.append((px_i, py_i, float(scores[idx])))
            if len(chosen) >= max_bulbs:
                break

    opaque = (op_g > 0.25) & (z_g > 0.3)
    ou, ov, oz = u_g[opaque], v_g[opaque], z_g[opaque]

    bulbs_3d = []
    for px_i, py_i, sc in chosen:
        bu = (px_i + 0.5) / W
        bv = (py_i + 0.5) / H
        hit = (np.abs(ou - bu) < 0.012) & (np.abs(ov - bv) < 0.012)
        zs = oz[hit]
        dz = float(np.quantile(zs, 0.25)) if zs.size >= 3 else 3.4
        pos3 = img_to_threejs(bu, bv, max(0.9, dz - 0.03), f_px, W, H)
        bulbs_3d.append(
            {
                "uv": [round(bu, 4), round(bv, 4)],
                "pos": pos3,
                "strength": round(min(1.0, max(0.45, (sc - 0.70) * 1.4)), 3),
            }
        )
    return bulbs_3d


def build_window_glass_mask(rgb_f: np.ndarray, out_path: Path, is_mobile: bool) -> dict:
    """Exact 4-pane blue glass mask excluding wooden mullions, sill berries, candle & lantern."""
    H, W, _ = rgb_f.shape
    r, g, b = rgb_f[:, :, 0], rgb_f[:, :, 1], rgb_f[:, :, 2]

    yy, xx = np.mgrid[0:H, 0:W]
    nx = (xx + 0.5) / W
    ny = (yy + 0.5) / H

    if is_mobile:
        win_rect = (0.386, 0.412, 0.615, 0.562)
        pane_tl = (nx >= 0.398) & (nx <= 0.492) & (ny >= 0.421) & (ny <= 0.487)
        pane_tr = (nx >= 0.509) & (nx <= 0.602) & (ny >= 0.421) & (ny <= 0.487)
        pane_bl = (nx >= 0.398) & (nx <= 0.492) & (ny >= 0.494) & (ny <= 0.554)
        pane_br = (nx >= 0.509) & (nx <= 0.602) & (ny >= 0.494) & (ny <= 0.554)
        sill_protect = (
            ((nx <= 0.444) & (ny >= 0.508))
            | ((nx >= 0.416) & (nx <= 0.460) & (ny >= 0.538))
            | ((nx >= 0.562) & (ny >= 0.516))
            | ((ny >= 0.546) & (r > b - 0.02))
        )
    else:
        win_rect = (0.415, 0.195, 0.588, 0.482)
        pane_tl = (nx >= 0.422) & (nx <= 0.493) & (ny >= 0.209) & (ny <= 0.335)
        pane_tr = (nx >= 0.508) & (nx <= 0.580) & (ny >= 0.209) & (ny <= 0.335)
        pane_bl = (nx >= 0.422) & (nx <= 0.493) & (ny >= 0.352) & (ny <= 0.474)
        pane_br = (nx >= 0.508) & (nx <= 0.580) & (ny >= 0.352) & (ny <= 0.474)
        sill_protect = (
            ((nx <= 0.454) & (ny >= 0.385))
            | ((nx >= 0.438) & (nx <= 0.478) & (ny >= 0.440))
            | ((nx >= 0.546) & (ny >= 0.402))
            | ((ny >= 0.458) & (r > b - 0.02))
        )

    in_panes = pane_tl | pane_tr | pane_bl | pane_br
    is_cool_winter = (b >= r - 0.012) & ((b + g * 0.45) > (r * 1.15))
    glass = in_panes & is_cool_winter & (~sill_protect)

    x0, y0 = int(win_rect[0] * W), int(win_rect[1] * H)
    x1, y1 = int(win_rect[2] * W), int(win_rect[3] * H)
    crop = (glass[y0:y1, x0:x1].astype(np.uint8) * 255)

    mask_im = Image.fromarray(crop, mode="L")
    mask_im = mask_im.filter(ImageFilter.GaussianBlur(radius=1.2))
    mask_im = mask_im.resize((512, 512), Image.Resampling.LANCZOS)
    mask_im.save(out_path, optimize=True)

    return {
        "windowRect": [round(c, 4) for c in win_rect],
        "maskCoverage": round(float(glass[y0:y1, x0:x1].mean()), 3),
        "maskSize": [512, 512],
    }


def optimize_ply(
    raw_ply_path: Path,
    opt_ply_path: Path,
    target_max_gaussians: int,
    width: int,
    height: int,
    f_px: float,
    is_mobile: bool,
):
    ply = PlyData.read(str(raw_ply_path))
    v = ply["vertex"].data
    total = len(v)

    x = np.asarray(v["x"], dtype=np.float32)
    y = np.asarray(v["y"], dtype=np.float32)
    z = np.asarray(v["z"], dtype=np.float32)
    op_logit = np.asarray(v["opacity"], dtype=np.float32)
    opacity = 1.0 / (1.0 + np.exp(-np.clip(op_logit, -20.0, 20.0)))
    s0 = np.exp(np.clip(np.asarray(v["scale_0"], dtype=np.float32), -15.0, 5.0))
    s1 = np.exp(np.clip(np.asarray(v["scale_1"], dtype=np.float32), -15.0, 5.0))
    s2 = np.exp(np.clip(np.asarray(v["scale_2"], dtype=np.float32), -15.0, 5.0))

    z_safe = np.maximum(z, 0.05)
    u = (x / z_safe) * (f_px / width) + 0.5
    v_img = (y / z_safe) * (f_px / height) + 0.5

    geom_radius = np.cbrt(s0 * s1 * s2)
    angular_size = geom_radius / z_safe
    importance = opacity * np.power(angular_size, 0.60)

    valid = (z > 0.12) & (opacity > 0.012)
    valid_idx = np.nonzero(valid)[0]

    if len(valid_idx) > target_max_gaussians:
        grid_n = 16
        tile_keep_ratio = 0.72 if is_mobile else 0.80
        tx = np.clip((u[valid_idx] * grid_n).astype(np.int32), 0, grid_n - 1)
        ty = np.clip((v_img[valid_idx] * grid_n).astype(np.int32), 0, grid_n - 1)
        tile_id = ty * grid_n + tx

        sub_imp = importance[valid_idx]
        must_keep_local = np.zeros(len(valid_idx), dtype=bool)
        for tid in range(grid_n * grid_n):
            locs = np.nonzero(tile_id == tid)[0]
            if len(locs) == 0:
                continue
            k_keep = max(1, int(len(locs) * tile_keep_ratio))
            if k_keep >= len(locs):
                must_keep_local[locs] = True
            else:
                kth_t = len(locs) - k_keep
                top_part = np.argpartition(sub_imp[locs], kth_t)[kth_t:]
                must_keep_local[locs[top_part]] = True

        n_must = int(must_keep_local.sum())
        if n_must >= target_max_gaussians:
            chosen_local = np.nonzero(must_keep_local)[0]
            kth = len(chosen_local) - target_max_gaussians
            part = np.argpartition(sub_imp[chosen_local], kth)[kth:]
            keep_idx = np.sort(valid_idx[chosen_local[part]])
        else:
            rem_budget = target_max_gaussians - n_must
            rem_local = np.nonzero(~must_keep_local)[0]
            if len(rem_local) > rem_budget:
                kth = len(rem_local) - rem_budget
                part = np.argpartition(sub_imp[rem_local], kth)[kth:]
                extra_local = rem_local[part]
            else:
                extra_local = rem_local
            keep_local = np.concatenate([np.nonzero(must_keep_local)[0], extra_local])
            keep_idx = np.sort(valid_idx[keep_local])
    else:
        keep_idx = valid_idx

    new_vertex = PlyElement.describe(v[keep_idx], "vertex")
    elements = [new_vertex] + [el for el in ply.elements if el.name != "vertex"]
    PlyData(elements, text=False).write(str(opt_ply_path))

    return {
        "rawGaussians": int(total),
        "keptGaussians": int(len(keep_idx)),
        "prunedPct": round((1.0 - len(keep_idx) / max(1, total)) * 100.0, 2),
        "rawPlySizeMB": round(os.path.getsize(raw_ply_path) / (1024 * 1024), 2),
        "optPlySizeMB": round(os.path.getsize(opt_ply_path) / (1024 * 1024), 2),
    }


def export_25d_and_loading_assets(src_path: Path, variant: str):
    PUB_ATTIC.mkdir(parents=True, exist_ok=True)
    (PUB_ATTIC / "loading").mkdir(parents=True, exist_ok=True)

    im = Image.open(src_path).convert("RGB")
    if variant == "mobile":
        full_size = (1080, 1920)
        lite_size = (720, 1280)
    else:
        full_size = (1920, 1080)
        lite_size = (1280, 720)

    im_full = im.resize(full_size, Image.Resampling.LANCZOS)
    im_full.save(PUB_ATTIC / f"attic_{variant}_base.webp", "WEBP", quality=90, method=6)
    im_lite = im.resize(lite_size, Image.Resampling.LANCZOS)
    im_lite.save(PUB_ATTIC / f"attic_{variant}_lite.webp", "WEBP", quality=82, method=6)
    im_lite.save(
        PUB_ATTIC / "loading" / f"attic_postcard_{variant}.jpg",
        "JPEG",
        quality=84,
        optimize=True,
    )
    print(
        f"[ATTIC 2.5D:{variant}]",
        f"base={os.path.getsize(PUB_ATTIC / f'attic_{variant}_base.webp')/1024:.1f}KB",
        f"lite={os.path.getsize(PUB_ATTIC / f'attic_{variant}_lite.webp')/1024:.1f}KB",
        f"postcard={os.path.getsize(PUB_ATTIC / 'loading' / f'attic_postcard_{variant}.jpg')/1024:.1f}KB",
    )


def save_anchor_debug_overlay(src_path: Path, interactive_uv: dict, bulbs: list[dict], out_path: Path, is_mobile: bool):
    im = Image.open(src_path).convert("RGB")
    W, H = im.size
    draw = ImageDraw.Draw(im)
    core_keys = {"desk-letter", "gift-cabinet-top", "gift-cabinet-front", "gift-floor", "photo-frame-main", "photo-frame-portrait"}
    for key, (u0, v0, u1, v1) in interactive_uv.items():
        col = (255, 220, 110) if key in core_keys else (130, 210, 255)
        draw.rectangle([u0 * W, v0 * H, u1 * W, v1 * H], outline=col, width=3)
        draw.text((max(4, u0 * W + 2), max(4, v0 * H - 16)), key, fill=col)
    for b in bulbs:
        bx, by = b["uv"][0] * W, b["uv"][1] * H
        draw.ellipse([bx - 5, by - 5, bx + 5, by + 5], outline=(255, 255, 160), width=2)
    target_sz = (648, 1152) if is_mobile else (1280, 720)
    im.resize(target_sz, Image.Resampling.LANCZOS).save(out_path, "JPEG", quality=88)


@torch.no_grad()
def run_variant(predictor, device, variant: str):
    is_mobile = variant == "mobile"
    src_path = SRC_DIR / f"attic_{variant}_master.jpg"
    target_max = 880_000 if is_mobile else 1_020_000

    export_25d_and_loading_assets(src_path, variant)

    image, _, f_px = io.load_rgb(src_path)
    height, width = image.shape[:2]
    rgb_f = image.astype(np.float32) / 255.0
    print(f"\n[SHARP-ATTIC:{variant}] Input {src_path.name}: {width}x{height}, f_px={f_px:.3f}")

    mask_filename = "attic_window_mask_mobile.png" if is_mobile else "attic_window_mask.png"
    window_info = build_window_glass_mask(rgb_f, PUB_ATTIC / mask_filename, is_mobile=is_mobile)
    print(f"[SHARP-ATTIC:{variant}] Window mask ({mask_filename}): {window_info}")

    t_inf0 = time.perf_counter()
    internal_shape = (1536, 1536)
    image_pt = torch.from_numpy(image.copy()).float().to(device).permute(2, 0, 1) / 255.0
    disparity_factor = torch.tensor([f_px / width], dtype=torch.float32, device=device)
    image_resized_pt = F.interpolate(
        image_pt[None],
        size=(internal_shape[1], internal_shape[0]),
        mode="bilinear",
        align_corners=True,
    )

    gaussians_ndc = predictor(image_resized_pt, disparity_factor)

    intrinsics = torch.tensor(
        [
            [f_px, 0.0, width / 2.0, 0.0],
            [0.0, f_px, height / 2.0, 0.0],
            [0.0, 0.0, 1.0, 0.0],
            [0.0, 0.0, 0.0, 1.0],
        ],
        dtype=torch.float32,
        device=device,
    )
    intrinsics_resized = intrinsics.clone()
    intrinsics_resized[0] *= internal_shape[0] / width
    intrinsics_resized[1] *= internal_shape[1] / height

    gaussians = unproject_gaussians(
        gaussians_ndc, torch.eye(4, device=device), intrinsics_resized, internal_shape
    )
    inf_s = time.perf_counter() - t_inf0
    print(f"[SHARP-ATTIC:{variant}] Feed-forward inference done in {inf_s:.2f}s")

    raw_ply = WORK_OUT / f"attic_{variant}_sharp.ply"
    opt_ply = WORK_OUT / f"attic_{variant}_sharp_opt.ply"
    meta_out = WORK_OUT / f"attic_{variant}_meta.json"

    t_save0 = time.perf_counter()
    save_ply(gaussians, f_px, (height, width), raw_ply)
    save_s = time.perf_counter() - t_save0
    print(f"[SHARP-ATTIC:{variant}] Saved raw PLY in {save_s:.2f}s ({os.path.getsize(raw_ply)/1048576:.2f} MB)")

    xyz = gaussians.mean_vectors[0].detach().cpu().numpy()
    op = gaussians.opacities[0].detach().cpu().numpy()
    if op.ndim > 1:
        op = op.squeeze(-1)
    xs, ys, zs = xyz[:, 0], xyz[:, 1], xyz[:, 2]
    z_safe = np.maximum(zs, 0.05)
    u = (xs / z_safe) * (f_px / width) + 0.5
    v_img = (ys / z_safe) * (f_px / height) + 0.5

    q_z = [float(np.quantile(zs, q)) for q in (0.02, 0.10, 0.25, 0.50, 0.75, 0.90, 0.98)]
    fov_y_deg = float(2.0 * np.degrees(np.arctan((height * 0.5) / f_px)))

    interactive_uv = INTERACTIVE_UV_MOBILE if is_mobile else INTERACTIVE_UV_DESKTOP
    structural_uv = STRUCTURAL_UV_MOBILE if is_mobile else STRUCTURAL_UV_DESKTOP
    lights_uv = LIGHTS_UV_MOBILE if is_mobile else LIGHTS_UV_DESKTOP

    interactive_3d = {
        name: box_to_3d_anchor(u, v_img, xs, ys, zs, op, rect, f_px, width, height, quantile=0.25)
        for name, rect in interactive_uv.items()
    }
    structural_3d = {
        name: box_to_3d_anchor(
            u, v_img, xs, ys, zs, op, rect, f_px, width, height, quantile=0.20 if name.startswith("occ-") else 0.45
        )
        for name, rect in structural_uv.items()
    }

    opaque = (op > 0.25) & (zs > 0.25)
    ou, ov, oz = u[opaque], v_img[opaque], zs[opaque]
    lights_3d = {}
    for lname, (lu, lv, halo_r) in lights_uv.items():
        hit = (np.abs(ou - lu) < 0.016) & (np.abs(ov - lv) < 0.016)
        zs_l = oz[hit]
        dz = float(np.quantile(zs_l, 0.25)) if zs_l.size >= 3 else 3.2
        lights_3d[lname] = {
            "uv": [lu, lv],
            "pos": img_to_threejs(lu, lv, max(0.8, dz - 0.03), f_px, width, height),
            "depthMeters": round(dz, 3),
            "haloRadius": halo_r,
        }

    fairy_bulbs_3d = extract_fairy_string_bulbs(rgb_f, u, v_img, zs, op, f_px, is_mobile=is_mobile)
    save_anchor_debug_overlay(
        src_path, interactive_uv, fairy_bulbs_3d, WORK_OUT / f"attic_{variant}_anchors_debug.jpg", is_mobile=is_mobile
    )

    mullion_z = structural_3d["window-frame"]["zP10"] if structural_3d.get("window-frame") else 4.8
    glass_zs = [
        structural_3d[k]["zMedian"]
        for k in ("window-glass-tl", "window-glass-tr", "window-glass-bl", "window-glass-br")
        if structural_3d.get(k)
    ]
    window_glass_z = round(float(np.median(glass_zs)) if glass_zs else (mullion_z + 0.45), 3)
    snow_plane_z = round(max(mullion_z + 0.14, min(window_glass_z - 0.05, mullion_z + 0.45)), 3)

    prune_stats = optimize_ply(raw_ply, opt_ply, target_max, width, height, f_px, is_mobile=is_mobile)

    meta = {
        "edition": "hidden-attic-v1",
        "model": "apple/ml-sharp (sharp_2572gikvuh.pt)",
        "variant": variant,
        "inputSize": [int(width), int(height)],
        "focalLengthPx": round(float(f_px), 3),
        "fovYDeg": round(fov_y_deg, 3),
        "numGaussians": prune_stats["keptGaussians"],
        "rawGaussians": prune_stats["rawGaussians"],
        "inferenceSeconds": round(inf_s, 2),
        "savePlySeconds": round(save_s, 2),
        "rawPlySizeMB": prune_stats["rawPlySizeMB"],
        "optPlySizeMB": prune_stats["optPlySizeMB"],
        "pruneStats": prune_stats,
        "zQuantilesMeters": {
            "p02": round(q_z[0], 3),
            "p10": round(q_z[1], 3),
            "p25": round(q_z[2], 3),
            "p50": round(q_z[3], 3),
            "p75": round(q_z[4], 3),
            "p90": round(q_z[5], 3),
            "p98": round(q_z[6], 3),
        },
        "window": {
            "rect": window_info["windowRect"],
            "maskPath": f"./scenes/attic/{mask_filename}",
            "mullionDepthMeters": round(float(mullion_z), 3),
            "glassMedianDepthMeters": window_glass_z,
            "snowPlaneDepthMeters": snow_plane_z,
            "maskCoverage": window_info["maskCoverage"],
        },
        "interactiveAnchors3D": interactive_3d,
        "structuralRegions3D": structural_3d,
        "lights3D": lights_3d,
        "fairyBulbs3D": fairy_bulbs_3d,
    }

    with open(meta_out, "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)

    print(
        f"[SHARP-ATTIC:{variant}] Pruned {prune_stats['rawGaussians']} -> {prune_stats['keptGaussians']} "
        f"({prune_stats['prunedPct']}% removed, opt PLY={prune_stats['optPlySizeMB']} MB)"
    )
    print(f"[SHARP-ATTIC:{variant}] zQuantiles: {meta['zQuantilesMeters']}")
    print(f"[SHARP-ATTIC:{variant}] Fairy bulbs extracted: {len(fairy_bulbs_3d)}")
    print(f"[SHARP-ATTIC:{variant}] Window depths: mullion={mullion_z:.3f}m, glass={window_glass_z:.3f}m, snowPlane={snow_plane_z:.3f}m")
    for k, val in interactive_3d.items():
        if k in ("desk-letter", "gift-cabinet-top", "gift-cabinet-front", "gift-floor", "photo-frame-main", "photo-frame-portrait"):
            print(f"  anchor[{k}]: {val}")


def main():
    WORK_OUT.mkdir(parents=True, exist_ok=True)
    PUB_ATTIC.mkdir(parents=True, exist_ok=True)
    only = sys.argv[1].lower() if len(sys.argv) > 1 else "all"

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"[SHARP-ATTIC] Device={device}, PyTorch={torch.__version__}, target={only}")

    t0 = time.perf_counter()
    with torch.device("meta"):
        predictor = create_predictor(PredictorParams())
    state_dict = torch.load(CKPT, map_location="cpu", weights_only=True, mmap=True)
    predictor.load_state_dict(state_dict, assign=True)
    del state_dict
    gc.collect()
    predictor.eval()
    if device.type != "cpu":
        predictor.to(device)
    print(f"[SHARP-ATTIC] Loaded checkpoint in {time.perf_counter() - t0:.2f}s")

    if only in ("all", "desktop"):
        run_variant(predictor, device, "desktop")
        gc.collect()
    if only in ("all", "mobile"):
        run_variant(predictor, device, "mobile")
        gc.collect()
    print("\n=== SHARP HIDDEN ATTIC RECONSTRUCTION COMPLETE ===")


if __name__ == "__main__":
    main()
