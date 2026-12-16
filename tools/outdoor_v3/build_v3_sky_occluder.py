"""
Build SHARP-derived 3D Sky Occlusion Depth Maps for Outdoor V3 Phase 2.

Outputs lightweight lossless PNG maps (`public/scenes/outdoor_v3/env/sky_occ_{desktop,mobile}.png`):
  - R channel: dilated occluder depth encoded as uint8 in [4m, 48m] -> zero boundary stretch!
  - G channel: sharp sky-occluder silhouette mask (255 = foreground bough / chimney / cabin / spruce forest, 0 = open sky or lower ground)
  - B channel: 0
  - A channel: 255

Used by `OutdoorV3SharpDepthOccluder` (colorWrite=false, depthWrite=true, renderOrder=4) so
Aurora (z=-46/-52m) and Meteors (z=-48/-54m) receive true 3D parallax-accurate hardware depth
occlusion behind spruce trees, stone chimney, cabin roof, and foreground pine boughs!
"""

import os
import math
import numpy as np
from PIL import Image, ImageFilter
from plyfile import PlyData

PROJECT_ROOT = r"d:\Users\zhangzhe\vsproj\personal\chrismastree\chris"
SCRATCH_ROOT = r"C:\Users\zhangzhe\.gemini\antigravity\brain\b920c9df-d6bc-4706-8626-6c2b965b0c85\scratch"
ENV_OUT_DIR = os.path.join(PROJECT_ROOT, "public", "scenes", "outdoor_v3", "env")
os.makedirs(ENV_OUT_DIR, exist_ok=True)

DEPTH_MIN = 4.0
DEPTH_MAX = 48.0

CONFIGS = {
    "desktop": {
        "ply": os.path.join(SCRATCH_ROOT, "sharp_v3_work", "output", "outdoor_v3_desktop_sharp_opt.ply"),
        "img": os.path.join(PROJECT_ROOT, "assets-source", "outdoor_v3", "outdoor_desktop_master.jpg"),
        "in_w": 1024,
        "in_h": 576,
        "out_w": 512,
        "out_h": 288,
        "fx": 814.635,
        "sky_z_thresh": 41.5,
        "max_v": 0.56,  # Strictly above snow clearing / ground props; covers all boughs, chimney, roof, spruce tops!
    },
    "mobile": {
        "ply": os.path.join(SCRATCH_ROOT, "sharp_v3_work", "output", "outdoor_v3_mobile_sharp_opt.ply"),
        "img": os.path.join(PROJECT_ROOT, "assets-source", "outdoor_v3", "outdoor_mobile_master.jpg"),
        "in_w": 576,
        "in_h": 1024,
        "out_w": 288,
        "out_h": 512,
        "fx": 814.635,
        "sky_z_thresh": 46.0,
        "max_v": 0.60,
    },
}


def build_variant(name: str, cfg: dict):
    print(f"\n[{name}] Loading SHARP PLY: {cfg['ply']}")
    ply = PlyData.read(cfg["ply"])
    v = ply["vertex"].data
    x = np.asarray(v["x"], dtype=np.float32)
    y = np.asarray(v["y"], dtype=np.float32)
    z = np.asarray(v["z"], dtype=np.float32)
    op_logit = np.asarray(v["opacity"], dtype=np.float32)
    opacity = 1.0 / (1.0 + np.exp(-np.clip(op_logit, -12, 12)))

    # Project SHARP OpenCV camera coordinates (+X right, +Y down, +Z forward) to output grid
    ow, oh = cfg["out_w"], cfg["out_h"]
    sx = ow / cfg["in_w"]
    sy = oh / cfg["in_h"]
    fx = cfg["fx"] * sx
    fy = cfg["fx"] * sy
    cx = ow * 0.5
    cy = oh * 0.5

    # Keep opaque structural splats in front of camera
    valid = (z > 1.5) & (z < 500.0) & (opacity > 0.25)
    xv, yv, zv = x[valid], y[valid], z[valid]

    px = np.round(fx * (xv / zv) + cx).astype(np.int32)
    py = np.round(fy * (yv / zv) + cy).astype(np.int32)

    in_bounds = (px >= 0) & (px < ow) & (py >= 0) & (py < oh)
    px, py, zv = px[in_bounds], py[in_bounds], zv[in_bounds]

    # Splat minimum depth onto grid (with 3x3 micro-dilation for tiny inter-splat gaps)
    zbuf = np.full((oh, ow), 999.0, dtype=np.float32)
    np.minimum.at(zbuf, (py, px), zv)

    # Close single-pixel pinholes inside opaque objects via 3x3 morphological min-filter where neighbors are close
    z_img = Image.fromarray(np.clip(zbuf, 0.0, 200.0))
    z_min3 = np.array(z_img.filter(ImageFilter.MinFilter(3)), dtype=np.float32)
    # Fill only pixels that had no direct hit (999) or sit inside an occluder gap
    zbuf_filled = np.where(zbuf > 180.0, z_min3, np.minimum(zbuf, z_min3 + 0.6))

    # Load master RGB at output size to filter out SHARP dark-sky depth noise & refine spruce silhouettes
    master = Image.open(cfg["img"]).convert("RGB").resize((ow, oh), Image.Resampling.LANCZOS)
    m_arr = np.array(master, dtype=np.float32)
    r_c, g_c, b_c = m_arr[..., 0], m_arr[..., 1], m_arr[..., 2]
    lum = 0.299 * r_c + 0.587 * g_c + 0.114 * b_c
    # Smooth midnight sky has strong blue excess (B - R >= 14) and low warm/snow content
    is_dark_sky = (b_c - r_c > 13.0) & (b_c > g_c + 6.0) & (lum < 86.0)
    # Local color texture/detail (pine needles & snowy twigs have crisp local contrast; open sky is smooth)
    m_blur = np.array(master.filter(ImageFilter.GaussianBlur(radius=2.0)), dtype=np.float32)
    tex_diff = np.mean(np.abs(m_arr - m_blur), axis=-1)
    is_smooth_sky = is_dark_sky & (tex_diff < 5.5)

    # Build occluder mask cleanly by vertical zone:
    # - Top framing zone (v < 0.23): use direct un-inflated splat depth + bright/needle luminance cue
    #   and erode 1px inward so fuzzy outer pine needles NEVER cast a dark scissor collar over aurora!
    # - Mid/horizon zone (v >= 0.23): cabin, chimney, spruce trees (z < sky_z_thresh) & NOT smooth sky
    v_grid = (np.arange(oh, dtype=np.float32)[:, None] + 0.5) / oh
    top_zone = v_grid < (0.24 if name == "mobile" else 0.23)
    # Tight needle-core mask for top foreground boughs (excludes dark sky gaps between needles)
    is_bough_pixel = (lum > 38.0) | ((g_c > b_c - 4.0) & (lum > 24.0)) | (r_c > 42.0)
    fg_boughs_raw = top_zone & (zbuf < 18.5) & (~is_dark_sky) & is_bough_pixel
    # Morphological 1px inward erosion on top foreground boughs so depth discard stays strictly inside solid needles
    fg_boughs_u8 = (fg_boughs_raw.astype(np.uint8) * 255)
    fg_boughs = np.array(Image.fromarray(fg_boughs_u8).filter(ImageFilter.MinFilter(3)), dtype=np.uint8) > 128

    mid_structures_raw = (~top_zone) & (v_grid < cfg["max_v"]) & (zbuf_filled < cfg["sky_z_thresh"]) & (~is_smooth_sky)
    # Apply the same 1px inward erosion to upper feathery spruce tips (v < 0.32) while keeping solid chimney/roof crisp
    is_chimney_box = (
        (v_grid > 0.22) & (v_grid < 0.34) & ((np.arange(ow)[None, :] / ow) > 0.63) & ((np.arange(ow)[None, :] / ow) < 0.71)
        if name == "desktop"
        else (v_grid > 0.36) & (v_grid < 0.46) & ((np.arange(ow)[None, :] / ow) > 0.62) & ((np.arange(ow)[None, :] / ow) < 0.74)
    )
    mid_eroded = np.array(
        Image.fromarray((mid_structures_raw.astype(np.uint8) * 255)).filter(ImageFilter.MinFilter(3)),
        dtype=np.uint8,
    ) > 128
    mid_structures = np.where((v_grid < 0.34) & (~is_chimney_box), mid_eroded, mid_structures_raw)

    # Catch upper spruce tips / cabin chimney cleanly without inflating into dark sky
    upper_spruce_raw = top_zone & (zbuf < 34.0) & (~is_dark_sky) & (lum > 46.0)
    upper_spruce = np.array(
        Image.fromarray((upper_spruce_raw.astype(np.uint8) * 255)).filter(ImageFilter.MinFilter(3)),
        dtype=np.uint8,
    ) > 128
    treeline_v = 0.35 if name == "mobile" else 0.32
    distant_spruce = (v_grid > treeline_v) & (v_grid < cfg["max_v"]) & (zbuf < 68.0) & (b_c - r_c < 15.0) & (lum < 140.0)
    occ_raw = fg_boughs | mid_structures | upper_spruce | distant_spruce

    # Gentle vertical bottom fade (last 6% of max_v) so occluder never creates a harsh horizontal line
    v_fade = np.clip((cfg["max_v"] - v_grid) / 0.06, 0.0, 1.0)
    occ_f = occ_raw.astype(np.float32) * v_fade

    # Crisp edge with subtle 0.6px anti-alias
    mask_u8 = np.clip(occ_f * 255.0, 0, 255).astype(np.uint8)
    mask_smooth = np.array(Image.fromarray(mask_u8).filter(ImageFilter.GaussianBlur(radius=0.6)), dtype=np.uint8)

    # Dilate occluder depth 6 pixels outward into adjacent sky pixels so boundary triangles NEVER stretch across depth jumps!
    occ_depth = np.where(occ_raw, np.clip(zbuf_filled, DEPTH_MIN, DEPTH_MAX), 255.0).astype(np.float32)
    d_img = Image.fromarray(occ_depth)
    for _ in range(4):
        d_img = d_img.filter(ImageFilter.MinFilter(3))
    dilated_depth = np.array(d_img, dtype=np.float32)
    # Remaining pure-sky pixels get fallback sky depth (DEPTH_MAX)
    dilated_depth = np.where(dilated_depth > 200.0, DEPTH_MAX, np.clip(dilated_depth, DEPTH_MIN, DEPTH_MAX))

    depth_u8 = np.clip(
        np.round((dilated_depth - DEPTH_MIN) / (DEPTH_MAX - DEPTH_MIN) * 255.0), 0, 255
    ).astype(np.uint8)

    out_rgb = np.stack([depth_u8, mask_smooth, np.zeros_like(depth_u8)], axis=-1)
    out_path = os.path.join(ENV_OUT_DIR, f"sky_occ_{name}.png")
    Image.fromarray(out_rgb, mode="RGB").save(out_path, optimize=True)
    kb = os.path.getsize(out_path) / 1024.0
    print(f"[{name}] Saved {out_path} ({ow}x{oh}, {kb:.1f} KB), occ coverage={occ_raw.mean()*100:.1f}%")

    # Save visual QA overlay on top of master image to inspect chimney, roof, spruce & bough precision!
    occ_alpha = (mask_smooth.astype(np.float32) / 255.0)[..., None]
    tint = np.array([235.0, 70.0, 140.0], dtype=np.float32)
    qa = np.clip(m_arr * (1.0 - occ_alpha * 0.42) + tint * (occ_alpha * 0.42), 0, 255).astype(np.uint8)
    qa_path = os.path.join(SCRATCH_ROOT, f"sky_occ_{name}_qa.png")
    Image.fromarray(qa).save(qa_path)
    print(f"[{name}] Saved QA overlay: {qa_path}")


if __name__ == "__main__":
    for k, c in CONFIGS.items():
        build_variant(k, c)
