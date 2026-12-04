"""
Prepares the Outdoor V2 2.5D Comparison Assets directly from the two untouched uploaded masters:
  - `public/scenes/outdoor_v2/25d/outdoor_desktop_hd.webp`   (1792x1008 Lanczos sharpened HD)
  - `public/scenes/outdoor_v2/25d/outdoor_desktop_lite.webp` (1024x576 native WebP)
  - `public/scenes/outdoor_v2/25d/outdoor_desktop_fg.webp`   (1024x576 RGBA foreground parallax cutout from SHARP depth)
  - `public/scenes/outdoor_v2/25d/outdoor_mobile_hd.webp`    (1008x1792 Lanczos sharpened HD)
  - `public/scenes/outdoor_v2/25d/outdoor_mobile_lite.webp`  (576x1024 native WebP)
  - `public/scenes/outdoor_v2/25d/outdoor_mobile_fg.webp`    (576x1024 RGBA foreground parallax cutout from SHARP depth)
  - `public/scenes/outdoor_v2/25d/manifest.json`
"""
import json
import os
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter
from plyfile import PlyData

REPO_ROOT = Path(r"d:\Users\zhangzhe\vsproj\personal\chrismastree\chris")
SRC_DIR = REPO_ROOT / "assets-source" / "outdoor_v2"
SHARP_OUT = Path(r"C:\Users\zhangzhe\.gemini\antigravity\brain\d8d84173-2197-4143-b9fd-a66b1f13a250\scratch\sharp_work\output")
OUT_25D = REPO_ROOT / "public" / "scenes" / "outdoor_v2" / "25d"


def upscale_with_subtle_sharpen(img: Image.Image, target_size: tuple[int, int]) -> Image.Image:
    up = img.resize(target_size, Image.Resampling.LANCZOS)
    # Restrained edge-safe unsharp mask preserving exact color/mood without white halo ringing
    return up.filter(ImageFilter.UnsharpMask(radius=1.15, percent=52, threshold=4))


def extract_foreground_cutout(
    img: Image.Image,
    ply_path: Path,
    meta: dict,
    z_cutoff: float,
    variant: str,
) -> Image.Image:
    """
    Projects SHARP 3D Gaussians back onto image pixels to build a clean foreground depth mask
    (framing top spruce boughs, left antique lantern + fence post, lower-right frosted holly berries)
    so the 2.5D edition places the real-time 3D particle Christmas tree genuinely BEHIND foreground objects!
    """
    w, h = img.size
    f_px = float(meta["focalLengthPx"])
    ply = PlyData.read(str(ply_path))
    v = ply["vertex"].data
    x = np.asarray(v["x"], dtype=np.float32)
    y = np.asarray(v["y"], dtype=np.float32)
    z = np.asarray(v["z"], dtype=np.float32)
    op = 1.0 / (1.0 + np.exp(-np.clip(np.asarray(v["opacity"], dtype=np.float32), -20.0, 20.0)))

    # Separate z thresholds per framing region (top-right framing spruce sits slightly deeper than left lantern!)
    # Smoothly feather the bottom snow mask horizontally so there is ZERO straight vertical rectangle edge!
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

    near_hits = make_zone_hits(z_cutoff)
    bough_hits = make_zone_hits(16.0 if variant == "desktop" else 12.0)

    def smoothstep(e0, e1, val):
        t = np.clip((val - e0) / (e1 - e0), 0.0, 1.0)
        return t * t * (3.0 - 2.0 * t)

    if variant == "desktop":
        m_tl = (1.0 - smoothstep(0.20, 0.28, u)) * (1.0 - smoothstep(0.42, 0.50, v_n)) * bough_hits
        m_tr = smoothstep(0.84, 0.90, u) * (1.0 - smoothstep(0.46, 0.56, v_n)) * bough_hits
        m_bl = (1.0 - smoothstep(0.20, 0.30, u)) * smoothstep(0.46, 0.54, v_n) * near_hits
        m_br = smoothstep(0.76, 0.86, u) * smoothstep(0.68, 0.78, v_n) * near_hits
    else:
        m_tl = (1.0 - smoothstep(0.28, 0.38, u)) * (1.0 - smoothstep(0.30, 0.38, v_n)) * bough_hits
        m_tr = smoothstep(0.74, 0.82, u) * (1.0 - smoothstep(0.40, 0.50, v_n)) * bough_hits
        m_bl = (1.0 - smoothstep(0.26, 0.42, u)) * smoothstep(0.56, 0.64, v_n) * near_hits
        m_br = smoothstep(0.54, 0.70, u) * smoothstep(0.74, 0.84, v_n) * near_hits

    combined = np.clip(np.maximum.reduce([m_tl, m_tr, m_bl, m_br]) * 255.0, 0, 255).astype(np.uint8)
    mask_img = Image.fromarray(combined, mode="L")
    mask_img = mask_img.filter(ImageFilter.MaxFilter(5))
    mask_img = mask_img.filter(ImageFilter.MinFilter(3))
    mask_img = mask_img.filter(ImageFilter.GaussianBlur(radius=2.2))

    rgba = img.convert("RGBA")
    rgba.putalpha(mask_img)
    return rgba


def main():
    OUT_25D.mkdir(parents=True, exist_ok=True)
    files_kb = {}

    specs = [
        ("desktop", SRC_DIR / "outdoor_desktop_master.jpg", (1792, 1008), 8.2),
        ("mobile", SRC_DIR / "outdoor_mobile_master.jpg", (1008, 1792), 7.8),
    ]

    for variant, src_path, hd_size, fg_z_cut in specs:
        img = Image.open(src_path).convert("RGB")
        hd_img = upscale_with_subtle_sharpen(img, hd_size)

        hd_path = OUT_25D / f"outdoor_{variant}_hd.webp"
        lite_path = OUT_25D / f"outdoor_{variant}_lite.webp"
        fg_path = OUT_25D / f"outdoor_{variant}_fg.webp"

        hd_img.save(hd_path, format="WEBP", quality=92, method=5)
        img.save(lite_path, format="WEBP", quality=86, method=5)

        meta_path = SHARP_OUT / f"outdoor_v2_{variant}_meta.json"
        ply_path = SHARP_OUT / f"outdoor_v2_{variant}_sharp_opt.ply"
        with open(meta_path, "r", encoding="utf-8") as f:
            meta = json.load(f)

        fg_img = extract_foreground_cutout(img, ply_path, meta, z_cutoff=fg_z_cut, variant=variant)
        fg_img.save(fg_path, format="WEBP", quality=88, method=5)

        for p in (hd_path, lite_path, fg_path):
            kb = round(os.path.getsize(p) / 1024.0, 1)
            files_kb[p.name] = kb
            print(f"[2.5D:{variant}] Wrote {p.name} ({kb} KB)")

    manifest = {
        "edition": "outdoor-v2-25d-comparison",
        "filesKB": files_kb,
        "desktopActiveKB": round(files_kb["outdoor_desktop_hd.webp"] + files_kb["outdoor_desktop_fg.webp"], 1),
        "mobileActiveKB": round(files_kb["outdoor_mobile_hd.webp"] + files_kb["outdoor_mobile_fg.webp"], 1),
    }
    with open(OUT_25D / "manifest.json", "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print("[2.5D] Manifest:", json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
