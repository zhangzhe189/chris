"""
Outdoor V5.1 — Quantitative Point-Cloud Diff (V5.0 vs V5.1) + Exact Environment Anchor Extractor +
Exact V5.1 Living Interaction 3DGS Splat Bounds & Tree/Prop Calibration Synthesizer.

Reads:
  - Old V3/V5.0 masters & SHARP PLYs (`scratch/sharp_v3_work/output/outdoor_v3_{desktop,mobile}_sharp_opt.ply`)
  - New V5.1 masters & SHARP PLYs (`scratch/sharp_v5_1_work/output/outdoor_v5_1_{desktop,mobile}_sharp_opt.ply`)

Outputs:
  1. `public/scenes/outdoor_v5_1/env/win_{desktop,mobile}_{parlor-left,parlor-right,attic-dormer}.webp`
     (STRICTLY the 3 real remaining cabin windows — ZERO right-wall side windows!)
  2. `src/components/scene/outdoorV2/outdoorV51EnvData.ts` (typed runtime env anchors for V5.1)
  3. `scratch/v5_1_calib/pointcloud_diff_v3_vs_v5_1.json` (complete quantitative spatial diff + exact V5.1 calibrations & living profiles!)
  4. Visual QA overlays in `scratch/v5_1_calib/` (`env_anchors_v5_1_{desktop,mobile}.png`, `master_diff_{desktop,mobile}.png`).
"""
import json
import math
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

REPO_ROOT = Path(r"d:\Users\zhangzhe\vsproj\personal\chrismastree\chris")
SRC_OLD = REPO_ROOT / "assets-source" / "outdoor_v3"
SRC_NEW = REPO_ROOT / "assets-source" / "outdoor_v5_1"
SHARP_OLD = Path(r"C:\Users\zhangzhe\.gemini\antigravity\brain\b920c9df-d6bc-4706-8626-6c2b965b0c85\scratch\sharp_v3_work\output")
SHARP_NEW = Path(r"C:\Users\zhangzhe\.gemini\antigravity\brain\b920c9df-d6bc-4706-8626-6c2b965b0c85\scratch\sharp_v5_1_work\output")
QA_DIR = Path(r"C:\Users\zhangzhe\.gemini\antigravity\brain\b920c9df-d6bc-4706-8626-6c2b965b0c85\scratch\v5_1_calib")
ENV_PUBLIC = REPO_ROOT / "public" / "scenes" / "outdoor_v5_1" / "env"
TS_ENV_OUT = REPO_ROOT / "src" / "components" / "scene" / "outdoorV2" / "outdoorV51EnvData.ts"

PLY_DTYPE_MAP = {
    "float": "<f4",
    "float32": "<f4",
    "double": "<f8",
    "uchar": "u1",
    "uint8": "u1",
    "int": "<i4",
    "int32": "<i4",
    "uint": "<u4",
    "short": "<i2",
    "ushort": "<u2",
}


class SharpCloud:
    def __init__(self, ply_path: Path, width: int, height: int, f_px: float):
        self.w = width
        self.h = height
        self.f_px = f_px
        with open(ply_path, "rb") as f:
            vcnt = 0
            in_v = False
            fields = []
            while True:
                line = f.readline().decode("ascii").strip()
                if line == "end_header":
                    break
                parts = line.split()
                if not parts:
                    continue
                if parts[0] == "element":
                    in_v = parts[1] == "vertex"
                    if in_v:
                        vcnt = int(parts[2])
                elif parts[0] == "property" and in_v:
                    fields.append((parts[2], PLY_DTYPE_MAP[parts[1]]))
            data = np.fromfile(f, dtype=np.dtype(fields), count=vcnt)
        self.x = data["x"].astype(np.float32)
        self.y = data["y"].astype(np.float32)
        self.z = data["z"].astype(np.float32)
        self.op = 1.0 / (1.0 + np.exp(-np.clip(data["opacity"].astype(np.float32), -20.0, 20.0)))
        # SH DC RGB -> linear approx [0..1]
        C0 = 0.28209479177387814
        self.r = np.clip(0.5 + C0 * data["f_dc_0"].astype(np.float32), 0.0, 1.0)
        self.g = np.clip(0.5 + C0 * data["f_dc_1"].astype(np.float32), 0.0, 1.0)
        self.b = np.clip(0.5 + C0 * data["f_dc_2"].astype(np.float32), 0.0, 1.0)
        # Three.js world space: (x, -y, -z)
        self.tx = self.x
        self.ty = -self.y
        self.tz = -self.z
        z_safe = np.maximum(self.z, 0.05)
        self.u = (self.x / z_safe) * (f_px / width) + 0.5
        self.v = (self.y / z_safe) * (f_px / height) + 0.5

    def query_depth(self, u0, v0, radius_u=0.012, radius_v=0.016, quantile=0.25, z_min=0.5, z_max=120.0):
        m = (
            (np.abs(self.u - u0) <= radius_u)
            & (np.abs(self.v - v0) <= radius_v)
            & (self.op > 0.22)
            & (self.z >= z_min)
            & (self.z <= z_max)
        )
        if m.sum() < 12:
            m = (
                (np.abs(self.u - u0) <= radius_u * 2.2)
                & (np.abs(self.v - v0) <= radius_v * 2.2)
                & (self.op > 0.14)
                & (self.z >= z_min)
                & (self.z <= z_max)
            )
        if m.sum() == 0:
            return None
        return float(np.quantile(self.z[m], quantile))

    def unproject_uv(self, u0, v0, depth_m):
        x_three = (u0 - 0.5) * depth_m * (self.w / self.f_px)
        y_three = (0.5 - v0) * depth_m * (self.h / self.f_px)
        z_three = -depth_m
        return [round(float(x_three), 3), round(float(y_three), 3), round(float(z_three), 3)]

    def uv_span_to_meters(self, du, dv, depth_m):
        return [
            round(float(du * depth_m * (self.w / self.f_px)), 3),
            round(float(dv * depth_m * (self.h / self.f_px)), 3),
        ]

    def ray_hit_plane(self, u0, v0, plane: dict):
        """Intersects camera ray at normalized image UV (u0, v0) with Three.js snow plane y = a*x + b*z + c."""
        dx = (u0 - 0.5) * (self.w / self.f_px)
        dy = (0.5 - v0) * (self.h / self.f_px)
        dz = -1.0
        a, b, c = float(plane["a"]), float(plane["b"]), float(plane["c"])
        denom = dy - a * dx - b * dz
        t = c / denom
        return [round(dx * t, 4), round(dy * t, 4), round(dz * t, 4)]

    def measure_box_world(self, uv_rect, z_range, op_min=0.22, warm_only=False, dark_or_color=False):
        u0, v0, u1, v1 = uv_rect
        m = (
            (self.u >= u0) & (self.u <= u1)
            & (self.v >= v0) & (self.v <= v1)
            & (self.z >= z_range[0]) & (self.z <= z_range[1])
            & (self.op >= op_min)
        )
        if warm_only:
            luma = 0.299 * self.r + 0.587 * self.g + 0.114 * self.b
            m = m & ((self.r - self.b) > 0.08) & (luma > 0.35)
        if dark_or_color:
            luma = 0.299 * self.r + 0.587 * self.g + 0.114 * self.b
            m = m & ((luma < 0.48) | ((self.r - self.b) > 0.08) | ((self.g - self.b) > 0.05))
        if m.sum() < 15:
            return None
        xs, ys, zs = self.tx[m], self.ty[m], self.tz[m]
        return {
            "count": int(m.sum()),
            "median": [round(float(np.median(xs)), 3), round(float(np.median(ys)), 3), round(float(np.median(zs)), 3)],
            "p05": [round(float(np.quantile(xs, 0.05)), 3), round(float(np.quantile(ys, 0.05)), 3), round(float(np.quantile(zs, 0.05)), 3)],
            "p95": [round(float(np.quantile(xs, 0.95)), 3), round(float(np.quantile(ys, 0.95)), 3), round(float(np.quantile(zs, 0.95)), 3)],
        }


def detect_warm_bulbs_in_roi(rgb: np.ndarray, roi_uv: tuple, min_dist_px: int = 9, thresh: float = 0.16, max_count: int = 36):
    h, w, _ = rgb.shape
    u0, v0, u1, v1 = roi_uv
    x0, x1 = max(0, int(u0 * w)), min(w, int(u1 * w))
    y0, y1 = max(0, int(v0 * h)), min(h, int(v1 * h))
    patch = rgb[y0:y1, x0:x1].astype(np.float32) / 255.0
    R, G, B = patch[:, :, 0], patch[:, :, 1], patch[:, :, 2]

    warm_chroma = np.clip((R - B) * 1.55 + (G - B) * 0.45, 0.0, 1.0)
    lum = 0.46 * R + 0.42 * G + 0.12 * B
    warm_signal = np.where((R > 0.58) & (G > 0.42) & ((R - B) > 0.12), lum * (0.35 + 0.65 * warm_chroma), 0.0)

    sig_u8 = Image.fromarray(np.clip(warm_signal * 255.0, 0, 255).astype(np.uint8), mode="L")
    fine = np.asarray(sig_u8.filter(ImageFilter.GaussianBlur(radius=0.75)), dtype=np.float32) / 255.0
    coarse = np.asarray(sig_u8.filter(ImageFilter.GaussianBlur(radius=3.4)), dtype=np.float32) / 255.0
    dog = np.maximum(0.0, fine - coarse * 0.92) * np.where(fine > 0.34, 1.0, 0.0)

    nms_size = max(3, (min_dist_px // 2) * 2 + 1)
    dog_max = np.asarray(Image.fromarray(np.clip(dog * 255.0, 0, 255).astype(np.uint8), mode="L").filter(ImageFilter.MaxFilter(nms_size)), dtype=np.float32) / 255.0
    peaks = (dog >= thresh) & (dog >= dog_max - 0.004)
    py, px = np.nonzero(peaks)
    if len(px) == 0:
        return []

    vals = dog[py, px]
    order = np.argsort(-vals)
    selected = []
    for idx in order:
        cy = float(py[idx]) + y0
        cx = float(px[idx]) + x0
        if any(math.hypot(cx - sx, cy - sy) < min_dist_px for sx, sy, _ in selected):
            continue
        ry0, ry1 = max(0, int(py[idx]) - 2), min(dog.shape[0], int(py[idx]) + 3)
        rx0, rx1 = max(0, int(px[idx]) - 2), min(dog.shape[1], int(px[idx]) + 3)
        win = dog[ry0:ry1, rx0:rx1]
        wsum = float(win.sum())
        if wsum > 1e-4:
            gy, gx = np.mgrid[ry0:ry1, rx0:rx1]
            cx = float((gx * win).sum() / wsum) + x0
            cy = float((gy * win).sum() / wsum) + y0
        selected.append((cx, cy, float(vals[idx])))
        if len(selected) >= max_count:
            break

    return [(cx / w, cy / h, sc) for cx, cy, sc in selected]


def refine_warm_box(rgb: np.ndarray, rect_uv: tuple, warm_thresh: float = 0.24):
    h, w, _ = rgb.shape
    u0, v0, u1, v1 = rect_uv
    x0, x1 = max(0, int(u0 * w)), min(w, int(u1 * w))
    y0, y1 = max(0, int(v0 * h)), min(h, int(v1 * h))
    patch = rgb[y0:y1, x0:x1].astype(np.float32) / 255.0
    R, G, B = patch[:, :, 0], patch[:, :, 1], patch[:, :, 2]
    warm = (R > 0.65) & (G > 0.42) & ((R - B) > warm_thresh)
    if warm.sum() < 8:
        warm = (R > 0.55) & ((R - B) > 0.14)
    if warm.sum() < 4:
        return ((u0 + u1) * 0.5, (v0 + v1) * 0.5, (u1 - u0) * 0.5, (v1 - v0) * 0.5)
    wy, wx = np.nonzero(warm)
    cu = (float(np.median(wx)) + x0) / w
    cv = (float(np.median(wy)) + y0) / h
    du = max(0.008, (float(np.quantile(wx, 0.94) - np.quantile(wx, 0.06)) + 2.0) / w)
    dv = max(0.008, (float(np.quantile(wy, 0.94) - np.quantile(wy, 0.06)) + 2.0) / h)
    return (cu, cv, du, dv)


def build_window_glass_mask(rgb: np.ndarray, rect_uv: tuple, out_path: Path):
    h, w, _ = rgb.shape
    u0, v0, u1, v1 = rect_uv
    x0, x1 = max(0, int(round(u0 * w))), min(w, int(round(u1 * w)))
    y0, y1 = max(0, int(round(v0 * h))), min(h, int(round(v1 * h)))
    patch = rgb[y0:y1, x0:x1].astype(np.float32) / 255.0
    R, G, B = patch[:, :, 0], patch[:, :, 1], patch[:, :, 2]

    lum = 0.50 * R + 0.38 * G + 0.12 * B
    warmth = np.clip((R - B) * 1.35, 0.0, 1.0)
    raw_mask = np.clip((lum - 0.36) / 0.36, 0.0, 1.0) * np.clip((warmth - 0.14) / 0.24, 0.0, 1.0)

    ph, pw = raw_mask.shape
    yy, xx = np.mgrid[0:ph, 0:pw].astype(np.float32)
    fx = np.minimum(xx / max(1.0, pw * 0.10), (pw - 1 - xx) / max(1.0, pw * 0.10))
    fy = np.minimum(yy / max(1.0, ph * 0.10), (ph - 1 - yy) / max(1.0, ph * 0.10))
    edge = np.clip(np.minimum(fx, fy), 0.0, 1.0)
    alpha = np.clip(raw_mask * edge, 0.0, 1.0)

    a_img = Image.fromarray((alpha * 255.0).astype(np.uint8), mode="L").resize((64, 64), Image.Resampling.BICUBIC)
    a_img = a_img.filter(ImageFilter.GaussianBlur(radius=0.7))
    rgba = Image.new("RGBA", (64, 64), (255, 206, 128, 255))
    rgba.putalpha(a_img)
    rgba.save(out_path, format="WEBP", quality=90, method=5)
    return round(float(alpha.mean()), 3)


def analyze_variant(variant: str):
    is_mobile = variant == "mobile"
    img_old = Image.open(SRC_OLD / f"outdoor_{variant}_master.jpg").convert("RGB")
    img_new = Image.open(SRC_NEW / f"outdoor_{variant}_master.jpg").convert("RGB")
    rgb_old = np.asarray(img_old, dtype=np.float32)
    rgb_new = np.asarray(img_new)
    w, h = img_new.size

    # Pixel-diff heatmap between V5.0 and V5.1 masters (verifies untouched vs modified regions!)
    diff_mag = np.mean(np.abs(rgb_new.astype(np.float32) - rgb_old), axis=-1)
    diff_vis = np.clip(diff_mag * 3.5, 0, 255).astype(np.uint8)
    Image.fromarray(np.stack([diff_vis, (diff_vis * 0.45).astype(np.uint8), np.zeros_like(diff_vis)], axis=-1)).save(
        QA_DIR / f"master_diff_{variant}.png"
    )
    changed_pct = round(float((diff_mag > 12.0).mean() * 100.0), 2)

    with open(SHARP_OLD / f"outdoor_v3_{variant}_meta.json", "r", encoding="utf-8") as f:
        meta_old = json.load(f)
    with open(SHARP_NEW / f"outdoor_v5_1_{variant}_meta.json", "r", encoding="utf-8") as f:
        meta_new = json.load(f)

    f_old = float(meta_old["focalLengthPx"])
    f_new = float(meta_new["focalLengthPx"])
    cloud_old = SharpCloud(SHARP_OLD / f"outdoor_v3_{variant}_sharp_opt.ply", w, h, f_old)
    cloud_new = SharpCloud(SHARP_NEW / f"outdoor_v5_1_{variant}_sharp_opt.ply", w, h, f_new)

    print(f"\n================ V5.1 SPATIAL DIFF & EXTRACTION: {variant.upper()} ({w}x{h}) ================")
    print(f"  Master pixel diff (>12/255): {changed_pct}% of pixels (stone path & right cabin wall)")
    print(f"  f_px: old={f_old} -> new={f_new} | fovY: old={meta_old['fovYDeg']} -> new={meta_new['fovYDeg']}")
    print(f"  clearingPlane OLD: {meta_old['clearingPlane']}")
    print(f"  clearingPlane NEW: {meta_new['clearingPlane']}")

    # Compare region-by-region depth deltas
    region_deltas = {}
    for rk in [
        "tree_clearing_center",
        "fg_left_lantern",
        "fg_right_lantern",
        "fg_right_sign",
        "mid_left_bench",
        "cabin_porch_steps",
        "cabin_chimney_top",
        "snowman_sled_pad",
    ]:
        ro = meta_old["regions3D"].get(rk)
        rn = meta_new["regions3D"].get(rk)
        if ro and rn:
            dz = round(rn["depthMeters"] - ro["depthMeters"], 3)
            ratio = round(rn["depthMeters"] / max(0.01, ro["depthMeters"]), 4)
            region_deltas[rk] = {
                "oldPos3": ro["pos3"],
                "newPos3": rn["pos3"],
                "oldZ": ro["depthMeters"],
                "newZ": rn["depthMeters"],
                "deltaZ": dz,
                "zRatio": ratio,
            }
            print(f"  region[{rk}]: oldZ={ro['depthMeters']:.3f} -> newZ={rn['depthMeters']:.3f} (dZ={dz:+.3f}m, ratio={ratio:.4f})")

    # Compute exact V5.1 tree grounding so screen position & scale match finalized Hybrid tree!
    tree_uv = (0.348, 0.660) if is_mobile else (0.365, 0.722)
    old_tree_hit = cloud_old.ray_hit_plane(tree_uv[0], tree_uv[1], meta_old["clearingPlane"])
    new_tree_hit = cloud_new.ray_hit_plane(tree_uv[0], tree_uv[1], meta_new["clearingPlane"])
    old_scale = 0.465 if is_mobile else 0.412
    old_z_abs = abs(old_tree_hit[2])
    new_z_abs = abs(new_tree_hit[2])
    # Scale proportionally with depth & focal length so screen-space tree height matches 1:1!
    new_tree_scale = round(old_scale * (new_z_abs / max(0.1, old_z_abs)) * (f_old / f_new), 4)
    # Tree bottom local Y is -6.75 -> treeCenter.y = groundY + 6.75 * treeScale (matches V3 calibration!)
    old_offset_y = (3.771 - 0.632) / 0.465 if is_mobile else (2.16 + 0.54) / 0.412
    new_tree_center = [
        round(new_tree_hit[0], 3),
        round(new_tree_hit[1] + old_offset_y * new_tree_scale, 3),
        round(new_tree_hit[2], 3),
    ]
    print(f"  TREE calibration: oldHit={old_tree_hit} -> newHit={new_tree_hit} | scale {old_scale} -> {new_tree_scale} | center={new_tree_center}")

    # Measure exact 3DGS living interaction zones on NEW cloud!
    # 1. Left & Right Kerosene Lanterns (glass flame cage + warm snow pool)
    if not is_mobile:
        l_left_roi = (0.172, 0.850, 0.207, 0.922)
        l_right_roi = (0.736, 0.855, 0.770, 0.930)
        l_left_snow_roi = (0.130, 0.905, 0.250, 0.975)
        l_right_snow_roi = (0.695, 0.915, 0.810, 0.985)
        sign_all_roi = (0.660, 0.692, 0.742, 0.930)
        sign_wreath_roi = (0.665, 0.785, 0.735, 0.900)
        sign_board_roi = (0.660, 0.700, 0.742, 0.785)
        bench_roi = (0.095, 0.640, 0.205, 0.780)
    else:
        l_left_roi = (0.232, 0.840, 0.295, 0.892)
        l_right_roi = (0.800, 0.822, 0.862, 0.876)
        l_left_snow_roi = (0.180, 0.880, 0.345, 0.945)
        l_right_snow_roi = (0.745, 0.865, 0.910, 0.930)
        sign_all_roi = (0.655, 0.695, 0.812, 0.860)
        sign_wreath_roi = (0.668, 0.762, 0.798, 0.842)
        sign_board_roi = (0.655, 0.702, 0.812, 0.762)
        bench_roi = (0.060, 0.670, 0.280, 0.770)

    ll_z = meta_new["regions3D"]["fg_left_lantern"]["depthMeters"]
    lr_z = meta_new["regions3D"]["fg_right_lantern"]["depthMeters"]
    sg_z = meta_new["regions3D"]["fg_right_sign"]["depthMeters"]
    bn_z = meta_new["regions3D"]["mid_left_bench"]["depthMeters"]

    ll_cage = cloud_new.measure_box_world(l_left_roi, (ll_z - 1.5, ll_z + 1.8), warm_only=True)
    lr_cage = cloud_new.measure_box_world(l_right_roi, (lr_z - 1.5, lr_z + 1.8), warm_only=True)
    ll_snow = cloud_new.measure_box_world(l_left_snow_roi, (ll_z - 1.8, ll_z + 2.2), warm_only=False)
    lr_snow = cloud_new.measure_box_world(l_right_snow_roi, (lr_z - 1.8, lr_z + 2.2), warm_only=False)
    sg_all = cloud_new.measure_box_world(sign_all_roi, (sg_z - 1.2, sg_z + 1.5), dark_or_color=True)
    sg_board = cloud_new.measure_box_world(sign_board_roi, (sg_z - 1.2, sg_z + 1.5), dark_or_color=True)
    sg_wreath = cloud_new.measure_box_world(sign_wreath_roi, (sg_z - 1.2, sg_z + 1.5), dark_or_color=True)
    bn_box = cloud_new.measure_box_world(bench_roi, (bn_z - 2.2, bn_z + 2.2), dark_or_color=True)

    living_measured = {
        "lanternLeftCage": ll_cage,
        "lanternLeftSnow": ll_snow,
        "lanternRightCage": lr_cage,
        "lanternRightSnow": lr_snow,
        "signAll": sg_all,
        "signBoard": sg_board,
        "signWreath": sg_wreath,
        "benchBox": bn_box,
    }
    print(f"  LIVING lanternLeftCage: {ll_cage['median'] if ll_cage else None} | snow: {ll_snow['median'] if ll_snow else None}")
    print(f"  LIVING lanternRightCage: {lr_cage['median'] if lr_cage else None} | snow: {lr_snow['median'] if lr_snow else None}")
    print(f"  LIVING signAll: p05={sg_all['p05'] if sg_all else None} p95={sg_all['p95'] if sg_all else None}")
    print(f"  LIVING benchBox: median={bn_box['median'] if bn_box else None}")

    # =========================================================================
    # Extract V5.1 Environment Anchors (Bulbs, Lanterns, ONLY 3 Real Windows, Chimney, Sky)
    # =========================================================================
    sky_rect = (0.34, 0.14, 0.90, 0.36) if is_mobile else (0.42, 0.05, 0.84, 0.28)
    m_sky = (
        (cloud_new.u >= sky_rect[0]) & (cloud_new.u <= sky_rect[2])
        & (cloud_new.v >= sky_rect[1]) & (cloud_new.v <= sky_rect[3])
        & (cloud_new.op > 0.15) & (cloud_new.z > 20.0)
    )
    sky_q = [round(float(np.quantile(cloud_new.z[m_sky], q)), 2) for q in (0.10, 0.25, 0.50, 0.75, 0.90)]

    spruce_rect = (0.50, 0.35, 0.62, 0.50) if is_mobile else (0.54, 0.19, 0.62, 0.43)
    m_spruce = (
        (cloud_new.u >= spruce_rect[0]) & (cloud_new.u <= spruce_rect[2])
        & (cloud_new.v >= spruce_rect[1]) & (cloud_new.v <= spruce_rect[3])
        & (cloud_new.op > 0.22) & (cloud_new.z > 5.0)
    )
    spruce_q = [round(float(np.quantile(cloud_new.z[m_spruce], q)), 2) for q in (0.10, 0.25, 0.50)]

    # String-light bulbs
    if not is_mobile:
        bulb_rois = [
            ("fg-bough-left", (0.004, 0.012, 0.255, 0.255), 11, 0.14, 18, 4.0, 14.0),
            ("fg-bough-right", (0.695, 0.010, 0.994, 0.245), 11, 0.14, 18, 4.0, 14.0),
            ("cabin-eaves", (0.558, 0.405, 0.798, 0.605), 8, 0.078, 36, 15.0, 30.0),
        ]
        exclude_rects = [
            (0.618, 0.50, 0.658, 0.585),
            (0.650, 0.51, 0.674, 0.555),
            (0.708, 0.51, 0.732, 0.555),
            (0.735, 0.50, 0.778, 0.585),
            (0.545, 0.455, 0.602, 0.482),
        ]
    else:
        bulb_rois = [
            ("fg-bough-left", (0.006, 0.006, 0.39, 0.165), 11, 0.14, 16, 3.5, 14.0),
            ("fg-bough-right", (0.585, 0.006, 0.992, 0.155), 11, 0.14, 16, 3.5, 14.0),
            ("cabin-eaves", (0.502, 0.478, 0.898, 0.595), 7, 0.075, 36, 20.0, 38.0),
        ]
        exclude_rects = [
            (0.612, 0.525, 0.665, 0.585),
            (0.656, 0.528, 0.692, 0.564),
            (0.750, 0.528, 0.788, 0.564),
            (0.798, 0.525, 0.865, 0.585),
            (0.495, 0.505, 0.590, 0.524),
        ]

    bulbs = []
    for group, roi, min_d, thr, max_c, zmin, zmax in bulb_rois:
        pts = detect_warm_bulbs_in_roi(rgb_new, roi, min_dist_px=min_d, thresh=thr, max_count=max_c)
        for bu, bv, sc in pts:
            if group == "cabin-eaves" and any(eu0 <= bu <= eu1 and ev0 <= bv <= ev1 for eu0, ev0, eu1, ev1 in exclude_rects):
                continue
            d = cloud_new.query_depth(bu, bv, radius_u=0.014, radius_v=0.018, quantile=0.18 if group.startswith("fg") else 0.30, z_min=zmin, z_max=zmax)
            if d is None:
                d = (zmin + zmax) * 0.5
            d_render = max(1.0, d - (0.09 if group.startswith("fg") else 0.16))
            bulbs.append({
                "group": group,
                "uv": [round(bu, 4), round(bv, 4)],
                "pos3": cloud_new.unproject_uv(bu, bv, d_render),
                "depth": round(d_render, 3),
                "size": round(0.14 if group.startswith("fg") else 0.24, 3),
                "score": round(sc, 3),
            })

    # Lanterns, streetlamps & sconces
    if not is_mobile:
        lantern_specs = [
            ("lantern-left", "kerosene", (0.172, 0.850, 0.207, 0.922), (0.188, 0.945), 4.0, 9.5),
            ("lantern-right", "kerosene", (0.736, 0.855, 0.770, 0.930), (0.753, 0.955), 4.0, 9.5),
            ("streetlamp-left", "streetlamp", (0.103, 0.495, 0.138, 0.558), None, 7.5, 15.0),
            ("streetlamp-left-far", "streetlamp", (0.205, 0.505, 0.232, 0.555), None, 12.0, 24.0),
            ("porch-sconce-left", "sconce", (0.650, 0.515, 0.672, 0.548), None, 16.0, 28.0),
            ("porch-sconce-right", "sconce", (0.708, 0.515, 0.728, 0.548), None, 16.0, 28.0),
        ]
    else:
        lantern_specs = [
            ("lantern-left", "kerosene", (0.232, 0.840, 0.295, 0.892), (0.264, 0.912), 4.0, 9.0),
            ("lantern-right", "kerosene", (0.800, 0.822, 0.862, 0.876), (0.831, 0.896), 4.0, 9.5),
            ("streetlamp-left", "streetlamp", (0.075, 0.552, 0.145, 0.602), None, 7.5, 15.5),
            ("porch-sconce-left", "sconce", (0.660, 0.532, 0.688, 0.558), None, 22.0, 38.0),
            ("porch-sconce-right", "sconce", (0.755, 0.532, 0.785, 0.558), None, 22.0, 38.0),
        ]

    lanterns = []
    for lid, kind, roi, snow_uv, zmin, zmax in lantern_specs:
        cu, cv, du, dv = refine_warm_box(rgb_new, roi, warm_thresh=0.18)
        d = cloud_new.query_depth(cu, cv, radius_u=max(0.01, du * 0.6), radius_v=max(0.01, dv * 0.6), quantile=0.25, z_min=zmin, z_max=zmax)
        if d is None:
            d = (zmin + zmax) * 0.5
        d_flame = max(1.0, d - (0.08 if kind == "kerosene" else 0.14))
        pos3 = cloud_new.unproject_uv(cu, cv, d_flame)
        flame_wh = cloud_new.uv_span_to_meters(du * 0.62, dv * 0.66, d_flame)
        halo_wh = cloud_new.uv_span_to_meters(du * 2.2, dv * 2.2, d_flame)

        snow_pos3 = None
        if snow_uv is not None:
            sd = cloud_new.query_depth(snow_uv[0], snow_uv[1], radius_u=0.02, radius_v=0.015, quantile=0.35, z_min=3.8, z_max=10.5) or d
            sp = cloud_new.unproject_uv(snow_uv[0], snow_uv[1], sd)
            sp[1] = round(sp[1] + 0.035, 3)
            snow_pos3 = sp

        lanterns.append({
            "id": lid,
            "kind": kind,
            "uv": [round(cu, 4), round(cv, 4)],
            "uvBox": [round(du, 4), round(dv, 4)],
            "pos3": pos3,
            "flameSize": flame_wh,
            "haloSize": halo_wh,
            "snowPos3": snow_pos3,
            "snowRadius": 1.35 if kind == "kerosene" else 0.0,
        })

    # CRITICAL V5.1 CHANGE: ONLY the 3 real remaining cabin windows (ALL right-wall side windows removed!)
    ENV_PUBLIC.mkdir(parents=True, exist_ok=True)
    if not is_mobile:
        window_specs = [
            ("parlor-left", "hearth", (0.622, 0.508, 0.650, 0.578), 16.0, 29.0),
            ("parlor-right", "hearth", (0.738, 0.506, 0.772, 0.578), 16.0, 28.0),
            ("attic-dormer", "attic", (0.739, 0.340, 0.770, 0.399), 16.0, 27.0),
        ]
    else:
        window_specs = [
            ("parlor-left", "hearth", (0.618, 0.530, 0.658, 0.578), 22.0, 38.0),
            ("parlor-right", "hearth", (0.802, 0.528, 0.860, 0.578), 20.0, 36.0),
            ("attic-dormer", "attic", (0.806, 0.443, 0.858, 0.483), 20.0, 36.0),
        ]

    windows = []
    for wid, group, rect, zmin, zmax in window_specs:
        u0, v0, u1, v1 = rect
        cu, cv = (u0 + u1) * 0.5, (v0 + v1) * 0.5
        du, dv = (u1 - u0), (v1 - v0)
        d = cloud_new.query_depth(cu, cv, radius_u=du * 0.45, radius_v=dv * 0.45, quantile=0.35, z_min=zmin, z_max=zmax)
        if d is None:
            d = (zmin + zmax) * 0.5
        d_render = max(1.0, d - 0.22)
        pos3 = cloud_new.unproject_uv(cu, cv, d_render)
        wh = cloud_new.uv_span_to_meters(du, dv, d_render)
        mask_name = f"win_{variant}_{wid}.webp"
        cov = build_window_glass_mask(rgb_new, rect, ENV_PUBLIC / mask_name)
        windows.append({
            "id": wid,
            "group": group,
            "uvRect": [round(u0, 4), round(v0, 4), round(u1, 4), round(v1, 4)],
            "pos3": pos3,
            "size": wh,
            "maskPath": f"./scenes/outdoor_v5_1/env/{mask_name}",
            "glassCoverage": cov,
        })
        print(f"  window[{wid}] ({group}): pos3={pos3} size={wh} glassCov={cov}")

    # Chimney flue rim (preserve tuned plumeWidth / plumeHeight from finalized V3 env!)
    chimney_uv = (0.674, 0.400) if is_mobile else (0.659, 0.256)
    chimney_d = cloud_new.query_depth(chimney_uv[0], chimney_uv[1] + 0.02, radius_u=0.015, radius_v=0.02, quantile=0.30, z_min=16.0, z_max=44.0)
    if chimney_d is None:
        chimney_d = 34.6 if is_mobile else 25.1
    chimney_pos3 = cloud_new.unproject_uv(chimney_uv[0], chimney_uv[1], chimney_d + 0.35)
    chimney_width_m = round(cloud_new.uv_span_to_meters(0.034 if is_mobile else 0.024, 0.02, chimney_d)[0], 3)
    chimney = {
        "uv": list(chimney_uv),
        "pos3": chimney_pos3,
        "flueWidth": chimney_width_m,
        "plumeHeight": 6.4 if is_mobile else 4.9,
        "plumeWidth": 6.8 if is_mobile else 5.4,
    }

    if not is_mobile:
        aurora = {"center": [6.8, 9.4, -46.0], "size": [38.0, 15.0], "rotY": -0.10, "rotZ": 0.21}
        meteor = {"z": -48.0, "xRange": [-14.0, 14.0], "yRange": [8.5, 15.5]}
    else:
        aurora = {"center": [6.2, 16.5, -52.0], "size": [32.0, 15.5], "rotY": -0.12, "rotZ": 0.18}
        meteor = {"z": -54.0, "xRange": [-11.0, 11.0], "yRange": [12.0, 26.0]}

    # Save visual anchor QA overlay
    qa = img_new.copy()
    draw = ImageDraw.Draw(qa)
    for b in bulbs:
        bx, by = b["uv"][0] * w, b["uv"][1] * h
        col = (255, 240, 80) if b["group"] == "cabin-eaves" else (80, 255, 140)
        draw.ellipse([(bx - 5, by - 5), (bx + 5, by + 5)], outline=col, width=2)
    for l in lanterns:
        lx, ly = l["uv"][0] * w, l["uv"][1] * h
        rx, ry = l["uvBox"][0] * w * 0.5, l["uvBox"][1] * h * 0.5
        draw.rectangle([(lx - rx, ly - ry), (lx + rx, ly + ry)], outline=(255, 120, 40), width=2)
    for win in windows:
        u0, v0, u1, v1 = win["uvRect"]
        col = (100, 210, 255) if win["group"] == "attic" else (255, 190, 90)
        draw.rectangle([(u0 * w, v0 * h), (u1 * w, v1 * h)], outline=col, width=2)
    cx_px, cy_px = chimney_uv[0] * w, chimney_uv[1] * h
    draw.ellipse([(cx_px - 6, cy_px - 6), (cx_px + 6, cy_px + 6)], outline=(255, 80, 220), width=2)
    qa.save(QA_DIR / f"env_anchors_v5_1_{variant}.png")

    env_data = {
        "skyDepthQuantiles": sky_q,
        "spruceDepthQuantiles": spruce_q,
        "aurora": aurora,
        "meteor": meteor,
        "chimney": chimney,
        "bulbs": bulbs,
        "lanterns": lanterns,
        "windows": windows,
    }
    diff_summary = {
        "changedMasterPixelsPct": changed_pct,
        "focalLengthPx": {"old": f_old, "new": f_new},
        "fovYDeg": {"old": meta_old["fovYDeg"], "new": meta_new["fovYDeg"]},
        "clearingPlane": {"old": meta_old["clearingPlane"], "new": meta_new["clearingPlane"]},
        "zQuantiles": {"old": meta_old["zQuantilesMeters"], "new": meta_new["zQuantilesMeters"]},
        "regionDeltas": region_deltas,
        "treeCalibration": {
            "oldHit": old_tree_hit,
            "newHit": new_tree_hit,
            "newTreeCenter": new_tree_center,
            "newTreeScale": new_tree_scale,
            "newGroundY": round(new_tree_hit[1], 3),
        },
        "livingMeasured": living_measured,
        "extractedCounts": {
            "bulbs": len(bulbs),
            "lanterns": len(lanterns),
            "windows": len(windows),
        },
    }
    return env_data, diff_summary


def main():
    QA_DIR.mkdir(parents=True, exist_ok=True)
    ENV_PUBLIC.mkdir(parents=True, exist_ok=True)

    d_env, d_diff = analyze_variant("desktop")
    m_env, m_diff = analyze_variant("mobile")

    env_all = {"desktop": d_env, "mobile": m_env}
    ts_code = (
        "/**\n"
        " * Auto-generated by `tools/outdoor_v5_1/extract_v5_1_env_and_living.py`.\n"
        " * Exact Apple SHARP 3D unprojected anchors for Outdoor V5.1 (unbroken snow courtyard, solid right cabin wall).\n"
        " */\n"
        "import type { OutdoorV3EnvVariantData } from './outdoorV3EnvData';\n\n"
        f"export const OUTDOOR_V5_1_ENV_DATA: Record<'desktop' | 'mobile', OutdoorV3EnvVariantData> = {json.dumps(env_all, indent=2)};\n"
    )
    TS_ENV_OUT.write_text(ts_code, encoding="utf-8")
    print(f"\n[DONE] Wrote {TS_ENV_OUT} ({len(ts_code)} bytes)")

    diff_path = QA_DIR / "pointcloud_diff_v3_vs_v5_1.json"
    with open(diff_path, "w", encoding="utf-8") as f:
        json.dump({"desktop": d_diff, "mobile": m_diff}, f, indent=2)
    print(f"[DONE] Wrote quantitative point-cloud diff: {diff_path}")


if __name__ == "__main__":
    main()
