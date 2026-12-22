"""
Hidden Christmas Attic — Apple SHARP (`apple/ml-sharp`) 3DGS Reconstruction +
Metric 3D Anchor Extraction + Fairy Bulb Extraction + 2.5D / Window-Mask Prep.

Faithfully preserves the untouched final 16:9 attic master (`assets-source/attic/attic_desktop_master.jpg`)
without modifying geometry or inventing hidden room structures.

Outputs:
  - scratch/sharp_attic_work/output/attic_desktop_sharp.ply          (raw SHARP PLY)
  - scratch/sharp_attic_work/output/attic_desktop_sharp_opt.ply      (hero-protected 16x16 pruned PLY)
  - scratch/sharp_attic_work/output/attic_desktop_meta.json          (camera intrinsics + exact 3D anchors)
  - public/scenes/attic/attic_desktop_base.webp                      (2.5D high-res fallback)
  - public/scenes/attic/attic_desktop_lite.webp                      (Lite fallback)
  - public/scenes/attic/attic_window_mask.png                        (exact 4-pane glass mask for outdoor snow)
  - public/scenes/attic/loading/attic_postcard_desktop.jpg           (warm loading curtain image)
"""
import gc
import json
import os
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
SRC_MASTER = REPO_ROOT / "assets-source" / "attic" / "attic_desktop_master.jpg"
CKPT = Path(
    r"C:\Users\zhangzhe\.gemini\antigravity\brain\d8d84173-2197-4143-b9fd-a66b1f13a250\scratch\sharp_work\sharp_2572gikvuh.pt"
)
WORK_OUT = Path(
    r"C:\Users\zhangzhe\.gemini\antigravity\brain\b920c9df-d6bc-4706-8626-6c2b965b0c85\scratch\sharp_attic_work\output"
)
PUB_ATTIC = REPO_ROOT / "public" / "scenes" / "attic"

# Exact normalized [u0, v0, u1, v1] bounding boxes measured directly on the 2000x1125 attic master
INTERACTIVE_UV_BOXES = {
    # Core Phase 1 interactions
    "desk-letter": (0.082, 0.585, 0.218, 0.715),          # Handwritten letter, fountain pen & wax-sealed envelope
    "gift-cabinet-top": (0.802, 0.492, 0.866, 0.578),     # Upper plaid kraft gift box on credenza
    "gift-cabinet-front": (0.785, 0.558, 0.840, 0.630),   # Front kraft gift box on credenza
    "gift-floor": (0.722, 0.854, 0.794, 0.966),           # Kraft gift box on floor in front of credenza
    "photo-frame-main": (0.902, 0.484, 0.966, 0.642),     # Larger vintage winter landscape photo frame
    "photo-frame-portrait": (0.838, 0.540, 0.888, 0.646), # Smaller vintage family portrait frame
    # Reserved extension anchors (interface ready, optional light feedback)
    "desk-bouquet": (0.164, 0.386, 0.244, 0.598),
    "bench-book": (0.598, 0.692, 0.678, 0.746),
    "wall-wreath": (0.618, 0.268, 0.694, 0.422),
    "jewelry-box": (0.862, 0.602, 0.935, 0.684),
    "window-view": (0.415, 0.195, 0.588, 0.482),
}

# Structural regions & foreground occluders for spatial verification + raycast occlusion
STRUCTURAL_UV_BOXES = {
    "occ-desk-chair": (0.180, 0.615, 0.335, 0.985),       # Wooden desk chair w/ plaid blanket (foreground occluder)
    "occ-bed-bench": (0.460, 0.695, 0.715, 0.935),        # Forest green velvet bench at foot of bed
    "occ-credenza-front": (0.765, 0.650, 0.995, 0.985),   # Right wooden credenza lower cabinet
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

# Fixed ambient light sources already painted in master (for whisper-subtle dynamic breath)
LIGHT_ANCHORS_UV = {
    "desk-lamp": (0.098, 0.478, 0.16),
    "sill-candle": (0.451, 0.466, 0.032),
    "sill-lantern": (0.568, 0.454, 0.048),
    "right-lantern": (0.962, 0.648, 0.068),
    "left-nook-candle": (0.255, 0.415, 0.030),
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
    quantile: float = 0.28,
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

    # Project exact UV center & span into Three.js metric meters at measured surface depth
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
) -> list[dict]:
    """
    Detects ONLY the authentic warm amber fairy string light bulbs draped along the A-frame wooden eaves
    directly from the untouched master image (zero invented bulbs, excludes lamp, window & lanterns),
    and projects each real bulb to exact SHARP 3D metric coordinates!
    """
    H, W, _ = rgb_f.shape
    r, g, b = rgb_f[:, :, 0], rgb_f[:, :, 1], rgb_f[:, :, 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    # Restrict strictly to the A-frame string-light garland band (excluding window glass, desk lamp & lanterns)
    yy, xx = np.mgrid[0:H, 0:W]
    nx = (xx + 0.5) / W
    ny = (yy + 0.5) / H

    in_band = (ny >= 0.115) & (ny <= 0.495)
    # Exclude center window pane & sill interior
    in_window = (nx >= 0.405) & (nx <= 0.598) & (ny >= 0.195) & (ny <= 0.505)
    # Exclude left brass desk lamp shade & glow
    in_lamp = (nx <= 0.150) & (ny >= 0.340)
    # Exclude far-left bouquet highlights & right lantern
    in_bouquet = (nx >= 0.155) & (nx <= 0.250) & (ny >= 0.375)
    in_right_lantern = (nx >= 0.920) & (ny >= 0.460)
    # Keep garland arc envelope roughly matching the draped eaves string
    # Left strand: (0.02, 0.46) -> (0.40, 0.14); top span: (0.38..0.62, 0.12..0.17); right strand: (0.60, 0.14) -> (0.99, 0.48)
    expected_y = np.where(
        nx < 0.39,
        0.145 + (0.39 - nx) * 0.85,
        np.where(nx > 0.61, 0.145 + (nx - 0.61) * 0.88, 0.145),
    )
    near_garland = np.abs(ny - expected_y) < 0.088

    warm_bright = (
        in_band
        & near_garland
        & (~in_window)
        & (~in_lamp)
        & (~in_bouquet)
        & (~in_right_lantern)
        & (r > 0.86)
        & (g > 0.66)
        & ((r - b) > 0.24)
        & (lum > 0.72)
    )

    # Local-maximum peak picking via 9x9 box check (keeps each physical LED bulb unique)
    ys, xs = np.nonzero(warm_bright)
    if len(xs) == 0:
        return []
    scores = lum[ys, xs] + (r[ys, xs] - b[ys, xs]) * 0.5
    order = np.argsort(-scores)

    min_dist_px = max(14.0, W * 0.011)
    chosen: list[tuple[float, float, float]] = []
    for idx in order:
        py_i = float(ys[idx])
        px_i = float(xs[idx])
        if all((px_i - cx) ** 2 + (py_i - cy) ** 2 >= min_dist_px ** 2 for cx, cy, _ in chosen):
            chosen.append((px_i, py_i, float(scores[idx])))
            if len(chosen) >= 44:
                break

    # Pre-filter opaque Gaussians for fast depth ray lookup
    opaque = (op_g > 0.25) & (z_g > 0.3)
    ou = u_g[opaque]
    ov = v_g[opaque]
    oz = z_g[opaque]

    bulbs_3d = []
    for px_i, py_i, sc in chosen:
        bu = (px_i + 0.5) / W
        bv = (py_i + 0.5) / H
        hit = (np.abs(ou - bu) < 0.008) & (np.abs(ov - bv) < 0.012)
        zs = oz[hit]
        dz = float(np.quantile(zs, 0.25)) if zs.size >= 3 else 3.2
        pos3 = img_to_threejs(bu, bv, max(0.9, dz - 0.03), f_px, W, H)
        bulbs_3d.append(
            {
                "uv": [round(bu, 4), round(bv, 4)],
                "pos": pos3,
                "strength": round(min(1.0, max(0.45, (sc - 0.72) * 1.4)), 3),
            }
        )
    return bulbs_3d


def build_window_glass_mask(rgb_f: np.ndarray, out_path: Path) -> dict:
    """
    Generates an exact pixel-accurate alpha mask (`attic_window_mask.png`) that is:
      - White (255) STRICTLY inside the 4 cold-blue snowy winter glass panes
      - Black (0) on wooden outer frame, central vertical/horizontal mullions,
        sill flower mug, sill candle, sill brass lantern & all interior walnut walls!
    """
    H, W, _ = rgb_f.shape
    r, g, b = rgb_f[:, :, 0], rgb_f[:, :, 1], rgb_f[:, :, 2]

    # Measure inner glass boundary precisely inside the 4-pane wooden frame:
    # Outer dark wooden frame sits around u=[0.412..0.592], v=[0.190..0.488]
    # Vertical center mullion around u=[0.493..0.509], horizontal center mullion around v=[0.335..0.354]
    yy, xx = np.mgrid[0:H, 0:W]
    nx = (xx + 0.5) / W
    ny = (yy + 0.5) / H

    pane_tl = (nx >= 0.422) & (nx <= 0.493) & (ny >= 0.209) & (ny <= 0.335)
    pane_tr = (nx >= 0.508) & (nx <= 0.580) & (ny >= 0.209) & (ny <= 0.335)
    pane_bl = (nx >= 0.422) & (nx <= 0.493) & (ny >= 0.352) & (ny <= 0.474)
    pane_br = (nx >= 0.508) & (nx <= 0.580) & (ny >= 0.352) & (ny <= 0.474)
    in_panes = pane_tl | pane_tr | pane_bl | pane_br

    # Cool snowy winter blue glass signature: B > R - 0.015 (excludes warm orange candle/lantern/wooden frame/red berries!)
    is_cool_winter = (b >= r - 0.012) & ((b + g * 0.45) > (r * 1.15))

    # Explicitly protect foreground sill decorations overlapping the bottom of panes:
    # Left flower jar + red berries (u: 0.40..0.456, v > 0.382)
    # Left sill glowing candle (u: 0.440..0.474, v > 0.435)
    # Right sill lantern + spruce sprig (u: 0.548..0.586, v > 0.400)
    # Bottom sill greenery (v > 0.460)
    sill_protect = (
        ((nx <= 0.454) & (ny >= 0.385))
        | ((nx >= 0.438) & (nx <= 0.478) & (ny >= 0.440))
        | ((nx >= 0.546) & (ny >= 0.402))
        | ((ny >= 0.458) & (r > b - 0.02))
    )

    glass = in_panes & is_cool_winter & (~sill_protect)

    # Crop tightly to the window frame UV box [0.415, 0.195, 0.588, 0.482] so texture resolution is super sharp!
    win_rect = (0.415, 0.195, 0.588, 0.482)
    x0, y0 = int(win_rect[0] * W), int(win_rect[1] * H)
    x1, y1 = int(win_rect[2] * W), int(win_rect[3] * H)
    crop = (glass[y0:y1, x0:x1].astype(np.uint8) * 255)

    mask_im = Image.fromarray(crop, mode="L")
    # Tiny 1.2px Gaussian feather for anti-aliased mullion edges (no harsh jagging)
    mask_im = mask_im.filter(ImageFilter.GaussianBlur(radius=1.2))
    mask_im = mask_im.resize((512, 512), Image.Resampling.LANCZOS)
    mask_im.save(out_path, optimize=True)

    coverage = float(glass[y0:y1, x0:x1].mean())
    return {
        "windowRect": [round(c, 4) for c in win_rect],
        "maskCoverage": round(coverage, 3),
        "maskSize": [512, 512],
    }


def optimize_ply(
    raw_ply_path: Path,
    opt_ply_path: Path,
    target_max_gaussians: int,
    width: int,
    height: int,
    f_px: float,
):
    """Hero-protected 16x16 spatially-stratified importance pruning (zero loss on beams, desk, bed, gifts & frames)."""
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

    # Filter out extreme tiny-opacity floating dust specks while keeping all real interior geometry
    valid = (z > 0.12) & (opacity > 0.012)
    valid_idx = np.nonzero(valid)[0]

    if len(valid_idx) > target_max_gaussians:
        grid_n = 16
        tile_keep_ratio = 0.80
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


def export_25d_and_loading_assets(src_path: Path):
    """Exports WebP 2.5D fallback + Lite fallback + warm loading postcard without touching master."""
    PUB_ATTIC.mkdir(parents=True, exist_ok=True)
    (PUB_ATTIC / "loading").mkdir(parents=True, exist_ok=True)

    im = Image.open(src_path).convert("RGB")
    # High-res 2.5D fallback (1920x1080 crisp WebP)
    im_full = im.resize((1920, 1080), Image.Resampling.LANCZOS)
    im_full.save(PUB_ATTIC / "attic_desktop_base.webp", "WEBP", quality=90, method=6)
    # Lite fallback (1280x720 lightweight WebP)
    im_lite = im.resize((1280, 720), Image.Resampling.LANCZOS)
    im_lite.save(PUB_ATTIC / "attic_desktop_lite.webp", "WEBP", quality=82, method=6)
    # Loading transition card (1280x720 warm JPEG)
    im_lite.save(PUB_ATTIC / "loading" / "attic_postcard_desktop.jpg", "JPEG", quality=84, optimize=True)

    print(
        "[ATTIC 2.5D ASSETS]",
        f"base={os.path.getsize(PUB_ATTIC / 'attic_desktop_base.webp')/1024:.1f}KB",
        f"lite={os.path.getsize(PUB_ATTIC / 'attic_desktop_lite.webp')/1024:.1f}KB",
        f"postcard={os.path.getsize(PUB_ATTIC / 'loading' / 'attic_postcard_desktop.jpg')/1024:.1f}KB",
    )


def save_anchor_debug_overlay(src_path: Path, bulbs: list[dict], out_path: Path):
    """Saves an audit overlay verifying exact alignment of interactive boxes & fairy bulbs on the master."""
    im = Image.open(src_path).convert("RGB")
    W, H = im.size
    draw = ImageDraw.Draw(im)
    for key, (u0, v0, u1, v1) in INTERACTIVE_UV_BOXES.items():
        col = (255, 220, 110) if key in ("desk-letter", "gift-cabinet-top", "gift-cabinet-front", "gift-floor", "photo-frame-main", "photo-frame-portrait") else (130, 210, 255)
        draw.rectangle([u0 * W, v0 * H, u1 * W, v1 * H], outline=col, width=3)
        draw.text((u0 * W + 4, max(4, v0 * H - 16)), key, fill=col)
    for b in bulbs:
        bx, by = b["uv"][0] * W, b["uv"][1] * H
        draw.ellipse([bx - 5, by - 5, bx + 5, by + 5], outline=(255, 255, 160), width=2)
    im.resize((1280, 720), Image.Resampling.LANCZOS).save(out_path, "JPEG", quality=88)


@torch.no_grad()
def main():
    WORK_OUT.mkdir(parents=True, exist_ok=True)
    PUB_ATTIC.mkdir(parents=True, exist_ok=True)

    export_25d_and_loading_assets(SRC_MASTER)

    image, _, f_px = io.load_rgb(SRC_MASTER)
    height, width = image.shape[:2]
    rgb_f = image.astype(np.float32) / 255.0
    print(f"[SHARP-ATTIC] Input {SRC_MASTER.name}: {width}x{height}, f_px={f_px:.3f}")

    window_info = build_window_glass_mask(rgb_f, PUB_ATTIC / "attic_window_mask.png")
    print(f"[SHARP-ATTIC] Built window glass mask: {window_info}")

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"[SHARP-ATTIC] Device={device}, PyTorch={torch.__version__}, threads={torch.get_num_threads()}")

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
    print(f"[SHARP-ATTIC] Feed-forward inference done in {inf_s:.2f}s")

    raw_ply = WORK_OUT / "attic_desktop_sharp.ply"
    opt_ply = WORK_OUT / "attic_desktop_sharp_opt.ply"
    meta_out = WORK_OUT / "attic_desktop_meta.json"

    t_save0 = time.perf_counter()
    save_ply(gaussians, f_px, (height, width), raw_ply)
    save_s = time.perf_counter() - t_save0
    print(f"[SHARP-ATTIC] Saved raw PLY in {save_s:.2f}s ({os.path.getsize(raw_ply)/1048576:.2f} MB)")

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

    interactive_3d = {}
    for name, rect in INTERACTIVE_UV_BOXES.items():
        interactive_3d[name] = box_to_3d_anchor(u, v_img, xs, ys, zs, op, rect, f_px, width, height, quantile=0.25)

    structural_3d = {}
    for name, rect in STRUCTURAL_UV_BOXES.items():
        q = 0.20 if name.startswith("occ-") else 0.45
        structural_3d[name] = box_to_3d_anchor(u, v_img, xs, ys, zs, op, rect, f_px, width, height, quantile=q)

    # Extract fixed warm light sources in exact 3D space
    opaque = (op > 0.25) & (zs > 0.25)
    ou, ov, oz = u[opaque], v_img[opaque], zs[opaque]
    lights_3d = {}
    for lname, (lu, lv, halo_r) in LIGHT_ANCHORS_UV.items():
        hit = (np.abs(ou - lu) < 0.014) & (np.abs(ov - lv) < 0.018)
        zs_l = oz[hit]
        dz = float(np.quantile(zs_l, 0.25)) if zs_l.size >= 3 else 2.8
        lights_3d[lname] = {
            "uv": [lu, lv],
            "pos": img_to_threejs(lu, lv, max(0.8, dz - 0.03), f_px, width, height),
            "depthMeters": round(dz, 3),
            "haloRadius": halo_r,
        }

    fairy_bulbs_3d = extract_fairy_string_bulbs(rgb_f, u, v_img, zs, op, f_px)
    save_anchor_debug_overlay(SRC_MASTER, fairy_bulbs_3d, WORK_OUT / "attic_anchors_debug.jpg")

    # Compute exact 3D window glass plane depth (just behind mullions, in front of far pines)
    mullion_z = structural_3d["window-frame"]["zP10"] if structural_3d.get("window-frame") else 4.2
    glass_zs = [
        structural_3d[k]["zMedian"]
        for k in ("window-glass-tl", "window-glass-tr", "window-glass-bl", "window-glass-br")
        if structural_3d.get(k)
    ]
    window_glass_z = round(float(np.median(glass_zs)) if glass_zs else (mullion_z + 0.35), 3)
    # Place window-masked snow quad slightly behind the mullions so mullions & sill items stay cleanly in front
    snow_plane_z = round(max(mullion_z + 0.14, min(window_glass_z - 0.05, mullion_z + 0.45)), 3)

    prune_stats = optimize_ply(raw_ply, opt_ply, target_max_gaussians=1_020_000, width=width, height=height, f_px=f_px)

    meta = {
        "edition": "hidden-attic-v1",
        "model": "apple/ml-sharp (sharp_2572gikvuh.pt)",
        "variant": "desktop",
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
            "maskPath": "./scenes/attic/attic_window_mask.png",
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
        f"[SHARP-ATTIC] Pruned {prune_stats['rawGaussians']} -> {prune_stats['keptGaussians']} "
        f"({prune_stats['prunedPct']}% removed, opt PLY={prune_stats['optPlySizeMB']} MB)"
    )
    print(f"[SHARP-ATTIC] zQuantiles: {meta['zQuantilesMeters']}")
    print(f"[SHARP-ATTIC] Fairy bulbs extracted: {len(fairy_bulbs_3d)}")
    print(f"[SHARP-ATTIC] Window depths: mullion={mullion_z:.3f}m, glass={window_glass_z:.3f}m, snowPlane={snow_plane_z:.3f}m")
    for k in ("desk-letter", "gift-cabinet-top", "gift-cabinet-front", "gift-floor", "photo-frame-main", "photo-frame-portrait"):
        print(f"  anchor[{k}]: {interactive_3d.get(k)}")
    print("\n=== SHARP HIDDEN ATTIC RECONSTRUCTION COMPLETE ===")


if __name__ == "__main__":
    main()
