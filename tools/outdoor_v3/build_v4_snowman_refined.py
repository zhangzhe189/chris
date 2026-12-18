"""
Outdoor V3 Phase 4 — Snowman Visual Refinement (Semi-Realistic Handcrafted 3D Snowman)

Pass 2 Artisan Polish:
  - Seamless fused two-tier snow body with organic waist hand-packing, soft grounded snow pad,
    real Cycles raytraced cool-twilight AO in BaseColor (UV0) + high-res tiled powdery snow
    micro-grain Normal/Roughness via dual-UV (UV1) for tactile real snow at compact texture budget!
  - Thick rolled-edge concave-waist woolen felt top hat with soft slouched crown & tailored crimson band
  - Plush multi-layered hand-knitted crimson wool scarf with sculpted cross-over cinch,
    zero-clipping snow-conforming collar & draped pleated asymmetric tails + curled yarn fringes
  - Expressive hand-pressed matte coal eyes, natural irregular winter carrot (broken organic root creases,
    never corrugated!), warm visible 7-pebble sculpted coal smile, and natural coal chest buttons
  - Asymmetric gnarled woodland twig arms with branch collars, organic curvature & bark fissures

Preserves 100% runtime drop-in compatibility:
  - Hierarchy: SnowmanRoot -> BodyGroup (0,0,0) -> Snowman_Body
                           -> HeadGroup (0,0,1.01) -> Snowman_Head
  - Orientation: Front faces -Y in Blender (+Z in glTF Y-up)
  - Origin: Strictly bottom-center (0, 0, 0)
  - Footprint & height: Matches Phase 3 (~1.64m tall, ~1.42m arm span)

Outputs:
  - tools/outdoor_v3/snowman_refined.blend          (preserved Blender source w/ packed maps)
  - tools/outdoor_v3/snowman_refined_candidate.glb  (candidate GLB for verification before deploy)
  - Or directly to public/models/outdoor_v3/snowman.glb when passed `--deploy`
"""

import json
import math
import os
import sys
import tempfile
import bpy
import bmesh
from mathutils import Vector, Euler, Matrix
import numpy as np

PROJECT_ROOT = r"d:\Users\zhangzhe\vsproj\personal\chrismastree\chris"
TOOLS_DIR = os.path.join(PROJECT_ROOT, "tools", "outdoor_v3")
OUT_PUBLIC_DIR = os.path.join(PROJECT_ROOT, "public", "models", "outdoor_v3")
TEX_TMP_DIR = os.path.join(tempfile.gettempdir(), "outdoor_v3_p4_snowman_tex")
os.makedirs(TOOLS_DIR, exist_ok=True)
os.makedirs(OUT_PUBLIC_DIR, exist_ok=True)
os.makedirs(TEX_TMP_DIR, exist_ok=True)

DEPLOY_MODE = "--deploy" in sys.argv


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


# ============================================================================
# Seamless Procedural Noise & PBR Texture Helpers (NumPy -> Packed Blender Image)
# ============================================================================

def make_noise_grid(h: int, w: int, freq_y: int, freq_x: int, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    grid = rng.random((freq_y, freq_x), dtype=np.float32)
    yy = np.linspace(0, freq_y, h, endpoint=False)
    xx = np.linspace(0, freq_x, w, endpoint=False)
    y0 = np.floor(yy).astype(np.int32) % freq_y
    x0 = np.floor(xx).astype(np.int32) % freq_x
    y1 = (y0 + 1) % freq_y
    x1 = (x0 + 1) % freq_x
    fy = (yy - np.floor(yy))[:, None]
    fx = (xx - np.floor(xx))[None, :]
    sy = fy * fy * fy * (fy * (fy * 6.0 - 15.0) + 10.0)
    sx = fx * fx * fx * (fx * (fx * 6.0 - 15.0) + 10.0)
    c00 = grid[y0[:, None], x0[None, :]]
    c10 = grid[y0[:, None], x1[None, :]]
    c01 = grid[y1[:, None], x0[None, :]]
    c11 = grid[y1[:, None], x1[None, :]]
    top = c00 * (1.0 - sx) + c10 * sx
    bot = c01 * (1.0 - sx) + c11 * sx
    return top * (1.0 - sy) + bot * sy


def fbm_tile(size: int, base_freq: int, octaves: int, seed: int, stretch_x: float = 1.0) -> np.ndarray:
    acc = np.zeros((size, size), dtype=np.float32)
    amp = 0.55
    norm = 0.0
    for o in range(octaves):
        fy = max(2, int(round(base_freq * (2 ** o))))
        fx = max(2, int(round(base_freq * (2 ** o) * stretch_x)))
        acc += amp * make_noise_grid(size, size, fy, fx, seed + o * 41)
        norm += amp
        amp *= 0.5
    return acc / max(norm, 1e-6)


def array_to_blender_image(name: str, rgba: np.ndarray, is_data: bool = False):
    h, w, _ = rgba.shape
    if name in bpy.data.images:
        bpy.data.images.remove(bpy.data.images[name])
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=True, float_buffer=False)
    img.pixels.foreach_set(np.clip(rgba, 0.0, 1.0).astype(np.float32).ravel())
    img.update()
    tmp_path = os.path.join(TEX_TMP_DIR, f"{name}.png")
    img.filepath_raw = tmp_path
    img.file_format = "PNG"
    img.save()
    img.reload()
    img.colorspace_settings.name = "Non-Color" if is_data else "sRGB"
    img.pack()
    return img


def blender_image_to_array(img) -> np.ndarray:
    w, h = img.size[0], img.size[1]
    arr = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(arr)
    return arr.reshape((h, w, 4))


def height_to_normal_rgba(height: np.ndarray, strength: float = 2.0) -> np.ndarray:
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * strength
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * strength
    nx = -dx
    ny = -dy
    nz = np.ones_like(height)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    rgba = np.zeros((height.shape[0], height.shape[1], 4), dtype=np.float32)
    rgba[..., 0] = nx * inv_len * 0.5 + 0.5
    rgba[..., 1] = ny * inv_len * 0.5 + 0.5
    rgba[..., 2] = nz * inv_len * 0.5 + 0.5
    rgba[..., 3] = 1.0
    return rgba


def build_pbr_material(
    name: str,
    albedo_rgba: np.ndarray | None = None,
    base_color: tuple[float, float, float, float] = (0.8, 0.8, 0.8, 1.0),
    roughness: float = 0.85,
    metallic: float = 0.0,
    specular_ior: float = 0.18,
    normal_height: np.ndarray | None = None,
    normal_strength: float = 0.45,
    normal_map_scale: float = 2.2,
    rough_map: np.ndarray | None = None,
    detail_uv_map_name: str | None = None,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = specular_ior

    detail_uv_node = None
    if detail_uv_map_name:
        detail_uv_node = nt.nodes.new("ShaderNodeUVMap")
        detail_uv_node.uv_map = detail_uv_map_name

    if albedo_rgba is not None:
        tex_node = nt.nodes.new("ShaderNodeTexImage")
        tex_node.name = "AlbedoTex"
        tex_node.image = array_to_blender_image(f"{name}_albedo", albedo_rgba, is_data=False)
        nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])

    if rough_map is not None:
        r_rgba = np.stack([rough_map, rough_map, rough_map, np.ones_like(rough_map)], axis=-1)
        r_node = nt.nodes.new("ShaderNodeTexImage")
        r_node.name = "RoughTex"
        r_node.image = array_to_blender_image(f"{name}_rough", r_rgba, is_data=True)
        if detail_uv_node is not None:
            nt.links.new(detail_uv_node.outputs["UV"], r_node.inputs["Vector"])
        nt.links.new(r_node.outputs["Color"], bsdf.inputs["Roughness"])

    if normal_height is not None:
        n_rgba = height_to_normal_rgba(normal_height, strength=normal_map_scale)
        n_tex = nt.nodes.new("ShaderNodeTexImage")
        n_tex.name = "NormalTex"
        n_tex.image = array_to_blender_image(f"{name}_norm", n_rgba, is_data=True)
        if detail_uv_node is not None:
            nt.links.new(detail_uv_node.outputs["UV"], n_tex.inputs["Vector"])
        n_map = nt.nodes.new("ShaderNodeNormalMap")
        n_map.inputs["Strength"].default_value = normal_strength
        nt.links.new(n_tex.outputs["Color"], n_map.inputs["Color"])
        nt.links.new(n_map.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


# ============================================================================
# Semi-Realistic Handcrafted PBR Materials (7 Focused Standard PBR Materials)
# ============================================================================

def create_snow_maps():
    """
    Two-tier snow texture design for crisp close-up snow powder at compact file size:
      - Albedo (512x512 on UVMap): Natural soft alabaster snow + real Cycles baked cool-blue crevice AO
      - Normal & Roughness (256x256 seamless tiled on UVTile ~4.5x): Velvety packed snow clumps +
        fine powdery snow micro-relief (ZERO harsh noise, ZERO glitter, ZERO plastic gloss!)
    """
    # 1. Atlas BaseColor (512x512)
    sz_a = 512
    n_broad = fbm_tile(sz_a, 5, 3, 101)
    n_soft = fbm_tile(sz_a, 14, 3, 137)
    albedo_h = n_broad * 0.58 + n_soft * 0.42

    col = np.zeros((sz_a, sz_a, 4), dtype=np.float32)
    # Soft natural snow off-white (never flat pure white; calibrated for Three.js NoToneMapping!)
    col[..., 0] = 0.785 + 0.080 * albedo_h + 0.014 * n_broad
    col[..., 1] = 0.808 + 0.074 * albedo_h + 0.011 * n_broad
    col[..., 2] = 0.848 + 0.064 * albedo_h + 0.008 * (1.0 - n_broad)
    col[..., 3] = 1.0

    # 2. Seamless High-Detail Tiled Snow Powder Normal & Roughness (256x256 tiled ~4.5x!)
    sz_d = 256
    # Soft hand-patted snow clump dimples + fine powdery compressed-snow micro-grains
    clumps = fbm_tile(sz_d, 6, 3, 151)
    granules = fbm_tile(sz_d, 18, 3, 173)
    powder = fbm_tile(sz_d, 44, 2, 199)
    # Smoothly blended powdery snow height (soft organic snow bumps, NOT noisy static!)
    detail_h = clumps * 0.44 + granules * 0.36 + powder * 0.20

    # Matte velvety snow roughness (0.85..0.95 — completely eliminates clay/plastic sheen!)
    detail_rough = np.clip(0.86 + 0.085 * (1.0 - powder) + 0.025 * (1.0 - granules), 0.84, 0.96)
    return col, detail_rough, detail_h


def make_hat_felt_material(sz: int = 256):
    """Rich matte charcoal-black felted wool with tactile pressed felt micro-fibers."""
    n_mottle = fbm_tile(sz, 6, 3, 211)
    n_wool = fbm_tile(sz, 22, 3, 229)
    n_fiber_x = fbm_tile(sz, 54, 2, 241, stretch_x=0.35)
    n_fiber_y = fbm_tile(sz, 54, 2, 257, stretch_x=2.6)
    h = n_mottle * 0.26 + n_wool * 0.36 + n_fiber_x * 0.19 + n_fiber_y * 0.19

    # Warm charcoal wool felt (readable soft dark heather charcoal, zero plastic gloss)
    col = np.zeros((sz, sz, 4), dtype=np.float32)
    col[..., 0] = 0.112 + 0.062 * h
    col[..., 1] = 0.115 + 0.063 * h
    col[..., 2] = 0.128 + 0.068 * h
    col[..., 3] = 1.0

    rough = np.clip(0.89 + 0.075 * (1.0 - n_wool), 0.86, 0.97)
    rough_small = rough[::2, ::2]  # 128x128 matte felt roughness saves mobile VRAM with zero visual loss
    return build_pbr_material(
        "Mat_HatFelt",
        albedo_rgba=col,
        roughness=0.93,
        metallic=0.0,
        specular_ior=0.09,
        normal_height=h,
        normal_strength=0.56,
        normal_map_scale=3.0,
        rough_map=rough_small,
    )


def make_hat_band_material(sz: int = 256):
    """Deep vintage cranberry woven wool-grosgrain hatband harmonizing with scarf."""
    yy = np.linspace(0, 1, sz, endpoint=False)[:, None]
    grosgrain = 0.5 + 0.5 * np.sin(yy * 56.0 * math.pi * 2.0)
    warp = fbm_tile(sz, 10, 3, 277)
    h = grosgrain * 0.60 + warp * 0.40

    col = np.zeros((sz, sz, 4), dtype=np.float32)
    mod = 0.78 + 0.30 * h
    col[..., 0] = np.clip(0.56 * mod, 0.04, 0.90)
    col[..., 1] = np.clip(0.112 * mod, 0.02, 0.80)
    col[..., 2] = np.clip(0.132 * mod, 0.02, 0.80)
    col[..., 3] = 1.0

    rough = np.clip(0.80 + 0.12 * (1.0 - h), 0.76, 0.93)[::2, ::2]
    return build_pbr_material(
        "Mat_HatBand",
        albedo_rgba=col,
        roughness=0.85,
        metallic=0.0,
        specular_ior=0.12,
        normal_height=h,
        normal_strength=0.42,
        normal_map_scale=2.4,
        rough_map=rough,
    )


def make_scarf_knit_material(sz: int = 512):
    """
    Chunky hand-knitted wool scarf texture mapped cleanly along intrinsic strip UVs:
      u = across width, v = along scarf length.
    Interlocking V-stitch knit wales, cozy 2x2 ribbed channels, deep valley AO & matte wool fuzz.
    """
    v_grid = np.linspace(0, 1, sz, endpoint=False)[:, None]
    u_grid = np.linspace(0, 1, sz, endpoint=False)[None, :]

    cols = 20.0
    rows = 32.0
    u_cell = (u_grid * cols) % 1.0
    v_cell = (v_grid * rows) % 1.0

    dx_from_center = np.abs(u_cell - 0.5) * 2.0
    v_shifted = (v_cell + dx_from_center * 0.48) % 1.0
    leg_ridge = np.sin(np.clip(dx_from_center, 0.0, 1.0) * math.pi)
    course_swell = 0.5 + 0.5 * np.sin((v_shifted - 0.25) * math.pi * 2.0)
    v_stitch = (0.62 * leg_ridge + 0.38 * course_swell) * (0.55 + 0.45 * np.sin(v_shifted * math.pi))

    macro_rib = 0.5 + 0.5 * np.cos(u_grid * (cols * 0.5) * math.pi * 2.0)
    fuzz_coarse = fbm_tile(sz, 8, 3, 311)
    fuzz_fine = fbm_tile(sz, 48, 3, 337)
    yarn_twist = 0.5 + 0.5 * np.sin((u_grid * cols * 4.0 + v_grid * rows * 3.0) * math.pi * 2.0)

    height = np.clip(v_stitch * 0.56 + macro_rib * 0.20 + fuzz_fine * 0.14 + yarn_twist * 0.10, 0.0, 1.0)

    valley = np.clip(v_stitch * 0.72 + macro_rib * 0.28, 0.0, 1.0)
    heather = 0.92 + 0.14 * fuzz_coarse

    col = np.zeros((sz, sz, 4), dtype=np.float32)
    r_base = (0.31 + 0.35 * valley) * heather
    g_base = (0.052 + 0.088 * (valley ** 1.15)) * heather
    b_base = (0.065 + 0.088 * (valley ** 1.15)) * heather
    fuzz_lift = np.clip((height - 0.65) * 0.24, 0.0, 0.08) * fuzz_fine
    col[..., 0] = np.clip(r_base + fuzz_lift * 1.1, 0.04, 0.86)
    col[..., 1] = np.clip(g_base + fuzz_lift * 0.45, 0.02, 0.65)
    col[..., 2] = np.clip(b_base + fuzz_lift * 0.45, 0.02, 0.65)
    col[..., 3] = 1.0

    rough = np.clip(0.89 + 0.075 * (1.0 - height) + 0.02 * fuzz_fine, 0.87, 0.97)[::2, ::2]
    return build_pbr_material(
        "Mat_ScarfKnit",
        albedo_rgba=col,
        roughness=0.93,
        metallic=0.0,
        specular_ior=0.08,
        normal_height=height,
        normal_strength=0.80,
        normal_map_scale=3.2,
        rough_map=rough,
    )


def make_carrot_material(sz: int = 256):
    """
    Natural winter garden carrot skin (Pass 2):
      Organic broken root-lenticel creases (NOT uniform corrugated rings!),
      subtle porous vegetable skin, warm earthy shoulder -> natural orange body -> gentle tip.
    """
    v_grid = np.linspace(0, 1, sz, endpoint=False)[:, None]  # 0 = snow-tucked root, 1 = tip
    u_grid = np.linspace(0, 1, sz, endpoint=False)[None, :]  # circumference

    n_skin = fbm_tile(sz, 8, 3, 409)
    n_pores = fbm_tile(sz, 28, 2, 457, stretch_x=0.55)
    # Irregular broken horizontal lenticel scars (only appearing intermittently around circumference!)
    lenticel_mask = np.clip((fbm_tile(sz, 4, 2, 463, stretch_x=1.8) - 0.36) * 2.2, 0.0, 1.0)
    warp = fbm_tile(sz, 4, 2, 431)
    # 7 gentle irregular root grooves instead of 16 rigid stripes
    ring_wave = np.abs(np.sin((v_grid * 7.5 + warp * 0.85) * math.pi)) ** 0.25
    crease_depth = (1.0 - ring_wave) * lenticel_mask

    h = (1.0 - crease_depth * 0.55) * 0.55 + n_pores * 0.25 + n_skin * 0.20

    root_dark = np.clip((0.16 - v_grid) / 0.16, 0.0, 1.0)
    tip_soft = np.clip((v_grid - 0.74) / 0.26, 0.0, 1.0)

    col = np.zeros((sz, sz, 4), dtype=np.float32)
    col[..., 0] = np.clip(0.81 - 0.17 * root_dark - 0.16 * crease_depth + 0.04 * tip_soft + 0.07 * (n_skin - 0.5), 0.18, 0.92)
    col[..., 1] = np.clip(0.33 - 0.11 * root_dark - 0.12 * crease_depth + 0.08 * tip_soft + 0.05 * (n_skin - 0.5), 0.08, 0.72)
    col[..., 2] = np.clip(0.085 - 0.03 * root_dark - 0.04 * crease_depth + 0.04 * tip_soft + 0.02 * (n_skin - 0.5), 0.02, 0.40)
    col[..., 3] = 1.0

    rough = np.clip(0.74 + 0.14 * crease_depth + 0.08 * (1.0 - n_pores), 0.68, 0.92)
    return build_pbr_material(
        "Mat_Carrot",
        albedo_rgba=col,
        roughness=0.78,
        metallic=0.0,
        specular_ior=0.20,
        normal_height=h,
        normal_strength=0.45,
        normal_map_scale=2.2,
        rough_map=rough,
    )


def make_coal_material(sz: int = 256):
    """Matte natural charcoal / river-coal stones for eyes, smile & buttons (never glossy plastic!)."""
    n_facets = fbm_tile(sz, 8, 3, 503)
    n_grain = fbm_tile(sz, 28, 3, 521)
    ridged = 1.0 - np.abs(n_facets * 2.0 - 1.0)
    h = ridged * 0.58 + n_grain * 0.42

    col = np.zeros((sz, sz, 4), dtype=np.float32)
    col[..., 0] = 0.072 + 0.062 * h
    col[..., 1] = 0.075 + 0.064 * h
    col[..., 2] = 0.084 + 0.070 * h
    col[..., 3] = 1.0

    rough = np.clip(0.75 + 0.15 * (1.0 - ridged) + 0.05 * n_grain, 0.68, 0.93)[::2, ::2]
    return build_pbr_material(
        "Mat_Coal",
        albedo_rgba=col,
        roughness=0.82,
        metallic=0.02,
        specular_ior=0.18,
        normal_height=h,
        normal_strength=0.58,
        normal_map_scale=2.8,
        rough_map=rough,
    )


def make_twig_bark_material(sz: int = 256):
    """Deep brown natural winter woodland bark flowing lengthwise along branches (UV v = length)."""
    u_grid = np.linspace(0, 1, sz, endpoint=False)[None, :]
    warp = fbm_tile(sz, 6, 3, 607, stretch_x=1.4)
    fissures = (0.5 + 0.5 * np.sin((u_grid * 14.0 + warp * 2.4) * math.pi * 2.0)) ** 0.75
    fibers = fbm_tile(sz, 22, 3, 631, stretch_x=2.2)
    knots = fbm_tile(sz, 10, 2, 659, stretch_x=0.5)
    h = fissures * 0.52 + fibers * 0.34 + knots * 0.14

    col = np.zeros((sz, sz, 4), dtype=np.float32)
    col[..., 0] = np.clip(0.16 + 0.19 * h, 0.05, 0.55)
    col[..., 1] = np.clip(0.095 + 0.125 * h, 0.03, 0.42)
    col[..., 2] = np.clip(0.058 + 0.075 * h, 0.02, 0.30)
    col[..., 3] = 1.0

    rough = np.clip(0.82 + 0.13 * (1.0 - h), 0.78, 0.96)[::2, ::2]
    return build_pbr_material(
        "Mat_TwigBark",
        albedo_rgba=col,
        roughness=0.88,
        metallic=0.0,
        specular_ior=0.14,
        normal_height=h,
        normal_strength=0.72,
        normal_map_scale=3.0,
        rough_map=rough,
    )


# ============================================================================
# Smooth Sculpted Geometry Builders
# ============================================================================

def link_obj(obj, parent=None):
    bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def make_empty(name: str, location=(0, 0, 0), parent=None):
    emp = bpy.data.objects.new(name, None)
    emp.location = location
    return link_obj(emp, parent)


def set_smooth_shading(me):
    for p in me.polygons:
        p.use_smooth = True


def smooth_max(a: float, b: float, k: float) -> float:
    h = max(k - abs(a - b), 0.0) / k
    return max(a, b) + h * h * k * 0.25


def snowman_body_base_radius(z: float) -> float:
    """
    Balanced storybook hand-packed snow body profile R(z) from z=0.0 to z=1.04:
      - Rounder, plush bottom snowball (not overly bell-wide!) with cozy grounded base pad
      - Generous rounded torso seamlessly fused via soft hand-packed snow fillet
    """
    # Bottom snowball: center z=0.310, rx=0.420, rz=0.345 + subtle gravity settling
    zb = (z - 0.310) / 0.345
    rb = math.sqrt(max(0.0, 1.0 - zb * zb)) * 0.422 if abs(zb) < 1.0 else 0.0
    if 0.02 < z < 0.44:
        slump = math.exp(-((z - 0.21) / 0.14) ** 2) * 0.016
        rb += slump

    # Middle torso snowball: center z=0.775, rx=0.324, rz=0.288 (slightly plumper cozy chest!)
    zt = (z - 0.775) / 0.288
    rt = math.sqrt(max(0.0, 1.0 - zt * zt)) * 0.325 if abs(zt) < 1.0 else 0.0

    # Soft hand-packed waist fillet
    r = smooth_max(rb, rt, 0.068)

    # Cozy grounded snow footprint pad at bottom (z=0.0..0.068)
    if z < 0.068:
        t_bot = max(0.0, z / 0.068)
        r = max(r, 0.295 * math.sqrt(max(0.0, t_bot * (2.0 - t_bot))))

    return max(0.001, r)


def build_fused_snow_body(mat_snow, parent, dimple_points: list[tuple[Vector, float, float]]):
    """
    Single continuous hand-packed Snow_Body mesh with TWO clean UV layers:
      - UVMap  (channel 0): Non-overlapping atlas region [0.02..0.60] for Cycles baked AO BaseColor
      - UVTile (channel 1): Uniform seamless ~4.8x tiled world-scale UV for crisp powdery snow micro-normal!
    """
    u_seg = 48
    v_seg = 38
    z_min = 0.000
    z_max = 1.035

    ts = np.linspace(0.0, 1.0, v_seg + 1)
    z_levels = z_min + (z_max - z_min) * (0.5 - 0.5 * np.cos(ts * math.pi))
    z_levels[0] = z_min
    z_levels[-1] = z_max

    me = bpy.data.meshes.new("Snow_Body")
    bm = bmesh.new()
    uv_atlas = bm.loops.layers.uv.new("UVMap")
    uv_tile = bm.loops.layers.uv.new("UVTile")

    rng = np.random.default_rng(701)
    harm_dirs = [Vector((rng.normal(), rng.normal(), rng.normal())).normalized() for _ in range(10)]
    harm_freqs = [rng.uniform(2.2, 4.4) for _ in range(6)] + [rng.uniform(5.4, 8.2) for _ in range(4)]
    harm_phases = [rng.uniform(0.0, math.pi * 2.0) for _ in range(10)]
    harm_weights = [1.0] * 6 + [0.46] * 4
    harm_wsum = sum(harm_weights)

    rings = []
    for j in range(1, v_seg):
        z = float(z_levels[j])
        ring = []
        for i in range(u_seg):
            ang = math.pi * 0.5 + (i / u_seg) * math.pi * 2.0
            cx = math.cos(ang)
            cy = math.sin(ang)

            # Subtle organic waist-height tilt/undulation so waist looks hand-stacked, never lathe-turned!
            z_eff = z + 0.011 * math.sin(ang + 0.5) * math.exp(-((z - 0.53) / 0.16) ** 2)
            r0 = snowman_body_base_radius(z_eff)

            ref_v = Vector((cx * r0, cy * r0, z - 0.48))
            ref_n = ref_v.normalized() if ref_v.length > 1e-6 else Vector((0, 0, 1))
            disp = sum(w * math.sin(ref_n.dot(d) * f + ph) for d, f, ph, w in zip(harm_dirs, harm_freqs, harm_phases, harm_weights)) / harm_wsum

            bot_fade = min(1.0, z / 0.075)
            top_fade = min(1.0, (z_max - z) / 0.075)
            r = r0 * (1.0 + disp * 0.030 * bot_fade * top_fade)

            px = cx * r * 1.016
            py = cy * r * 0.986
            pz = z + disp * 0.010 * bot_fade * top_fade
            if pz < 0.006:
                pz = max(0.0, pz * 0.35)

            p = Vector((px, py, pz))

            for center, d_rad, d_depth in dimple_points:
                dist = (p - center).length
                if dist < d_rad * 1.65:
                    u_d = dist / d_rad
                    inward = math.exp(-u_d * u_d * 2.2) * d_depth
                    rim = math.exp(-((u_d - 1.12) ** 2) * 5.0) * (d_depth * 0.26)
                    radial_dir = Vector((px, py, 0.0)).normalized() if math.hypot(px, py) > 1e-4 else Vector((0, -1, 0))
                    p -= radial_dir * (inward - rim)

            ring.append(bm.verts.new(p))
        rings.append((j, ring))

    v_bot = bm.verts.new(Vector((0.0, 0.0, 0.0)))
    v_top = bm.verts.new(Vector((0.0, 0.0, z_max)))

    u_min, u_max = 0.02, 0.60
    v_min, v_max = 0.03, 0.97

    def body_uv_atlas(i_f: float, j_idx: int):
        return (u_min + (u_max - u_min) * (i_f / u_seg), v_min + (v_max - v_min) * (j_idx / v_seg))

    def body_uv_tile(i_f: float, j_idx: int):
        # Uniform metric tiling (~6.0 repeats around circumference, ~4.2 repeats bottom-to-top -> crisp real snow powder!)
        return ((i_f / u_seg) * 6.0, (j_idx / v_seg) * 4.2)

    for r_idx in range(len(rings) - 1):
        j0, ring0 = rings[r_idx]
        j1, ring1 = rings[r_idx + 1]
        for i in range(u_seg):
            inext = (i + 1) % u_seg
            f = bm.faces.new((ring0[i], ring0[inext], ring1[inext], ring1[i]))
            f.smooth = True
            coords = [(i, j0), (i + 1, j0), (i + 1, j1), (i, j1)]
            for loop, (ci, cj) in zip(f.loops, coords):
                loop[uv_atlas].uv = body_uv_atlas(ci, cj)
                loop[uv_tile].uv = body_uv_tile(ci, cj)

    j_first, first_ring = rings[0]
    for i in range(u_seg):
        inext = (i + 1) % u_seg
        f = bm.faces.new((v_bot, first_ring[inext], first_ring[i]))
        f.smooth = True
        for loop, (ci, cj) in zip(f.loops, [(i + 0.5, 0), (i + 1, j_first), (i, j_first)]):
            loop[uv_atlas].uv = body_uv_atlas(ci, cj)
            loop[uv_tile].uv = body_uv_tile(ci, cj)

    j_last, last_ring = rings[-1]
    for i in range(u_seg):
        inext = (i + 1) % u_seg
        f = bm.faces.new((last_ring[i], last_ring[inext], v_top))
        f.smooth = True
        for loop, (ci, cj) in zip(f.loops, [(i, j_last), (i + 1, j_last), (i + 0.5, v_seg)]):
            loop[uv_atlas].uv = body_uv_atlas(ci, cj)
            loop[uv_tile].uv = body_uv_tile(ci, cj)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    set_smooth_shading(me)
    me.uv_layers.active_index = 0
    obj = bpy.data.objects.new("Snow_Body", me)
    obj.data.materials.append(mat_snow)
    return link_obj(obj, parent)


# Exact analytical head surface query so eyes, nose & EVERY smile pebble sit cleanly protruding from snow!
HEAD_CENTER_Z = 0.192
HEAD_RX = 0.232
HEAD_RY = 0.224
HEAD_RZ = 0.218


def eval_head_front_y(sx: float, sz: float) -> float:
    """Computes exact front (-Y) surface coordinate on Snow_Head including cozy cheek fullness."""
    cos_p = max(-0.98, min(0.98, (sz - HEAD_CENTER_Z) / HEAD_RZ))
    sin_p = math.sqrt(max(0.01, 1.0 - cos_p * cos_p))
    cheek_boost = 1.0 + 0.045 * math.exp(-((cos_p + 0.24) / 0.45) ** 2) - 0.025 * max(0.0, cos_p - 0.45)
    rx_s = HEAD_RX * sin_p * cheek_boost
    ry_s = HEAD_RY * sin_p * cheek_boost
    ux = max(-0.95, min(0.95, sx / max(rx_s, 1e-4)))
    return -ry_s * math.sqrt(max(0.01, 1.0 - ux * ux))


def build_sculpted_snow_head(mat_snow, parent, dimple_points: list[tuple[Vector, float, float]]):
    """
    Sculpted charming Snow_Head with soft cheek fullness, hand-packed snow contours,
    recessed facial sockets, and dual UVs (UVMap atlas [0.64..0.98] + UVTile crisp snow powder!).
    """
    u_seg = 44
    v_seg = 28

    me = bpy.data.meshes.new("Snow_Head")
    bm = bmesh.new()
    uv_atlas = bm.loops.layers.uv.new("UVMap")
    uv_tile = bm.loops.layers.uv.new("UVTile")

    rng = np.random.default_rng(733)
    harm_dirs = [Vector((rng.normal(), rng.normal(), rng.normal())).normalized() for _ in range(8)]
    harm_freqs = [rng.uniform(2.2, 4.2) for _ in range(5)] + [rng.uniform(5.2, 7.6) for _ in range(3)]
    harm_phases = [rng.uniform(0.0, math.pi * 2.0) for _ in range(8)]
    harm_weights = [1.0] * 5 + [0.40] * 3
    harm_wsum = sum(harm_weights)

    rings = []
    for j in range(1, v_seg):
        phi = (j / v_seg) * math.pi
        sin_p = math.sin(phi)
        cos_p = -math.cos(phi)

        cheek_boost = 1.0 + 0.045 * math.exp(-((cos_p + 0.24) / 0.45) ** 2) - 0.025 * max(0.0, cos_p - 0.45)

        ring = []
        for i in range(u_seg):
            ang = math.pi * 0.5 + (i / u_seg) * math.pi * 2.0
            nx = math.cos(ang) * sin_p
            ny = math.sin(ang) * sin_p
            nz = cos_p
            nvec = Vector((nx, ny, nz))

            disp = sum(w * math.sin(nvec.dot(d) * f + ph) for d, f, ph, w in zip(harm_dirs, harm_freqs, harm_phases, harm_weights)) / harm_wsum
            face_calm = 0.50 if ny < -0.5 else 1.0
            mod = 1.0 + disp * 0.022 * face_calm

            px = nx * HEAD_RX * cheek_boost * mod
            py = ny * HEAD_RY * cheek_boost * mod
            pz = HEAD_CENTER_Z + nz * HEAD_RZ * mod

            if pz > HEAD_CENTER_Z + HEAD_RZ * 0.84:
                excess = pz - (HEAD_CENTER_Z + HEAD_RZ * 0.84)
                pz = HEAD_CENTER_Z + HEAD_RZ * 0.84 + excess * 0.52

            p = Vector((px, py, pz))

            for d_center, d_rad, d_depth in dimple_points:
                dist = (p - d_center).length
                if dist < d_rad * 1.7:
                    u_d = dist / d_rad
                    inward = math.exp(-u_d * u_d * 2.4) * d_depth
                    rim = math.exp(-((u_d - 1.15) ** 2) * 5.2) * (d_depth * 0.22)
                    out_dir = (p - Vector((0.0, 0.0, HEAD_CENTER_Z))).normalized()
                    p -= out_dir * (inward - rim)

            ring.append(bm.verts.new(p))
        rings.append((j, ring))

    v_bot = bm.verts.new(Vector((0.0, 0.0, HEAD_CENTER_Z - HEAD_RZ)))
    v_top = bm.verts.new(Vector((0.0, 0.0, HEAD_CENTER_Z + HEAD_RZ * 0.92)))

    u_min, u_max = 0.64, 0.98
    v_min, v_max = 0.12, 0.88

    def head_uv_atlas(i_f: float, j_idx: int):
        return (u_min + (u_max - u_min) * (i_f / u_seg), v_min + (v_max - v_min) * (j_idx / v_seg))

    def head_uv_tile(i_f: float, j_idx: int):
        # Match exact physical texel scale of body snow! (~3.6 around head, ~2.0 vertical)
        return ((i_f / u_seg) * 3.6, (j_idx / v_seg) * 2.0)

    for r_idx in range(len(rings) - 1):
        j0, ring0 = rings[r_idx]
        j1, ring1 = rings[r_idx + 1]
        for i in range(u_seg):
            inext = (i + 1) % u_seg
            f = bm.faces.new((ring0[i], ring0[inext], ring1[inext], ring1[i]))
            f.smooth = True
            for loop, (ci, cj) in zip(f.loops, [(i, j0), (i + 1, j0), (i + 1, j1), (i, j1)]):
                loop[uv_atlas].uv = head_uv_atlas(ci, cj)
                loop[uv_tile].uv = head_uv_tile(ci, cj)

    j_first, first_ring = rings[0]
    for i in range(u_seg):
        inext = (i + 1) % u_seg
        f = bm.faces.new((v_bot, first_ring[inext], first_ring[i]))
        f.smooth = True
        for loop, (ci, cj) in zip(f.loops, [(i + 0.5, 0), (i + 1, j_first), (i, j_first)]):
            loop[uv_atlas].uv = head_uv_atlas(ci, cj)
            loop[uv_tile].uv = head_uv_tile(ci, cj)

    j_last, last_ring = rings[-1]
    for i in range(u_seg):
        inext = (i + 1) % u_seg
        f = bm.faces.new((last_ring[i], last_ring[inext], v_top))
        f.smooth = True
        for loop, (ci, cj) in zip(f.loops, [(i, j_last), (i + 1, j_last), (i + 0.5, v_seg)]):
            loop[uv_atlas].uv = head_uv_atlas(ci, cj)
            loop[uv_tile].uv = head_uv_tile(ci, cj)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    set_smooth_shading(me)
    me.uv_layers.active_index = 0
    obj = bpy.data.objects.new("Snow_Head", me)
    obj.data.materials.append(mat_snow)
    return link_obj(obj, parent)


def catmull_rom_chain(ctrl_pts: list[Vector], samples_per_seg: int = 5) -> list[Vector]:
    if len(ctrl_pts) < 2:
        return list(ctrl_pts)
    ext = [ctrl_pts[0] + (ctrl_pts[0] - ctrl_pts[1])] + list(ctrl_pts) + [ctrl_pts[-1] + (ctrl_pts[-1] - ctrl_pts[-2])]
    out = []
    n_seg = len(ctrl_pts) - 1
    for i in range(n_seg):
        p0, p1, p2, p3 = ext[i], ext[i + 1], ext[i + 2], ext[i + 3]
        steps = samples_per_seg if i < n_seg - 1 else samples_per_seg + 1
        for k in range(steps):
            t = k / samples_per_seg
            t2 = t * t
            t3 = t2 * t
            pt = 0.5 * (
                (2.0 * p1)
                + (-p0 + p2) * t
                + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
                + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
            )
            out.append(pt)
    return out


def make_knitted_cloth_ribbon(
    name: str,
    centers: list[Vector],
    normals: list[Vector],
    widths: list[float],
    thicknesses: list[float],
    pleat_amps: list[float],
    mat,
    parent,
    closed_loop: bool = False,
    uv_v_scale: float = 3.2,
    uv_u_scale: float = 1.0,
    seed: int = 801,
):
    """Plush rounded-rectangle knitted wool scarf strip with soft rolled edges, natural folds & strip UVs."""
    n_pts = len(centers)
    prof_n = 14
    prof_coords = []
    for k in range(prof_n):
        ang = (k / prof_n) * math.pi * 2.0
        ca = math.cos(ang)
        sa = math.sin(ang)
        sx = math.copysign(abs(ca) ** 0.56, ca)
        sy = math.copysign(abs(sa) ** 0.72, sa)
        edge_roll = 1.0 + 0.16 * math.exp(-((abs(sx) - 0.86) / 0.18) ** 2)
        prof_coords.append((sx, sy * edge_roll))

    arc_len = [0.0]
    for i in range(1, n_pts):
        arc_len.append(arc_len[-1] + (centers[i] - centers[i - 1]).length)

    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    rings = []
    for i in range(n_pts):
        p = centers[i]
        if closed_loop:
            tan = (centers[(i + 1) % n_pts] - centers[(i - 1) % n_pts]).normalized()
        elif i == 0:
            tan = (centers[1] - centers[0]).normalized()
        elif i == n_pts - 1:
            tan = (centers[-1] - centers[-2]).normalized()
        else:
            tan = (centers[i + 1] - centers[i - 1]).normalized()

        n_out = normals[i].normalized()
        n_out = (n_out - tan * n_out.dot(tan)).normalized()
        across = tan.cross(n_out).normalized()
        n_out = across.cross(tan).normalized()

        hw = widths[i] * 0.5
        ht = thicknesses[i] * 0.5
        pleat = pleat_amps[i]
        s_len = arc_len[i]

        ring = []
        for sx, sy in prof_coords:
            wave1 = math.sin(sx * math.pi * 1.8 + s_len * 4.5 + seed * 0.7)
            wave2 = math.cos(sx * math.pi * 2.7 - s_len * 3.1 + seed * 1.3)
            fold_n = (wave1 * 0.65 + wave2 * 0.35) * pleat
            w_mod = 1.0 + 0.032 * math.sin(s_len * 7.0 + seed)
            offset = across * (sx * hw * w_mod) + n_out * (sy * ht + fold_n)
            ring.append(bm.verts.new(p + offset))
        rings.append(ring)

    seg_count = n_pts if closed_loop else n_pts - 1
    for i in range(seg_count):
        inext = (i + 1) % n_pts
        r0 = rings[i]
        r1 = rings[inext]
        v0 = arc_len[i] * uv_v_scale
        v1 = (arc_len[-1] + (centers[0] - centers[-1]).length) * uv_v_scale if (closed_loop and i == n_pts - 1) else arc_len[inext] * uv_v_scale
        for k in range(prof_n):
            kn = (k + 1) % prof_n
            f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
            f.smooth = True
            u0 = (k / prof_n) * 2.0 * uv_u_scale
            u1 = ((k + 1) / prof_n) * 2.0 * uv_u_scale
            for loop, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                loop[uv_layer].uv = uv

    if not closed_loop and n_pts >= 2:
        for end_idx, flip in ((0, True), (n_pts - 1, False)):
            ring = rings[end_idx]
            c_pt = sum((v.co for v in ring), Vector((0, 0, 0))) / len(ring)
            end_tan = (centers[0] - centers[1]).normalized() if flip else (centers[-1] - centers[-2]).normalized()
            v_c = bm.verts.new(c_pt + end_tan * (thicknesses[end_idx] * 0.28))
            v_cap = arc_len[end_idx] * uv_v_scale
            for k in range(prof_n):
                kn = (k + 1) % prof_n
                verts = (ring[kn], ring[k], v_c) if flip else (ring[k], ring[kn], v_c)
                f = bm.faces.new(verts)
                f.smooth = True
                u0 = (k / prof_n) * 2.0 * uv_u_scale
                u1 = ((k + 1) / prof_n) * 2.0 * uv_u_scale
                uvs = [(u1, v_cap), (u0, v_cap), (0.5 * (u0 + u1), v_cap + 0.04)] if flip else [(u0, v_cap), (u1, v_cap), (0.5 * (u0 + u1), v_cap + 0.04)]
                for loop, uv in zip(f.loops, uvs):
                    loop[uv_layer].uv = uv

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    set_smooth_shading(me)
    obj = bpy.data.objects.new(name, me)
    obj.data.materials.append(mat)
    return link_obj(obj, parent)


def make_organic_twig_branch(
    name: str,
    ctrl_pts: list[tuple[float, float, float]],
    radii: list[float],
    mat,
    parent,
    sides: int = 8,
    samples_per_seg: int = 3,
    seed: int = 901,
    uv_v_scale: float = 4.2,
):
    vecs = [Vector(p) for p in ctrl_pts]
    pts = catmull_rom_chain(vecs, samples_per_seg=samples_per_seg)
    n_pts = len(pts)

    t_ctrl = np.linspace(0.0, 1.0, len(radii))
    t_samp = np.linspace(0.0, 1.0, n_pts)
    r_samp = np.interp(t_samp, t_ctrl, radii)

    arc_len = [0.0]
    for i in range(1, n_pts):
        arc_len.append(arc_len[-1] + (pts[i] - pts[i - 1]).length)

    rng = np.random.default_rng(seed)
    ecc_phase = rng.uniform(0.0, math.pi * 2.0)
    knot_t = rng.uniform(0.28, 0.72)

    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    rings = []
    prev_up = Vector((0, 0, 1))
    for i, p in enumerate(pts):
        if i == 0:
            tan = (pts[1] - pts[0]).normalized()
        elif i == n_pts - 1:
            tan = (pts[-1] - pts[-2]).normalized()
        else:
            tan = (pts[i + 1] - pts[i - 1]).normalized()
        if abs(tan.dot(prev_up)) > 0.92:
            prev_up = Vector((0, 1, 0))
        side = tan.cross(prev_up).normalized()
        up = side.cross(tan).normalized()
        prev_up = up

        t = i / max(1, n_pts - 1)
        knot_swell = 1.0 + 0.16 * math.exp(-((t - knot_t) / 0.11) ** 2)
        r_base = float(r_samp[i]) * knot_swell
        ring = []
        for s in range(sides):
            ang = (s / sides) * math.pi * 2.0
            flute = 1.0 + 0.09 * math.cos(ang * 2.0 + ecc_phase + t * 2.4) + 0.05 * math.sin(ang * 3.0 - t * 3.5)
            r = r_base * flute
            offset = (side * math.cos(ang) + up * math.sin(ang)) * r
            ring.append(bm.verts.new(p + offset))
        rings.append(ring)

    for i in range(n_pts - 1):
        r0, r1 = rings[i], rings[i + 1]
        v0, v1 = arc_len[i] * uv_v_scale, arc_len[i + 1] * uv_v_scale
        for s in range(sides):
            sn = (s + 1) % sides
            f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            f.smooth = True
            u0, u1 = s / sides, (s + 1) / sides
            for loop, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                loop[uv_layer].uv = uv

    v_tip = bm.verts.new(pts[-1] + (pts[-1] - pts[-2]).normalized() * (float(r_samp[-1]) * 0.9))
    for s in range(sides):
        sn = (s + 1) % sides
        f = bm.faces.new((rings[-1][s], rings[-1][sn], v_tip))
        f.smooth = True
        for loop in f.loops:
            loop[uv_layer].uv = (0.5, arc_len[-1] * uv_v_scale + 0.05)

    v_base = bm.verts.new(pts[0])
    for s in range(sides):
        sn = (s + 1) % sides
        f = bm.faces.new((rings[0][sn], rings[0][s], v_base))
        f.smooth = True
        for loop in f.loops:
            loop[uv_layer].uv = (0.5, 0.0)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    set_smooth_shading(me)
    obj = bpy.data.objects.new(name, me)
    obj.data.materials.append(mat)
    return link_obj(obj, parent)


def make_organic_coal_stone(
    name: str,
    radius: float,
    scale_vec: tuple[float, float, float],
    seed: int,
    mat,
    loc: tuple[float, float, float],
    rot: tuple[float, float, float],
    parent,
    subdivisions: int = 2,
):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdivisions, radius=radius)

    rng = np.random.default_rng(seed)
    dirs = [Vector((rng.normal(), rng.normal(), rng.normal())).normalized() for _ in range(5)]
    freqs = [rng.uniform(2.0, 3.6) for _ in range(5)]
    phases = [rng.uniform(0.0, 6.28) for _ in range(5)]
    sx, sy, sz = scale_vec

    for v in bm.verts:
        n = v.co.normalized()
        d_val = sum(math.sin(n.dot(d) * f + ph) for d, f, ph in zip(dirs, freqs, phases)) / 5.0
        flat_mod = 1.0 - 0.12 * max(0.0, n.dot(dirs[0]) - 0.35)
        r_mod = (1.0 + 0.12 * d_val) * flat_mod
        v.co = Vector((v.co.x * sx * r_mod, v.co.y * sy * r_mod, v.co.z * sz * r_mod))

    uv_layer = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        f.smooth = True
        for loop in f.loops:
            c = loop.vert.co.normalized()
            u = 0.5 + math.atan2(c.y, c.x) / (2.0 * math.pi)
            v_uv = 0.5 + math.asin(max(-1.0, min(1.0, c.z))) / math.pi
            loop[uv_layer].uv = (u * 2.0, v_uv * 2.0)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    set_smooth_shading(me)
    obj = bpy.data.objects.new(name, me)
    obj.location = loc
    obj.rotation_euler = Euler(rot, "XYZ")
    obj.data.materials.append(mat)
    return link_obj(obj, parent)


def make_organic_carrot_nose(mat_carrot, parent):
    """
    Organic hand-picked winter carrot (Pass 2):
      Natural gently curved root silhouette, subtle irregular soft creases (NO corrugated rings!),
      plump snow-tucked shoulder & soft rounded tip.
    """
    sides = 18
    y_surf = eval_head_front_y(0.0, 0.184)
    ctrl = [
        Vector((0.0, y_surf + 0.022, 0.185)),
        Vector((0.002, y_surf - 0.032, 0.186)),
        Vector((0.004, y_surf - 0.092, 0.180)),
        Vector((0.006, y_surf - 0.148, 0.168)),
    ]
    pts = catmull_rom_chain(ctrl, samples_per_seg=6)
    n_pts = len(pts)

    # Just 4 subtle, uneven natural root indent swells (NOT uniform accordion rings!)
    ring_locs = [(0.24, 0.032), (0.47, 0.026), (0.68, 0.022), (0.83, 0.018)]

    me = bpy.data.meshes.new("Carrot_Nose")
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    rings = []
    prev_up = Vector((0, 0, 1))
    for i, p in enumerate(pts):
        t = i / max(1, n_pts - 1)
        if i == 0:
            tan = (pts[1] - pts[0]).normalized()
        elif i == n_pts - 1:
            tan = (pts[-1] - pts[-2]).normalized()
        else:
            tan = (pts[i + 1] - pts[i - 1]).normalized()
        side = tan.cross(prev_up).normalized()
        up = side.cross(tan).normalized()
        prev_up = up

        if t < 0.10:
            r_profile = 0.033 + 0.0045 * math.sin((t / 0.10) * math.pi * 0.5)
        else:
            u_t = (t - 0.10) / 0.90
            r_profile = 0.0375 * ((1.0 - u_t) ** 0.78) + 0.0055 * (1.0 - u_t * 0.25)

        ring = []
        for s in range(sides):
            ang = (s / sides) * math.pi * 2.0
            # Broken partial lenticel dips (only on parts of circumference so it feels hand-grown!)
            dip = 0.0
            for idx_r, (rl, depth) in enumerate(ring_locs):
                ang_mask = 0.5 + 0.5 * math.cos(ang + idx_r * 2.1)
                dip += depth * ang_mask * math.exp(-((t - rl) / 0.035) ** 2)
            lumpy = 1.0 + 0.045 * math.cos(ang * 2.0 + t * 2.6) + 0.028 * math.sin(ang * 3.0 - t * 4.2)
            r = r_profile * (1.0 - dip) * lumpy
            offset = (side * math.cos(ang) * 1.04 + up * math.sin(ang) * 0.97) * r
            ring.append(bm.verts.new(p + offset))
        rings.append((t, ring))

    for i in range(n_pts - 1):
        t0, r0 = rings[i]
        t1, r1 = rings[i + 1]
        for s in range(sides):
            sn = (s + 1) % sides
            f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            f.smooth = True
            u0, u1 = s / sides, (s + 1) / sides
            for loop, uv in zip(f.loops, [(u0, t0), (u1, t0), (u1, t1), (u0, t1)]):
                loop[uv_layer].uv = uv

    tip_tan = (pts[-1] - pts[-2]).normalized()
    v_tip = bm.verts.new(pts[-1] + tip_tan * 0.007)
    for s in range(sides):
        sn = (s + 1) % sides
        f = bm.faces.new((rings[-1][1][s], rings[-1][1][sn], v_tip))
        f.smooth = True
        for loop in f.loops:
            loop[uv_layer].uv = (0.5, 0.99)

    v_base = bm.verts.new(pts[0])
    for s in range(sides):
        sn = (s + 1) % sides
        f = bm.faces.new((rings[0][1][sn], rings[0][1][s], v_base))
        f.smooth = True
        for loop in f.loops:
            loop[uv_layer].uv = (0.5, 0.02)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    set_smooth_shading(me)
    obj = bpy.data.objects.new("Carrot_Nose", me)
    obj.data.materials.append(mat_carrot)
    return link_obj(obj, parent)


def build_handcrafted_top_hat(mat_hat, mat_band, parent):
    """Hand-shaped charcoal felt top hat with thick rolled brim, concave waist & folded crimson band."""
    hat_grp = make_empty("TopHat", (0.012, 0.005, 0.354), parent)
    hat_grp.rotation_euler = Euler((math.radians(-4.5), math.radians(6.2), math.radians(-2.0)), "XYZ")

    rad_seg = 40

    # 1. Thick Rolled-Edge Felt Brim
    brim_prof = [
        (0.115, -0.008),
        (0.158, -0.004),
        (0.205, 0.002),
        (0.244, 0.010),
        (0.266, 0.017),
        (0.274, 0.024),
        (0.275, 0.032),
        (0.267, 0.039),
        (0.246, 0.038),
        (0.212, 0.031),
        (0.172, 0.025),
        (0.150, 0.026),
        (0.125, 0.016),
    ]
    me_brim = bpy.data.meshes.new("Hat_Brim")
    bm_b = bmesh.new()
    uv_b = bm_b.loops.layers.uv.new("UVMap")
    rings_b = []
    for pr, pz in brim_prof:
        ring = []
        for i in range(rad_seg):
            ang = (i / rad_seg) * math.pi * 2.0
            ca, sa = math.cos(ang), math.sin(ang)
            outer_w = max(0.0, (pr - 0.145) / 0.130)
            saddle = outer_w * outer_w * (0.023 * (ca * ca) - 0.010 * (sa * sa))
            hand_wave = outer_w * (0.004 * math.sin(ang * 3.0 + 0.7) + 0.0025 * math.cos(ang * 5.0 - 0.4))
            r_mod = pr * (1.0 + 0.014 * math.sin(ang * 2.0 + 0.5) * outer_w)
            ring.append(bm_b.verts.new(Vector((ca * r_mod, sa * r_mod, pz + saddle + hand_wave))))
        rings_b.append(ring)

    n_bp = len(brim_prof)
    for k in range(n_bp):
        kn = (k + 1) % n_bp
        for i in range(rad_seg):
            inext = (i + 1) % rad_seg
            f = bm_b.faces.new((rings_b[k][i], rings_b[k][inext], rings_b[kn][inext], rings_b[kn][i]))
            f.smooth = True
            u0, u1 = (i / rad_seg) * 3.2, ((i + 1) / rad_seg) * 3.2
            v0, v1 = (k / n_bp) * 1.6, ((k + 1) / n_bp) * 1.6
            for loop, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                loop[uv_b].uv = uv

    bmesh.ops.recalc_face_normals(bm_b, faces=bm_b.faces)
    bm_b.to_mesh(me_brim)
    bm_b.free()
    set_smooth_shading(me_brim)
    brim_obj = bpy.data.objects.new("Hat_Brim", me_brim)
    brim_obj.data.materials.append(mat_hat)
    link_obj(brim_obj, hat_grp)

    # 2. Hand-Shaped Concave-Waist Softly Slouched Felt Crown
    crown_prof = [
        (0.148, 0.014),
        (0.153, 0.028),
        (0.151, 0.062),
        (0.147, 0.106),
        (0.152, 0.152),
        (0.162, 0.196),
        (0.172, 0.232),
        (0.175, 0.248),
        (0.168, 0.261),
        (0.152, 0.268),
        (0.118, 0.267),
        (0.072, 0.262),
        (0.030, 0.260),
    ]
    me_cr = bpy.data.meshes.new("Hat_Crown")
    bm_c = bmesh.new()
    uv_c = bm_c.loops.layers.uv.new("UVMap")
    rings_c = []
    for pr, pz in crown_prof:
        h_frac = min(1.0, max(0.0, (pz - 0.02) / 0.24))
        ring = []
        for i in range(rad_seg):
            ang = (i / rad_seg) * math.pi * 2.0
            ca, sa = math.cos(ang), math.sin(ang)
            slouch_x = 0.011 * (h_frac ** 1.6)
            slouch_y = -0.005 * (h_frac ** 1.6)
            organic_r = 1.0 + 0.016 * h_frac * math.sin(ang * 3.0 + 0.9) + 0.010 * h_frac * math.cos(ang * 2.0 - 0.3)
            top_slant = (0.007 * ca - 0.004 * sa) * (h_frac ** 1.4)
            ring.append(bm_c.verts.new(Vector((ca * pr * organic_r + slouch_x, sa * pr * organic_r + slouch_y, pz + top_slant))))
        rings_c.append(ring)

    n_cp = len(crown_prof)
    for k in range(n_cp - 1):
        for i in range(rad_seg):
            inext = (i + 1) % rad_seg
            f = bm_c.faces.new((rings_c[k][i], rings_c[k][inext], rings_c[k + 1][inext], rings_c[k + 1][i]))
            f.smooth = True
            u0, u1 = (i / rad_seg) * 3.2, ((i + 1) / rad_seg) * 3.2
            v0, v1 = (k / n_cp) * 1.9, ((k + 1) / n_cp) * 1.9
            for loop, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                loop[uv_c].uv = uv

    v_ctop = bm_c.verts.new(Vector((0.011, -0.005, 0.259)))
    for i in range(rad_seg):
        inext = (i + 1) % rad_seg
        f = bm_c.faces.new((rings_c[-1][i], rings_c[-1][inext], v_ctop))
        f.smooth = True
        for loop in f.loops:
            loop[uv_c].uv = (0.5, 1.9)

    v_cbot = bm_c.verts.new(Vector((0.0, 0.0, 0.014)))
    for i in range(rad_seg):
        inext = (i + 1) % rad_seg
        f = bm_c.faces.new((rings_c[0][inext], rings_c[0][i], v_cbot))
        f.smooth = True
        for loop in f.loops:
            loop[uv_c].uv = (0.5, 0.0)

    bmesh.ops.recalc_face_normals(bm_c, faces=bm_c.faces)
    bm_c.to_mesh(me_cr)
    bm_c.free()
    set_smooth_shading(me_cr)
    crown_obj = bpy.data.objects.new("Hat_Crown", me_cr)
    crown_obj.data.materials.append(mat_hat)
    link_obj(crown_obj, hat_grp)

    # 3. Solid-Thickness Folded Crimson Wool-Grosgrain Hatband
    band_prof = [
        (0.149, 0.022),
        (0.161, 0.025),
        (0.163, 0.034),
        (0.162, 0.052),
        (0.161, 0.069),
        (0.159, 0.076),
        (0.148, 0.077),
    ]
    me_hb = bpy.data.meshes.new("Hat_Band")
    bm_h = bmesh.new()
    uv_h = bm_h.loops.layers.uv.new("UVMap")
    rings_h = []
    for pr, pz in band_prof:
        h_frac = min(1.0, max(0.0, (pz - 0.02) / 0.24))
        ring = []
        for i in range(rad_seg):
            ang = (i / rad_seg) * math.pi * 2.0
            ca, sa = math.cos(ang), math.sin(ang)
            slouch_x = 0.011 * (h_frac ** 1.6)
            slouch_y = -0.005 * (h_frac ** 1.6)
            tuck_bump = 0.0048 * math.exp(-((ang - 5.45) / 0.24) ** 2)
            gather = 0.0015 * math.sin(ang * 7.0 + pz * 40.0)
            r_eff = (pr + tuck_bump + gather) * (1.0 + 0.016 * h_frac * math.sin(ang * 3.0 + 0.9))
            ring.append(bm_h.verts.new(Vector((ca * r_eff + slouch_x, sa * r_eff + slouch_y, pz))))
        rings_h.append(ring)

    n_hp = len(band_prof)
    for k in range(n_hp):
        kn = (k + 1) % n_hp
        for i in range(rad_seg):
            inext = (i + 1) % rad_seg
            f = bm_h.faces.new((rings_h[k][i], rings_h[k][inext], rings_h[kn][inext], rings_h[kn][i]))
            f.smooth = True
            u0, u1 = (i / rad_seg) * 4.0, ((i + 1) / rad_seg) * 4.0
            v0, v1 = (k / n_hp) * 1.0, ((k + 1) / n_hp) * 1.0
            for loop, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                loop[uv_h].uv = uv

    bmesh.ops.recalc_face_normals(bm_h, faces=bm_h.faces)
    bm_h.to_mesh(me_hb)
    bm_h.free()
    set_smooth_shading(me_hb)
    hb_obj = bpy.data.objects.new("Hat_Band", me_hb)
    hb_obj.data.materials.append(mat_band)
    link_obj(hb_obj, hat_grp)

    return hat_grp


def build_handknitted_scarf(mat_scarf, parent):
    """
    Zero-clipping plush hand-knitted wool scarf (Pass 2):
      - Inner wrap hugs sculpted neck snugly (zero hollow gap!)
      - Outer wrap dynamically clears exact snow torso surface at its lower hem (zero jagged clip!)
      - Sculpted folded cinch cross-over + 2 distinct asymmetric softly waving tails + organic fringes!
    """
    scarf_grp = make_empty("ScarfAssembly", (0, 0, 0), parent)

    # 1. Inner snug knitted wrap hugging neck cleanly (zero side gap!)
    n_wrap = 32
    inner_pts, inner_norms, inner_w, inner_t, inner_p = [], [], [], [], []
    for k in range(n_wrap):
        ang = (k / n_wrap) * math.pi * 2.0
        front_dip = -0.018 * max(0.0, -math.sin(ang))
        z = 1.008 + front_dip + 0.007 * math.cos(ang * 2.0)
        # Hug neck closely all around so zero dark gap appears along sides!
        r_neck = max(snowman_body_base_radius(z - 0.03), 0.190)
        r = r_neck + 0.008 + 0.006 * math.sin(ang * 3.0)
        inner_pts.append(Vector((math.cos(ang) * r * 1.010, math.sin(ang) * r * 0.986, z)))
        inner_norms.append(Vector((math.cos(ang), math.sin(ang), 0.25)).normalized())
        inner_w.append(0.104 + 0.010 * math.sin(ang * 2.0 + 0.4))
        inner_t.append(0.033 + 0.004 * math.cos(ang * 3.0))
        inner_p.append(0.0055)
    make_knitted_cloth_ribbon(
        "Scarf_Wrap_Inner",
        inner_pts, inner_norms, inner_w, inner_t, inner_p,
        mat_scarf, scarf_grp, closed_loop=True, uv_v_scale=2.2, uv_u_scale=1.0, seed=811,
    )

    # 2. Outer cozy overlapping wrap — dynamically clears the snow shoulder curve at its lower skirt!
    outer_pts, outer_norms, outer_w, outer_t, outer_p = [], [], [], [], []
    for k in range(n_wrap):
        ang = (k / n_wrap) * math.pi * 2.0
        knot_ang = -math.pi * 0.5 + 0.38
        d_knot = math.cos(ang - knot_ang)
        z = 0.968 - 0.016 * max(0.0, d_knot) + 0.012 * math.sin(ang + 0.4)
        w_cur = 0.106 + 0.012 * (0.5 + 0.5 * math.sin(ang * 3.0))
        # Guarantee lower hem (z - w_cur*0.46) clears snowman_body_base_radius cleanly!
        r_lower = snowman_body_base_radius(z - w_cur * 0.45)
        r_mid = snowman_body_base_radius(z)
        r_safe = max(r_mid + 0.036, r_lower + 0.014) + 0.014 * max(0.0, d_knot)
        outer_pts.append(Vector((math.cos(ang) * r_safe * 1.018, math.sin(ang) * r_safe * 0.988, z)))
        # Angle normal slightly downward-outward so the knitted collar drapes naturally over rounded shoulders!
        outer_norms.append(Vector((math.cos(ang), math.sin(ang), 0.32)).normalized())
        outer_w.append(w_cur)
        outer_t.append(0.034 + 0.005 * max(0.0, d_knot))
        outer_p.append(0.008)
    make_knitted_cloth_ribbon(
        "Scarf_Wrap_Outer",
        outer_pts, outer_norms, outer_w, outer_t, outer_p,
        mat_scarf, scarf_grp, closed_loop=True, uv_v_scale=2.2, uv_u_scale=1.0, seed=823,
    )

    # 3. Sculpted Folded Cross-Over Cinch (sits smoothly over outer wrap junction)
    cinch_ctrl = [
        Vector((0.042, -0.278, 1.008)),
        Vector((0.108, -0.298, 0.990)),
        Vector((0.162, -0.278, 0.952)),
        Vector((0.144, -0.292, 0.916)),
        Vector((0.080, -0.302, 0.922)),
    ]
    cinch_pts = catmull_rom_chain(cinch_ctrl, samples_per_seg=4)
    cinch_norms = [Vector((p.x * 0.48, -1.0, (p.z - 0.955) * 1.4)).normalized() for p in cinch_pts]
    cinch_w = [0.088 + 0.018 * math.sin((i / max(1, len(cinch_pts) - 1)) * math.pi) for i in range(len(cinch_pts))]
    cinch_t = [0.032 + 0.008 * math.sin((i / max(1, len(cinch_pts) - 1)) * math.pi) for i in range(len(cinch_pts))]
    cinch_p = [0.0075] * len(cinch_pts)
    make_knitted_cloth_ribbon(
        "Scarf_Cinch_Fold",
        cinch_pts, cinch_norms, cinch_w, cinch_t, cinch_p,
        mat_scarf, scarf_grp, closed_loop=False, uv_v_scale=2.5, uv_u_scale=0.95, seed=839,
    )

    def build_draped_tail(
        t_name: str,
        xy_angles_z: list[tuple[float, float, float]],
        w_start: float,
        w_end: float,
        thick: float,
        pleat_amp: float,
        fringe_count: int,
        twist_sign: float,
        seed: int,
    ):
        ctrl_pts = []
        for ang_front, z_h, clear in xy_angles_z:
            r_surf = snowman_body_base_radius(z_h)
            r_tot = r_surf + clear
            a = -math.pi * 0.5 + ang_front
            ctrl_pts.append(Vector((math.cos(a) * r_tot * 1.018, math.sin(a) * r_tot * 0.988, z_h)))

        pts = catmull_rom_chain(ctrl_pts, samples_per_seg=5)
        n = len(pts)
        norms, widths, thicks, pleats = [], [], [], []
        for i, p in enumerate(pts):
            u = i / max(1, n - 1)
            twist = twist_sign * 0.22 * (u ** 1.35)
            n_out = Vector((p.x + twist * 0.35, p.y, 0.06 * (1.0 - u))).normalized()
            norms.append(n_out)
            widths.append(w_start + (w_end - w_start) * (u ** 0.72))
            thicks.append(thick * (1.0 - 0.12 * u))
            pleats.append(pleat_amp * (0.55 + 0.65 * math.sin(u * math.pi * 0.85)))

        tail_obj = make_knitted_cloth_ribbon(
            t_name, pts, norms, widths, thicks, pleats,
            mat_scarf, scarf_grp, closed_loop=False, uv_v_scale=2.4, uv_u_scale=1.0, seed=seed,
        )

        # Softly curved, slightly varied handcrafted chunky yarn fringes along tail hem
        p_end = pts[-1]
        tan_end = (pts[-1] - pts[-2]).normalized()
        n_end = norms[-1]
        across_end = tan_end.cross(n_end).normalized()
        rng = np.random.default_rng(seed + 55)
        half_w_end = widths[-1] * 0.44
        for fi in range(fringe_count):
            frac = -1.0 + 2.0 * (fi / max(1, fringe_count - 1))
            base_pt = p_end + across_end * (frac * half_w_end) + n_end * float(rng.uniform(-0.003, 0.003))
            f_len = float(rng.uniform(0.052, 0.072))
            splay = frac * 0.015 + float(rng.uniform(-0.008, 0.008))
            curl_y = float(rng.uniform(-0.009, 0.005))
            mid_pt = base_pt + Vector((splay * 0.45, curl_y * 0.4, -f_len * 0.52)) + n_end * 0.006
            tip_pt = base_pt + Vector((splay, curl_y, -f_len)) + n_end * 0.002
            make_organic_twig_branch(
                f"{t_name}_Fringe_{fi}",
                [tuple(base_pt), tuple(mid_pt), tuple(tip_pt)],
                [0.0074, 0.0062, 0.0040],
                mat_scarf,
                scarf_grp,
                sides=5,
                samples_per_seg=2,
                seed=seed + fi * 13,
                uv_v_scale=6.0,
            )
        return tail_obj

    # 4A. Long Front-Right Draped Tail (graceful organic S-wave curling over right chest/belly)
    build_draped_tail(
        "Scarf_Tail_Long",
        xy_angles_z=[
            (0.38, 0.938, 0.056),
            (0.49, 0.822, 0.048),
            (0.60, 0.692, 0.044),
            (0.55, 0.562, 0.040),
        ],
        w_start=0.095,
        w_end=0.134,
        thick=0.028,
        pleat_amp=0.0090,
        fringe_count=7,
        twist_sign=1.0,
        seed=851,
    )

    # 4B. Shorter Layered Front Tail (sweeping gently inward/forward at distinct non-parallel angle!)
    build_draped_tail(
        "Scarf_Tail_Short",
        xy_angles_z=[
            (0.32, 0.922, 0.032),
            (0.24, 0.835, 0.030),
            (0.18, 0.742, 0.034),
            (0.24, 0.662, 0.038),
        ],
        w_start=0.084,
        w_end=0.116,
        thick=0.026,
        pleat_amp=0.0080,
        fringe_count=6,
        twist_sign=-0.85,
        seed=864,
    )

    return scarf_grp


def build_asymmetric_twig_arms(mat_twig, parent):
    """Asymmetric gnarled winter woodland twig arms with natural branch collars & tapered forks."""
    arms_grp = make_empty("TwigArms", (0, 0, 0), parent)

    # RIGHT ARM (+X): warm welcoming upward curve + delicate forked twigs
    r_main = [
        (0.252, -0.012, 0.825),
        (0.385, -0.038, 0.858),
        (0.520, -0.068, 0.916),
        (0.628, -0.092, 0.986),
        (0.716, -0.106, 1.046),
    ]
    make_organic_twig_branch("Twig_Arm_R_Main", r_main, [0.028, 0.022, 0.017, 0.013, 0.0052], mat_twig, arms_grp, sides=8, samples_per_seg=3, seed=911)
    make_organic_twig_branch("Twig_Arm_R_ForkTop", [(0.596, -0.086, 0.964), (0.648, -0.098, 1.032), (0.688, -0.108, 1.098)], [0.014, 0.009, 0.0040], mat_twig, arms_grp, sides=6, samples_per_seg=2, seed=919)
    make_organic_twig_branch("Twig_Arm_R_Bud", [(0.646, -0.097, 1.028), (0.618, -0.102, 1.084)], [0.008, 0.0034], mat_twig, arms_grp, sides=5, samples_per_seg=2, seed=923)
    make_organic_twig_branch("Twig_Arm_R_ForkLow", [(0.580, -0.082, 0.952), (0.654, -0.102, 0.938), (0.710, -0.116, 0.915)], [0.012, 0.0074, 0.0036], mat_twig, arms_grp, sides=6, samples_per_seg=2, seed=929)
    make_organic_twig_branch("Twig_Arm_R_Spur", [(0.438, -0.050, 0.878), (0.482, -0.072, 0.844)], [0.0095, 0.0036], mat_twig, arms_grp, sides=5, samples_per_seg=2, seed=937)

    # LEFT ARM (-X): distinct asymmetric relaxed curve + mid-limb upward bud-twig + 3-way end fork
    l_main = [
        (-0.254, -0.020, 0.800),
        (-0.394, -0.054, 0.820),
        (-0.528, -0.088, 0.874),
        (-0.636, -0.112, 0.926),
        (-0.718, -0.124, 0.966),
    ]
    make_organic_twig_branch("Twig_Arm_L_Main", l_main, [0.027, 0.021, 0.0165, 0.012, 0.0050], mat_twig, arms_grp, sides=8, samples_per_seg=3, seed=947)
    make_organic_twig_branch("Twig_Arm_L_ForkUp", [(-0.594, -0.102, 0.906), (-0.644, -0.114, 0.976), (-0.674, -0.118, 1.034)], [0.013, 0.0084, 0.0038], mat_twig, arms_grp, sides=6, samples_per_seg=2, seed=953)
    make_organic_twig_branch("Twig_Arm_L_ForkDn", [(-0.612, -0.106, 0.915), (-0.670, -0.125, 0.886), (-0.716, -0.136, 0.856)], [0.0115, 0.0070, 0.0035], mat_twig, arms_grp, sides=6, samples_per_seg=2, seed=967)
    make_organic_twig_branch("Twig_Arm_L_MidTwig", [(-0.464, -0.072, 0.846), (-0.498, -0.084, 0.910), (-0.518, -0.090, 0.948)], [0.011, 0.0066, 0.0034], mat_twig, arms_grp, sides=5, samples_per_seg=2, seed=977)

    return arms_grp


# ============================================================================
# Real Cycles Ambient Occlusion Baking into Snow Albedo (UVMap Channel 0)
# ============================================================================

def bake_snow_ao_into_material(snow_body_obj, snow_head_obj, mat_snow, base_albedo: np.ndarray):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 48
    scene.cycles.use_denoising = False
    scene.cycles.bake_type = "AO"

    bpy.ops.mesh.primitive_plane_add(size=6.0, location=(0, 0, -0.002))
    tmp_floor = bpy.context.active_object
    tmp_floor.name = "_TmpBakeGround"

    world = bpy.data.worlds.new("_BakeWorld")
    scene.world = world
    world.light_settings.distance = 0.40

    sz = base_albedo.shape[0]
    ao_img = bpy.data.images.new("_SnowAO_Bake", width=sz, height=sz, alpha=False, float_buffer=True)
    ao_img.colorspace_settings.name = "Non-Color"

    nt = mat_snow.node_tree
    bake_node = nt.nodes.new("ShaderNodeTexImage")
    bake_node.image = ao_img
    nt.nodes.active = bake_node
    for n in nt.nodes:
        n.select = (n == bake_node)

    # Ensure UVMap (channel 0) is active bake UV on both Snow meshes
    snow_body_obj.data.uv_layers.active_index = 0
    snow_head_obj.data.uv_layers.active_index = 0

    bpy.ops.object.select_all(action="DESELECT")
    snow_body_obj.select_set(True)
    snow_head_obj.select_set(True)
    bpy.context.view_layer.objects.active = snow_body_obj

    bpy.ops.object.bake(type="AO", margin=10, margin_type="EXTEND", use_clear=True)

    ao_rgba = blender_image_to_array(ao_img)
    ao = np.clip(ao_rgba[..., 0], 0.0, 1.0)

    nt.nodes.remove(bake_node)
    bpy.data.images.remove(ao_img)
    bpy.data.objects.remove(tmp_floor, do_unlink=True)
    bpy.data.worlds.remove(world)

    # Delicate twilight ice-blue snow subsurface crevice tint (zero dirty gray!)
    shadow_amt = np.clip(1.0 - ao, 0.0, 1.0) ** 1.18
    blend = np.clip(shadow_amt * 0.46, 0.0, 0.48)[..., None]
    cool_snow_shadow = np.array([0.48, 0.57, 0.72], dtype=np.float32)[None, None, :]

    baked_col = base_albedo.copy()
    baked_col[..., :3] = baked_col[..., :3] * (1.0 - blend) + (baked_col[..., :3] * cool_snow_shadow) * blend
    baked_col[..., :3] = np.clip(baked_col[..., :3], 0.28, 0.90)

    albedo_node = nt.nodes.get("AlbedoTex")
    if albedo_node is not None:
        albedo_node.image = array_to_blender_image("Mat_Snow_albedo", baked_col, is_data=False)

    print(f"[BakeAO] Baked 512x512 Cycles Snow AO: min={ao.min():.3f}, mean={ao.mean():.3f}, max={ao.max():.3f}")


# ============================================================================
# Dual-UV Preserving Mesh Merger & glTF Export
# ============================================================================

def merge_descendant_meshes(group_empty, merged_name: str):
    """Merges descendant meshes under `group_empty` while preserving BOTH UVMap & UVTile channels!"""
    deps = bpy.context.evaluated_depsgraph_get()
    deps.update()

    meshes = []
    empties_to_remove = []

    def walk(obj):
        for ch in list(obj.children):
            walk(ch)
            if ch.type == "MESH":
                meshes.append(ch)
            elif ch.type == "EMPTY":
                empties_to_remove.append(ch)

    walk(group_empty)
    if not meshes:
        return None

    inv_group = group_empty.matrix_world.inverted()
    mat_list = []
    mat_index_map = {}

    bm_out = bmesh.new()
    uv0_out = bm_out.loops.layers.uv.new("UVMap")
    uv1_out = bm_out.loops.layers.uv.new("UVTile")

    for obj in meshes:
        rel_mat = inv_group @ obj.matrix_world
        me = obj.data
        slot_to_global = {}
        for slot_idx, mat in enumerate(me.materials):
            if mat is None:
                continue
            if mat.name not in mat_index_map:
                mat_index_map[mat.name] = len(mat_list)
                mat_list.append(mat)
            slot_to_global[slot_idx] = mat_index_map[mat.name]

        bm_src = bmesh.new()
        bm_src.from_mesh(me)
        bm_src.transform(rel_mat)
        uv0_src = bm_src.loops.layers.uv.get("UVMap") or bm_src.loops.layers.uv.active
        uv1_src = bm_src.loops.layers.uv.get("UVTile") or uv0_src

        v_map = [bm_out.verts.new(v.co) for v in bm_src.verts]
        for f in bm_src.faces:
            try:
                nf = bm_out.faces.new([v_map[v.index] for v in f.verts])
            except ValueError:
                continue
            nf.smooth = f.smooth
            nf.material_index = slot_to_global.get(f.material_index, 0)
            if uv0_src is not None:
                for l_src, l_dst in zip(f.loops, nf.loops):
                    l_dst[uv0_out].uv = l_src[uv0_src].uv
                    l_dst[uv1_out].uv = l_src[uv1_src].uv if uv1_src is not None else l_src[uv0_src].uv
        bm_src.free()

    bmesh.ops.recalc_face_normals(bm_out, faces=bm_out.faces)
    me_merged = bpy.data.meshes.new(merged_name)
    bm_out.to_mesh(me_merged)
    bm_out.free()
    set_smooth_shading(me_merged)
    me_merged.uv_layers.active_index = 0
    for m in mat_list:
        me_merged.materials.append(m)

    for obj in meshes:
        me_old = obj.data
        bpy.data.objects.remove(obj, do_unlink=True)
        if me_old.users == 0:
            bpy.data.meshes.remove(me_old)
    for emp in empties_to_remove:
        bpy.data.objects.remove(emp, do_unlink=True)

    merged_obj = bpy.data.objects.new(merged_name, me_merged)
    merged_obj.location = (0, 0, 0)
    return link_obj(merged_obj, group_empty)


def export_glb_with_stats(out_path: str) -> dict:
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=84,
        export_cameras=False,
        export_lights=False,
    )

    total_verts = 0
    total_tris = 0
    mesh_names = []
    node_names = []
    min_co = Vector((1e9, 1e9, 1e9))
    max_co = Vector((-1e9, -1e9, -1e9))
    for obj in bpy.context.scene.objects:
        node_names.append(obj.name)
        if obj.type == "MESH":
            mesh_names.append(obj.name)
            me = obj.data
            total_verts += len(me.vertices)
            for p in me.polygons:
                total_tris += max(1, len(p.vertices) - 2)
            for corner in obj.bound_box:
                wco = obj.matrix_world @ Vector(corner)
                min_co.x = min(min_co.x, wco.x)
                min_co.y = min(min_co.y, wco.y)
                min_co.z = min(min_co.z, wco.z)
                max_co.x = max(max_co.x, wco.x)
                max_co.y = max(max_co.y, wco.y)
                max_co.z = max(max_co.z, wco.z)

    size_bytes = os.path.getsize(out_path)
    return {
        "file": os.path.basename(out_path),
        "sizeBytes": size_bytes,
        "sizeKB": round(size_bytes / 1024.0, 2),
        "vertices": total_verts,
        "triangles": total_tris,
        "meshes": len(mesh_names),
        "meshNames": mesh_names,
        "nodeNames": node_names,
        "materials": len(bpy.data.materials),
        "textureCount": len(bpy.data.images),
        "textureRes": "512x512 (Snow AO/Scarf) & 256x256 (Tiled Snow Detail/Hat/Carrot/Coal/Twig) WebP",
        "boundsMeters": [
            round(max_co.x - min_co.x, 3),
            round(max_co.z - min_co.z, 3),
            round(max_co.y - min_co.y, 3),
        ],
        "minY_glTF": round(min_co.z, 4),
    }


# ============================================================================
# Master Phase 4 Refined Snowman Assembly
# ============================================================================

def build_refined_snowman():
    clear_scene()

    # 1. Focused 7-material semi-realistic PBR system (Snow uses UV0 for AO albedo + UV1 tiled for crisp powder!)
    snow_col, snow_rough, snow_detail_h = create_snow_maps()
    mat_snow = build_pbr_material(
        "Mat_Snow",
        albedo_rgba=snow_col,
        roughness=0.90,
        metallic=0.0,
        specular_ior=0.14,
        normal_height=snow_detail_h,
        normal_strength=0.68,
        normal_map_scale=2.6,
        rough_map=snow_rough,
        detail_uv_map_name="UVTile",
    )
    mat_hat = make_hat_felt_material(256)
    mat_hatband = make_hat_band_material(256)
    mat_scarf = make_scarf_knit_material(512)
    mat_carrot = make_carrot_material(256)
    mat_coal = make_coal_material(256)
    mat_twig = make_twig_bark_material(256)

    # 2. Exact Phase 3 Hierarchy
    root = make_empty("SnowmanRoot", (0, 0, 0))
    body = make_empty("BodyGroup", (0, 0, 0), root)
    head = make_empty("HeadGroup", (0, 0, 1.01), root)

    # 3. Hand-pressed coal chest buttons spaced warmly along chest-to-upper-waist curve
    button_specs = [
        (-0.010, 0.835, 0.030, (1.06, 0.64, 0.96), (0.08, -0.05, 0.14), 511),
        (-0.018, 0.715, 0.032, (0.98, 0.62, 1.04), (-0.06, 0.09, -0.18), 522),
        (-0.011, 0.592, 0.031, (1.08, 0.64, 0.94), (0.05, 0.07, 0.10), 533),
    ]
    body_dimples = []
    for bx, bz, br, _, _, _ in button_specs:
        ry = snowman_body_base_radius(bz) * 0.986
        body_dimples.append((Vector((bx, -ry, bz)), br * 1.45, 0.011))
    # Subtle sculpted snow shoulder dimples where twig arms enter torso
    body_dimples.append((Vector((0.305, -0.015, 0.828)), 0.048, 0.014))
    body_dimples.append((Vector((-0.308, -0.024, 0.802)), 0.048, 0.014))

    snow_body_obj = build_fused_snow_body(mat_snow, body, body_dimples)

    # Tactile faceted coal buttons (subdivisions=3 -> crisp hand-chipped silhouette even in tight close-up!)
    for idx, (bx, bz, br, sc, rot, seed) in enumerate(button_specs):
        ry = snowman_body_base_radius(bz) * 0.986
        make_organic_coal_stone(
            f"Coal_Button_{idx}",
            radius=br,
            scale_vec=sc,
            seed=seed,
            mat=mat_coal,
            loc=(bx, -(ry - 0.002), bz),
            rot=rot,
            parent=body,
            subdivisions=3,
        )

    # 4. Plush hand-knitted wool scarf (zero clipping, snug neck wrap, asymmetric draped tails & yarn fringes)
    build_handknitted_scarf(mat_scarf, body)

    # 5. Asymmetric gnarled woodland twig arms
    build_asymmetric_twig_arms(mat_twig, body)

    # 6. Sculpted Snow_Head with exact front surface placement for eyes, carrot & warm 7-pebble smile!
    eye_specs = []
    for idx, (ex, ez, er, sc, rot, seed) in enumerate([
        (-0.074, 0.233, 0.0255, (1.05, 0.72, 1.08), (0.08, 0.14, -0.18), 541),
        (0.074, 0.235, 0.0250, (1.08, 0.72, 1.03), (-0.05, -0.12, 0.22), 552),
    ]):
        ey_surf = eval_head_front_y(ex, ez)
        eye_specs.append((ex, ey_surf, ez, er, sc, rot, seed))

    # Warm, clearly visible & gently spaced 7-pebble handmade coal smile arc!
    smile_angles = [-39.0, -26.0, -13.0, 0.4, 13.5, 26.5, 39.5]
    smile_specs = []
    rng_sm = np.random.default_rng(563)
    for k, ang_deg in enumerate(smile_angles):
        a = math.radians(ang_deg)
        sx = math.sin(a) * 0.114 + float(rng_sm.uniform(-0.0018, 0.0018))
        sz = 0.114 + (1.0 - math.cos(a)) * 0.145 + float(rng_sm.uniform(-0.0016, 0.0016))
        sy_surf = eval_head_front_y(sx, sz)
        # Individually spaced organic coal pebbles (slight breathing room between stones -> warm handcrafted smile!)
        r_dot = (0.0138 - 0.0022 * abs(ang_deg) / 39.5) * float(rng_sm.uniform(0.93, 1.07))
        smile_specs.append((sx, sy_surf - 0.0015, sz, r_dot, 570 + k * 11))

    head_dimples = []
    for ex, ey_surf, ez, er, _, _, _ in eye_specs:
        head_dimples.append((Vector((ex, ey_surf, ez)), er * 1.55, 0.0095))
    head_dimples.append((Vector((0.0, eval_head_front_y(0.0, 0.185), 0.185)), 0.044, 0.010))
    for sx, sy, sz, sr, _ in smile_specs:
        head_dimples.append((Vector((sx, sy + 0.003, sz)), sr * 1.55, 0.0055))

    snow_head_obj = build_sculpted_snow_head(mat_snow, head, head_dimples)

    # Recessed tactile coal eyes (subdivisions=3 -> silky organic hand-picked coal pebbles!)
    for idx, (ex, ey_surf, ez, er, sc, rot, seed) in enumerate(eye_specs):
        make_organic_coal_stone(
            f"Coal_Eye_{'L' if idx == 0 else 'R'}",
            radius=er,
            scale_vec=sc,
            seed=seed,
            mat=mat_coal,
            loc=(ex, ey_surf + 0.002, ez),
            rot=rot,
            parent=head,
            subdivisions=3,
        )

    # Hand-picked organic winter carrot nose
    make_organic_carrot_nose(mat_carrot, head)

    # Warm friendly 7-pebble sculpted coal smile (subdivisions=2 -> smooth organic stones!)
    for idx, (sx, sy, sz, sr, seed) in enumerate(smile_specs):
        make_organic_coal_stone(
            f"Coal_Smile_{idx}",
            radius=sr,
            scale_vec=(1.08, 0.74, 0.96),
            seed=seed,
            mat=mat_coal,
            loc=(sx, sy, sz),
            rot=(0.15 * idx, -0.22 * idx, 0.31 * idx),
            parent=head,
            subdivisions=2,
        )

    # Hand-shaped charcoal felt top hat
    build_handcrafted_top_hat(mat_hat, mat_hatband, head)

    # 7. Bake REAL Cycles Ambient Occlusion onto Snow_Body + Snow_Head (UVMap channel 0)
    bake_snow_ao_into_material(snow_body_obj, snow_head_obj, mat_snow, snow_col)

    # 8. Save unmerged editable Blender source file (.blend) with packed maps!
    blend_path = os.path.join(TOOLS_DIR, "snowman_refined.blend")
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    print(f"[SavedBlend] {blend_path} ({os.path.getsize(blend_path) / 1024:.1f} KB)")

    # 9. Merge per animatable group preserving BOTH UVMap & UVTile channels!
    merge_descendant_meshes(body, "Snowman_Body")
    merge_descendant_meshes(head, "Snowman_Head")

    # 10. Export GLB (candidate by default; public deploy only with --deploy)
    out_glb = (
        os.path.join(OUT_PUBLIC_DIR, "snowman.glb")
        if DEPLOY_MODE
        else os.path.join(TOOLS_DIR, "snowman_refined_candidate.glb")
    )
    stats = export_glb_with_stats(out_glb)
    print(f"[ExportedGLB] {out_glb}")
    print(json.dumps(stats, indent=2))

    if DEPLOY_MODE:
        manifest_path = os.path.join(OUT_PUBLIC_DIR, "manifest.json")
        manifest = {}
        if os.path.exists(manifest_path):
            with open(manifest_path, "r", encoding="utf-8") as f:
                manifest = json.load(f)
        manifest["snowman"] = {
            "file": stats["file"],
            "sizeBytes": stats["sizeBytes"],
            "sizeKB": stats["sizeKB"],
            "vertices": stats["vertices"],
            "triangles": stats["triangles"],
            "meshes": stats["meshes"],
            "textureCount": stats["textureCount"],
            "textureRes": stats["textureRes"],
            "boundsMeters": stats["boundsMeters"],
            "minY_glTF": stats["minY_glTF"],
        }
        with open(manifest_path, "w", encoding="utf-8") as f:
            json.dump(manifest, f, indent=2)
        print(f"[UpdatedManifest] {manifest_path}")

    return stats


if __name__ == "__main__":
    build_refined_snowman()
