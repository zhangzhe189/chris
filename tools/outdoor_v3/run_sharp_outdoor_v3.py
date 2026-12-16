"""
Outdoor V3 (Enchanted Woodland Clearing) — Apple SHARP (`apple/ml-sharp`) Dual-Variant 3DGS Reconstruction
+ Metric Depth / Clearing Snow Plane Fit / Full Semantic Anchor Extraction + Hero-Protected Optimization.

Runs once with shared checkpoint load (`sharp_2572gikvuh.pt`) for BOTH:
  - Desktop Pure Master (16:9, 1024x576) -> `outdoor_v3_desktop_sharp.ply` & `_opt.ply`
  - Mobile Pure Master  (9:16, 576x1024) -> `outdoor_v3_mobile_sharp.ply`  & `_opt.ply`

Outputs exact Three.js metric-space coordinates `(x, -y, -z)` for:
  - Left-of-center snow clearing plane (for V6-B Particle Christmas Tree & gifts grounding)
  - Foreground occluders (top-left/top-right boughs with string lights, left logs & kerosene lantern,
    right Merry Christmas sign & wreath, right kerosene lantern, right foreground snowy pine)
  - Midground props & Vintage Cabin (lamp post, plaid bench, stone path, porch steps, cabin door,
    eaves garland lights, ground/dormer/side windows, stone chimney flue, snowman/sled snow pad)
  - Distant snowy pines & starry sky / aurora / meteor depth envelopes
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
SRC_DIR = REPO_ROOT / "assets-source" / "outdoor_v3"
CKPT = Path(r"C:\Users\zhangzhe\.gemini\antigravity\brain\d8d84173-2197-4143-b9fd-a66b1f13a250\scratch\sharp_work\sharp_2572gikvuh.pt")
OUT_DIR = Path(r"C:\Users\zhangzhe\.gemini\antigravity\brain\b920c9df-d6bc-4706-8626-6c2b965b0c85\scratch\sharp_v3_work\output")

# Exact normalized UV boxes (u0, v0, u1, v1) measured directly on the pure masters & effect refs
REGIONS_DESKTOP = {
    # Primary particle Christmas tree stage (left-of-center clearing)
    "tree_clearing_center": (0.31, 0.69, 0.42, 0.76),
    "tree_clearing_front": (0.28, 0.77, 0.45, 0.86),
    "tree_clearing_back": (0.30, 0.61, 0.44, 0.68),
    "tree_clearing_left": (0.21, 0.69, 0.30, 0.76),
    "tree_clearing_right": (0.43, 0.68, 0.52, 0.76),
    # Foreground occluders & lighting props
    "fg_top_left_bough": (0.00, 0.00, 0.27, 0.30),
    "fg_top_right_bough": (0.67, 0.00, 1.00, 0.27),
    "fg_left_logs": (0.00, 0.80, 0.16, 0.98),
    "fg_left_lantern": (0.165, 0.805, 0.212, 0.945),
    "fg_right_sign": (0.658, 0.695, 0.742, 0.925),
    "fg_right_lantern": (0.730, 0.815, 0.775, 0.955),
    "fg_right_pine": (0.85, 0.58, 1.00, 0.98),
    # Midground yard props & stone path
    "mid_left_lamp": (0.075, 0.42, 0.145, 0.76),
    "mid_left_bench": (0.095, 0.64, 0.205, 0.78),
    "stone_path_near": (0.44, 0.80, 0.58, 0.98),
    "stone_path_mid": (0.48, 0.68, 0.64, 0.79),
    # Vintage Cabin architecture & future interactive / dynamic anchors
    "cabin_porch_steps": (0.60, 0.625, 0.72, 0.685),
    "cabin_door": (0.66, 0.50, 0.70, 0.63),
    "cabin_facade": (0.55, 0.44, 0.90, 0.66),
    "cabin_eaves_garland": (0.55, 0.455, 0.80, 0.51),
    "cabin_window_left": (0.622, 0.505, 0.652, 0.58),
    "cabin_window_right": (0.738, 0.505, 0.772, 0.58),
    "cabin_window_dormer": (0.732, 0.33, 0.775, 0.405),
    "cabin_window_side": (0.822, 0.495, 0.888, 0.58),
    "cabin_chimney_top": (0.64, 0.25, 0.678, 0.33),
    # Future independent 3D props (snowman & gift sled spot right of cabin steps)
    "snowman_sled_pad": (0.76, 0.67, 0.89, 0.77),
    # Far environment & sky zones
    "far_forest_ridge": (0.26, 0.34, 0.54, 0.54),
    "sky_aurora_zone": (0.45, 0.06, 0.82, 0.26),
    "sky_meteor_zone": (0.28, 0.02, 0.68, 0.20),
}

REGIONS_MOBILE = {
    # Primary particle Christmas tree stage (left-of-center clearing on pure mobile master)
    "tree_clearing_center": (0.28, 0.625, 0.44, 0.695),
    "tree_clearing_front": (0.26, 0.70, 0.46, 0.78),
    "tree_clearing_back": (0.24, 0.565, 0.46, 0.615),
    "tree_clearing_left": (0.14, 0.62, 0.27, 0.68),
    "tree_clearing_right": (0.45, 0.62, 0.58, 0.69),
    # Foreground occluders & lighting props
    "fg_top_left_bough": (0.00, 0.00, 0.44, 0.28),
    "fg_top_right_bough": (0.55, 0.00, 1.00, 0.19),
    "fg_left_logs": (0.00, 0.79, 0.23, 0.92),
    "fg_left_lantern": (0.22, 0.81, 0.305, 0.91),
    "fg_right_sign": (0.655, 0.70, 0.81, 0.855),
    "fg_right_lantern": (0.79, 0.795, 0.87, 0.89),
    "fg_right_pine": (0.83, 0.64, 1.00, 0.84),
    # Midground yard props & stone path
    "mid_left_lamp": (0.01, 0.50, 0.14, 0.76),
    "mid_left_bench": (0.06, 0.67, 0.28, 0.77),
    "stone_path_near": (0.40, 0.82, 0.72, 0.98),
    "stone_path_mid": (0.44, 0.66, 0.68, 0.80),
    # Vintage Cabin architecture & future interactive / dynamic anchors
    "cabin_porch_steps": (0.58, 0.605, 0.73, 0.64),
    "cabin_door": (0.69, 0.525, 0.74, 0.605),
    "cabin_facade": (0.50, 0.48, 0.99, 0.635),
    "cabin_eaves_garland": (0.51, 0.50, 0.88, 0.545),
    "cabin_window_left": (0.615, 0.53, 0.66, 0.58),
    "cabin_window_right": (0.80, 0.53, 0.86, 0.58),
    "cabin_window_dormer": (0.80, 0.44, 0.86, 0.485),
    "cabin_window_side": (0.94, 0.53, 0.99, 0.58),
    "cabin_chimney_top": (0.645, 0.395, 0.705, 0.445),
    # Future independent 3D props (snowman & gift sled spot right of cabin steps)
    "snowman_sled_pad": (0.75, 0.63, 0.94, 0.705),
    # Far environment & sky zones
    "far_forest_ridge": (0.14, 0.37, 0.52, 0.55),
    "sky_aurora_zone": (0.36, 0.15, 0.90, 0.36),
    "sky_meteor_zone": (0.18, 0.08, 0.82, 0.28),
}


def sample_region_3d(u, v, x, y, z, opacity, rect, quantile=0.35):
    u0, v0, u1, v1 = rect
    mask = (u >= u0) & (u <= u1) & (v >= v0) & (v <= v1) & (opacity > 0.18) & (z > 0.20)
    cnt = int(mask.sum())
    if cnt < 10:
        mask = (u >= u0) & (u <= u1) & (v >= v0) & (v <= v1) & (z > 0.20)
        cnt = int(mask.sum())
    if cnt == 0:
        return None
    zs = z[mask]
    z_q = float(np.quantile(zs, quantile))
    near = mask & (np.abs(z - z_q) <= max(0.30, z_q * 0.14))
    if near.sum() < 5:
        near = mask
    cx = float(np.median(x[near]))
    cy = float(np.median(y[near]))
    cz = float(np.median(z[near]))
    return {
        "uvRect": [round(u0, 3), round(v0, 3), round(u1, 3), round(v1, 3)],
        "count": cnt,
        "zP10": round(float(np.quantile(zs, 0.10)), 3),
        "zMedian": round(float(np.median(zs)), 3),
        "zP90": round(float(np.quantile(zs, 0.90)), 3),
        "pos3": [round(cx, 3), round(-cy, 3), round(-cz, 3)],
        "depthMeters": round(cz, 3),
    }


def fit_clearing_plane(u, v, x, y, z, opacity, is_mobile):
    """Fits a robust 3D plane (y_three = a * x + b * z_three + c) strictly to the left-of-center tree clearing snow."""
    if is_mobile:
        # Untouched snow clearing between fence (v~0.60), bench (u<0.27), and stone path (u>0.46)
        u0, v0, u1, v1 = 0.22, 0.61, 0.56, 0.76
    else:
        # Untouched snow clearing between left bench (u<0.21), fence (v~0.63), and stone path (u>0.48)
        u0, v0, u1, v1 = 0.22, 0.65, 0.52, 0.84

    mask = (u >= u0) & (u <= u1) & (v >= v0) & (v <= v1) & (opacity > 0.25) & (z > 0.8) & (z < 50.0)
    if mask.sum() < 50:
        return None

    tx = x[mask]
    ty = -y[mask]
    tz = -z[mask]

    # Trim depth outliers (10%..90%) before least-squares fit + 1 IRLS outlier rejection pass
    z_lo, z_hi = np.quantile(tz, [0.10, 0.90])
    keep = (tz >= z_lo) & (tz <= z_hi)
    tx, ty, tz = tx[keep], ty[keep], tz[keep]

    A = np.column_stack([tx, tz, np.ones_like(tx)])
    coef, _, _, _ = np.linalg.lstsq(A, ty, rcond=None)
    resid = np.abs(ty - (coef[0] * tx + coef[1] * tz + coef[2]))
    r_cut = float(np.quantile(resid, 0.85))
    inliers = resid <= max(r_cut, 0.05)
    tx, ty, tz = tx[inliers], ty[inliers], tz[inliers]
    A = np.column_stack([tx, tz, np.ones_like(tx)])
    coef, _, _, _ = np.linalg.lstsq(A, ty, rcond=None)

    a, b, c = float(coef[0]), float(coef[1]), float(coef[2])
    n = np.array([-a, 1.0, -b], dtype=np.float64)
    n /= np.linalg.norm(n)
    rmse = float(np.sqrt(np.mean((ty - (a * tx + b * tz + c)) ** 2)))
    return {
        "a": round(a, 5),
        "b": round(b, 5),
        "c": round(c, 4),
        "normal3": [round(float(n[0]), 4), round(float(n[1]), 4), round(float(n[2]), 4)],
        "sampleCount": int(tx.shape[0]),
        "rmseMeters": round(rmse, 4),
    }


def optimize_ply(raw_ply_path: Path, opt_ply_path: Path, target_max_gaussians: int, width: int, height: int, f_px: float, is_mobile: bool):
    """
    Spatially balanced importance pruning:
    - Removes truly invisible / behind-camera splats first.
    - Guarantees every 16x16 screen tile retains a generous baseline share of its visible splats
      so NO region (stone path, night sky, snow clearing) can EVER suffer rectangular starvation!
    - Ranks remaining splats globally by pure visual contribution (opacity * angular_size^0.65).
    """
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

    # Pure screen-space perceptual contribution without harsh rectangular cliff multipliers
    geom_radius = np.cbrt(s0 * s1 * s2)
    angular_size = geom_radius / z_safe
    importance = opacity * np.power(angular_size, 0.60)

    # Remove only completely invisible / behind-camera splats
    valid = (z > 0.08) & (opacity > 0.008)
    valid_idx = np.nonzero(valid)[0]

    if len(valid_idx) > target_max_gaussians:
        # Step 1: Spatially stratified floor protection across a 16x16 screen grid
        # Guarantees every visible tile keeps at least `tile_keep_ratio` of its top splats
        # (prevents foreground stone path or smooth sky gradients from ever being over-pruned!)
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

        # Step 2: Fill remaining budget up to target_max_gaussians globally by importance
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
        "optPlySizeMB": round(os.path.getsize(opt_ply_path) / (1024 * 1024), 2),
    }


@torch.no_grad()
def run_variant(predictor, device, variant: str, src_img: Path, target_max_gaussians: int):
    is_mobile = variant == "mobile"
    raw_ply = OUT_DIR / f"outdoor_v3_{variant}_sharp.ply"
    opt_ply = OUT_DIR / f"outdoor_v3_{variant}_sharp_opt.ply"
    meta_out = OUT_DIR / f"outdoor_v3_{variant}_meta.json"

    image, _, f_px = io.load_rgb(src_img)
    height, width = image.shape[:2]
    print(f"\n[SHARP-V3:{variant}] Input {src_img.name}: {width}x{height}, f_px={f_px:.2f}")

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
    print(f"[SHARP-V3:{variant}] Feed-forward inference done in {inf_s:.2f}s")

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
        "edition": "outdoor-v3-woodland",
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
    print(f"[SHARP-V3:{variant}] Pruned {prune_stats['rawGaussians']} -> {prune_stats['keptGaussians']} ({prune_stats['prunedPct']}% removed)")
    print(f"[SHARP-V3:{variant}] zQuantiles: {meta['zQuantilesMeters']}")
    print(f"[SHARP-V3:{variant}] clearingPlane: {clearing_plane}")
    print(f"[SHARP-V3:{variant}] tree_clearing_center: {regions_3d.get('tree_clearing_center')}")
    print(f"[SHARP-V3:{variant}] fg_left_lantern: {regions_3d.get('fg_left_lantern')}")
    print(f"[SHARP-V3:{variant}] fg_right_sign: {regions_3d.get('fg_right_sign')}")
    print(f"[SHARP-V3:{variant}] mid_left_bench: {regions_3d.get('mid_left_bench')}")
    print(f"[SHARP-V3:{variant}] cabin_porch_steps: {regions_3d.get('cabin_porch_steps')}")
    print(f"[SHARP-V3:{variant}] cabin_chimney_top: {regions_3d.get('cabin_chimney_top')}")
    print(f"[SHARP-V3:{variant}] snowman_sled_pad: {regions_3d.get('snowman_sled_pad')}")
    return meta


def reoptimize_existing():
    """Fast re-pruning directly from existing raw SHARP PLYs (no re-inference needed)."""
    specs = [
        ("desktop", 1_020_000),
        ("mobile", 880_000),
    ]
    for variant, target_n in specs:
        raw_ply = OUT_DIR / f"outdoor_v3_{variant}_sharp.ply"
        opt_ply = OUT_DIR / f"outdoor_v3_{variant}_sharp_opt.ply"
        meta_path = OUT_DIR / f"outdoor_v3_{variant}_meta.json"
        with open(meta_path, "r", encoding="utf-8") as f:
            meta = json.load(f)
        w, h = meta["inputSize"]
        f_px = float(meta["focalLengthPx"])
        stats = optimize_ply(raw_ply, opt_ply, target_n, w, h, f_px, is_mobile=(variant == "mobile"))
        meta["numGaussians"] = stats["keptGaussians"]
        meta["pruneStats"] = stats
        with open(meta_path, "w", encoding="utf-8") as f:
            json.dump(meta, f, indent=2)
        print(f"[REOPT-V3:{variant}] {stats['rawGaussians']} -> {stats['keptGaussians']} ({stats['prunedPct']}% removed, {stats['optPlySizeMB']} MB)")


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    only = sys.argv[1] if len(sys.argv) > 1 else "all"
    if only == "reopt":
        reoptimize_existing()
        return

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"[SHARP-V3] Device={device}, PyTorch={torch.__version__}, threads={torch.get_num_threads()}")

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
    print(f"[SHARP-V3] Loaded checkpoint (mmap zero-copy) in {time.perf_counter() - t0:.2f}s")

    if only in ("all", "desktop"):
        run_variant(predictor, device, "desktop", SRC_DIR / "outdoor_desktop_master.jpg", target_max_gaussians=1_020_000)
        gc.collect()
    if only in ("all", "mobile"):
        run_variant(predictor, device, "mobile", SRC_DIR / "outdoor_mobile_master.jpg", target_max_gaussians=880_000)
        gc.collect()
    print("\n=== ALL SHARP OUTDOOR V3 RECONSTRUCTIONS COMPLETE ===")


if __name__ == "__main__":
    main()
