"""
Bake precision visual-fusion companion maps for Outdoor V3 Tree Base Gift Cluster
directly from `public/scenes/outdoor_v3/props/gift_cluster_clean.png` (read-only).

Outputs (saved alongside gift_cluster_clean.png, originals untouched):
  1. gift_cluster_fusion_mask.png (469x198 RGB):
     - R: Normalized height dh above THIS column's exact box-bottom silhouette y_bot(x)
          [0 = exact local snow-contact edge of every box, 1 = >=16% above local base]
     - G: Outer dark-ink outline weight (detects harsh dark illustration rim along boundary)
     - B: Per-column normalized base depth proxy [0 = front-most center kraft box, 1 = rear side boxes]

  2. gift_cluster_ground_shadow_desktop.png (512x256 RGBA)
  3. gift_cluster_ground_shadow_mobile.png  (512x256 RGBA)
     True 2D solid gift-pile footprint projected from every box's bottom edge onto clearingPlane:
     - R: Tight dark contact AO crease hugging every box's exact W-shaped bottom perimeter
     - G: Continuous soft under-pile & forward-cast directional shadow (zero streaks!)
     - B: Organic foreground pressed-snow drift ridge hugging the front exterior contact edge
     - A: Smooth outer boundary mask (strictly 0 on all 4 borders)
"""

from pathlib import Path
import json
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

REPO = Path(r"d:\Users\zhangzhe\vsproj\personal\chrismastree\chris")
PROPS_DIR = REPO / "public" / "scenes" / "outdoor_v3" / "props"
QA_DIR = Path(
    r"C:\Users\zhangzhe\.gemini\antigravity\brain\b920c9df-d6bc-4706-8626-6c2b965b0c85\scratch\gift_fusion_qa"
)
QA_DIR.mkdir(parents=True, exist_ok=True)


def extract_bottom_silhouette(alpha: np.ndarray, thresh: float = 0.45):
    """Return per-column lowest opaque row (image Y from top, 0..H-1) & valid mask."""
    H, W = alpha.shape
    opaque = alpha >= thresh
    y_bot = np.full(W, -1.0, dtype=np.float32)
    valid = np.zeros(W, dtype=bool)
    for x in range(W):
        ys = np.where(opaque[:, x])[0]
        if ys.size > 0:
            y_bot[x] = float(ys[-1])
            valid[x] = True

    xs_valid = np.where(valid)[0]
    y_filled = np.interp(np.arange(W), xs_valid, y_bot[xs_valid]).astype(np.float32)
    pad = 3
    yp = np.pad(y_filled, pad, mode="edge")
    y_smooth = np.median(
        np.stack([yp[i : i + W] for i in range(2 * pad + 1)], axis=0), axis=0
    ).astype(np.float32)
    return y_smooth, valid, int(xs_valid[0]), int(xs_valid[-1])


def build_fusion_mask(rgba: np.ndarray, y_bot: np.ndarray, valid: np.ndarray):
    H, W, _ = rgba.shape
    rgb = rgba[..., :3].astype(np.float32) / 255.0
    alpha = rgba[..., 3].astype(np.float32) / 255.0

    # --- Channel R: exact local height dh above THIS column's painted bottom edge ---
    ys = np.arange(H, dtype=np.float32)[:, None]
    dh_px = np.maximum(0.0, y_bot[None, :] - ys)
    dh_norm = np.clip(dh_px / (0.16 * H), 0.0, 1.0)

    # --- Channel G: outer dark-ink outline weight near alpha boundary & box bases ---
    alpha_img = Image.fromarray((alpha >= 0.40).astype(np.uint8) * 255, mode="L")
    eroded = np.array(alpha_img.filter(ImageFilter.MinFilter(9)), dtype=np.float32) / 255.0
    eroded_wide = np.array(alpha_img.filter(ImageFilter.MinFilter(15)), dtype=np.float32) / 255.0
    border_band = np.clip(
        (alpha >= 0.08).astype(np.float32) - eroded * 0.80 - eroded_wide * 0.20, 0.0, 1.0
    )
    bottom_band = 1.0 - np.clip(dh_px / (0.055 * H), 0.0, 1.0)
    luma = 0.2126 * rgb[..., 0] + 0.7152 * rgb[..., 1] + 0.0722 * rgb[..., 2]
    darkness = np.clip((0.32 - luma) / 0.26, 0.0, 1.0)
    ink_weight = np.clip(np.maximum(border_band, bottom_band * 0.95) * darkness, 0.0, 1.0)
    ink_img = Image.fromarray((ink_weight * 255).astype(np.uint8), mode="L").filter(
        ImageFilter.GaussianBlur(radius=1.3)
    )
    ink_smooth = np.array(ink_img, dtype=np.float32) / 255.0

    # --- Channel B: normalized base depth proxy (0 = frontmost bottom, 1 = side/rear base) ---
    v_bot = (H - 1.0 - y_bot) / float(H)
    v_min = float(np.min(v_bot[valid]))
    v_max = float(np.percentile(v_bot[valid], 96))
    depth_col = np.clip((v_bot - v_min) / max(1e-4, v_max - v_min), 0.0, 1.0)
    depth_2d = np.broadcast_to(depth_col[None, :], (H, W))

    out = np.stack([dh_norm, ink_smooth, depth_2d], axis=-1)
    out_u8 = np.clip(np.round(out * 255.0), 0, 255).astype(np.uint8)
    out_img = Image.fromarray(out_u8, mode="RGB").resize(
        (W // 2, H // 2), Image.Resampling.BILINEAR
    )
    return out_img, v_bot


def bake_projected_ground_shadow(
    v_bot: np.ndarray,
    valid: np.ndarray,
    aspect: float,
    bottom_margin_frac: float,
    height_meters: float,
    world_pos: tuple,
    base_yaw: float,
    ground_plane: dict,
    out_w: int = 512,
    out_h: int = 256,
):
    """
    Project EVERY column of gift_cluster_clean.png's real bottom silhouette onto the
    3D SHARP clearingPlane via exact camera rays, rasterize a SOLID 2D gift-pile footprint,
    and compute completely isotropic, artifact-free contact AO, cast shadow & pressed-snow ridge!
    """
    W_src = len(v_bot)
    gfX, gfY, gfZ = world_pos
    card_w = height_meters * aspect
    cos_y = np.cos(base_yaw)
    sin_y = np.sin(base_yaw)
    a = ground_plane["a"]
    b = ground_plane["b"]
    c = ground_plane["c"]

    # Project every valid column's bottom contact point onto the snow plane y = a*x + b*z + c
    pts_front = []
    for i in range(W_src):
        if not valid[i]:
            continue
        u = (i + 0.5) / float(W_src)
        lx = (u - 0.5) * card_w
        dy = max(0.0, (v_bot[i] - bottom_margin_frac) * height_meters)
        wx = gfX + lx * cos_y
        wz = gfZ - lx * sin_y
        wy = gfY + dy

        denom = a * wx + b * wz - wy
        if abs(denom) < 1e-4:
            continue
        t_exact = -c / denom
        # Keep exact ray alignment for front/mid boxes; softly cap extreme back corners so
        # orbiting parallax stays cohesive while hero view aligns 100% underneath side boxes!
        t = float(1.0 + np.tanh((t_exact - 1.0) / 0.14) * 0.135)
        gx = t * wx
        gz = t * wz
        pts_front.append((gx, gz))

    pts_arr = np.array(pts_front, dtype=np.float32)
    xs_g = pts_arr[:, 0]
    zs_g = pts_arr[:, 1]

    z_front = float(np.max(zs_g))  # closest to camera (least negative Z)
    z_side_back = float(np.min(zs_g))  # furthest side-box bottom contact
    x_min_c = float(np.min(xs_g))
    x_max_c = float(np.max(xs_g))

    # Build compact rear silhouette hugging strictly UNDERNEATH the gift pile
    # (prevents any rear shadow blotch from poking behind the boxes during Bloom Stage 4!)
    z_pile_back = z_side_back - 0.16

    # Ground quad bounds with clean blur margin so all 4 edges reach 0 naturally
    pad_x = 0.50
    pad_z_front = 0.44
    pad_z_back = 0.42
    bx0 = x_min_c - pad_x
    bx1 = x_max_c + pad_x
    bz_front = z_front + pad_z_front
    bz_back = z_pile_back - pad_z_back

    cx = 0.5 * (bx0 + bx1)
    cz = 0.5 * (bz_front + bz_back)
    radius_x = 0.5 * (bx1 - bx0)
    radius_z = 0.5 * (bz_front - bz_back)

    def world_to_px(wx, wz):
        px = (wx - bx0) / (bx1 - bx0) * (out_w - 1)
        # Image row 0 = bz_back (-Z, UV v=1), row out_h-1 = bz_front (+Z, UV v=0)
        py = (wz - bz_back) / (bz_front - bz_back) * (out_h - 1)
        return (float(px), float(py))

    # 1. Rasterize SOLID 2D gift-pile footprint polygon (exact W-shaped front contour + compact rear)
    poly_px = [world_to_px(x, z) for (x, z) in pts_front[::2]]
    for k in range(24, -1, -1):
        frac = k / 24.0
        rx = x_min_c + frac * (x_max_c - x_min_c)
        arch = np.sin(frac * np.pi)
        rz = z_side_back + 0.06 - 0.22 * arch
        poly_px.append(world_to_px(rx, rz))

    footprint_img = Image.new("L", (out_w, out_h), 0)
    draw = ImageDraw.Draw(footprint_img)
    draw.polygon(poly_px, fill=255)

    # Also rasterize ONLY the front contact contour polyline (exact base edge of all 5 front/side boxes!)
    contour_img = Image.new("L", (out_w, out_h), 0)
    draw_c = ImageDraw.Draw(contour_img)
    front_px = [world_to_px(x, z) for (x, z) in pts_front[::2]]
    draw_c.line(front_px, fill=255, width=7)

    # --- Channel R: Razor-crisp dark Contact AO Crease right under box bases & along W-perimeter ---
    r_contour_tight = np.array(
        contour_img.filter(ImageFilter.GaussianBlur(radius=4.5)), dtype=np.float32
    ) / 255.0
    r_contour_mid = np.array(
        contour_img.filter(ImageFilter.GaussianBlur(radius=9.5)), dtype=np.float32
    ) / 255.0
    r_interior = np.array(
        footprint_img.filter(ImageFilter.GaussianBlur(radius=6.0)), dtype=np.float32
    ) / 255.0
    # Nudge tight crease slightly forward (+4px in +Z) so dark contact line visibly grounds front box seams!
    r_contour_shifted = np.roll(r_contour_tight, shift=4, axis=0)
    r_contour_shifted[:4, :] = 0.0
    chan_r = np.clip(
        np.maximum(r_contour_shifted * 1.28, np.maximum(r_contour_mid * 0.96, r_interior * 0.90)),
        0.0,
        1.0,
    )

    # --- Channel G: Compact Directional Cast Shadow + Snow-Compression Hollow beneath pile ---
    # Cast slightly forward (+Z, away from luminous tree core behind!) & subtly right (+X, away from left streetlamp)
    fp_cast = Image.new("L", (out_w, out_h), 0)
    fp_cast.paste(footprint_img, (3, 12))
    g_broad = np.array(fp_cast.filter(ImageFilter.GaussianBlur(radius=15.0)), dtype=np.float32) / 255.0
    g_mid = np.array(fp_cast.filter(ImageFilter.GaussianBlur(radius=8.5)), dtype=np.float32) / 255.0
    chan_g = np.clip(g_mid * 0.65 + g_broad * 0.58, 0.0, 1.0)

    # --- Channel B: Delicate Localized Foreground Snow-Clump Wisps strictly outside front contact edge ---
    c_fwd = Image.new("L", (out_w, out_h), 0)
    c_fwd.paste(contour_img, (0, 8))
    b_ridge = np.array(c_fwd.filter(ImageFilter.GaussianBlur(radius=6.5)), dtype=np.float32) / 255.0
    fp_soft = np.array(footprint_img.filter(ImageFilter.GaussianBlur(radius=3.5)), dtype=np.float32) / 255.0
    outside_only = np.clip(1.0 - fp_soft * 0.95, 0.0, 1.0)
    gx_grid = np.linspace(bx0, bx1, out_w, dtype=np.float32)[None, :]
    snow_clump = np.clip(
        0.55 + 0.25 * np.sin(gx_grid * 7.2 + 0.5) + 0.20 * np.cos(gx_grid * 15.8 - 0.8),
        0.15,
        1.0,
    )
    chan_b = np.clip(b_ridge * outside_only * snow_clump * 1.35, 0.0, 1.0)

    # --- Channel A: Smooth safe outer border fade (guaranteed 0 on all 4 edges) ---
    u_lin = np.linspace(0.0, 1.0, out_w, dtype=np.float32)[None, :]
    v_lin = np.linspace(0.0, 1.0, out_h, dtype=np.float32)[:, None]
    edge_x = np.clip(np.minimum(u_lin, 1.0 - u_lin) / 0.09, 0.0, 1.0)
    edge_y = np.clip(np.minimum(v_lin, 1.0 - v_lin) / 0.11, 0.0, 1.0)
    chan_a = (edge_x * edge_y).astype(np.float32)

    rgba_out = np.stack([chan_r * chan_a, chan_g * chan_a, chan_b * chan_a, chan_a], axis=-1)
    img_out = Image.fromarray(
        np.clip(np.round(rgba_out * 255.0), 0, 255).astype(np.uint8), mode="RGBA"
    )

    spec = {
        "offsetXZ": [round(cx - gfX, 4), round(cz - gfZ, 4)],
        "radiusX": round(radius_x, 4),
        "radiusZ": round(radius_z, 4),
        "contactZRange": [round(z_side_back, 3), round(z_front, 3)],
        "contactXRange": [round(x_min_c, 3), round(x_max_c, 3)],
    }
    return img_out, spec


def main():
    src_path = PROPS_DIR / "gift_cluster_clean.png"
    rgba = np.array(Image.open(src_path).convert("RGBA"))
    H, W, _ = rgba.shape
    alpha = rgba[..., 3].astype(np.float32) / 255.0

    y_bot, valid, x0, x1 = extract_bottom_silhouette(alpha)
    fusion_img, v_bot = build_fusion_mask(rgba, y_bot, valid)
    fusion_path = PROPS_DIR / "gift_cluster_fusion_mask.png"
    fusion_img.save(fusion_path, optimize=True)

    configs = {
        "desktop": {
            "height_meters": 1.12,
            "world_xz": (-2.32, -12.94),
            "y_sink": 0.085,
            "base_yaw": 0.09,
            "ground_plane": {"a": -0.01338, "b": 0.0314, "c": -1.7595},
        },
        "mobile": {
            "height_meters": 1.14,
            "world_xz": (-1.965, -17.83),
            "y_sink": 0.095,
            "base_yaw": 0.08,
            "ground_plane": {"a": -0.04478, "b": 0.05579, "c": -2.8156},
        },
    }

    shadow_specs = {}
    for variant, cfg in configs.items():
        gp = cfg["ground_plane"]
        gx, gz = cfg["world_xz"]
        gy = gp["a"] * gx + gp["b"] * gz + gp["c"] - cfg["y_sink"]
        img_sh, spec = bake_projected_ground_shadow(
            v_bot=v_bot,
            valid=valid,
            aspect=W / float(H),
            bottom_margin_frac=0.043,
            height_meters=cfg["height_meters"],
            world_pos=(gx, gy, gz),
            base_yaw=cfg["base_yaw"],
            ground_plane=gp,
        )
        out_path = PROPS_DIR / f"gift_cluster_ground_shadow_{variant}.png"
        img_sh.save(out_path, optimize=True)
        shadow_specs[variant] = {
            **spec,
            "file": out_path.name,
            "sizeKB": round(out_path.stat().st_size / 1024.0, 2),
        }
        print(f"[{variant}] {out_path.name} ({shadow_specs[variant]['sizeKB']} KB) -> {spec}")

    # Save QA visualizations
    fusion_img.save(QA_DIR / "qa_gift_fusion_mask.png")
    (QA_DIR / "gift_shadow_specs.json").write_text(
        json.dumps(shadow_specs, indent=2), encoding="utf-8"
    )
    print(f"Done! Fusion mask: {round(fusion_path.stat().st_size / 1024.0, 2)} KB")


if __name__ == "__main__":
    main()
