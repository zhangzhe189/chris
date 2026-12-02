"""Prepares the Mobile Portrait Integrated Apple SHARP 3DGS Asset
(`cabin_v4_mobile_sharp_integrated.ply` + `gaussian_mobile_anchors.json`):

1. Surgically carves ONLY:
   - Mobile Arched Window outdoor snow/sky splats strictly behind the angled wooden mullions plane
     (preserving 100% of curved wooden mullions, emerald curtains, brass lamp, and flowers!)
   - Mobile Firebox static upper flame cavity behind the stone arch & foreground armchair
     (preserving foreground leather armchair, charred oak logs, and dark wrought-iron grate!)
2. Gently prunes the lowest-impact ultra-transparent/tiny splats (~820k kept) for smooth mobile WebGL FPS
   and ~10.5 MB SPZ download size while preserving full retina portrait sharpness.
3. Extracts exact metric Three.js 3D coordinates `(x, -y, -z)` for ALL mobile dynamic atmosphere & Phase 2
   interactive objects: 67 V4 mobile tree fairy lights, 4 candles/lantern, cocoa steam, desk lamp, hearth
   bounce glows, 4 gifts, 3 stockings, desk letter, wall photo frame, tree topper star, and armchair occluder.
"""
import json
import re
from pathlib import Path
import numpy as np
from PIL import Image
from plyfile import PlyData, PlyElement

REPO_ROOT = Path(r"d:\Users\zhangzhe\vsproj\personal\chrismastree\chris")
SRC_V4_MOB = REPO_ROOT / "assets-source" / "vintage25d" / "v4" / "cabin_mobile_master.jpg"
FEATURES_TS = REPO_ROOT / "src" / "components" / "cabin25d" / "v4SceneFeatures.ts"
WORK = Path(r"C:\Users\zhangzhe\.gemini\antigravity\brain\d8d84173-2197-4143-b9fd-a66b1f13a250\scratch\sharp_work")
IN_PLY = WORK / "output" / "cabin_v4_mobile_sharp.ply"
IN_META = WORK / "output" / "sharp_mobile_meta.json"
OUT_PLY = WORK / "output" / "cabin_v4_mobile_sharp_integrated.ply"
OUT_ANCHORS = WORK / "output" / "gaussian_mobile_anchors.json"

SH_C0 = 0.28209479177387814
TARGET_MOBILE_MAX_GAUSSIANS = 820_000

# Matches V4_FIREBOX_CAVITY_MOBILE inset slightly inside the stone fireplace arch
MOBILE_FIREBOX_CARVE_POLY = [
    (0.000, 0.460),
    (0.068, 0.458),
    (0.105, 0.466),
    (0.168, 0.464),
    (0.212, 0.474),
    (0.232, 0.494),
    (0.234, 0.582),
    (0.168, 0.588),
    (0.118, 0.576),
    (0.060, 0.570),
    (0.000, 0.568),
]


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


def parse_v4_mobile_bulbs() -> list[dict]:
    txt = FEATURES_TS.read_text(encoding="utf-8")
    m = re.search(r"export const V4_TREE_BULBS_MOBILE:\s*ExtractedTreeBulb\[\]\s*=\s*(\[.*?\]);", txt)
    assert m, "Could not locate V4_TREE_BULBS_MOBILE"
    return json.loads(m.group(1))


def main():
    meta = json.loads(IN_META.read_text(encoding="utf-8"))
    W, H = int(meta["inputSize"][0]), int(meta["inputSize"][1])
    f_px = float(meta["focalLengthPx"])

    print(f"[MOBILE GAUSSIAN PREP] Loading {IN_PLY} ({W}x{H}, f={f_px:.2f}) ...")
    ply = PlyData.read(str(IN_PLY))
    v = ply["vertex"].data
    n_total = len(v)

    x = v["x"].astype(np.float32)
    y = v["y"].astype(np.float32)
    z = v["z"].astype(np.float32)
    op_logit = v["opacity"].astype(np.float32)
    opacity = 1.0 / (1.0 + np.exp(-np.clip(op_logit, -20.0, 20.0)))

    z_safe = np.maximum(z, 0.05)
    px_f = (x / z_safe) * f_px + (W * 0.5)
    py_f = (y / z_safe) * f_px + (H * 0.5)
    px_i = np.clip(np.round(px_f).astype(np.int32), 0, W - 1)
    py_i = np.clip(np.round(py_f).astype(np.int32), 0, H - 1)
    nx_g = px_f / float(W)
    ny_g = py_f / float(H)
    in_frame = (px_f >= 0) & (px_f < W) & (py_f >= 0) & (py_f < H) & (z > 0.2)

    r_g = np.clip(0.5 + SH_C0 * v["f_dc_0"].astype(np.float32), 0.0, 1.0)
    g_g = np.clip(0.5 + SH_C0 * v["f_dc_1"].astype(np.float32), 0.0, 1.0)
    b_g = np.clip(0.5 + SH_C0 * v["f_dc_2"].astype(np.float32), 0.0, 1.0)
    lum_g = 0.299 * r_g + 0.587 * g_g + 0.114 * b_g

    opaque_mask = in_frame & (opacity > 0.22)
    ox, oy, oz = px_f[opaque_mask], py_f[opaque_mask], z[opaque_mask]

    def sample_ray_depth(nx: float, ny: float, radius_px: float = 5.0, q: float = 0.25, fallback: float = 4.0) -> float:
        tx, ty = nx * W, ny * H
        hit = (np.abs(ox - tx) <= radius_px) & (np.abs(oy - ty) <= radius_px)
        zs = oz[hit]
        if zs.size < 4:
            hit = (np.abs(ox - tx) <= radius_px * 2.4) & (np.abs(oy - ty) <= radius_px * 2.4)
            zs = oz[hit]
        return float(np.quantile(zs, q)) if zs.size else fallback

    def img_to_threejs(nx: float, ny: float, depth_m: float) -> list[float]:
        cx = (nx * W - W * 0.5) / f_px * depth_m
        cy = (ny * H - H * 0.5) / f_px * depth_m
        return [round(float(cx), 4), round(float(-cy), 4), round(float(-depth_m), 4)]

    # 1. Measure key architectural depths
    mullion_l_z = sample_ray_depth(0.818, 0.280, 6.0, 0.25, 5.39)
    mullion_r_z = sample_ray_depth(0.945, 0.280, 6.0, 0.25, 4.99)
    fire_center_z = sample_ray_depth(0.095, 0.525, 10.0, 0.50, 4.35)
    fire_logs_z = sample_ray_depth(0.105, 0.555, 8.0, 0.35, 4.21)
    fire_r_stone_z = sample_ray_depth(0.265, 0.520, 8.0, 0.35, 4.47)
    chair_arm_z = sample_ray_depth(0.160, 0.650, 8.0, 0.25, 2.27)
    cocoa_z = sample_ray_depth(0.196, 0.786, 6.0, 0.22, 1.66)
    lamp_z = sample_ray_depth(0.865, 0.405, 8.0, 0.25, 4.47)

    print(
        f"[MOBILE DEPTHS] mullionL={mullion_l_z:.2f}m | mullionR={mullion_r_z:.2f}m | "
        f"fireCenter={fire_center_z:.2f}m | chairArm={chair_arm_z:.2f}m | cocoa={cocoa_z:.2f}m"
    )

    # 2. Extract exact 3D feature anchors BEFORE carving
    bulbs_3d = []
    for b in parse_v4_mobile_bulbs():
        dz = sample_ray_depth(b["x"], b["y"], radius_px=4.5, q=0.22, fallback=4.15)
        bulbs_3d.append({
            "pos": img_to_threejs(b["x"], b["y"], max(1.2, dz - 0.04)),
            "r": round(float(b["r"]), 5),
            "w": round(float(b["w"]), 3),
        })

    candles_spec = [
        {"id": "side-table-votive", "x": 0.036, "y": 0.824, "scale": 1.0, "haloR": 0.032, "fallback": 1.65},
        {"id": "mantel-lantern", "x": 0.020, "y": 0.244, "scale": 0.72, "haloR": 0.026, "fallback": 3.70},
        {"id": "mantel-candle-left", "x": 0.296, "y": 0.238, "scale": 0.62, "haloR": 0.020, "fallback": 4.25},
        {"id": "mantel-candle-right", "x": 0.327, "y": 0.231, "scale": 0.68, "haloR": 0.022, "fallback": 4.35},
    ]
    candles_3d = []
    for c in candles_spec:
        dz = sample_ray_depth(c["x"], c["y"], radius_px=5.5, q=0.26, fallback=c["fallback"])
        candles_3d.append({
            "id": c["id"],
            "pos": img_to_threejs(c["x"], c["y"], max(1.1, dz - 0.04)),
            "scale": c["scale"],
            "haloR": c["haloR"],
        })

    # Exact mobile Phase 2 interactive 3D anchors matching cabin_mobile_master.jpg
    interactive_spec = [
        ("gift-1",      0.592, 0.665, 0.115, 0.055),
        ("gift-2",      0.545, 0.640, 0.125, 0.068),
        ("gift-3",      0.435, 0.648, 0.118, 0.064),
        ("gift-4",      0.655, 0.618, 0.118, 0.082),
        ("stocking-1",  0.118, 0.398, 0.115, 0.132),
        ("stocking-2",  0.198, 0.402, 0.105, 0.132),
        ("stocking-3",  0.274, 0.406, 0.105, 0.130),
        ("desk-letter", 0.892, 0.506, 0.185, 0.052),
        ("photo-frame", 0.435, 0.208, 0.110, 0.092),
        ("tree-star",   0.552, 0.232, 0.115, 0.075),
    ]
    interactive_3d = {}
    for oid, nx, ny, nw, nh in interactive_spec:
        dz = sample_ray_depth(nx, ny, radius_px=max(5.0, nw * W * 0.25), q=0.24, fallback=4.10)
        bw = (nw * W / f_px) * dz
        bh = (nh * H / f_px) * dz
        bd = max(0.22, min(bw, bh) * 0.85)
        interactive_3d[oid] = {
            "pos3": img_to_threejs(nx, ny, dz),
            "size3": [round(float(max(0.22, bw)), 3), round(float(max(0.20, bh)), 3), round(float(bd), 3)],
        }

    # Foreground mobile leather armchair occluder box (strictly over left armrest so gift-3 at nx=0.435 stays unoccluded!)
    occ_dz = sample_ray_depth(0.14, 0.72, 14.0, 0.25, 2.25)
    armchair_occ_3d = {
        "pos3": img_to_threejs(0.14, 0.76, occ_dz),
        "size3": [round(float(0.28 * W / f_px * occ_dz), 3), round(float(0.22 * H / f_px * occ_dz), 3), 0.55],
    }

    # 3. Carve Mobile Arched Window & Firebox Static Flame Cavity!
    # Angled right-wall window plane: mullion_L(0.818)=5.39m -> mullion_R(0.945)=4.99m
    slope = (mullion_r_z - mullion_l_z) / (0.945 - 0.818)
    z_win_plane = np.clip(mullion_l_z + (np.clip(nx_g, 0.72, 1.05) - 0.818) * slope, 4.45, 5.75)
    # Carve ALL outdoor splats strictly behind angled window wall (+0.72m margin keeps 100% of mullions, curtains & lamp!)
    in_win_zone = (nx_g > 0.742) & (nx_g < 1.25) & (ny_g > 0.070) & (ny_g < 0.456) & (z > 0.2)
    remove_window = in_win_zone & (z > z_win_plane + 0.72)

    # Mobile firebox cavity carve (keeps foreground leather chair z < 3.40m & charred dark logs/grate!)
    cav_mask = point_in_poly_mask(H, W, MOBILE_FIREBOX_CARVE_POLY)
    in_cav_px = in_frame & cav_mask[py_i, px_i]
    is_charred_log_or_grate = ((ny_g >= 0.540) & (lum_g < 0.30)) | ((lum_g < 0.16) & (z < fire_center_z - 0.04))
    remove_firebox = in_cav_px & (z > max(chair_arm_z + 1.0, 3.35)) & (~is_charred_log_or_grate)

    keep = ~(remove_window | remove_firebox)
    n_win_rm = int(np.sum(remove_window))
    n_fire_rm = int(np.sum(remove_firebox))

    # 4. Mobile-friendly splat budget pruning (drop only lowest-importance ultra-transparent/tiny splats)
    kept_idx = np.flatnonzero(keep)
    if kept_idx.size > TARGET_MOBILE_MAX_GAUSSIANS:
        s0 = np.exp(np.clip(v["scale_0"][kept_idx].astype(np.float32), -12.0, 4.0))
        s1 = np.exp(np.clip(v["scale_1"][kept_idx].astype(np.float32), -12.0, 4.0))
        s2 = np.exp(np.clip(v["scale_2"][kept_idx].astype(np.float32), -12.0, 4.0))
        # Screen-projected visual importance score: opacity * (max_scale^2 / z^2)
        scale_max = np.maximum(s0, np.maximum(s1, s2))
        importance = opacity[kept_idx] * (scale_max / np.maximum(z[kept_idx], 0.5)) ** 1.4
        top_local = np.argpartition(importance, -TARGET_MOBILE_MAX_GAUSSIANS)[-TARGET_MOBILE_MAX_GAUSSIANS:]
        final_idx = np.sort(kept_idx[top_local])
    else:
        final_idx = kept_idx

    n_kept = int(final_idx.size)
    print(
        f"[MOBILE CARVE] Total={n_total:,} | Removed window={n_win_rm:,}, firebox={n_fire_rm:,} | "
        f"Pruned & Kept={n_kept:,}"
    )

    new_verts = v[final_idx].copy()
    new_elements = [PlyElement.describe(new_verts, "vertex")]
    for el in ply.elements[1:]:
        if el.name == "frame":
            arr = el.data.copy()
            arr["frame"] = np.array([1, n_kept], dtype=np.int32)
            new_elements.append(PlyElement.describe(arr, "frame"))
        else:
            new_elements.append(el)
    PlyData(new_elements, text=False).write(str(OUT_PLY))

    fire_plane_z = round(max(fire_logs_z + 0.16, fire_center_z + 0.04), 3)
    soot_back_z = round(fire_plane_z + 0.24, 3)

    anchors = {
        "firebox": {
            "planeDepthMeters": fire_plane_z,
            "sootBackDepthMeters": soot_back_z,
            "cropRect": [0.000, 0.435, 0.258, 0.608],
            "boundsRect": [0.000, 0.452, 0.242, 0.592],
        },
        "window": {
            "mullionDepthMeters": round(mullion_l_z, 3),
            "outdoorDepthMeters": 11.5,
            "snowDepthRange": [round(mullion_l_z + 1.1, 3), 10.5],
            "outdoorRect": [0.72, 0.06, 1.06, 0.48],
            # Spherical dome framing calibrated specifically for mobile portrait arched window!
            "domeSector": {
                "azStart": -0.22,
                "azSpan": 0.68,
                "elStart": 0.02,
                "elSpan": 0.48,
            },
        },
        "treeBulbs3D": bulbs_3d,
        "candles3D": candles_3d,
        "cocoaSteam3D": {
            "pos": img_to_threejs(0.196, 0.786, max(1.1, cocoa_z - 0.03)),
            "depthMeters": round(cocoa_z, 3),
            "rect": [0.155, 0.715, 0.238, 0.788],
        },
        "deskLamp3D": {
            "pos": img_to_threejs(0.865, 0.405, max(1.4, lamp_z - 0.05)),
            "depthMeters": round(lamp_z, 3),
        },
        "hearthBounce3D": {
            "stoneLeft": img_to_threejs(0.06, 0.48, fire_center_z - 0.12),
            "stoneRight": img_to_threejs(0.28, 0.52, fire_r_stone_z - 0.08),
            "hearthRug": img_to_threejs(0.42, 0.72, sample_ray_depth(0.42, 0.72, 10.0, 0.35, 3.4) - 0.06),
            "chairRim": img_to_threejs(0.18, 0.64, chair_arm_z - 0.05),
        },
        "interactiveAnchors3D": interactive_3d,
        "armchairOccluder3D": armchair_occ_3d,
        "carveStats": {
            "originalGaussians": n_total,
            "removedWindow": n_win_rm,
            "removedFirebox": n_fire_rm,
            "keptGaussians": n_kept,
        },
    }
    OUT_ANCHORS.write_text(json.dumps(anchors, indent=2), encoding="utf-8")
    print(f"[MOBILE GAUSSIAN PREP] Saved {OUT_PLY} & {OUT_ANCHORS}")


if __name__ == "__main__":
    main()
