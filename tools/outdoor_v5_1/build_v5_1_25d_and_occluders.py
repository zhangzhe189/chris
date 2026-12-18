"""
Builds all Outdoor V5.1 2.5D Fallback Plates + SHARP Sky Occluders + SHARP Foreground Prop Occluders
from the newly reconstructed Outdoor V5.1 SHARP point clouds & finalized V5.1 pure masters.

Outputs strictly under `public/scenes/outdoor_v5_1/` (preserving `outdoor_v3/` 100% intact for rollback):
  - `25d/outdoor_{desktop,mobile}_{hd,lite,fg}.webp` + `25d/manifest.json`
  - `env/sky_occ_{desktop,mobile}.png`
  - `env/fg_occ_{desktop,mobile}.png`
"""
import json
import os
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

REPO_ROOT = Path(r"d:\Users\zhangzhe\vsproj\personal\chrismastree\chris")
SRC_DIR = REPO_ROOT / "assets-source" / "outdoor_v5_1"
SHARP_OUT = Path(r"C:\Users\zhangzhe\.gemini\antigravity\brain\b920c9df-d6bc-4706-8626-6c2b965b0c85\scratch\sharp_v5_1_work\output")
QA_DIR = Path(r"C:\Users\zhangzhe\.gemini\antigravity\brain\b920c9df-d6bc-4706-8626-6c2b965b0c85\scratch\v5_1_calib")
OUT_25D = REPO_ROOT / "public" / "scenes" / "outdoor_v5_1" / "25d"
OUT_ENV = REPO_ROOT / "public" / "scenes" / "outdoor_v5_1" / "env"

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


def load_ply_xyz_opacity(ply_path: Path):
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


def upscale_with_subtle_sharpen(img: Image.Image, target_size: tuple[int, int]) -> Image.Image:
    up = img.resize(target_size, Image.Resampling.LANCZOS)
    return up.filter(ImageFilter.UnsharpMask(radius=1.15, percent=52, threshold=4))


def extract_25d_fg_cutout(img: Image.Image, x, y, z, op, meta: dict, variant: str) -> Image.Image:
    w, h = img.size
    f_px = float(meta["focalLengthPx"])
    tree_z = float((meta.get("regions3D", {}).get("tree_clearing_center") or {}).get("depthMeters", 12.0))
    z_cutoff = max(2.8, tree_z * 0.74)
    bough_z_cutoff = max(4.0, tree_z * 0.92)

    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / float(w)
    v_n = yy / float(h)

    def make_zone_hits(z_max):
        sel = (z > 0.2) & (z < z_max) & (op > 0.22)
        px_s = np.round((x[sel] / z[sel]) * f_px + w * 0.5).astype(np.int32)
        py_s = np.round((y[sel] / z[sel]) * f_px + h * 0.5).astype(np.int32)
        inb_s = (px_s >= 0) & (px_s < w) & (py_s >= 0) & (py_s < h)
        grid = np.zeros((h, w), dtype=np.float32)
        grid[py_s[inb_s], px_s[inb_s]] = 1.0
        return grid

    near_hits_raw = make_zone_hits(z_cutoff)
    near_hits_img = Image.fromarray((near_hits_raw * 255.0).astype(np.uint8), mode="L")
    near_hits_img = near_hits_img.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.MinFilter(5))
    near_hits = np.asarray(near_hits_img, dtype=np.float32) / 255.0
    bough_hits = make_zone_hits(bough_z_cutoff)

    def smoothstep(e0, e1, val):
        t = np.clip((val - e0) / (e1 - e0), 0.0, 1.0)
        return t * t * (3.0 - 2.0 * t)

    if variant == "desktop":
        m_tl = (1.0 - smoothstep(0.24, 0.30, u)) * (1.0 - smoothstep(0.32, 0.42, v_n)) * bough_hits
        m_tr = smoothstep(0.64, 0.70, u) * (1.0 - smoothstep(0.28, 0.38, v_n)) * bough_hits
        m_bl = (1.0 - smoothstep(0.21, 0.26, u)) * smoothstep(0.76, 0.81, v_n) * near_hits
        m_br = smoothstep(0.62, 0.67, u) * smoothstep(0.56, 0.64, v_n) * near_hits
    else:
        m_tl = (1.0 - smoothstep(0.40, 0.47, u)) * (1.0 - smoothstep(0.26, 0.32, v_n)) * bough_hits
        m_tr = smoothstep(0.52, 0.58, u) * (1.0 - smoothstep(0.18, 0.25, v_n)) * bough_hits
        m_bl = (1.0 - smoothstep(0.30, 0.36, u)) * smoothstep(0.77, 0.81, v_n) * near_hits
        m_br = smoothstep(0.62, 0.68, u) * smoothstep(0.63, 0.70, v_n) * near_hits

    combined = np.clip(np.maximum.reduce([m_tl, m_tr, m_bl, m_br]) * 255.0, 0, 255).astype(np.uint8)
    mask_img = Image.fromarray(combined, mode="L")
    mask_img = mask_img.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(radius=2.0))

    rgba = img.convert("RGBA")
    rgba.putalpha(mask_img)
    return rgba


def build_sky_occluder(img: Image.Image, x, y, z, op, meta: dict, variant: str):
    DEPTH_MIN, DEPTH_MAX = 4.0, 48.0
    in_w, in_h = meta["inputSize"]
    ow, oh = (288, 512) if variant == "mobile" else (512, 288)
    f_px = float(meta["focalLengthPx"])
    fx = f_px * (ow / in_w)
    fy = f_px * (oh / in_h)
    cx, cy = ow * 0.5, oh * 0.5

    # Derive sky threshold cleanly relative to spruce/chimney depth in this SHARP point cloud
    chimney_z = float((meta.get("regions3D", {}).get("cabin_chimney_top") or {}).get("depthMeters", 30.0 if variant == "mobile" else 25.0))
    sky_z_thresh = max(41.5, chimney_z * 1.48) if variant == "desktop" else max(46.0, chimney_z * 1.38)
    max_v = 0.60 if variant == "mobile" else 0.56

    valid = (z > 1.5) & (z < 500.0) & (op > 0.25)
    xv, yv, zv = x[valid], y[valid], z[valid]
    px = np.round(fx * (xv / zv) + cx).astype(np.int32)
    py = np.round(fy * (yv / zv) + cy).astype(np.int32)
    inb = (px >= 0) & (px < ow) & (py >= 0) & (py < oh)
    px, py, zv = px[inb], py[inb], zv[inb]

    zbuf = np.full((oh, ow), 999.0, dtype=np.float32)
    np.minimum.at(zbuf, (py, px), zv)
    z_min3 = np.array(Image.fromarray(np.clip(zbuf, 0.0, 200.0)).filter(ImageFilter.MinFilter(3)), dtype=np.float32)
    zbuf_filled = np.where(zbuf > 180.0, z_min3, np.minimum(zbuf, z_min3 + 0.6))

    master = img.resize((ow, oh), Image.Resampling.LANCZOS)
    m_arr = np.array(master, dtype=np.float32)
    r_c, g_c, b_c = m_arr[..., 0], m_arr[..., 1], m_arr[..., 2]
    lum = 0.299 * r_c + 0.587 * g_c + 0.114 * b_c
    is_dark_sky = (b_c - r_c > 13.0) & (b_c > g_c + 6.0) & (lum < 86.0)
    m_blur = np.array(master.filter(ImageFilter.GaussianBlur(radius=2.0)), dtype=np.float32)
    tex_diff = np.mean(np.abs(m_arr - m_blur), axis=-1)
    is_smooth_sky = is_dark_sky & (tex_diff < 5.5)

    v_grid = (np.arange(oh, dtype=np.float32)[:, None] + 0.5) / oh
    top_zone = v_grid < (0.24 if variant == "mobile" else 0.23)
    is_bough_pixel = (lum > 38.0) | ((g_c > b_c - 4.0) & (lum > 24.0)) | (r_c > 42.0)
    fg_boughs_raw = top_zone & (zbuf < 18.5) & (~is_dark_sky) & is_bough_pixel
    fg_boughs = np.array(Image.fromarray((fg_boughs_raw.astype(np.uint8) * 255)).filter(ImageFilter.MinFilter(3)), dtype=np.uint8) > 128

    mid_structures_raw = (~top_zone) & (v_grid < max_v) & (zbuf_filled < sky_z_thresh) & (~is_smooth_sky)
    is_chimney_box = (
        (v_grid > 0.22) & (v_grid < 0.34) & ((np.arange(ow)[None, :] / ow) > 0.63) & ((np.arange(ow)[None, :] / ow) < 0.71)
        if variant == "desktop"
        else (v_grid > 0.36) & (v_grid < 0.46) & ((np.arange(ow)[None, :] / ow) > 0.62) & ((np.arange(ow)[None, :] / ow) < 0.74)
    )
    mid_eroded = np.array(Image.fromarray((mid_structures_raw.astype(np.uint8) * 255)).filter(ImageFilter.MinFilter(3)), dtype=np.uint8) > 128
    mid_structures = np.where((v_grid < 0.34) & (~is_chimney_box), mid_eroded, mid_structures_raw)

    upper_spruce_raw = top_zone & (zbuf < 34.0) & (~is_dark_sky) & (lum > 46.0)
    upper_spruce = np.array(Image.fromarray((upper_spruce_raw.astype(np.uint8) * 255)).filter(ImageFilter.MinFilter(3)), dtype=np.uint8) > 128
    treeline_v = 0.35 if variant == "mobile" else 0.32
    distant_spruce = (v_grid > treeline_v) & (v_grid < max_v) & (zbuf < 68.0) & (b_c - r_c < 15.0) & (lum < 140.0)
    occ_raw = fg_boughs | mid_structures | upper_spruce | distant_spruce

    v_fade = np.clip((max_v - v_grid) / 0.06, 0.0, 1.0)
    mask_u8 = np.clip(occ_raw.astype(np.float32) * v_fade * 255.0, 0, 255).astype(np.uint8)
    mask_smooth = np.array(Image.fromarray(mask_u8).filter(ImageFilter.GaussianBlur(radius=0.6)), dtype=np.uint8)

    occ_depth = np.where(occ_raw, np.clip(zbuf_filled, DEPTH_MIN, DEPTH_MAX), 255.0).astype(np.float32)
    d_img = Image.fromarray(occ_depth)
    for _ in range(4):
        d_img = d_img.filter(ImageFilter.MinFilter(3))
    dilated_depth = np.array(d_img, dtype=np.float32)
    dilated_depth = np.where(dilated_depth > 200.0, DEPTH_MAX, np.clip(dilated_depth, DEPTH_MIN, DEPTH_MAX))
    depth_u8 = np.clip(np.round((dilated_depth - DEPTH_MIN) / (DEPTH_MAX - DEPTH_MIN) * 255.0), 0, 255).astype(np.uint8)

    out_rgb = np.stack([depth_u8, mask_smooth, np.zeros_like(depth_u8)], axis=-1)
    out_path = OUT_ENV / f"sky_occ_{variant}.png"
    Image.fromarray(out_rgb, mode="RGB").save(out_path, optimize=True)
    print(f"[SKY-OCC-V5.1:{variant}] Saved {out_path.name} ({os.path.getsize(out_path)/1024:.1f} KB, sky_z_thresh={sky_z_thresh:.1f}m, cov={occ_raw.mean()*100:.1f}%)")

    occ_alpha = (mask_smooth.astype(np.float32) / 255.0)[..., None]
    tint = np.array([235.0, 70.0, 140.0], dtype=np.float32)
    qa = np.clip(m_arr * (1.0 - occ_alpha * 0.42) + tint * (occ_alpha * 0.42), 0, 255).astype(np.uint8)
    Image.fromarray(qa).save(QA_DIR / f"sky_occ_{variant}_qa.png")


def build_fg_occluder(img: Image.Image, x, y, z, op, meta: dict, variant: str):
    DEPTH_MIN, DEPTH_MAX = 3.5, 16.0
    in_w, in_h = meta["inputSize"]
    ow, oh = (288, 512) if variant == "mobile" else (512, 288)
    f_px = float(meta["focalLengthPx"])
    fx = f_px * (ow / in_w)
    fy = f_px * (oh / in_h)
    cx, cy = ow * 0.5, oh * 0.5

    # Dynamically place fg_z_thresh strictly between foreground sign/pine and midground snowman/sled pad!
    pad_z = float((meta.get("regions3D", {}).get("snowman_sled_pad") or {}).get("depthMeters", 16.0 if variant == "mobile" else 12.4))
    sign_z = float((meta.get("regions3D", {}).get("fg_right_sign") or {}).get("depthMeters", 7.1 if variant == "mobile" else 6.6))
    fg_z_thresh = min(pad_z - 1.35, max(sign_z + 2.4, pad_z * 0.85))
    min_v = 0.56 if variant == "mobile" else 0.54

    valid = (z > 1.5) & (z < 120.0) & (op > 0.28)
    xv, yv, zv = x[valid], y[valid], z[valid]
    px = np.round(fx * (xv / zv) + cx).astype(np.int32)
    py = np.round(fy * (yv / zv) + cy).astype(np.int32)
    inb = (px >= 0) & (px < ow) & (py >= 0) & (py < oh)
    px, py, zv = px[inb], py[inb], zv[inb]

    zbuf = np.full((oh, ow), 999.0, dtype=np.float32)
    np.minimum.at(zbuf, (py, px), zv)
    z_min3 = np.array(Image.fromarray(np.clip(zbuf, 0.0, 200.0)).filter(ImageFilter.MinFilter(3)), dtype=np.float32)
    zbuf_filled = np.where(zbuf > 180.0, z_min3, np.minimum(zbuf, z_min3 + 0.35))

    v_grid = (np.arange(oh, dtype=np.float32)[:, None] + 0.5) / oh
    occ_raw = (v_grid >= min_v) & (zbuf_filled < fg_z_thresh)
    occ_closed = np.array(Image.fromarray((occ_raw.astype(np.uint8) * 255)).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(3)), dtype=np.uint8)
    occ_mask = occ_closed > 128

    v_fade = np.clip((v_grid - min_v) / 0.03, 0.0, 1.0)
    mask_u8 = np.clip(occ_mask.astype(np.float32) * v_fade * 255.0, 0, 255).astype(np.uint8)
    mask_smooth = np.array(Image.fromarray(mask_u8).filter(ImageFilter.GaussianBlur(radius=0.6)), dtype=np.uint8)

    occ_depth = np.where(occ_mask, np.clip(zbuf_filled, DEPTH_MIN, DEPTH_MAX), 255.0).astype(np.float32)
    d_img = Image.fromarray(occ_depth)
    for _ in range(5):
        d_img = d_img.filter(ImageFilter.MinFilter(3))
    dilated_depth = np.array(d_img, dtype=np.float32)
    dilated_depth = np.where(dilated_depth > 200.0, DEPTH_MAX, np.clip(dilated_depth, DEPTH_MIN, DEPTH_MAX))
    depth_u8 = np.clip(np.round((dilated_depth - DEPTH_MIN) / (DEPTH_MAX - DEPTH_MIN) * 255.0), 0, 255).astype(np.uint8)

    out_rgb = np.stack([depth_u8, mask_smooth, np.zeros_like(depth_u8)], axis=-1)
    out_path = OUT_ENV / f"fg_occ_{variant}.png"
    Image.fromarray(out_rgb, mode="RGB").save(out_path, optimize=True)
    print(f"[FG-OCC-V5.1:{variant}] Saved {out_path.name} ({os.path.getsize(out_path)/1024:.1f} KB, fg_z_thresh={fg_z_thresh:.2f}m vs pad={pad_z:.2f}m, cov={occ_mask.mean()*100:.1f}%)")

    master = img.resize((ow, oh), Image.Resampling.LANCZOS)
    m_arr = np.array(master, dtype=np.float32)
    alpha = (mask_smooth.astype(np.float32) / 255.0)[..., None]
    tint = np.array([40.0, 210.0, 235.0], dtype=np.float32)
    qa = np.clip(m_arr * (1.0 - alpha * 0.42) + tint * (alpha * 0.42), 0, 255).astype(np.uint8)
    Image.fromarray(qa).save(QA_DIR / f"fg_occ_{variant}_qa.png")


def main():
    OUT_25D.mkdir(parents=True, exist_ok=True)
    OUT_ENV.mkdir(parents=True, exist_ok=True)
    QA_DIR.mkdir(parents=True, exist_ok=True)

    files_kb = {}
    specs = [
        ("desktop", SRC_DIR / "outdoor_desktop_master.jpg", (1792, 1008)),
        ("mobile", SRC_DIR / "outdoor_mobile_master.jpg", (1008, 1792)),
    ]

    for variant, src_path, hd_size in specs:
        img = Image.open(src_path).convert("RGB")
        hd_img = upscale_with_subtle_sharpen(img, hd_size)
        hd_path = OUT_25D / f"outdoor_{variant}_hd.webp"
        lite_path = OUT_25D / f"outdoor_{variant}_lite.webp"
        fg_path = OUT_25D / f"outdoor_{variant}_fg.webp"

        hd_img.save(hd_path, format="WEBP", quality=92, method=5)
        img.save(lite_path, format="WEBP", quality=86, method=5)

        meta_path = SHARP_OUT / f"outdoor_v5_1_{variant}_meta.json"
        ply_path = SHARP_OUT / f"outdoor_v5_1_{variant}_sharp_opt.ply"
        with open(meta_path, "r", encoding="utf-8") as f:
            meta = json.load(f)

        x, y, z, op_logit = load_ply_xyz_opacity(ply_path)
        op = 1.0 / (1.0 + np.exp(-np.clip(op_logit, -20.0, 20.0)))

        fg_img = extract_25d_fg_cutout(img, x, y, z, op, meta, variant=variant)
        fg_img.save(fg_path, format="WEBP", quality=88, method=5)

        for p in (hd_path, lite_path, fg_path):
            kb = round(os.path.getsize(p) / 1024.0, 1)
            files_kb[p.name] = kb
            print(f"[2.5D-V5.1:{variant}] Wrote {p.name} ({kb} KB)")

        build_sky_occluder(img, x, y, z, op, meta, variant=variant)
        build_fg_occluder(img, x, y, z, op, meta, variant=variant)

    manifest = {
        "edition": "outdoor-v5.1-25d-fallback",
        "filesKB": files_kb,
        "desktopActiveKB": round(files_kb["outdoor_desktop_hd.webp"] + files_kb["outdoor_desktop_fg.webp"], 1),
        "mobileActiveKB": round(files_kb["outdoor_mobile_hd.webp"] + files_kb["outdoor_mobile_fg.webp"], 1),
    }
    with open(OUT_25D / "manifest.json", "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print("\n[2.5D-V5.1] Manifest:", json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
