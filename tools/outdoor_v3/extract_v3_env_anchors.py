"""
Outdoor V3 Phase 2 — Precision Anchor, Bulb, Lantern, Window Mask & Sky Depth Extractor.

Reads the untouched pure masters (`assets-source/outdoor_v3/outdoor_{desktop,mobile}_master.jpg`)
and their corresponding Apple SHARP 3D Gaussian point clouds (`outdoor_v3_{desktop,mobile}_sharp_opt.ply`)
to extract exact, 3D-unprojected coordinates in Three.js camera space `(x, -y, -z)`:
  1. Actual string light bulbs (foreground left/right pine boughs + cabin eaves/porch garland)
  2. Exact kerosene lanterns, streetlamps & cabin porch sconces (glass enclosure bounds + snow pools)
  3. Exact cabin windows (ground-floor hearth windows + independent Secret Attic dormer/gable windows)
     plus pixel-exact mullion-preserving glass alpha masks (`public/scenes/outdoor_v3/env/windows_*.webp`)
  4. Exact stone chimney flue rim & width for continuous wispy smoke emission
  5. Sky vs forest vs cabin vs foreground-bough SHARP depth bands for artifact-free aurora & meteor occlusion

Outputs:
  - `src/components/scene/outdoorV2/outdoorV3EnvData.ts` (typed runtime data, zero extra network fetch)
  - `public/scenes/outdoor_v3/env/window_mask_{desktop,mobile}_{id}.webp` (tiny ~1-2KB mullion-preserving glass masks)
  - Visual QA verification overlays in `scratch/env_anchors_{desktop,mobile}_check.png`
"""
import json
import math
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from plyfile import PlyData

REPO_ROOT = Path(r"d:\Users\zhangzhe\vsproj\personal\chrismastree\chris")
SRC_DIR = REPO_ROOT / "assets-source" / "outdoor_v3"
SHARP_OUT = Path(r"C:\Users\zhangzhe\.gemini\antigravity\brain\b920c9df-d6bc-4706-8626-6c2b965b0c85\scratch\sharp_v3_work\output")
SCRATCH = Path(r"C:\Users\zhangzhe\.gemini\antigravity\brain\b920c9df-d6bc-4706-8626-6c2b965b0c85\scratch")
ENV_PUBLIC = REPO_ROOT / "public" / "scenes" / "outdoor_v3" / "env"
TS_OUT = REPO_ROOT / "src" / "components" / "scene" / "outdoorV2" / "outdoorV3EnvData.ts"


class SharpCloudProjector:
    def __init__(self, ply_path: Path, width: int, height: int, f_px: float):
        self.w = width
        self.h = height
        self.f_px = f_px
        ply = PlyData.read(str(ply_path))
        v = ply["vertex"].data
        self.x = np.asarray(v["x"], dtype=np.float32)
        self.y = np.asarray(v["y"], dtype=np.float32)
        self.z = np.asarray(v["z"], dtype=np.float32)
        op_logit = np.asarray(v["opacity"], dtype=np.float32)
        self.op = 1.0 / (1.0 + np.exp(-np.clip(op_logit, -20.0, 20.0)))
        z_safe = np.maximum(self.z, 0.05)
        self.u = (self.x / z_safe) * (f_px / width) + 0.5
        self.v = (self.y / z_safe) * (f_px / height) + 0.5

    def query_depth(self, u0: float, v0: float, radius_u: float = 0.012, radius_v: float = 0.016, quantile: float = 0.25, z_min: float = 0.5, z_max: float = 120.0):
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

    def unproject_uv(self, u0: float, v0: float, depth_m: float):
        """Exact Three.js metric coordinates (x_right, y_up, z_back=-depth) matching camera at origin."""
        x_three = (u0 - 0.5) * depth_m * (self.w / self.f_px)
        y_three = (0.5 - v0) * depth_m * (self.h / self.f_px)
        z_three = -depth_m
        return [round(float(x_three), 3), round(float(y_three), 3), round(float(z_three), 3)]

    def uv_span_to_meters(self, du: float, dv: float, depth_m: float):
        mw = du * depth_m * (self.w / self.f_px)
        mh = dv * depth_m * (self.h / self.f_px)
        return [round(float(mw), 3), round(float(mh), 3)]


def detect_warm_bulbs_in_roi(rgb: np.ndarray, roi_uv: tuple, min_dist_px: int = 9, thresh: float = 0.16, max_count: int = 36):
    """
    Detects genuine pinpoint warm fairy-light bulbs strictly inside ROI using a
    Warm-Chroma Difference-of-Gaussians (DoG) bandpass filter:
    - Broad warm-lit snow or bright eaves patches cancel out (DoG ~ 0 -> rejected!).
    - Crisp 2px-6px warm incandescent bulbs on dark pine needles / green garland produce razor-sharp peaks!
    """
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
    # DoG isolates true pinpoint light bulbs while suppressing wide warm snow/wood patches!
    dog = np.maximum(0.0, fine - coarse * 0.92) * np.where(fine > 0.34, 1.0, 0.0)

    nms_size = max(3, (min_dist_px // 2) * 2 + 1)
    dog_u8 = Image.fromarray(np.clip(dog * 255.0, 0, 255).astype(np.uint8), mode="L")
    dog_max = np.asarray(dog_u8.filter(ImageFilter.MaxFilter(nms_size)), dtype=np.float32) / 255.0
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
    """Finds the exact warm glowing core bounding box inside a known lantern/window ROI."""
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
    """
    Extracts a crisp, mullion-preserving RGBA warm-glass alpha mask directly from the pure master's
    exact window pixels: warm glowing window panes = bright alpha, dark wooden window frames/mullions = 0!
    """
    h, w, _ = rgb.shape
    u0, v0, u1, v1 = rect_uv
    x0, x1 = max(0, int(round(u0 * w))), min(w, int(round(u1 * w)))
    y0, y1 = max(0, int(round(v0 * h))), min(h, int(round(v1 * h)))
    patch = rgb[y0:y1, x0:x1].astype(np.float32) / 255.0
    R, G, B = patch[:, :, 0], patch[:, :, 1], patch[:, :, 2]

    # Warm lit glass panes have high R & G and warm chroma; dark wooden mullions have much lower R & G!
    lum = 0.50 * R + 0.38 * G + 0.12 * B
    warmth = np.clip((R - B) * 1.35, 0.0, 1.0)
    # Smoothly threshold so wooden crossbars stay strictly dark (alpha=0) while glass panes glow warmly
    raw_mask = np.clip((lum - 0.36) / 0.36, 0.0, 1.0) * np.clip((warmth - 0.14) / 0.24, 0.0, 1.0)

    # Soft outer edge feather (8% border fade) so quad edges are never hard
    ph, pw = raw_mask.shape
    yy, xx = np.mgrid[0:ph, 0:pw].astype(np.float32)
    fx = np.minimum(xx / max(1.0, pw * 0.10), (pw - 1 - xx) / max(1.0, pw * 0.10))
    fy = np.minimum(yy / max(1.0, ph * 0.10), (ph - 1 - yy) / max(1.0, ph * 0.10))
    edge = np.clip(np.minimum(fx, fy), 0.0, 1.0)
    alpha = np.clip(raw_mask * edge, 0.0, 1.0)

    # Upscale cleanly to 64x64 RGBA warm-gold glow mask
    a_img = Image.fromarray((alpha * 255.0).astype(np.uint8), mode="L").resize((64, 64), Image.Resampling.BICUBIC)
    a_img = a_img.filter(ImageFilter.GaussianBlur(radius=0.7))
    rgba = Image.new("RGBA", (64, 64), (255, 206, 128, 255))
    rgba.putalpha(a_img)
    rgba.save(out_path, format="WEBP", quality=90, method=5)
    return round(float(alpha.mean()), 3)


def analyze_variant(variant: str):
    is_mobile = variant == "mobile"
    img_path = SRC_DIR / f"outdoor_{variant}_master.jpg"
    ply_path = SHARP_OUT / f"outdoor_v3_{variant}_sharp_opt.ply"
    meta_path = REPO_ROOT / "public" / "scenes" / "outdoor_v3" / "gaussian" / f"outdoor_v3_{variant}_meta.json"

    img = Image.open(img_path).convert("RGB")
    rgb = np.asarray(img)
    w, h = img.size
    with open(meta_path, "r", encoding="utf-8") as f:
        meta = json.load(f)
    f_px = float(meta["focalLengthPx"])
    proj = SharpCloudProjector(ply_path, w, h, f_px)

    print(f"\n================ EXTRACTING V3 ENV ANCHORS: {variant.upper()} ({w}x{h}) ================")

    # 1. Analyze exact sky vs spruce vs cabin depth bands for Aurora & Meteors
    sky_rect = (0.34, 0.14, 0.90, 0.36) if is_mobile else (0.42, 0.05, 0.84, 0.28)
    m_sky = (
        (proj.u >= sky_rect[0]) & (proj.u <= sky_rect[2])
        & (proj.v >= sky_rect[1]) & (proj.v <= sky_rect[3])
        & (proj.op > 0.15) & (proj.z > 20.0)
    )
    sky_q = [round(float(np.quantile(proj.z[m_sky], q)), 2) for q in (0.10, 0.25, 0.50, 0.75, 0.90)]
    print(f"  sky_aurora_zone z quantiles (z>20): p10..p90 = {sky_q}")

    # Measure tall spruce left of cabin (desktop u=[0.54..0.62, v=0.18..0.44], mobile u=[0.50..0.62, v=0.35..0.52])
    spruce_rect = (0.50, 0.35, 0.62, 0.50) if is_mobile else (0.54, 0.19, 0.62, 0.43)
    m_spruce = (
        (proj.u >= spruce_rect[0]) & (proj.u <= spruce_rect[2])
        & (proj.v >= spruce_rect[1]) & (proj.v <= spruce_rect[3])
        & (proj.op > 0.22) & (proj.z > 5.0)
    )
    spruce_q = [round(float(np.quantile(proj.z[m_spruce], q)), 2) for q in (0.10, 0.25, 0.50)]
    print(f"  spruce beside cabin z quantiles: p10/p25/p50 = {spruce_q}")

    # 2. Extract exact warm string-light bulb positions in 3 groups (using Warm DoG pinpoint detector)
    if not is_mobile:
        bulb_rois = [
            ("fg-bough-left", (0.004, 0.012, 0.255, 0.255), 11, 0.14, 18, 4.5, 13.0),
            ("fg-bough-right", (0.695, 0.010, 0.994, 0.245), 11, 0.14, 18, 4.5, 13.0),
            ("cabin-eaves", (0.558, 0.405, 0.798, 0.605), 8, 0.078, 36, 17.5, 25.0),
        ]
    else:
        bulb_rois = [
            ("fg-bough-left", (0.006, 0.006, 0.39, 0.165), 11, 0.14, 16, 4.0, 12.0),
            ("fg-bough-right", (0.585, 0.006, 0.992, 0.155), 11, 0.14, 16, 4.0, 12.0),
            ("cabin-eaves", (0.502, 0.478, 0.898, 0.595), 7, 0.075, 36, 23.0, 34.0),
        ]

    bulbs = []
    # Exclude cabin window interiors, sconces & left eaves snow lip from cabin-eaves bulb detections
    exclude_rects = (
        [
            (0.618, 0.50, 0.658, 0.585),
            (0.650, 0.51, 0.674, 0.555),
            (0.708, 0.51, 0.732, 0.555),
            (0.735, 0.50, 0.778, 0.585),
            (0.545, 0.455, 0.602, 0.482),
        ]
        if not is_mobile
        else [
            (0.612, 0.525, 0.665, 0.585),
            (0.656, 0.528, 0.692, 0.564),
            (0.750, 0.528, 0.788, 0.564),
            (0.798, 0.525, 0.865, 0.585),
            (0.495, 0.505, 0.590, 0.524),
        ]
    )

    for group, roi, min_d, thr, max_c, zmin, zmax in bulb_rois:
        pts = detect_warm_bulbs_in_roi(rgb, roi, min_dist_px=min_d, thresh=thr, max_count=max_c)
        kept = 0
        for bu, bv, sc in pts:
            if group == "cabin-eaves" and any(eu0 <= bu <= eu1 and ev0 <= bv <= ev1 for eu0, ev0, eu1, ev1 in exclude_rects):
                continue
            d = proj.query_depth(bu, bv, radius_u=0.014, radius_v=0.018, quantile=0.18 if group.startswith("fg") else 0.30, z_min=zmin, z_max=zmax)
            if d is None:
                d = (zmin + zmax) * 0.5
            # Pull 0.08m toward camera so subtle additive halo never z-fights against SHARP splats
            d_render = max(1.0, d - (0.09 if group.startswith("fg") else 0.16))
            pos3 = proj.unproject_uv(bu, bv, d_render)
            bulbs.append({
                "group": group,
                "uv": [round(bu, 4), round(bv, 4)],
                "pos3": pos3,
                "depth": round(d_render, 3),
                "size": round(0.14 if group.startswith("fg") else 0.24, 3),
                "score": round(sc, 3),
            })
            kept += 1
        print(f"  bulbs[{group}]: {kept} extracted")

    # 3. Extract exact Lanterns, Streetlamps & Cabin Porch Sconces
    if not is_mobile:
        lantern_specs = [
            ("lantern-left", "kerosene", (0.172, 0.850, 0.207, 0.922), (0.188, 0.945), 5.0, 8.0),
            ("lantern-right", "kerosene", (0.736, 0.855, 0.770, 0.930), (0.753, 0.955), 5.0, 8.0),
            ("streetlamp-left", "streetlamp", (0.103, 0.495, 0.138, 0.558), None, 8.5, 13.0),
            ("streetlamp-left-far", "streetlamp", (0.205, 0.505, 0.232, 0.555), None, 13.0, 22.0),
            ("porch-sconce-left", "sconce", (0.650, 0.515, 0.672, 0.548), None, 18.0, 25.0),
            ("porch-sconce-right", "sconce", (0.708, 0.515, 0.728, 0.548), None, 18.0, 25.0),
        ]
    else:
        lantern_specs = [
            ("lantern-left", "kerosene", (0.232, 0.840, 0.295, 0.892), (0.264, 0.912), 4.8, 7.5),
            ("lantern-right", "kerosene", (0.800, 0.822, 0.862, 0.876), (0.831, 0.896), 5.0, 8.0),
            ("streetlamp-left", "streetlamp", (0.075, 0.552, 0.145, 0.602), None, 8.5, 13.5),
            ("porch-sconce-left", "sconce", (0.660, 0.532, 0.688, 0.558), None, 25.0, 34.0),
            ("porch-sconce-right", "sconce", (0.755, 0.532, 0.785, 0.558), None, 25.0, 34.0),
        ]

    lanterns = []
    for lid, kind, roi, snow_uv, zmin, zmax in lantern_specs:
        cu, cv, du, dv = refine_warm_box(rgb, roi, warm_thresh=0.18)
        d = proj.query_depth(cu, cv, radius_u=max(0.01, du * 0.6), radius_v=max(0.01, dv * 0.6), quantile=0.25, z_min=zmin, z_max=zmax)
        if d is None:
            d = (zmin + zmax) * 0.5
        # Keep flame strictly tucked INSIDE the lantern glass (tiny forward bias so glass doesn't occlude it)
        d_flame = max(1.0, d - (0.08 if kind == "kerosene" else 0.14))
        pos3 = proj.unproject_uv(cu, cv, d_flame)
        flame_wh = proj.uv_span_to_meters(du * 0.62, dv * 0.66, d_flame)
        halo_wh = proj.uv_span_to_meters(du * 2.2, dv * 2.2, d_flame)

        snow_pos3 = None
        if snow_uv is not None:
            sd = proj.query_depth(snow_uv[0], snow_uv[1], radius_u=0.02, radius_v=0.015, quantile=0.35, z_min=4.5, z_max=9.0) or d
            sp = proj.unproject_uv(snow_uv[0], snow_uv[1], sd)
            sp[1] = round(sp[1] + 0.035, 3)  # lift 3.5cm above snow splats to avoid z-fighting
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
        print(f"  lantern[{lid}] ({kind}): uv=({cu:.3f},{cv:.3f}) pos3={pos3} flame={flame_wh} snow={snow_pos3}")

    # 4. Extract exact Cabin Windows + mullion-preserving glass masks
    ENV_PUBLIC.mkdir(parents=True, exist_ok=True)
    if not is_mobile:
        window_specs = [
            ("parlor-left", "hearth", (0.622, 0.508, 0.650, 0.578), 19.0, 25.0),
            ("parlor-right", "hearth", (0.738, 0.506, 0.772, 0.578), 18.5, 24.0),
            ("side-left", "hearth", (0.824, 0.500, 0.848, 0.578), 18.5, 24.0),
            ("side-right", "hearth", (0.864, 0.502, 0.886, 0.578), 19.0, 24.5),
            ("attic-dormer", "attic", (0.739, 0.340, 0.770, 0.399), 18.5, 23.0),
            ("attic-gable", "attic", (0.846, 0.345, 0.864, 0.415), 18.5, 23.5),
        ]
    else:
        window_specs = [
            ("parlor-left", "hearth", (0.618, 0.530, 0.658, 0.578), 27.0, 34.0),
            ("parlor-right", "hearth", (0.802, 0.528, 0.860, 0.578), 24.5, 31.0),
            ("side-right", "hearth", (0.946, 0.528, 0.986, 0.578), 25.0, 31.5),
            ("attic-dormer", "attic", (0.806, 0.443, 0.858, 0.483), 25.0, 31.0),
            ("attic-gable", "attic", (0.980, 0.446, 0.999, 0.486), 25.0, 31.5),
        ]

    windows = []
    for wid, group, rect, zmin, zmax in window_specs:
        u0, v0, u1, v1 = rect
        cu, cv = (u0 + u1) * 0.5, (v0 + v1) * 0.5
        du, dv = (u1 - u0), (v1 - v0)
        d = proj.query_depth(cu, cv, radius_u=du * 0.45, radius_v=dv * 0.45, quantile=0.35, z_min=zmin, z_max=zmax)
        if d is None:
            d = (zmin + zmax) * 0.5
        d_render = max(1.0, d - 0.22)  # sit cleanly just in front of window glass splats without clipping mullions
        pos3 = proj.unproject_uv(cu, cv, d_render)
        wh = proj.uv_span_to_meters(du, dv, d_render)
        mask_name = f"win_{variant}_{wid}.webp"
        cov = build_window_glass_mask(rgb, rect, ENV_PUBLIC / mask_name)
        windows.append({
            "id": wid,
            "group": group,
            "uvRect": [round(u0, 4), round(v0, 4), round(u1, 4), round(v1, 4)],
            "pos3": pos3,
            "size": wh,
            "maskPath": f"./scenes/outdoor_v3/env/{mask_name}",
            "glassCoverage": cov,
        })
        print(f"  window[{wid}] ({group}): pos3={pos3} size={wh} glassCov={cov}")

    # 5. Exact Chimney Flue Rim
    chimney_uv = (0.674, 0.400) if is_mobile else (0.659, 0.256)
    chimney_d = proj.query_depth(chimney_uv[0], chimney_uv[1] + 0.02, radius_u=0.015, radius_v=0.02, quantile=0.30, z_min=18.0, z_max=40.0)
    if chimney_d is None:
        chimney_d = 34.6 if is_mobile else 25.1
    # Place smoke origin slightly behind front chimney stones so it rises organically from INSIDE the flue!
    chimney_pos3 = proj.unproject_uv(chimney_uv[0], chimney_uv[1], chimney_d + 0.35)
    chimney_width_m = round(proj.uv_span_to_meters(0.034 if is_mobile else 0.024, 0.02, chimney_d)[0], 3)
    chimney = {
        "uv": list(chimney_uv),
        "pos3": chimney_pos3,
        "flueWidth": chimney_width_m,
        "plumeHeight": 9.8 if is_mobile else 6.8,
        "plumeWidth": 5.2 if is_mobile else 3.8,
    }
    print(f"  chimney: pos3={chimney_pos3} flueWidth={chimney_width_m}")

    # 6. Aurora & Meteor Depth Planes (strictly behind foreground boughs, cabin & midground spruces, in front of sky dome!)
    # Desktop: cabin ~20-25m, spruce beside cabin ~44m, sky_aurora zP50=65m, zP90=125m -> z_aurora = -46m sits cleanly behind spruces & cabin!
    # Mobile:  cabin ~28-35m, spruce beside cabin ~48m, sky_aurora zP50=148m, zP90=350m -> z_aurora = -52m sits cleanly behind spruces & cabin!
    if not is_mobile:
        aurora = {
            "center": [6.5, 11.4, -46.0],
            "size": [34.0, 12.2],
            "rotY": -0.14,
            "rotZ": 0.14,
        }
        meteor = {
            "z": -48.0,
            "xRange": [-14.0, 14.0],
            "yRange": [8.5, 15.5],
        }
    else:
        aurora = {
            "center": [6.2, 16.5, -52.0],
            "size": [32.0, 15.5],
            "rotY": -0.12,
            "rotZ": 0.18,
        }
        meteor = {
            "z": -54.0,
            "xRange": [-11.0, 11.0],
            "yRange": [12.0, 26.0],
        }

    # 7. Save visual QA verification overlay on pure master
    qa = img.copy()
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
    qa.save(SCRATCH / f"env_anchors_{variant}_check.png")
    print(f"  Saved QA overlay: env_anchors_{variant}_check.png")

    return {
        "skyDepthQuantiles": sky_q,
        "spruceDepthQuantiles": spruce_q,
        "aurora": aurora,
        "meteor": meteor,
        "chimney": chimney,
        "bulbs": bulbs,
        "lanterns": lanterns,
        "windows": windows,
    }


def main():
    data = {
        "desktop": analyze_variant("desktop"),
        "mobile": analyze_variant("mobile"),
    }

    ts_code = (
        "/**\n"
        " * Auto-generated by `tools/outdoor_v3/extract_v3_env_anchors.py`.\n"
        " * Exact Apple SHARP 3D unprojected anchors for Outdoor V3 Phase 2 dynamic environment.\n"
        " */\n\n"
        "export interface OutdoorV3BulbAnchor {\n"
        "  group: 'fg-bough-left' | 'fg-bough-right' | 'cabin-eaves';\n"
        "  uv: [number, number];\n"
        "  pos3: [number, number, number];\n"
        "  depth: number;\n"
        "  size: number;\n"
        "  score: number;\n"
        "}\n\n"
        "export interface OutdoorV3LanternAnchor {\n"
        "  id: string;\n"
        "  kind: 'kerosene' | 'streetlamp' | 'sconce';\n"
        "  uv: [number, number];\n"
        "  uvBox: [number, number];\n"
        "  pos3: [number, number, number];\n"
        "  flameSize: [number, number];\n"
        "  haloSize: [number, number];\n"
        "  snowPos3: [number, number, number] | null;\n"
        "  snowRadius: number;\n"
        "}\n\n"
        "export interface OutdoorV3WindowAnchor {\n"
        "  id: string;\n"
        "  group: 'hearth' | 'attic';\n"
        "  uvRect: [number, number, number, number];\n"
        "  pos3: [number, number, number];\n"
        "  size: [number, number];\n"
        "  maskPath: string;\n"
        "  glassCoverage: number;\n"
        "}\n\n"
        "export interface OutdoorV3EnvVariantData {\n"
        "  skyDepthQuantiles: number[];\n"
        "  spruceDepthQuantiles: number[];\n"
        "  aurora: {\n"
        "    center: [number, number, number];\n"
        "    size: [number, number];\n"
        "    rotY: number;\n"
        "    rotZ: number;\n"
        "  };\n"
        "  meteor: {\n"
        "    z: number;\n"
        "    xRange: [number, number];\n"
        "    yRange: [number, number];\n"
        "  };\n"
        "  chimney: {\n"
        "    uv: [number, number];\n"
        "    pos3: [number, number, number];\n"
        "    flueWidth: number;\n"
        "    plumeHeight: number;\n"
        "    plumeWidth: number;\n"
        "  };\n"
        "  bulbs: OutdoorV3BulbAnchor[];\n"
        "  lanterns: OutdoorV3LanternAnchor[];\n"
        "  windows: OutdoorV3WindowAnchor[];\n"
        "}\n\n"
        f"export const OUTDOOR_V3_ENV_DATA: Record<'desktop' | 'mobile', OutdoorV3EnvVariantData> = {json.dumps(data, indent=2)};\n"
    )

    TS_OUT.write_text(ts_code, encoding="utf-8")
    print(f"\n[DONE] Wrote {TS_OUT} ({len(ts_code)} bytes)")


if __name__ == "__main__":
    main()
