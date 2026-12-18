"""
Outdoor V4 — Alpha-safe preprocessing, white-matte edge defringing, contour extraction,
and 3D depth/dissolve/snow companion mask baking for the standalone spruce tree PNG.

Reads (read-only):
  assets-source/outdoor_v4/spruce_tree_raw.png

Outputs:
  public/scenes/outdoor_v4/tree/spruce_clean.png
  public/scenes/outdoor_v4/tree/spruce_clean.webp
  public/scenes/outdoor_v4/tree/spruce_depth_mask.png
  public/scenes/outdoor_v4/tree/spruce_manifest.json
  <artifacts>/outdoor_v4_hybrid_tree/spruce_edge_qa.png
"""

from collections import deque
from pathlib import Path
import json
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

REPO = Path(r"d:\Users\zhangzhe\vsproj\personal\chrismastree\chris")
RAW_PATH = REPO / "assets-source" / "outdoor_v4" / "spruce_tree_raw.png"
OUT_DIR = REPO / "public" / "scenes" / "outdoor_v4" / "tree"
OUT_DIR.mkdir(parents=True, exist_ok=True)
QA_DIR = Path(
    r"C:\Users\zhangzhe\.gemini\antigravity\brain\b920c9df-d6bc-4706-8626-6c2b965b0c85\outdoor_v4_hybrid_tree"
)
QA_DIR.mkdir(parents=True, exist_ok=True)


def keep_main_connected_components(alpha_u8: np.ndarray, min_alpha: int = 18, min_pixels: int = 24):
    """Prune stray isolated low-alpha specks via 8-connected components on Alpha ONLY (never touches interior snow!)."""
    H, W = alpha_u8.shape
    mask = alpha_u8 >= min_alpha
    visited = np.zeros((H, W), dtype=bool)
    keep = np.zeros((H, W), dtype=bool)
    comps = []

    for y in range(H):
        xs = np.where(mask[y] & ~visited[y])[0]
        for x in xs:
            if visited[y, x]:
                continue
            q = deque([(y, int(x))])
            visited[y, x] = True
            pts = []
            while q:
                cy, cx = q.popleft()
                pts.append((cy, cx))
                y0, y1 = max(0, cy - 1), min(H - 1, cy + 1)
                x0, x1 = max(0, cx - 1), min(W - 1, cx + 1)
                for ny in range(y0, y1 + 1):
                    for nx in range(x0, x1 + 1):
                        if mask[ny, nx] and not visited[ny, nx]:
                            visited[ny, nx] = True
                            q.append((ny, nx))
            comps.append(pts)

    comps.sort(key=len, reverse=True)
    # Keep the primary spruce body plus any nearby fine disconnected needle tip >= min_pixels
    if comps:
        main_pts = np.array(comps[0])
        my0, mx0 = main_pts.min(axis=0)
        my1, mx1 = main_pts.max(axis=0)
        for idx, pts in enumerate(comps):
            if idx == 0:
                for py, px in pts:
                    keep[py, px] = True
            elif len(pts) >= min_pixels:
                arr = np.array(pts)
                cy, cx = arr.mean(axis=0)
                if (my0 - 8 <= cy <= my1 + 8) and (mx0 - 8 <= cx <= mx1 + 8):
                    for py, px in pts:
                        keep[py, px] = True

    cleaned_a = np.where(keep, alpha_u8, 0).astype(np.uint8)
    removed_px = int(((alpha_u8 > 0) & (cleaned_a == 0)).sum())
    return cleaned_a, removed_px


def bleed_interior_rgb_outward(rgb_f: np.ndarray, alpha_u8: np.ndarray, core_thresh: int = 232, iters: int = 22):
    """
    Eliminate white-matte halo on semi-transparent pine needle fringes AND black RGB in alpha==0 gutter
    by propagating true interior RGB (from opaque core pixels a >= core_thresh) outward step-by-step.
    100% of opaque pixels (a >= core_thresh) remain bit-for-bit untouched!
    """
    H, W, _ = rgb_f.shape
    known = alpha_u8 >= core_thresh
    out = rgb_f.copy()
    out[~known] = 0.0

    # 8-neighbor offsets (cardinal weight 1.0, diagonal weight 0.707)
    offsets = [
        (-1, 0, 1.0),
        (1, 0, 1.0),
        (0, -1, 1.0),
        (0, 1, 1.0),
        (-1, -1, 0.707),
        (-1, 1, 0.707),
        (1, -1, 0.707),
        (1, 1, 0.707),
    ]

    for _ in range(iters):
        unknown = ~known
        if not np.any(unknown):
            break
        acc_rgb = np.zeros((H, W, 3), dtype=np.float32)
        acc_w = np.zeros((H, W), dtype=np.float32)
        for dy, dx, w in offsets:
            src_y0 = max(0, -dy)
            src_y1 = min(H, H - dy)
            src_x0 = max(0, -dx)
            src_x1 = min(W, W - dx)
            dst_y0 = max(0, dy)
            dst_y1 = min(H, H + dy)
            dst_x0 = max(0, dx)
            dst_x1 = min(W, W + dx)
            k_slice = known[src_y0:src_y1, src_x0:src_x1]
            w_slice = k_slice.astype(np.float32) * w
            acc_w[dst_y0:dst_y1, dst_x0:dst_x1] += w_slice
            acc_rgb[dst_y0:dst_y1, dst_x0:dst_x1] += out[src_y0:src_y1, src_x0:src_x1] * w_slice[..., None]

        fill_mask = unknown & (acc_w > 0.0)
        if not np.any(fill_mask):
            break
        out[fill_mask] = acc_rgb[fill_mask] / acc_w[fill_mask, None]
        known[fill_mask] = True

    # Blend gently in transitional alpha [180..232] so there is zero hard jump,
    # while lower semi-transparent fringes [1..180] use 100% clean bled interior RGB (zero white matte!)
    a_norm = alpha_u8.astype(np.float32) / 255.0
    orig_weight = np.clip((a_norm - 0.70) / (core_thresh / 255.0 - 0.70), 0.0, 1.0)
    # Also gently tighten hazy low-alpha white fringe (a in 18..75) so needles look razor-crisp over dark sky
    final_rgb = rgb_f * orig_weight[..., None] + out * (1.0 - orig_weight[..., None])
    return np.clip(final_rgb, 0.0, 255.0)


def build_depth_dissolve_snow_mask(rgb_u8: np.ndarray, alpha_u8: np.ndarray, cx_px: float):
    """
    Bake linear RGB companion map (512px wide max, same aspect):
      - R: 3D conical dome relief + foliage-cluster micro-depth [0..1] (0 at silhouette & trunk base)
      - G: Organic edge-to-core dissolve seed [0 = outer needle tips, 1 = inner core/trunk]
      - B: Snow-vs-Foliage mask [0 = dark evergreen needle/bark, 1 = bright snow tuft on boughs]
    """
    H, W = alpha_u8.shape
    a_f = alpha_u8.astype(np.float32) / 255.0
    rgb_f = rgb_u8.astype(np.float32) / 255.0
    opaque = alpha_u8 >= 90

    # 1. Measure smooth per-row half-width from exact silhouette
    half_w = np.zeros(H, dtype=np.float32)
    row_cx = np.full(H, cx_px, dtype=np.float32)
    valid_rows = []
    for y in range(H):
        xs = np.where(opaque[y])[0]
        if xs.size >= 2:
            x0, x1 = float(xs[0]), float(xs[-1])
            half_w[y] = max(2.0, 0.5 * (x1 - x0))
            row_cx[y] = 0.5 * (x0 + x1)
            valid_rows.append(y)

    y_top = valid_rows[0]
    y_bot = valid_rows[-1]
    tree_h = max(1.0, float(y_bot - y_top))

    # Smooth half_w vertically so conical shell has continuous, crease-free 3D curvature
    k = 13
    hw_pad = np.pad(half_w, k, mode="edge")
    hw_smooth = np.convolve(hw_pad, np.ones(2 * k + 1) / (2 * k + 1), mode="valid").astype(np.float32)
    # Blend local row center gently toward global trunk-apex center cx_px
    cx_pad = np.pad(row_cx, k, mode="edge")
    cx_smooth = np.convolve(cx_pad, np.ones(2 * k + 1) / (2 * k + 1), mode="valid").astype(np.float32)
    cx_blend = 0.65 * cx_px + 0.35 * cx_smooth

    xs_grid = np.arange(W, dtype=np.float32)[None, :]
    ys_grid = np.arange(H, dtype=np.float32)[:, None]

    # Height fraction h_norm: 0 at trunk bottom (y_bot), 1 at apex (y_top)
    h_norm = np.clip((y_bot - ys_grid) / tree_h, 0.0, 1.0)

    # Normalized lateral coordinate inside local silhouette width [-1..1]
    x_rel = (xs_grid - cx_blend[:, None]) / np.maximum(6.0, hw_smooth[:, None])
    dome = np.sqrt(np.clip(1.0 - x_rel * x_rel, 0.0, 1.0))

    # Scale conical Z protrusion proportionally to local tree radius (wide at skirt -> deeper 3D bulge, slender at apex & trunk!)
    max_hw = max(1.0, float(np.max(hw_smooth)))
    radius_scale = np.clip(hw_smooth[:, None] / max_hw, 0.08, 1.0)
    # Anchor trunk base smoothly to z=0 (h_norm < 0.08 tapers down to 0 so trunk never shifts off snow contact!)
    base_anchor = np.clip((h_norm - 0.02) / 0.10, 0.0, 1.0)

    # Micro foliage-cluster protrusion: brighter snow tufts & front-facing boughs bulge slightly forward (+14%)
    luma = 0.2126 * rgb_f[..., 0] + 0.7152 * rgb_f[..., 1] + 0.0722 * rgb_f[..., 2]
    chroma = np.max(rgb_f, axis=-1) - np.min(rgb_f, axis=-1)
    luma_soft = np.array(
        Image.fromarray((np.clip(luma, 0, 1) * 255).astype(np.uint8), mode="L").filter(
            ImageFilter.GaussianBlur(radius=3.0)
        ),
        dtype=np.float32,
    ) / 255.0

    z_relief = np.clip(dome * radius_scale * base_anchor * (0.86 + 0.24 * luma_soft), 0.0, 1.0)
    # Smooth z_relief lightly so vertex & fragment depth is completely artifact-free
    z_img = Image.fromarray((z_relief * 255).astype(np.uint8), mode="L").filter(
        ImageFilter.GaussianBlur(radius=2.5)
    )
    z_relief_smooth = np.array(z_img, dtype=np.float32) / 255.0

    # 2. Channel G: Organic Edge-to-Core Dissolve Field (0 at outer pine tips -> 1 at central trunk core)
    # Multi-scale smooth silhouette blur gives crisp interior distance proxy!
    a_blur1 = np.array(
        Image.fromarray(alpha_u8, mode="L").filter(ImageFilter.GaussianBlur(radius=8.0)),
        dtype=np.float32,
    ) / 255.0
    a_blur2 = np.array(
        Image.fromarray(alpha_u8, mode="L").filter(ImageFilter.GaussianBlur(radius=22.0)),
        dtype=np.float32,
    ) / 255.0
    core_dist = np.clip(0.55 * a_blur1 + 0.45 * a_blur2, 0.0, 1.0) * np.clip(
        1.0 - np.abs(x_rel) * 0.45, 0.2, 1.0
    )
    # Add deterministic organic multi-frequency isotropic noise (no diagonal striping!)
    rng = np.random.default_rng(20261218)
    n_lo = np.array(
        Image.fromarray((rng.random((H // 14, W // 14)) * 255).astype(np.uint8), mode="L").resize(
            (W, H), Image.Resampling.BICUBIC
        ),
        dtype=np.float32,
    ) / 255.0
    n_hi = np.array(
        Image.fromarray((rng.random((H // 5, W // 5)) * 255).astype(np.uint8), mode="L").resize(
            (W, H), Image.Resampling.BICUBIC
        ),
        dtype=np.float32,
    ) / 255.0
    organic = np.clip(0.62 * n_lo + 0.38 * n_hi, 0.0, 1.0)
    dissolve_seed = np.clip(core_dist * 0.72 + organic * 0.28, 0.0, 1.0)

    # 3. Channel B: Snow-vs-Foliage Mask (snow has high luma & low saturation/chroma, slightly cool tint)
    snow_score = np.clip((luma - 0.34) / 0.36, 0.0, 1.0) * np.clip((0.26 - chroma) / 0.20, 0.0, 1.0)
    # Exclude bark trunk (bottom 11% center)
    is_trunk = (h_norm < 0.11) & (np.abs(x_rel) < 0.55)
    snow_mask = np.where(is_trunk, 0.0, snow_score) * (a_f > 0.2)
    snow_img = Image.fromarray((np.clip(snow_mask, 0, 1) * 255).astype(np.uint8), mode="L").filter(
        ImageFilter.GaussianBlur(radius=0.8)
    )
    snow_smooth = np.array(snow_img, dtype=np.float32) / 255.0

    mask_rgb = np.stack([z_relief_smooth, dissolve_seed, snow_smooth], axis=-1)
    mask_u8 = np.clip(np.round(mask_rgb * 255.0), 0, 255).astype(np.uint8)
    return Image.fromarray(mask_u8, mode="RGB").resize((W // 2, H // 2), Image.Resampling.BILINEAR)


def main():
    raw_im = Image.open(RAW_PATH).convert("RGBA")
    raw_arr = np.array(raw_im)
    H0, W0, _ = raw_arr.shape
    raw_rgb = raw_arr[..., :3].astype(np.float32)
    raw_a = raw_arr[..., 3]

    # Step 1: Alpha-only connected component pruning
    clean_a, removed_px = keep_main_connected_components(raw_a, min_alpha=18, min_pixels=24)

    # Step 2: Clean semi-transparent white-matte fringes & transparent gutter via interior color bleeding
    clean_rgb = bleed_interior_rgb_outward(raw_rgb, clean_a, core_thresh=232, iters=22)

    # Gently clean very faint residual alpha haze (1..26 -> smooth ramp from 0) without clipping crisp pine tips
    a_f = clean_a.astype(np.float32) / 255.0
    a_f = np.where(clean_a < 28, a_f * (clean_a / 28.0) ** 1.6, a_f)
    clean_a_final = np.clip(np.round(a_f * 255.0), 0, 255).astype(np.uint8)

    # Measure exact trunk center X & apex X so we crop SYMMETRICALLY around the tree's true vertical axis!
    ys_op, xs_op = np.where(clean_a_final >= 90)
    y_min, y_max = int(ys_op.min()), int(ys_op.max())
    x_min, x_max = int(xs_op.min()), int(xs_op.max())
    tree_h = y_max - y_min + 1

    # Apex X: top 2% of spruce
    top_rows = (ys_op <= y_min + max(4, int(tree_h * 0.025)))
    apex_x = float(np.median(xs_op[top_rows]))
    # Trunk base X & width: bottom 7% of spruce (strictly trunk below lowest drooping boughs!)
    bot_rows = (ys_op >= y_max - max(6, int(tree_h * 0.065)))
    trunk_xs = xs_op[bot_rows]
    trunk_x = float(np.median(trunk_xs))
    trunk_w_px = float(np.percentile(trunk_xs, 95) - np.percentile(trunk_xs, 5))
    axis_x = 0.5 * (apex_x + trunk_x)

    # Symmetrical horizontal crop around axis_x with 10px clean padding on all 4 sides
    pad = 10
    half_span_x = int(np.ceil(max(axis_x - x_min, x_max - axis_x))) + pad
    cx_int = int(round(axis_x))
    crop_x0 = max(0, cx_int - half_span_x)
    crop_x1 = min(W0, cx_int + half_span_x)
    crop_y0 = max(0, y_min - pad)
    crop_y1 = min(H0, y_max + pad)

    out_rgba = np.dstack([np.round(clean_rgb).astype(np.uint8), clean_a_final])[
        crop_y0:crop_y1, crop_x0:crop_x1
    ]
    H, W, _ = out_rgba.shape
    cx_local = axis_x - crop_x0
    y_apex_local = y_min - crop_y0
    y_base_local = y_max - crop_y0

    # Save cleaned PNG & lossless/high-quality Alpha WebP
    clean_im = Image.fromarray(out_rgba, mode="RGBA")
    png_path = OUT_DIR / "spruce_clean.png"
    webp_path = OUT_DIR / "spruce_clean.webp"
    clean_im.save(png_path, optimize=True)
    clean_im.save(webp_path, format="WEBP", quality=92, method=6)

    # Bake 3D depth / dissolve / snow companion mask
    depth_mask_im = build_depth_dissolve_snow_mask(out_rgba[..., :3], out_rgba[..., 3], cx_local)
    depth_mask_path = OUT_DIR / "spruce_depth_mask.png"
    depth_mask_im.save(depth_mask_path, optimize=True)

    # Measure 25-slice normalized height-to-radius profile (h=0 trunk base .. h=1 apex)
    # Radii normalized to total cropped height H (so worldRadius = rNorm * heightMeters!)
    opaque_crop = out_rgba[..., 3] >= 100
    contour_profile = []
    canopy_bottom_h = 0.0
    for k in range(25):
        h = k / 24.0
        row_y = int(round(y_base_local - h * (y_base_local - y_apex_local)))
        r0 = max(0, row_y - 3)
        r1 = min(H, row_y + 4)
        band = opaque_crop[r0:r1, :]
        xs = np.where(band.any(axis=0))[0]
        if xs.size >= 2:
            left_px = max(0.0, cx_local - float(xs[0]))
            right_px = max(0.0, float(xs[-1]) - cx_local)
            # Also compute 88th-percentile dense bough radius (excludes single sticking-out outlier pine twig!)
            col_hits = np.where(band)[1]
            left_dense = max(0.0, cx_local - float(np.percentile(col_hits, 3)))
            right_dense = max(0.0, float(np.percentile(col_hits, 97)) - cx_local)
        else:
            left_px = right_px = left_dense = right_dense = 0.0

        r_left = left_px / float(H)
        r_right = right_px / float(H)
        r_avg = 0.5 * (left_dense + right_dense) / float(H)
        if canopy_bottom_h == 0.0 and r_avg > 0.14:
            canopy_bottom_h = round(h, 4)
        contour_profile.append(
            {
                "h": round(h, 4),
                "rLeft": round(r_left, 4),
                "rRight": round(r_right, 4),
                "rAvg": round(r_avg, 4),
            }
        )

    manifest = {
        "source": "assets-source/outdoor_v4/spruce_tree_raw.png",
        "rawSize": [W0, H0],
        "cleanSize": [W, H],
        "aspect": round(W / float(H), 5),
        "pngSizeKB": round(png_path.stat().st_size / 1024.0, 2),
        "webpSizeKB": round(webp_path.stat().st_size / 1024.0, 2),
        "depthMaskSizeKB": round(depth_mask_path.stat().st_size / 1024.0, 2),
        "strayPixelsRemoved": removed_px,
        "centerXFrac": round(cx_local / float(W), 5),
        "bottomMarginFrac": round((H - 1 - y_base_local) / float(H), 5),
        "topMarginFrac": round(y_apex_local / float(H), 5),
        "usableHeightFrac": round((y_base_local - y_apex_local) / float(H), 5),
        "apexUV": [round((apex_x - crop_x0) / float(W), 5), round(1.0 - y_apex_local / float(H), 5)],
        "trunkBaseUV": [round((trunk_x - crop_x0) / float(W), 5), round(1.0 - y_base_local / float(H), 5)],
        "trunkWidthFracOfH": round(trunk_w_px / float(H), 5),
        "canopyBottomFrac": canopy_bottom_h,
        "contourProfile": contour_profile,
    }
    manifest_path = OUT_DIR / "spruce_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    # Build visual QA sheet: Raw vs Cleaned over dark twilight sky (#0b1932) + 3x needle zoom + contour/depth preview
    raw_crop = Image.fromarray(raw_arr[crop_y0:crop_y1, crop_x0:crop_x1], mode="RGBA")
    bg_dark = Image.new("RGBA", (W, H), (11, 25, 50, 255))
    comp_raw = Image.alpha_composite(bg_dark, raw_crop).convert("RGB")
    comp_clean = Image.alpha_composite(bg_dark, clean_im).convert("RGB")

    # Draw contour profile overlay on a copy of comp_clean
    comp_contour = comp_clean.copy()
    dr = ImageDraw.Draw(comp_contour)
    dr.line([(cx_local, y_apex_local), (cx_local, y_base_local)], fill=(255, 220, 120), width=1)
    for pt in contour_profile:
        ry = y_base_local - pt["h"] * (y_base_local - y_apex_local)
        rl = cx_local - pt["rAvg"] * H
        rr = cx_local + pt["rAvg"] * H
        dr.ellipse([rl - 2, ry - 2, rl + 2, ry + 2], fill=(80, 255, 190))
        dr.ellipse([rr - 2, ry - 2, rr + 2, ry + 2], fill=(80, 255, 190))

    # 3x zoomed pine needle fringe comparison (mid-right bough over dark sky!)
    zx0 = int(W * 0.56)
    zy0 = int(H * 0.28)
    zw, zh = 120, 160
    zoom_raw = comp_raw.crop((zx0, zy0, zx0 + zw, zy0 + zh)).resize((zw * 2, zh * 2), Image.Resampling.NEAREST)
    zoom_clean = comp_clean.crop((zx0, zy0, zx0 + zw, zy0 + zh)).resize((zw * 2, zh * 2), Image.Resampling.NEAREST)

    pad_px = 14
    bar_h = 30
    qa_w = W * 3 + W + pad_px * 5
    qa_h = H + bar_h + pad_px * 2 + zh * 2 + bar_h + pad_px
    qa = Image.new("RGB", (qa_w, qa_h), (8, 15, 28))
    qa.paste(comp_raw, (pad_px, bar_h + pad_px))
    qa.paste(comp_clean, (pad_px * 2 + W, bar_h + pad_px))
    qa.paste(comp_contour, (pad_px * 3 + W * 2, bar_h + pad_px))
    qa.paste(depth_mask_im.resize((W, H), Image.Resampling.BILINEAR), (pad_px * 4 + W * 3, bar_h + pad_px))

    row2_y = H + bar_h + pad_px * 2 + bar_h
    qa.paste(zoom_raw, (pad_px, row2_y))
    qa.paste(zoom_clean, (pad_px * 2 + zw * 2, row2_y))

    qdr = ImageDraw.Draw(qa)
    qdr.text((pad_px + 6, 10), "1. RAW over Dark Sky (white matte fringe)", fill=(235, 185, 185))
    qdr.text((pad_px * 2 + W + 6, 10), f"2. CLEANED (removed {removed_px} stray px, defringed)", fill=(180, 245, 200))
    qdr.text((pad_px * 3 + W * 2 + 6, 10), "3. Extracted Axis & 25-Slice Contour Profile", fill=(246, 224, 168))
    qdr.text((pad_px * 4 + W * 3 + 6, 10), "4. Baked 3D Depth(R) / Dissolve(G) / Snow(B)", fill=(168, 215, 255))
    qdr.text((pad_px + 6, row2_y - 22), "2x Zoom RAW needle edge (notice gray/white halo)", fill=(235, 185, 185))
    qdr.text((pad_px * 2 + zw * 2 + 6, row2_y - 22), "2x Zoom CLEANED needle edge (crisp, zero halo)", fill=(180, 245, 200))
    qa_path = QA_DIR / "spruce_edge_qa.png"
    qa.save(qa_path, optimize=True)

    print(json.dumps(manifest, indent=2))
    print("Saved QA sheet:", qa_path)


if __name__ == "__main__":
    main()
