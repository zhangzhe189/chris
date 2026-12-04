"""
Outdoor V2 — Apple SHARP (`apple/ml-sharp`) Dual-Variant 3D Gaussian Splatting Reconstruction
+ Metric Depth / Landmark Anchor Extraction + Mobile/Desktop Splat Optimization.

Runs once with shared checkpoint load (`sharp_2572gikvuh.pt`) for BOTH:
  - Desktop Master (16:9, 1024x576) -> `outdoor_v2_desktop_sharp.ply` & `_opt.ply`
  - Mobile Master  (9:16, 576x1024) -> `outdoor_v2_mobile_sharp.ply`  & `_opt.ply`

Outputs exact Three.js metric-space coordinates `(x, -y, -z)` for:
  - Central clearing ground plane (center, normal, radius) for Particle Christmas Tree placement
  - Foreground occluders (left lantern, left fence, framing spruce boughs, lower-right holly berries)
  - Midground Vintage Noel Cabin (facade, parlor window, attic dormer, chimney flue top)
  - Distant forest, alpine mountain ridge & sky/aurora depth quantiles
"""
import gc
import json
import os
import sys
import time
from pathlib import Path
import numpy as np
import torch
import torch.nn.functional as F
from plyfile import PlyData, PlyElement

from sharp.models import PredictorParams, create_predictor
from sharp.utils import io
from sharp.utils.gaussians import save_ply, unproject_gaussians

REPO_ROOT = Path(r"d:\Users\zhangzhe\vsproj\personal\chrismastree\chris")
SRC_DIR = REPO_ROOT / "assets-source" / "outdoor_v2"
WORK = Path(r"C:\Users\zhangzhe\.gemini\antigravity\brain\d8d84173-2197-4143-b9fd-a66b1f13a250\scratch\sharp_work")
CKPT = WORK / "sharp_2572gikvuh.pt"
OUT_DIR = WORK / "output"

# Semantic normalized UV sample boxes (u0, v0, u1, v1) measured directly from the 2 uploaded masters
REGIONS_DESKTOP = {
    "clearing_center": (0.42, 0.72, 0.56, 0.80),
    "clearing_front": (0.40, 0.82, 0.58, 0.90),
    "clearing_back": (0.42, 0.63, 0.56, 0.70),
    "clearing_left": (0.28, 0.72, 0.38, 0.80),
    "clearing_right": (0.58, 0.72, 0.68, 0.80),
    "fg_lantern": (0.11, 0.60, 0.19, 0.80),
    "fg_left_fence": (0.01, 0.65, 0.12, 0.92),
    "fg_top_left_bough": (0.01, 0.02, 0.17, 0.28),
    "fg_top_right_bough": (0.88, 0.04, 0.99, 0.36),
    "fg_right_berries": (0.84, 0.74, 0.99, 0.98),
    "cabin_facade": (0.76, 0.45, 0.92, 0.61),
    "cabin_main_window": (0.79, 0.51, 0.85, 0.59),
    "cabin_dormer_window": (0.73, 0.45, 0.77, 0.50),
    "cabin_chimney_top": (0.84, 0.34, 0.88, 0.40),
    "cabin_smoke": (0.82, 0.19, 0.88, 0.35),
    "far_mountains": (0.58, 0.27, 0.76, 0.38),
    "sky_aurora": (0.55, 0.06, 0.85, 0.24),
    "sky_milkyway": (0.30, 0.05, 0.48, 0.25),
}

REGIONS_MOBILE = {
    "clearing_center": (0.36, 0.63, 0.58, 0.72),
    "clearing_front": (0.36, 0.74, 0.62, 0.84),
    "clearing_back": (0.34, 0.56, 0.56, 0.62),
    "clearing_left": (0.14, 0.62, 0.32, 0.70),
    "clearing_right": (0.60, 0.62, 0.82, 0.70),
    "fg_lantern": (0.05, 0.66, 0.21, 0.81),
    "fg_left_fence": (0.00, 0.70, 0.12, 0.92),
    "fg_top_left_bough": (0.00, 0.01, 0.26, 0.28),
    "fg_top_right_bough": (0.80, 0.03, 0.99, 0.34),
    "fg_right_berries": (0.66, 0.78, 0.99, 0.98),
    "cabin_facade": (0.68, 0.44, 0.95, 0.55),
    "cabin_main_window": (0.74, 0.49, 0.83, 0.54),
    "cabin_dormer_window": (0.64, 0.45, 0.70, 0.49),
    "cabin_chimney_top": (0.80, 0.39, 0.87, 0.43),
    "cabin_smoke": (0.77, 0.29, 0.87, 0.40),
    "far_mountains": (0.44, 0.35, 0.70, 0.42),
    "sky_aurora": (0.38, 0.18, 0.86, 0.34),
    "sky_milkyway": (0.18, 0.08, 0.48, 0.26),
}


def sample_region_3d(u, v, x, y, z, opacity, rect, quantile=0.35):
    u0, v0, u1, v1 = rect
    mask = (u >= u0) & (u <= u1) & (v >= v0) & (v <= v1) & (opacity > 0.18) & (z > 0.25)
    cnt = int(mask.sum())
    if cnt < 10:
        mask = (u >= u0) & (u <= u1) & (v >= v0) & (v <= v1) & (z > 0.25)
        cnt = int(mask.sum())
    if cnt == 0:
        return None
    zs = z[mask]
    z_q = float(np.quantile(zs, quantile))
    # Compute robust 3D center near the chosen surface quantile
    near = mask & (np.abs(z - z_q) <= max(0.35, z_q * 0.14))
    if near.sum() < 5:
        near = mask
    cx = float(np.median(x[near]))
    cy = float(np.median(y[near]))
    cz = float(np.median(z[near]))
    return {
        "count": cnt,
        "zP10": round(float(np.quantile(zs, 0.10)), 3),
        "zMedian": round(float(np.median(zs)), 3),
        "zP90": round(float(np.quantile(zs, 0.90)), 3),
        # Three.js metric coordinates (x, -y, -z)
        "pos3": [round(cx, 3), round(-cy, 3), round(-cz, 3)],
        "depthMeters": round(cz, 3),
    }


def fit_clearing_plane(u, v, x, y, z, opacity, is_mobile):
    """Fits a robust 3D plane (y_three = a * x + b * z_three + c) to the central snow clearing."""
    if is_mobile:
        u0, v0, u1, v1 = 0.24, 0.58, 0.72, 0.78
    else:
        u0, v0, u1, v1 = 0.28, 0.65, 0.68, 0.86

    mask = (u >= u0) & (u <= u1) & (v >= v0) & (v <= v1) & (opacity > 0.25) & (z > 0.8) & (z < 60.0)
    if mask.sum() < 50:
        return None

    # Convert SHARP (x, y_down, z_fwd) -> Three.js (x, y_up = -y, z_back = -z)
    tx = x[mask]
    ty = -y[mask]
    tz = -z[mask]

    # Trim depth outliers (10%..90%) before least-squares plane fit
    z_lo, z_hi = np.quantile(tz, [0.10, 0.90])
    keep = (tz >= z_lo) & (tz <= z_hi)
    tx, ty, tz = tx[keep], ty[keep], tz[keep]

    A = np.column_stack([tx, tz, np.ones_like(tx)])
    coef, _, _, _ = np.linalg.lstsq(A, ty, rcond=None)
    a, b, c = float(coef[0]), float(coef[1]), float(coef[2])
    # Upward unit normal of plane y - a*x - b*z = c -> (-a, 1, -b)
    n = np.array([-a, 1.0, -b], dtype=np.float64)
    n /= np.linalg.norm(n)
    return {
        "a": round(a, 5),
        "b": round(b, 5),
        "c": round(c, 4),
        "normal3": [round(float(n[0]), 4), round(float(n[1]), 4), round(float(n[2]), 4)],
        "sampleCount": int(tx.shape[0]),
    }


def optimize_ply(raw_ply_path: Path, opt_ply_path: Path, target_max_gaussians: int, width: int, height: int, f_px: float, is_mobile: bool):
    """Prunes lowest-impact ultra-transparent/tiny splats while strictly protecting hero regions."""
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

    # Visual screen-space contribution score: opacity * projected angular footprint
    geom_radius = np.cbrt(s0 * s1 * s2)
    angular_size = geom_radius / z_safe
    importance = opacity * np.power(angular_size, 0.65)

    # Protect key hero regions (lantern, cabin windows, central clearing snow, berries) from aggressive pruning
    hero_protect = np.zeros(total, dtype=bool)
    if is_mobile:
        hero_protect |= (u >= 0.02) & (u <= 0.28) & (v_img >= 0.62) & (v_img <= 0.90)  # lantern + fence
        hero_protect |= (u >= 0.56) & (u <= 0.99) & (v_img >= 0.38) & (v_img <= 0.58)  # cabin
        hero_protect |= (u >= 0.62) & (u <= 0.99) & (v_img >= 0.74) & (v_img <= 0.99)  # berries
    else:
        hero_protect |= (u >= 0.00) & (u <= 0.24) & (v_img >= 0.55) & (v_img <= 0.95)  # lantern + fence
        hero_protect |= (u >= 0.66) & (u <= 0.96) & (v_img >= 0.34) & (v_img <= 0.66)  # cabin
        hero_protect |= (u >= 0.80) & (u <= 0.99) & (v_img >= 0.72) & (v_img <= 0.99)  # berries

    importance = np.where(hero_protect, importance * 3.0 + 1e-3, importance)

    # Always remove completely invisible / behind-camera splats
    valid = (z > 0.08) & (opacity > 0.012)
    valid_idx = np.nonzero(valid)[0]

    if len(valid_idx) > target_max_gaussians:
        sub_imp = importance[valid_idx]
        # Keep top target_max_gaussians by importance
        kth = len(valid_idx) - target_max_gaussians
        part = np.argpartition(sub_imp, kth)[kth:]
        keep_idx = np.sort(valid_idx[part])
    else:
        keep_idx = valid_idx

    new_vertex = PlyElement.describe(v[keep_idx], "vertex")
    # Preserve all auxiliary SHARP PLY elements (extrinsic, intrinsic, image_size, etc.)
    elements = [new_vertex] + [el for el in ply.elements if el.name != "vertex"]
    PlyData(elements, text=False).write(str(opt_ply_path))

    return {
        "rawGaussians": int(total),
        "keptGaussians": int(len(keep_idx)),
        "prunedPct": round((1.0 - len(keep_idx) / max(1, total)) * 100.0, 2),
        "optPlySizeMB": round(os.path.getsize(opt_ply_path) / (1024 * 1024), 2),
    }


@torch.no_grad()
def run_variant(predictor, device, variant: str, src_img: Path, target_max_gaussians: int):
    is_mobile = variant == "mobile"
    raw_ply = OUT_DIR / f"outdoor_v2_{variant}_sharp.ply"
    opt_ply = OUT_DIR / f"outdoor_v2_{variant}_sharp_opt.ply"
    meta_out = OUT_DIR / f"outdoor_v2_{variant}_meta.json"

    image, _, f_px = io.load_rgb(src_img)
    height, width = image.shape[:2]
    print(f"\n[SHARP:{variant}] Input {src_img.name}: {width}x{height}, f_px={f_px:.2f}")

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
    print(f"[SHARP:{variant}] Feed-forward inference done in {inf_s:.2f}s")

    t_save0 = time.perf_counter()
    save_ply(gaussians, f_px, (height, width), raw_ply)
    save_s = time.perf_counter() - t_save0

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

    regions_def = REGIONS_MOBILE if is_mobile else REGIONS_DESKTOP
    regions_3d = {}
    for rname, rect in regions_def.items():
        q = 0.20 if rname.startswith("fg_") else 0.40
        regions_3d[rname] = sample_region_3d(u, v_img, xs, ys, zs, op, rect, quantile=q)

    clearing_plane = fit_clearing_plane(u, v_img, xs, ys, zs, op, is_mobile=is_mobile)
    prune_stats = optimize_ply(raw_ply, opt_ply, target_max_gaussians, width, height, f_px, is_mobile)

    meta = {
        "model": "apple/ml-sharp (sharp_2572gikvuh.pt)",
        "variant": variant,
        "inputSize": [int(width), int(height)],
        "focalLengthPx": round(float(f_px), 3),
        "fovYDeg": round(fov_y_deg, 3),
        "numGaussians": prune_stats["keptGaussians"],
        "rawGaussians": prune_stats["rawGaussians"],
        "inferenceSeconds": round(inf_s, 2),
        "savePlySeconds": round(save_s, 2),
        "rawPlySizeMB": round(os.path.getsize(raw_ply) / (1024 * 1024), 2),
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
        "clearingPlane": clearing_plane,
        "regions3D": regions_3d,
    }

    with open(meta_out, "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)
    print(f"[SHARP:{variant}] Pruned {prune_stats['rawGaussians']} -> {prune_stats['keptGaussians']} ({prune_stats['prunedPct']}% removed)")
    print(f"[SHARP:{variant}] zQuantiles: {meta['zQuantilesMeters']}")
    print(f"[SHARP:{variant}] clearing_center: {regions_3d.get('clearing_center')}")
    print(f"[SHARP:{variant}] fg_lantern: {regions_3d.get('fg_lantern')}")
    print(f"[SHARP:{variant}] cabin_facade: {regions_3d.get('cabin_facade')}")
    print(f"[SHARP:{variant}] far_mountains: {regions_3d.get('far_mountains')}")
    print(f"[SHARP:{variant}] sky_aurora: {regions_3d.get('sky_aurora')}")
    return meta


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"[SHARP] Device={device}, PyTorch={torch.__version__}, threads={torch.get_num_threads()}")

    t0 = time.perf_counter()
    # Zero-copy memory-mapped load: avoids allocating 2x model RAM on Windows CPU
    with torch.device("meta"):
        predictor = create_predictor(PredictorParams())
    state_dict = torch.load(CKPT, map_location="cpu", weights_only=True, mmap=True)
    predictor.load_state_dict(state_dict, assign=True)
    del state_dict
    gc.collect()
    predictor.eval()
    if device.type != "cpu":
        predictor.to(device)
    print(f"[SHARP] Loaded checkpoint (mmap zero-copy) in {time.perf_counter() - t0:.2f}s")

    only = sys.argv[1] if len(sys.argv) > 1 else "all"
    if only in ("all", "desktop"):
        run_variant(predictor, device, "desktop", SRC_DIR / "outdoor_desktop_master.jpg", target_max_gaussians=980_000)
        gc.collect()
    if only in ("all", "mobile"):
        run_variant(predictor, device, "mobile", SRC_DIR / "outdoor_mobile_master.jpg", target_max_gaussians=760_000)
        gc.collect()
    print("\n=== ALL SHARP OUTDOOR V2 RECONSTRUCTIONS COMPLETE ===")


if __name__ == "__main__":
    main()
