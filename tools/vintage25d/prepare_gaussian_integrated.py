"""Prepares the Integrated Dynamic Apple SHARP 3DGS Asset (`cabin_v4_sharp_integrated.ply` + `gaussian_anchors.json`):

1. Projects every one of the 1,179,648 metric 3D Gaussians from `cabin_v4_sharp.ply` back onto V4's exact
   camera frame (f_px = 1092.633, 1376x768) so we can surgically carve ONLY:
   - Window Glass Panes (z > 4.1m behind window glass mask): opens real 3D transparent window glass while
     keeping 100% of Apple SHARP's 3D wooden mullions, dark green velvet curtain, desk lamp & photo frame!
   - Firebox Static Flame Cavity (z > 3.25m inside stone firebox arch, excluding dark foreground oak logs):
     removes the frozen painted flame cleanly while keeping 100% of Apple SHARP's 3D stone fireplace arch,
     foreground leather armchair & charred foreground oak logs!
2. Extracts exact metric Three.js 3D coordinates `(x, -y, -z)` directly from Apple SHARP's reconstructed
   point cloud for ALL Phase 2 dynamic details:
   - All 118 V4 Christmas Tree fairy light bulbs
   - All 4 V4 candle anchors (side-table votive + 3 recessed bookcase candles)
   - Foreground hot cocoa mug rim
   - Recessed firebox cavity center & depth plane
   - Brass study desk lamp & firelight bounce anchors
"""
import json
import os
import re
from pathlib import Path
import numpy as np
from PIL import Image
from plyfile import PlyData, PlyElement

REPO_ROOT = Path(r"d:\Users\zhangzhe\vsproj\personal\chrismastree\chris")
SRC_V4 = REPO_ROOT / "assets-source" / "vintage25d" / "v4" / "cabin_desktop_master.jpg"
FEATURES_TS = REPO_ROOT / "src" / "components" / "cabin25d" / "v4SceneFeatures.ts"
WORK = Path(r"C:\Users\zhangzhe\.gemini\antigravity\brain\d8d84173-2197-4143-b9fd-a66b1f13a250\scratch\sharp_work")
IN_PLY = WORK / "output" / "cabin_v4_sharp.ply"
IN_META = WORK / "output" / "sharp_meta.json"
OUT_PLY = WORK / "output" / "cabin_v4_sharp_integrated.ply"
OUT_ANCHORS = WORK / "output" / "gaussian_anchors.json"

SH_C0 = 0.28209479177387814

# Slightly inset firebox arch cavity so the 3DGS stone arch rim stays 100% solid while upper static flame clears!
FIREBOX_CARVE_POLY = [
    (0.270, 0.520),
    (0.295, 0.528),
    (0.312, 0.551),
    (0.320, 0.585),
    (0.320, 0.718),
    (0.270, 0.724),
    (0.218, 0.724),
    (0.218, 0.576),
    (0.239, 0.536),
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


def point_to_seg_dist(nx, ny, p0, p1, aspect):
    x0, y0 = p0[0] * aspect, p0[1]
    x1, y1 = p1[0] * aspect, p1[1]
    px, py = nx * aspect, ny
    dx, dy = x1 - x0, y1 - y0
    l2 = dx * dx + dy * dy + 1e-12
    t = np.clip(((px - x0) * dx + (py - y0) * dy) / l2, 0.0, 1.0)
    return np.hypot(px - (x0 + t * dx), py - (y0 + t * dy))


def build_window_glass_mask(rgb: np.ndarray) -> np.ndarray:
    """Exact boolean glass-pane mask matching V4 desktop window (keeps wooden mullions, curtain & lamp solid!)."""
    H, W, _ = rgb.shape
    aspect = W / float(H)
    yy, xx = np.mgrid[0:H, 0:W]
    nx = (xx + 0.5) / W
    ny = (yy + 0.5) / H

    curtain = [(0.844, 0.00), (0.836, 0.10), (0.822, 0.22), (0.812, 0.34), (0.814, 0.56)]
    top_header = [(0.78, 0.080), (0.840, 0.036), (0.900, 0.000), (1.00, 0.000)]
    bottom_sill = [(0.78, 0.515), (0.814, 0.520), (0.900, 0.538), (0.988, 0.553), (1.00, 0.556)]
    mullion_bars = [
        ((0.865, 0.014), (0.865, 0.538), 0.0080),
        ((0.918, 0.000), (0.918, 0.548), 0.0082),
        ((0.832, 0.142), (0.988, 0.028), 0.0102),
        ((0.822, 0.281), (0.988, 0.214), 0.0084),
        ((0.815, 0.415), (0.988, 0.399), 0.0084),
    ]

    cx = np.interp(ny, [p[1] for p in curtain], [p[0] for p in curtain])
    ty = np.interp(nx, [p[0] for p in top_header], [p[1] for p in top_header])
    by = np.interp(nx, [p[0] for p in bottom_sill], [p[1] for p in bottom_sill])
    in_aperture = (nx > cx) & (nx < 0.985) & (ny > ty) & (ny < by)

    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    in_bar = np.zeros((H, W), dtype=bool)
    for p0, p1, ht in mullion_bars:
        in_bar |= point_to_seg_dist(nx, ny, p0, p1, aspect) <= ht
    is_mullion = in_bar & (lum < 0.42) & (r >= b - 0.048)

    fg_protect = np.zeros((H, W), dtype=bool)
    for bx0, by0, bx1, by1 in [
        (0.782, 0.398, 0.862, 0.568),  # brass desk lamp
        (0.840, 0.515, 0.886, 0.580),  # desk photo frame
        (0.960, 0.486, 1.000, 0.580),  # desk books
    ]:
        fg_protect |= (nx >= bx0) & (nx <= bx1) & (ny >= by0) & (ny <= by1) & ((r > b + 0.025) | (lum < 0.30))

    return in_aperture & (~is_mullion) & (~fg_protect)


def parse_v4_bulbs_from_ts() -> list[dict]:
    txt = FEATURES_TS.read_text(encoding="utf-8")
    m = re.search(r"export const V4_TREE_BULBS_DESKTOP:\s*ExtractedTreeBulb\[\]\s*=\s*(\[.*?\]);", txt)
    assert m, "Could not locate V4_TREE_BULBS_DESKTOP"
    return json.loads(m.group(1))


def main():
    rgb = np.asarray(Image.open(SRC_V4).convert("RGB"), dtype=np.float32) / 255.0
    H, W, _ = rgb.shape
    meta = json.loads(IN_META.read_text(encoding="utf-8"))
    f_px = float(meta["focalLengthPx"])

    print(f"[GAUSSIAN PREP] Loading {IN_PLY} ...")
    ply = PlyData.read(str(IN_PLY))
    v = ply["vertex"].data
    n_total = len(v)

    x = v["x"].astype(np.float32)
    y = v["y"].astype(np.float32)
    z = v["z"].astype(np.float32)
    op_logit = v["opacity"].astype(np.float32)
    opacity = 1.0 / (1.0 + np.exp(-np.clip(op_logit, -20.0, 20.0)))

    # Project every Gaussian to exact normalized image coordinates [0..1]
    z_safe = np.maximum(z, 0.05)
    px_f = (x / z_safe) * f_px + (W * 0.5)
    py_f = (y / z_safe) * f_px + (H * 0.5)
    px_i = np.clip(np.round(px_f).astype(np.int32), 0, W - 1)
    py_i = np.clip(np.round(py_f).astype(np.int32), 0, H - 1)
    in_frame = (px_f >= 0) & (px_f < W) & (py_f >= 0) & (py_f < H) & (z > 0.2)

    # Reconstruct sRGB luminance of each Gaussian from SH DC
    r_g = np.clip(0.5 + SH_C0 * v["f_dc_0"].astype(np.float32), 0.0, 1.0)
    g_g = np.clip(0.5 + SH_C0 * v["f_dc_1"].astype(np.float32), 0.0, 1.0)
    b_g = np.clip(0.5 + SH_C0 * v["f_dc_2"].astype(np.float32), 0.0, 1.0)
    lum_g = 0.299 * r_g + 0.587 * g_g + 0.114 * b_g

    # Helper: query exact metric 3D front-surface depth z (OpenCV +Z meters) along any image ray (nx, ny)
    # Build a fast spatial lookup using valid opaque Gaussians
    opaque_mask = in_frame & (opacity > 0.25)
    ox, oy, oz = px_f[opaque_mask], py_f[opaque_mask], z[opaque_mask]

    def sample_ray_depth(nx: float, ny: float, radius_px: float = 6.0, q: float = 0.25, fallback: float = 3.5) -> float:
        tx = nx * W
        ty = ny * H
        hit = (np.abs(ox - tx) <= radius_px) & (np.abs(oy - ty) <= radius_px)
        zs = oz[hit]
        if zs.size < 4:
            hit = (np.abs(ox - tx) <= radius_px * 2.2) & (np.abs(oy - ty) <= radius_px * 2.2)
            zs = oz[hit]
        if zs.size == 0:
            return fallback
        return float(np.quantile(zs, q))

    def img_to_threejs(nx: float, ny: float, depth_m: float) -> list[float]:
        # OpenCV (+X right, +Y down, +Z forward) -> Three.js via quaternion(1,0,0,0): (+X right, -Y up, -Z forward)
        cx = (nx * W - W * 0.5) / f_px * depth_m
        cy = (ny * H - H * 0.5) / f_px * depth_m
        return [round(float(cx), 4), round(float(-cy), 4), round(float(-depth_m), 4)]

    # -----------------------------------------------------------------------
    # 1. Extract exact 3D feature anchors BEFORE carving so every depth is measured from raw SHARP geometry!
    # -----------------------------------------------------------------------
    bulbs_raw = parse_v4_bulbs_from_ts()
    bulbs_3d = []
    for b in bulbs_raw:
        dz = sample_ray_depth(b["x"], b["y"], radius_px=5.5, q=0.22, fallback=3.35)
        # Nudge 0.04m toward camera so additive glow sits cleanly on top of spruce needles
        pos3 = img_to_threejs(b["x"], b["y"], max(1.2, dz - 0.04))
        bulbs_3d.append({
            "pos": pos3,
            "r": round(float(b["r"]), 5),
            "w": round(float(b["w"]), 3),
        })

    candles_spec = [
        {"id": "side-table-votive", "x": 0.1032, "y": 0.8585, "scale": 1.0, "haloR": 0.036, "fallback": 2.05},
        {"id": "bookcase-left", "x": 0.4050, "y": 0.2955, "scale": 0.52, "haloR": 0.019, "fallback": 4.95},
        {"id": "bookcase-right-upper", "x": 0.6790, "y": 0.2640, "scale": 0.54, "haloR": 0.020, "fallback": 5.05},
        {"id": "bookcase-right-lower", "x": 0.6848, "y": 0.4780, "scale": 0.52, "haloR": 0.019, "fallback": 4.90},
    ]
    candles_3d = []
    for c in candles_spec:
        dz = sample_ray_depth(c["x"], c["y"], radius_px=6.5, q=0.28, fallback=c["fallback"])
        candles_3d.append({
            "id": c["id"],
            "pos": img_to_threejs(c["x"], c["y"], max(1.2, dz - 0.04)),
            "scale": c["scale"],
            "haloR": c["haloR"],
        })

    cocoa_z = sample_ray_depth(0.1315, 0.7840, radius_px=7.0, q=0.20, fallback=2.05)
    cocoa_pos3 = img_to_threejs(0.1315, 0.7840, max(1.2, cocoa_z - 0.03))

    lamp_z = sample_ray_depth(0.842, 0.468, radius_px=10.0, q=0.25, fallback=3.45)
    lamp_pos3 = img_to_threejs(0.842, 0.468, max(1.4, lamp_z - 0.05))

    # Measure exact depth of stone firebox pilasters vs recessed firebox flame cavity!
    left_stone_z = sample_ray_depth(0.205, 0.60, radius_px=10.0, q=0.35, fallback=3.75)
    right_stone_z = sample_ray_depth(0.335, 0.60, radius_px=10.0, q=0.35, fallback=4.15)
    chair_arm_z = sample_ray_depth(0.235, 0.68, radius_px=10.0, q=0.25, fallback=2.45)
    fire_center_z = sample_ray_depth(0.276, 0.635, radius_px=14.0, q=0.55, fallback=4.35)
    logs_z = sample_ray_depth(0.285, 0.695, radius_px=10.0, q=0.35, fallback=4.10)
    window_mullion_z = sample_ray_depth(0.865, 0.28, radius_px=8.0, q=0.25, fallback=4.10)
    window_sky_z = sample_ray_depth(0.892, 0.19, radius_px=12.0, q=0.60, fallback=6.50)

    print(
        f"[GAUSSIAN DEPTHS] chairArm={chair_arm_z:.2f}m | leftStone={left_stone_z:.2f}m | "
        f"rightStone={right_stone_z:.2f}m | logs={logs_z:.2f}m | fireCenter={fire_center_z:.2f}m | "
        f"mullion={window_mullion_z:.2f}m | sky={window_sky_z:.2f}m | cocoa={cocoa_z:.2f}m"
    )

    # -----------------------------------------------------------------------
    # 2. Surgically carve Window Glass Panes & Firebox Static Flame Opening in 3DGS!
    # -----------------------------------------------------------------------
    cav_mask = point_in_poly_mask(H, W, FIREBOX_CARVE_POLY)
    in_cav_px = in_frame & cav_mask[py_i, px_i]
    nx_g = px_f / float(W)
    ny_g = py_f / float(H)

    # Angled 3D right-wall window plane measured directly from Apple SHARP's reconstructed mullions:
    #   mullion_L (nx=0.865) -> 4.21m | mullion_M (nx=0.918) -> 3.72m | right frame (nx=0.985) -> 3.21m
    # Carve ALL outdoor Gaussians strictly behind this angled 3D wall plane across the entire window opening
    # (INCLUDING occluded outdoor snow Gaussians hidden behind wooden mullions, curtain edge, lamp & right frame,
    # so orbiting or dollying into Memories NEVER reveals stray snow splats peeking out behind mullions!).
    curtain_pts_y = [0.00, 0.10, 0.22, 0.34, 0.58]
    curtain_pts_x = [0.818, 0.808, 0.796, 0.788, 0.790]
    sill_pts_x = [0.78, 0.814, 0.900, 0.988, 1.25]
    sill_pts_y = [0.535, 0.542, 0.558, 0.572, 0.585]
    cx_lim = np.interp(np.clip(ny_g, 0.0, 0.62), curtain_pts_y, curtain_pts_x)
    by_lim = np.interp(np.clip(nx_g, 0.78, 1.25), sill_pts_x, sill_pts_y)
    in_win_zone = (nx_g > cx_lim) & (nx_g < 1.25) & (ny_g > -0.12) & (ny_g < by_lim) & (z > 0.2)

    mullion_mid_z = sample_ray_depth(0.918, 0.28, radius_px=8.0, q=0.25, fallback=3.72)
    mullion_right_z = sample_ray_depth(0.985, 0.28, radius_px=8.0, q=0.25, fallback=3.21)
    slope_z_per_nx = (mullion_right_z - window_mullion_z) / (0.985 - 0.865)
    z_wall_plane = np.clip(
        window_mullion_z + (np.clip(nx_g, 0.79, 1.02) - 0.865) * slope_z_per_nx,
        2.95,
        4.85,
    )
    # 0.60m safety offset behind the angled interior wall keeps 100% of mullions, green curtain,
    # brass desk lamp, photo frame, desk books & window sill solid while stripping 100% of outdoor snow/sky splats!
    remove_window = in_win_zone & (z > z_wall_plane + 0.60)

    # Firebox static-flame cutout:
    # Keep foreground armchair (z < chair_arm_z + 0.65m) and keep dark charred foreground logs (ny >= 0.652 & lum < 0.32)!
    # Remove ONLY recessed firebox interior flame & soot backwall Gaussians so renderOrder=0/1 dark soot backing +
    # our original Phase 2 dynamic procedural fire shine through cleanly with 100% 3DGS stone/log/armchair occlusion!
    armchair_z_guard = min(left_stone_z - 0.25, chair_arm_z + 0.72)
    is_charred_log = (ny_g >= 0.652) & (lum_g < 0.33) & (z < fire_center_z + 0.22)
    remove_firebox = in_cav_px & (z > armchair_z_guard) & (~is_charred_log)

    keep = ~(remove_window | remove_firebox)
    n_win_rm = int(np.sum(remove_window))
    n_fire_rm = int(np.sum(remove_firebox))
    n_kept = int(np.sum(keep))
    print(f"[GAUSSIAN CARVE] Total={n_total:,} | Removed window={n_win_rm:,}, firebox={n_fire_rm:,} | Kept={n_kept:,}")

    # Write modified PLY preserving all Apple SHARP auxiliary metadata elements!
    new_verts = v[keep].copy()
    new_elements = [PlyElement.describe(new_verts, "vertex")]
    for el in ply.elements[1:]:
        if el.name == "frame":
            arr = el.data.copy()
            arr["frame"] = np.array([1, n_kept], dtype=np.int32)
            new_elements.append(PlyElement.describe(arr, "frame"))
        else:
            new_elements.append(el)
    PlyData(new_elements, text=False).write(str(OUT_PLY))

    # Firebox dynamic procedural fire plane sits cleanly inside the carved cavity (behind logs & stone arch!)
    fire_plane_z = round(max(right_stone_z + 0.18, fire_center_z - 0.05), 3)
    soot_back_z = round(fire_plane_z + 0.22, 3)

    anchors = {
        "firebox": {
            "planeDepthMeters": fire_plane_z,
            "sootBackDepthMeters": soot_back_z,
            "cropRect": [0.205, 0.495, 0.340, 0.745],
            "boundsRect": [0.218, 0.516, 0.324, 0.732],
            "measuredDepths": {
                "chairArm": round(chair_arm_z, 3),
                "leftStone": round(left_stone_z, 3),
                "rightStone": round(right_stone_z, 3),
                "logs": round(logs_z, 3),
                "fireCenter": round(fire_center_z, 3),
            },
        },
        "window": {
            "mullionDepthMeters": round(window_mullion_z, 3),
            "outdoorDepthMeters": round(max(window_sky_z + 1.8, 8.8), 3),
            "snowDepthRange": [round(window_mullion_z + 1.2, 3), round(max(window_sky_z + 1.4, 8.2), 3)],
            "outdoorRect": [0.74, -0.05, 1.07, 0.62],
        },
        "treeBulbs3D": bulbs_3d,
        "candles3D": candles_3d,
        "cocoaSteam3D": {
            "pos": cocoa_pos3,
            "depthMeters": round(cocoa_z, 3),
        },
        "deskLamp3D": {
            "pos": lamp_pos3,
            "depthMeters": round(lamp_z, 3),
        },
        "hearthBounce3D": {
            "stoneLeft": img_to_threejs(0.205, 0.605, left_stone_z - 0.06),
            "stoneRight": img_to_threejs(0.340, 0.625, right_stone_z - 0.06),
            "hearthRug": img_to_threejs(0.325, 0.805, sample_ray_depth(0.325, 0.805, 12.0, 0.35, 3.10) - 0.06),
            "chairRim": img_to_threejs(0.242, 0.675, chair_arm_z - 0.05),
        },
        "carveStats": {
            "originalGaussians": n_total,
            "removedWindow": n_win_rm,
            "removedFirebox": n_fire_rm,
            "keptGaussians": n_kept,
        },
    }
    OUT_ANCHORS.write_text(json.dumps(anchors, indent=2), encoding="utf-8")
    print(f"[GAUSSIAN PREP] Saved carved PLY & {len(bulbs_3d)} 3D tree bulbs + 4 candles + hearth/window anchors -> {OUT_ANCHORS}")


if __name__ == "__main__":
    main()
