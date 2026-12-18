"""
Build SHARP-derived 3D Foreground Occlusion Depth Maps for Outdoor V3 Layered Props.

Outputs lightweight lossless PNG maps (`public/scenes/outdoor_v3/env/fg_occ_{desktop,mobile}.png`):
  - R channel: dilated foreground depth encoded as uint8 in [3.5m, 16.0m]
  - G channel: crisp foreground occluder silhouette mask (255 = foreground Merry Christmas sign,
    kerosene lanterns, snowy pine sapling, foreground snow mound, firewood logs & left bench;
    0 = midground snow clearing where Snowman / Sled / Gift Cluster stand)
  - B channel: 0

Rendered by `OutdoorV3SharpFgOccluder` (colorWrite=false, depthWrite=true, renderOrder=4) so
midground layered PNG props (renderOrder=5, depthTest=true) receive true pixel-accurate 3D
parallax occlusion behind foreground Gaussian objects when the camera pans or zooms!
"""

import os
import struct
import numpy as np
from PIL import Image, ImageFilter

PROJECT_ROOT = r"d:\Users\zhangzhe\vsproj\personal\chrismastree\chris"
SCRATCH_ROOT = r"C:\Users\zhangzhe\.gemini\antigravity\brain\b920c9df-d6bc-4706-8626-6c2b965b0c85\scratch"
ENV_OUT_DIR = os.path.join(PROJECT_ROOT, "public", "scenes", "outdoor_v3", "env")
os.makedirs(ENV_OUT_DIR, exist_ok=True)

DEPTH_MIN = 3.5
DEPTH_MAX = 16.0

CONFIGS = {
    "desktop": {
        "ply": os.path.join(SCRATCH_ROOT, "sharp_v3_work", "output", "outdoor_v3_desktop_sharp_opt.ply"),
        "img": os.path.join(PROJECT_ROOT, "assets-source", "outdoor_v3", "outdoor_desktop_master.jpg"),
        "in_w": 1024,
        "in_h": 576,
        "out_w": 512,
        "out_h": 288,
        "fx": 814.635,
        "min_v": 0.54,
        "fg_z_thresh": 10.6,  # Strictly closer than Sled (11.7m), Snowman (12.2m) & Gift Cluster (12.5m)!
    },
    "mobile": {
        "ply": os.path.join(SCRATCH_ROOT, "sharp_v3_work", "output", "outdoor_v3_mobile_sharp_opt.ply"),
        "img": os.path.join(PROJECT_ROOT, "assets-source", "outdoor_v3", "outdoor_mobile_master.jpg"),
        "in_w": 576,
        "in_h": 1024,
        "out_w": 288,
        "out_h": 512,
        "fx": 814.635,
        "min_v": 0.56,
        "fg_z_thresh": 13.8,  # Strictly closer than Mobile Sled (15.9m), Snowman (16.4m) & Gift Cluster (17.3m)!
    },
}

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


def load_ply_xyz_opacity(ply_path: str):
    """Zero-dependency fast binary little-endian PLY vertex reader."""
    with open(ply_path, "rb") as f:
        vertex_count = 0
        in_vertex = False
        fields = []
        while True:
            line = f.readline().decode("ascii").strip()
            if line == "end_header":
                break
            parts = line.split()
            if not parts:
                continue
            if parts[0] == "element":
                in_vertex = parts[1] == "vertex"
                if in_vertex:
                    vertex_count = int(parts[2])
            elif parts[0] == "property" and in_vertex:
                fields.append((parts[2], PLY_DTYPE_MAP[parts[1]]))
        dt = np.dtype(fields)
        data = np.fromfile(f, dtype=dt, count=vertex_count)
    return (
        data["x"].astype(np.float32),
        data["y"].astype(np.float32),
        data["z"].astype(np.float32),
        data["opacity"].astype(np.float32),
    )


def build_variant(name: str, cfg: dict):
    x, y, z, op_logit = load_ply_xyz_opacity(cfg["ply"])
    opacity = 1.0 / (1.0 + np.exp(-np.clip(op_logit, -12.0, 12.0)))

    ow, oh = cfg["out_w"], cfg["out_h"]
    sx = ow / cfg["in_w"]
    sy = oh / cfg["in_h"]
    fx = cfg["fx"] * sx
    fy = cfg["fx"] * sy
    cx = ow * 0.5
    cy = oh * 0.5

    valid = (z > 1.5) & (z < 120.0) & (opacity > 0.28)
    xv, yv, zv = x[valid], y[valid], z[valid]

    px = np.round(fx * (xv / zv) + cx).astype(np.int32)
    py = np.round(fy * (yv / zv) + cy).astype(np.int32)
    in_bounds = (px >= 0) & (px < ow) & (py >= 0) & (py < oh)
    px, py, zv = px[in_bounds], py[in_bounds], zv[in_bounds]

    zbuf = np.full((oh, ow), 999.0, dtype=np.float32)
    np.minimum.at(zbuf, (py, px), zv)

    # Close single-pixel inter-splat gaps cleanly
    z_min3 = np.array(Image.fromarray(np.clip(zbuf, 0.0, 200.0)).filter(ImageFilter.MinFilter(3)), dtype=np.float32)
    zbuf_filled = np.where(zbuf > 180.0, z_min3, np.minimum(zbuf, z_min3 + 0.35))

    v_grid = (np.arange(oh, dtype=np.float32)[:, None] + 0.5) / oh
    # Foreground occluder mask: lower zone + strictly closer than fg_z_thresh
    occ_raw = (v_grid >= cfg["min_v"]) & (zbuf_filled < cfg["fg_z_thresh"])

    # Gentle morphological smoothing (1px close to eliminate pinholes inside sign/pine, 0.7px anti-alias)
    occ_u8 = (occ_raw.astype(np.uint8)) * 255
    occ_closed = np.array(
        Image.fromarray(occ_u8).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(3)),
        dtype=np.uint8,
    )
    occ_mask = occ_closed > 128

    # Soft top edge fade right along min_v boundary so no horizontal cutoff line ever appears
    v_fade = np.clip((v_grid - cfg["min_v"]) / 0.03, 0.0, 1.0)
    mask_u8 = np.clip(occ_mask.astype(np.float32) * v_fade * 255.0, 0, 255).astype(np.uint8)
    mask_smooth = np.array(Image.fromarray(mask_u8).filter(ImageFilter.GaussianBlur(radius=0.6)), dtype=np.uint8)

    # Dilate occluder depth outward 5px so boundary vertices never stretch across depth jumps!
    occ_depth = np.where(occ_mask, np.clip(zbuf_filled, DEPTH_MIN, DEPTH_MAX), 255.0).astype(np.float32)
    d_img = Image.fromarray(occ_depth)
    for _ in range(5):
        d_img = d_img.filter(ImageFilter.MinFilter(3))
    dilated_depth = np.array(d_img, dtype=np.float32)
    dilated_depth = np.where(dilated_depth > 200.0, DEPTH_MAX, np.clip(dilated_depth, DEPTH_MIN, DEPTH_MAX))

    depth_u8 = np.clip(
        np.round((dilated_depth - DEPTH_MIN) / (DEPTH_MAX - DEPTH_MIN) * 255.0), 0, 255
    ).astype(np.uint8)

    out_rgb = np.stack([depth_u8, mask_smooth, np.zeros_like(depth_u8)], axis=-1)
    out_path = os.path.join(ENV_OUT_DIR, f"fg_occ_{name}.png")
    Image.fromarray(out_rgb, mode="RGB").save(out_path, optimize=True)
    kb = os.path.getsize(out_path) / 1024.0
    print(f"[{name}] Saved {out_path} ({ow}x{oh}, {kb:.1f} KB), fg coverage={occ_mask.mean()*100:.1f}%")

    # Save visual QA overlay on top of master image
    master = Image.open(cfg["img"]).convert("RGB").resize((ow, oh), Image.Resampling.LANCZOS)
    m_arr = np.array(master, dtype=np.float32)
    alpha = (mask_smooth.astype(np.float32) / 255.0)[..., None]
    tint = np.array([40.0, 210.0, 235.0], dtype=np.float32)
    qa = np.clip(m_arr * (1.0 - alpha * 0.42) + tint * (alpha * 0.42), 0, 255).astype(np.uint8)
    qa_path = os.path.join(SCRATCH_ROOT, f"fg_occ_{name}_qa.png")
    Image.fromarray(qa).save(qa_path)


if __name__ == "__main__":
    for k, c in CONFIGS.items():
        build_variant(k, c)

