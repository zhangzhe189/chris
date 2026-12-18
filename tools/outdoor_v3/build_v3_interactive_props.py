"""
Outdoor V3 Phase 3 — Procedural Low-Poly PBR GLB Asset Builder (Blender 5.3+)

Generates three standalone, art-directed vintage-storybook GLB models matching
Outdoor V3 & Vintage Noel aesthetic:
  1. public/models/outdoor_v3/snowman.glb   (SnowmanRoot -> BodyGroup + HeadGroup)
  2. public/models/outdoor_v3/sled.glb      (SledRoot -> SledBody + SledGiftsGroup -> SledGift_0..2)
  3. public/models/outdoor_v3/gift_box.glb  (GiftRoot -> BoxBase + LidPivot -> BoxLid/LidRibbon/LidBow)

All origins sit strictly at bottom-center (0, 0, 0).
All PBR textures are compact 256x256 procedural textures packed cleanly inside each GLB (WebP/PNG).
Also exports a JSON manifest with exact triangle counts, node names, bounding boxes & file sizes.
"""

import json
import math
import os
import tempfile
import bpy
import bmesh
from mathutils import Vector, Euler, Matrix
import numpy as np

PROJECT_ROOT = r"d:\Users\zhangzhe\vsproj\personal\chrismastree\chris"
OUT_DIR = os.path.join(PROJECT_ROOT, "public", "models", "outdoor_v3")
TEX_TMP_DIR = os.path.join(tempfile.gettempdir(), "outdoor_v3_p3_tex")
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(TEX_TMP_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


# ============================================================================
# Compact 256x256 Procedural PBR Texture Generators (NumPy -> Packed Image)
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
    sy = fy * fy * (3.0 - 2.0 * fy)
    sx = fx * fx * (3.0 - 2.0 * fx)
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
        fy = max(2, int(base_freq * (2 ** o)))
        fx = max(2, int(base_freq * (2 ** o) * stretch_x))
        acc += amp * make_noise_grid(size, size, fy, fx, seed + o * 37)
        norm += amp
        amp *= 0.5
    return acc / max(norm, 1e-6)


def array_to_blender_image(name: str, rgba: np.ndarray, is_data: bool = False):
    h, w, _ = rgba.shape
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=True, float_buffer=False)
    img.pixels.foreach_set(np.clip(rgba, 0.0, 1.0).astype(np.float32).ravel())
    img.update()
    # Blender 5.x requires saving generated pixel buffers to PNG before pack() so glTF exporter encodes real pixels!
    tmp_path = os.path.join(TEX_TMP_DIR, f"{name}.png")
    img.filepath_raw = tmp_path
    img.file_format = "PNG"
    img.save()
    img.reload()
    img.colorspace_settings.name = "Non-Color" if is_data else "sRGB"
    img.pack()
    return img


def height_to_normal_rgba(height: np.ndarray, strength: float = 1.8) -> np.ndarray:
    # Periodic finite differences for seamless normal maps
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
    albedo_rgba: np.ndarray | None,
    base_color: tuple[float, float, float, float] = (0.8, 0.8, 0.8, 1.0),
    roughness: float = 0.82,
    metallic: float = 0.0,
    normal_height: np.ndarray | None = None,
    normal_strength: float = 0.45,
    rough_map: np.ndarray | None = None,
    emission_color: tuple[float, float, float, float] | None = None,
    emission_strength: float = 0.0,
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
        bsdf.inputs["Specular IOR Level"].default_value = 0.35

    if emission_color is not None and emission_strength > 0.0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = emission_color
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emission_strength

    if albedo_rgba is not None:
        tex_node = nt.nodes.new("ShaderNodeTexImage")
        tex_node.image = array_to_blender_image(f"{name}_albedo", albedo_rgba, is_data=False)
        nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])

    if rough_map is not None:
        r_rgba = np.stack([rough_map, rough_map, rough_map, np.ones_like(rough_map)], axis=-1)
        r_node = nt.nodes.new("ShaderNodeTexImage")
        r_node.image = array_to_blender_image(f"{name}_rough", r_rgba, is_data=True)
        nt.links.new(r_node.outputs["Color"], bsdf.inputs["Roughness"])

    if normal_height is not None:
        n_rgba = height_to_normal_rgba(normal_height, strength=2.4)
        n_tex = nt.nodes.new("ShaderNodeTexImage")
        n_tex.image = array_to_blender_image(f"{name}_norm", n_rgba, is_data=True)
        n_map = nt.nodes.new("ShaderNodeNormalMap")
        n_map.inputs["Strength"].default_value = normal_strength
        nt.links.new(n_tex.outputs["Color"], n_map.inputs["Color"])
        nt.links.new(n_map.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def make_snow_material():
    sz = 256
    n_coarse = fbm_tile(sz, 6, 3, 101)
    n_fine = fbm_tile(sz, 24, 3, 202)
    h = n_coarse * 0.65 + n_fine * 0.35
    # Vintage twilight snow: soft warm-alabaster snow with delicate icy-blue dimple shadow tint
    col = np.zeros((sz, sz, 4), dtype=np.float32)
    col[..., 0] = 0.84 + 0.11 * h
    col[..., 1] = 0.87 + 0.09 * h
    col[..., 2] = 0.92 + 0.07 * h
    col[..., 3] = 1.0
    # Matte snow with tiny micro-crystal sparkle variation (0.76..0.92, never plastic!)
    rng = np.random.default_rng(303)
    sparkle = (rng.random((sz, sz)) > 0.985).astype(np.float32) * 0.32
    rough = np.clip(0.82 + 0.10 * (1.0 - n_fine) - sparkle, 0.45, 0.94)
    return build_pbr_material(
        "Mat_Snow",
        albedo_rgba=col,
        roughness=0.86,
        metallic=0.0,
        normal_height=h,
        normal_strength=0.42,
        rough_map=rough,
    )


def make_wood_material(name="Mat_SledWood", dark_scale=1.0, seed=401):
    sz = 256
    yy = np.linspace(0, 1, sz, endpoint=False)[:, None]
    xx = np.linspace(0, 1, sz, endpoint=False)[None, :]
    warp = fbm_tile(sz, 4, 3, seed, stretch_x=0.35)
    rings = 0.5 + 0.5 * np.sin((xx * 9.0 + warp * 3.4) * math.pi * 2.0)
    fibers = fbm_tile(sz, 16, 3, seed + 19, stretch_x=0.22)
    grain = rings * 0.55 + fibers * 0.45

    col = np.zeros((sz, sz, 4), dtype=np.float32)
    # Warm aged walnut/oak harmonizing with log cabin & wooden sign
    col[..., 0] = np.clip((0.36 + 0.24 * grain) * dark_scale, 0.04, 0.9)
    col[..., 1] = np.clip((0.22 + 0.16 * grain) * dark_scale, 0.03, 0.8)
    col[..., 2] = np.clip((0.12 + 0.10 * grain) * dark_scale, 0.02, 0.7)
    col[..., 3] = 1.0
    rough = np.clip(0.68 + 0.20 * (1.0 - grain), 0.55, 0.90)
    return build_pbr_material(
        name,
        albedo_rgba=col,
        roughness=0.76,
        metallic=0.02,
        normal_height=grain,
        normal_strength=0.52,
        rough_map=rough,
    )


def make_kraft_paper_material(name="Mat_KraftPaper", tint=(1.0, 1.0, 1.0), seed=501):
    sz = 256
    coarse = fbm_tile(sz, 6, 3, seed)
    fine = fbm_tile(sz, 28, 3, seed + 23)
    # Subtle woven paper fibers
    rng = np.random.default_rng(seed + 77)
    specks = (rng.random((sz, sz)) > 0.96).astype(np.float32) * 0.10
    h = coarse * 0.45 + fine * 0.55

    col = np.zeros((sz, sz, 4), dtype=np.float32)
    # Warm natural brown kraft paper (#c49c6e -> #a77e52)
    col[..., 0] = np.clip((0.68 + 0.12 * h - specks) * tint[0], 0.08, 0.95)
    col[..., 1] = np.clip((0.52 + 0.10 * h - specks * 0.9) * tint[1], 0.06, 0.90)
    col[..., 2] = np.clip((0.34 + 0.08 * h - specks * 0.8) * tint[2], 0.04, 0.85)
    col[..., 3] = 1.0
    rough = np.clip(0.84 + 0.10 * (1.0 - fine), 0.76, 0.95)
    return build_pbr_material(
        name,
        albedo_rgba=col,
        roughness=0.88,
        metallic=0.0,
        normal_height=h,
        normal_strength=0.35,
        rough_map=rough,
    )


def make_fabric_material(name: str, rgb: tuple[float, float, float], knitted: bool = False, seed: int = 601):
    sz = 256
    yy = np.linspace(0, 1, sz, endpoint=False)[:, None]
    xx = np.linspace(0, 1, sz, endpoint=False)[None, :]
    noise = fbm_tile(sz, 12, 3, seed)
    if knitted:
        # Ribbed wool knit texture for scarf
        rib_x = 0.5 + 0.5 * np.sin(xx * 32.0 * math.pi * 2.0)
        rib_y = 0.5 + 0.5 * np.sin((yy * 28.0 + rib_x * 0.4) * math.pi * 2.0)
        weave = rib_x * 0.55 + rib_y * 0.30 + noise * 0.15
        rough_val = 0.90
        n_str = 0.65
        met = 0.0
    else:
        # Fine woven satin twill ribbon
        twill = 0.5 + 0.5 * np.sin((xx * 44.0 + yy * 44.0) * math.pi * 2.0)
        weave = twill * 0.45 + noise * 0.55
        rough_val = 0.46
        n_str = 0.25
        met = 0.08

    col = np.zeros((sz, sz, 4), dtype=np.float32)
    mod = 0.82 + 0.28 * weave
    col[..., 0] = np.clip(rgb[0] * mod, 0.01, 0.96)
    col[..., 1] = np.clip(rgb[1] * mod, 0.01, 0.96)
    col[..., 2] = np.clip(rgb[2] * mod, 0.01, 0.96)
    col[..., 3] = 1.0
    rough = np.clip(rough_val + 0.08 * (1.0 - weave), 0.32, 0.95)
    return build_pbr_material(
        name,
        albedo_rgba=col,
        roughness=rough_val,
        metallic=met,
        normal_height=weave,
        normal_strength=n_str,
        rough_map=rough,
    )


# ============================================================================
# Mesh Construction Helpers
# ============================================================================

def link_obj(obj, parent=None):
    bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def set_smooth_and_uv(obj, uv_scale: float = 1.0):
    me = obj.data
    if not isinstance(me, bpy.types.Mesh):
        return
    # Smooth shade faces
    for p in me.polygons:
        p.use_smooth = True
    # Generate clean triplanar box UVs in bmesh so procedural textures map without stretching
    bm = bmesh.new()
    bm.from_mesh(me)
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x, co.y
            elif ax >= ay and ax >= az:
                u, v = co.y, co.z
            else:
                u, v = co.x, co.z
            loop[uv_layer].uv = (u * uv_scale, v * uv_scale)
    bm.to_mesh(me)
    bm.free()


def make_empty(name: str, location=(0, 0, 0), parent=None):
    emp = bpy.data.objects.new(name, None)
    emp.location = location
    return link_obj(emp, parent)


def make_sculpted_snowball(name: str, radius: float, squash_z: float, flat_bottom: bool, seed: int, mat, loc, parent):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=16, radius=radius)
    rng = np.random.default_rng(seed)
    # Random harmonic bumps for organic hand-packed snow look (zero smooth plastic ball!)
    dirs = [Vector((rng.normal(), rng.normal(), rng.normal())).normalized() for _ in range(7)]
    freqs = [rng.uniform(2.6, 5.2) for _ in range(7)]
    phases = [rng.uniform(0, 6.28) for _ in range(7)]
    for v in bm.verts:
        p = v.co.copy()
        n = p.normalized()
        disp = 0.0
        for d, f, ph in zip(dirs, freqs, phases):
            disp += math.sin(n.dot(d) * f + ph)
        p *= 1.0 + (disp / 7.0) * 0.042
        p.z *= squash_z
        if flat_bottom and p.z < -radius * squash_z * 0.78:
            # Gently flatten bottom contact pad so snowball rests stably on snow!
            excess = -radius * squash_z * 0.78 - p.z
            p.z = -radius * squash_z * 0.78 - excess * 0.22
        v.co = p
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    obj.location = loc
    obj.data.materials.append(mat)
    set_smooth_and_uv(obj, uv_scale=1.6)
    return link_obj(obj, parent)


def make_beveled_box(name: str, size: tuple[float, float, float], bevel_w: float, mat, loc, rot=(0, 0, 0), parent=None, uv_scale=1.4):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    if bevel_w > 0:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=bevel_w,
            segments=2,
            affect="EDGES",
            clamp_overlap=True,
        )
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    obj.location = loc
    obj.rotation_euler = Euler(rot, "XYZ")
    obj.data.materials.append(mat)
    set_smooth_and_uv(obj, uv_scale=uv_scale)
    return link_obj(obj, parent)


def make_tube_along_points(name: str, pts: list[tuple[float, float, float]], radii: list[float], sides: int, mat, parent=None, cap=True, uv_scale=2.2, aspect_flat: float = 1.0):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    rings = []
    n_pts = len(pts)
    vecs = [Vector(p) for p in pts]
    prev_up = Vector((0, 0, 1))
    for i, p in enumerate(vecs):
        if i == 0:
            tan = (vecs[1] - vecs[0]).normalized()
        elif i == n_pts - 1:
            tan = (vecs[-1] - vecs[-2]).normalized()
        else:
            tan = (vecs[i + 1] - vecs[i - 1]).normalized()
        if abs(tan.dot(prev_up)) > 0.94:
            prev_up = Vector((1, 0, 0))
        side = tan.cross(prev_up).normalized()
        up = side.cross(tan).normalized()
        prev_up = up
        r = radii[i]
        ring = []
        for s in range(sides):
            ang = (s / sides) * math.pi * 2.0
            offset = (side * math.cos(ang) + up * (math.sin(ang) * aspect_flat)) * r
            ring.append(bm.verts.new(p + offset))
        rings.append(ring)

    for i in range(n_pts - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(sides):
            sn = (s + 1) % sides
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
    if cap and len(rings) >= 2:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    obj.data.materials.append(mat)
    set_smooth_and_uv(obj, uv_scale=uv_scale)
    return link_obj(obj, parent)


def make_sculpted_bow(name: str, scale: float, mat, loc, parent):
    """Build a crisp, graceful double-loop + knot + two ribbon tails sculpted bow."""
    bow_grp = make_empty(name, loc, parent)

    # Center pinched knot
    me_k = bpy.data.meshes.new(f"{name}_Knot")
    bm_k = bmesh.new()
    bmesh.ops.create_uvsphere(bm_k, u_segments=12, v_segments=8, radius=0.055 * scale)
    bmesh.ops.scale(bm_k, vec=Vector((1.05, 0.92, 0.78)), verts=bm_k.verts)
    bm_k.to_mesh(me_k)
    bm_k.free()
    knot = bpy.data.objects.new(f"{name}_Knot", me_k)
    knot.data.materials.append(mat)
    set_smooth_and_uv(knot, 3.0)
    link_obj(knot, bow_grp)

    # 4 delicate angled satin loops (2 large primary, 2 slightly tilted secondary)
    loop_specs = [
        (0.0, 0.22, 0.105, 0.036, 0.20),
        (math.pi, 0.22, 0.105, 0.036, 0.20),
        (0.55, 0.17, 0.082, 0.030, 0.14),
        (math.pi + 0.55, 0.17, 0.082, 0.030, 0.14),
    ]
    for idx, (ang, span, height, thick, tilt) in enumerate(loop_specs):
        pts = []
        rads = []
        steps = 11
        for k in range(steps):
            t = k / (steps - 1)
            th = t * math.pi * 2.0
            # Teardrop ribbon loop profile starting and ending at center knot
            lx = (1.0 - math.cos(th)) * 0.5 * span * scale
            ly = math.sin(th) * 0.42 * height * scale
            lz = (math.sin(th * 0.5) ** 1.2) * height * scale + math.sin(th) * tilt * 0.12 * scale
            # Rotate loop around Z by ang
            rx = lx * math.cos(ang) - ly * math.sin(ang)
            ry = lx * math.sin(ang) + ly * math.cos(ang)
            pts.append((rx, ry, lz))
            rads.append(thick * scale * (0.55 + 0.55 * math.sin(t * math.pi)))
        make_tube_along_points(f"{name}_Loop_{idx}", pts, rads, 8, mat, bow_grp, cap=False, uv_scale=4.0)

    # 2 gentle flowing ribbon tails draping onto lid top
    for side in (-1, 1):
        pts = [
            (0.0, 0.0, 0.02 * scale),
            (side * 0.08 * scale, -0.06 * scale, 0.028 * scale),
            (side * 0.18 * scale, -0.14 * scale, 0.008 * scale),
            (side * 0.25 * scale, -0.22 * scale, -0.005 * scale),
        ]
        rads = [0.024 * scale, 0.028 * scale, 0.026 * scale, 0.018 * scale]
        make_tube_along_points(f"{name}_Tail_{side}", pts, rads, 6, mat, bow_grp, cap=True, uv_scale=4.0)

    return bow_grp


def merge_descendant_meshes(group_empty, merged_name: str):
    """Merge all descendant meshes under `group_empty` into a single multi-material mesh
    preserving `group_empty`'s exact pivot transform and world geometry -> 10x fewer WebGL draw calls!"""
    deps = bpy.context.evaluated_depsgraph_get()
    deps.update()

    # Collect all descendant mesh objects recursively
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
    uv_out = bm_out.loops.layers.uv.verify()

    for obj in meshes:
        rel_mat = inv_group @ obj.matrix_world
        me = obj.data
        # Build material slot mapping for this source mesh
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
        uv_src = bm_src.loops.layers.uv.active

        v_map = [bm_out.verts.new(v.co) for v in bm_src.verts]
        for f in bm_src.faces:
            try:
                nf = bm_out.faces.new([v_map[v.index] for v in f.verts])
            except ValueError:
                continue
            nf.smooth = f.smooth
            nf.material_index = slot_to_global.get(f.material_index, 0)
            if uv_src is not None:
                for l_src, l_dst in zip(f.loops, nf.loops):
                    l_dst[uv_out].uv = l_src[uv_src].uv
        bm_src.free()

    bmesh.ops.recalc_face_normals(bm_out, faces=bm_out.faces)
    me_merged = bpy.data.meshes.new(merged_name)
    bm_out.to_mesh(me_merged)
    bm_out.free()
    for m in mat_list:
        me_merged.materials.append(m)

    # Remove old child meshes and intermediate sub-empties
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
    # Ensure transforms are clean and export glTF binary (.glb) with WebP or PNG embedded textures
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=82,
        export_cameras=False,
        export_lights=False,
    )

    # Collect mesh stats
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
        "textureCount": len(bpy.data.images),
        "textureRes": "256x256 (WebP embedded)",
        # Convert Blender Z-up bounds to glTF Y-up [widthX, heightY, depthZ]
        "boundsMeters": [
            round(max_co.x - min_co.x, 3),
            round(max_co.z - min_co.z, 3),
            round(max_co.y - min_co.y, 3),
        ],
        "minY_glTF": round(min_co.z, 4),
    }


# ============================================================================
# Asset 1: Vintage Woodland Snowman (`snowman.glb`)
# ============================================================================

def build_snowman():
    clear_scene()
    mat_snow = make_snow_material()
    mat_scarf = make_fabric_material("Mat_ScarfRed", (0.58, 0.10, 0.14), knitted=True, seed=611)
    mat_hat = build_pbr_material(
        "Mat_HatFelt",
        albedo_rgba=None,
        base_color=(0.045, 0.048, 0.056, 1.0),
        roughness=0.90,
        metallic=0.0,
        normal_height=fbm_tile(128, 16, 3, 622),
        normal_strength=0.35,
    )
    mat_hatband = make_fabric_material("Mat_HatBand", (0.54, 0.10, 0.14), knitted=False, seed=633)
    mat_coal = build_pbr_material(
        "Mat_Coal",
        albedo_rgba=None,
        base_color=(0.025, 0.028, 0.034, 1.0),
        roughness=0.52,
        metallic=0.04,
    )
    mat_carrot = build_pbr_material(
        "Mat_Carrot",
        albedo_rgba=None,
        base_color=(0.76, 0.25, 0.05, 1.0),
        roughness=0.76,
        metallic=0.0,
        normal_height=fbm_tile(128, 12, 2, 644, stretch_x=0.3),
        normal_strength=0.45,
    )
    mat_twig = make_wood_material("Mat_TwigBark", dark_scale=0.62, seed=655)

    root = make_empty("SnowmanRoot", (0, 0, 0))
    body = make_empty("BodyGroup", (0, 0, 0), root)

    # 1. Three-tier classic snow body (bottom rests cleanly at z = 0)
    # Bottom sphere r=0.43, squash_z=0.86 -> flattened bottom at ~ -0.31 -> center at z=0.305
    make_sculpted_snowball("Snow_Base", 0.43, 0.86, True, 11, mat_snow, (0, 0, 0.305), body)
    # Middle torso r=0.315, squash_z=0.90 -> nestled nicely into base
    make_sculpted_snowball("Snow_Torso", 0.315, 0.90, False, 22, mat_snow, (0, 0, 0.77), body)

    # 2. Three natural faceted charcoal chest buttons along front (-Y)
    for idx, (bz, r_btn) in enumerate([(0.88, 0.032), (0.76, 0.034), (0.64, 0.033)]):
        # Compute surface Y on torso
        dz = bz - 0.77
        ry = math.sqrt(max(0.02, 0.315 * 0.315 - (dz / 0.90) ** 2))
        me = bpy.data.meshes.new(f"Coal_Button_{idx}")
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=r_btn)
        bmesh.ops.scale(bm, vec=Vector((1.05, 0.65, 0.95)), verts=bm.verts)
        bm.to_mesh(me)
        bm.free()
        btn = bpy.data.objects.new(f"Coal_Button_{idx}", me)
        btn.location = (0.0, -ry * 0.97, bz)
        btn.data.materials.append(mat_coal)
        set_smooth_and_uv(btn)
        link_obj(btn, body)

    # 3. Cozy knitted crimson scarf wrapped around neck + knot + 2 softly draped tails
    scarf_pts = []
    scarf_rads = []
    for k in range(25):
        ang = (k / 24.0) * math.pi * 2.0
        r = 0.228 + 0.012 * math.sin(ang * 3.0)
        z_wave = 0.985 + 0.012 * math.cos(ang * 2.0)
        scarf_pts.append((math.cos(ang) * r, math.sin(ang) * r, z_wave))
        scarf_rads.append(0.058 + 0.008 * math.sin(ang * 4.0))
    make_tube_along_points("Scarf_Collar", scarf_pts, scarf_rads, 10, mat_scarf, body, cap=False, uv_scale=3.5)

    # Scarf front knot
    me_sk = bpy.data.meshes.new("Scarf_Knot")
    bm_sk = bmesh.new()
    bmesh.ops.create_uvsphere(bm_sk, u_segments=12, v_segments=8, radius=0.070)
    bmesh.ops.scale(bm_sk, vec=Vector((1.15, 0.85, 0.90)), verts=bm_sk.verts)
    bm_sk.to_mesh(me_sk)
    bm_sk.free()
    sk = bpy.data.objects.new("Scarf_Knot", me_sk)
    sk.location = (0.09, -0.235, 0.955)
    sk.data.materials.append(mat_scarf)
    set_smooth_and_uv(sk, 3.5)
    link_obj(sk, body)

    # Draped asymmetric flat woven scarf tails hugging chest curvature
    tail_a = [
        (0.09, -0.24, 0.94),
        (0.14, -0.295, 0.84),
        (0.17, -0.325, 0.72),
        (0.19, -0.31, 0.58),
    ]
    make_tube_along_points("Scarf_Tail_Long", tail_a, [0.048, 0.056, 0.062, 0.064], 10, mat_scarf, body, cap=True, uv_scale=3.5, aspect_flat=0.38)

    tail_b = [
        (0.06, -0.24, 0.93),
        (0.02, -0.305, 0.84),
        (-0.02, -0.335, 0.74),
    ]
    make_tube_along_points("Scarf_Tail_Short", tail_b, [0.044, 0.050, 0.052], 10, mat_scarf, body, cap=True, uv_scale=3.5, aspect_flat=0.38)

    # 4. Natural forked dark-bark wooden twig arms (welcoming gentle upward arc)
    for side in (-1, 1):
        arm_pts = [
            (side * 0.25, -0.02, 0.81),
            (side * 0.42, -0.05, 0.86),
            (side * 0.58, -0.09, 0.93 + (0.04 if side > 0 else -0.02)),
            (side * 0.70, -0.12, 1.00 + (0.05 if side > 0 else -0.03)),
        ]
        make_tube_along_points(
            f"Twig_Arm_{'R' if side > 0 else 'L'}",
            arm_pts,
            [0.024, 0.019, 0.014, 0.008],
            7,
            mat_twig,
            body,
            cap=True,
            uv_scale=2.5,
        )
        # Small upper & lower forked fingers
        f1 = [arm_pts[2], (arm_pts[2][0] + side * 0.09, arm_pts[2][1] - 0.03, arm_pts[2][2] + 0.11)]
        make_tube_along_points(f"Twig_ForkA_{side}", f1, [0.011, 0.005], 6, mat_twig, body, cap=True)
        f2 = [arm_pts[2], (arm_pts[2][0] + side * 0.10, arm_pts[2][1] - 0.04, arm_pts[2][2] - 0.05)]
        make_tube_along_points(f"Twig_ForkB_{side}", f2, [0.010, 0.005], 6, mat_twig, body, cap=True)

    # 5. Independently Animatable HeadGroup (pivot strictly at neck seam z=1.01!)
    head = make_empty("HeadGroup", (0, 0, 1.01), root)
    make_sculpted_snowball("Snow_Head", 0.225, 0.96, False, 33, mat_snow, (0, 0, 0.19), head)

    # Charcoal pebble eyes (front -Y)
    for side in (-1, 1):
        me = bpy.data.meshes.new(f"Eye_{side}")
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.024)
        bm.to_mesh(me)
        bm.free()
        eye = bpy.data.objects.new(f"Eye_{side}", me)
        eye.location = (side * 0.076, -0.198, 0.245)
        eye.data.materials.append(mat_coal)
        set_smooth_and_uv(eye)
        link_obj(eye, head)

    # Subtle 5-pebble warm smile arc
    for k, ang_deg in enumerate([-32, -16, 0, 16, 32]):
        a = math.radians(ang_deg)
        sx = math.sin(a) * 0.105
        sy = -math.sqrt(max(0.01, 0.215 * 0.215 - sx * sx))
        sz = 0.115 + (1.0 - math.cos(a)) * 0.16
        me = bpy.data.meshes.new(f"Smile_{k}")
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.014)
        bm.to_mesh(me)
        bm.free()
        dot = bpy.data.objects.new(f"Smile_{k}", me)
        dot.location = (sx, sy, sz)
        dot.data.materials.append(mat_coal)
        set_smooth_and_uv(dot)
        link_obj(dot, head)

    # Tapered organic carrot nose pointing forward (-Y)
    carrot_pts = [
        (0.0, -0.200, 0.190),
        (0.002, -0.255, 0.188),
        (0.004, -0.312, 0.182),
        (0.005, -0.362, 0.175),
    ]
    make_tube_along_points("Carrot_Nose", carrot_pts, [0.032, 0.024, 0.015, 0.005], 10, mat_carrot, head, cap=True, uv_scale=5.0)

    # Vintage charcoal felt top hat with gentle curved brim & crimson hatband (jaunty 5.5 deg tilt)
    hat_grp = make_empty("TopHat", (0.015, 0.008, 0.375), head)
    hat_grp.rotation_euler = Euler((math.radians(-4.0), math.radians(5.5), 0.0), "XYZ")

    # Hat brim (gently upturned outer rim)
    me_brim = bpy.data.meshes.new("Hat_Brim")
    bm_brim = bmesh.new()
    bmesh.ops.create_cone(bm_brim, cap_ends=True, segments=24, radius1=0.255, radius2=0.252, depth=0.024)
    for v in bm_brim.verts:
        r = math.hypot(v.co.x, v.co.y)
        if r > 0.18:
            v.co.z += (r - 0.18) * 0.22 * (0.6 + 0.4 * abs(v.co.x / max(r, 0.01)))
    bm_brim.to_mesh(me_brim)
    bm_brim.free()
    brim = bpy.data.objects.new("Hat_Brim", me_brim)
    brim.location = (0, 0, 0.012)
    brim.data.materials.append(mat_hat)
    set_smooth_and_uv(brim, 2.0)
    link_obj(brim, hat_grp)

    # Slightly flared classic vintage top hat crown (balanced charming proportions!)
    me_cr = bpy.data.meshes.new("Hat_Crown")
    bm_cr = bmesh.new()
    bmesh.ops.create_cone(bm_cr, cap_ends=True, segments=24, radius1=0.156, radius2=0.172, depth=0.225)
    bmesh.ops.bevel(bm_cr, geom=list(bm_cr.edges), offset=0.012, segments=2, affect="EDGES", clamp_overlap=True)
    bm_cr.to_mesh(me_cr)
    bm_cr.free()
    crown = bpy.data.objects.new("Hat_Crown", me_cr)
    crown.location = (0, 0, 0.125)
    crown.data.materials.append(mat_hat)
    set_smooth_and_uv(crown, 2.0)
    link_obj(crown, hat_grp)

    # Crimson woven satin hatband
    me_hb = bpy.data.meshes.new("Hat_Band")
    bm_hb = bmesh.new()
    bmesh.ops.create_cone(bm_hb, cap_ends=False, segments=24, radius1=0.163, radius2=0.168, depth=0.046)
    bm_hb.to_mesh(me_hb)
    bm_hb.free()
    hb = bpy.data.objects.new("Hat_Band", me_hb)
    hb.location = (0, 0, 0.044)
    hb.data.materials.append(mat_hatband)
    set_smooth_and_uv(hb, 3.0)
    link_obj(hb, hat_grp)

    # Merge sub-meshes per animatable group -> 2 ultra-clean mesh nodes (Snowman_Body + Snowman_Head)
    merge_descendant_meshes(body, "Snowman_Body")
    merge_descendant_meshes(head, "Snowman_Head")

    out_path = os.path.join(OUT_DIR, "snowman.glb")
    return export_glb_with_stats(out_path)


# ============================================================================
# Asset 2: Traditional Wooden Sled + Kraft Gifts (`sled.glb`)
# ============================================================================

def build_sled():
    clear_scene()
    mat_wood = make_wood_material("Mat_SledWood", dark_scale=1.0, seed=401)
    mat_iron = build_pbr_material(
        "Mat_IronRunner",
        albedo_rgba=None,
        base_color=(0.14, 0.15, 0.17, 1.0),
        roughness=0.42,
        metallic=0.78,
    )
    mat_rope = build_pbr_material(
        "Mat_HempRope",
        albedo_rgba=None,
        base_color=(0.56, 0.45, 0.30, 1.0),
        roughness=0.92,
        metallic=0.0,
    )
    mat_kraft_a = make_kraft_paper_material("Mat_SledKraft_A", tint=(1.02, 1.00, 0.96), seed=511)
    mat_kraft_b = make_kraft_paper_material("Mat_SledKraft_B", tint=(0.94, 0.90, 0.86), seed=522)
    mat_rib_wine = make_fabric_material("Mat_RibbonWine", (0.52, 0.09, 0.14), knitted=False, seed=661)
    mat_rib_forest = make_fabric_material("Mat_RibbonForest", (0.10, 0.30, 0.19), knitted=False, seed=672)

    root = make_empty("SledRoot", (0, 0, 0))
    body = make_empty("SledBody", (0, 0, 0), root)

    # Sled runs along X axis: back at +0.62m, curved front prow at -0.74m, runner bottom strictly at z=0!
    runner_half_y = 0.255
    for side_idx, ry in enumerate((-runner_half_y, runner_half_y)):
        # Steam-bent wooden runner curve (bottom touches z=0.018, radius 0.018 -> bottom at 0.000!)
        pts = [
            (0.60, ry, 0.022),
            (0.32, ry, 0.020),
            (0.0, ry, 0.020),
            (-0.34, ry, 0.022),
            (-0.50, ry, 0.048),
            (-0.62, ry, 0.115),
            (-0.68, ry, 0.215),
            (-0.65, ry, 0.290),
            (-0.56, ry, 0.312),
        ]
        rads = [0.020, 0.020, 0.020, 0.020, 0.020, 0.019, 0.018, 0.017, 0.015]
        make_tube_along_points(f"Runner_Wood_{side_idx}", pts, rads, 8, mat_wood, body, cap=True, uv_scale=2.2)

        # Thin dark burnished iron strip underneath runner
        iron_pts = [
            (0.58, ry, 0.005),
            (0.0, ry, 0.005),
            (-0.36, ry, 0.006),
            (-0.51, ry, 0.032),
            (-0.63, ry, 0.105),
        ]
        make_tube_along_points(f"Runner_Iron_{side_idx}", iron_pts, [0.007] * 5, 6, mat_iron, body, cap=True)

        # 3 vertical support stanchions connecting runner to upper deck bolster
        for sx in (-0.36, 0.04, 0.44):
            make_beveled_box(
                f"Stanchion_{side_idx}_{sx:.2f}",
                (0.038, 0.038, 0.185),
                0.005,
                mat_wood,
                (sx, ry, 0.115),
                parent=body,
            )

    # 3 transverse cross-bolsters supporting the wooden deck slats
    for bx in (-0.36, 0.04, 0.44):
        make_beveled_box(
            f"Bolster_{bx:.2f}",
            (0.046, 0.59, 0.034),
            0.005,
            mat_wood,
            (bx, 0.0, 0.212),
            parent=body,
        )

    # 5 beveled longitudinal deck slats (top surface sits cleanly at z = 0.242m)
    for idx, sy in enumerate([-0.24, -0.12, 0.0, 0.12, 0.24]):
        make_beveled_box(
            f"Deck_Slat_{idx}",
            (1.06, 0.088, 0.024),
            0.004,
            mat_wood,
            (0.04, sy, 0.236),
            parent=body,
        )

    # Classic front prow crossbar & gentle hemp pull-rope loop
    make_tube_along_points(
        "Front_Crossbar",
        [(-0.62, -runner_half_y - 0.03, 0.285), (-0.62, runner_half_y + 0.03, 0.285)],
        [0.017, 0.017],
        8,
        mat_wood,
        body,
        cap=True,
    )
    # Smooth natural catenary hemp pull-rope draped gracefully at the front prow
    rope_pts = []
    for k in range(13):
        t = k / 12.0
        ang = (t - 0.5) * math.pi
        ry = math.sin(ang) * (runner_half_y - 0.03)
        droop = math.cos(ang)
        rx = -0.62 - droop * 0.15
        rz = 0.285 - droop * 0.165
        rope_pts.append((rx, ry, rz))
    make_tube_along_points("Pull_Rope", rope_pts, [0.010] * len(rope_pts), 6, mat_rope, body, cap=False)

    # Independently controllable SledGiftsGroup resting cleanly on deck top (z = 0.248m)
    gifts_grp = make_empty("SledGiftsGroup", (0.04, 0.0, 0.248), root)

    def add_sled_parcel(idx: int, loc, size, yaw_deg, mat_paper, mat_rib):
        g = make_empty(f"SledGift_{idx}", loc, gifts_grp)
        g.rotation_euler = Euler((0, 0, math.radians(yaw_deg)), "XYZ")
        w, d, h = size
        # Main parcel body + subtle overhanging lid
        make_beveled_box(f"SledGift_{idx}_Body", (w, d, h * 0.84), 0.008, mat_paper, (0, 0, h * 0.42), parent=g)
        make_beveled_box(f"SledGift_{idx}_Lid", (w * 1.05, d * 1.05, h * 0.20), 0.007, mat_paper, (0, 0, h * 0.89), parent=g)
        # Cross woven fabric ribbons
        rib_w = min(w, d) * 0.14
        make_beveled_box(f"SledGift_{idx}_RibA", (w * 1.07, rib_w, h * 1.015), 0.002, mat_rib, (0, 0, h * 0.50), parent=g)
        make_beveled_box(f"SledGift_{idx}_RibB", (rib_w, d * 1.07, h * 1.015), 0.002, mat_rib, (0, 0, h * 0.50), parent=g)
        # Sculpted bow on top
        make_sculpted_bow(f"SledGift_{idx}_Bow", min(w, d) * 1.15, mat_rib, (0, 0, h * 1.005), g)
        return g

    # 3 curated kraft parcels harmonizing with Reference Images 3 & 4 (wine-red & forest-green ribbons!)
    g0 = add_sled_parcel(0, (0.21, 0.02, 0.0), (0.38, 0.34, 0.27), -7.0, mat_kraft_a, mat_rib_wine)
    g1 = add_sled_parcel(1, (-0.19, -0.04, 0.0), (0.30, 0.28, 0.34), 10.0, mat_kraft_b, mat_rib_forest)
    g2 = add_sled_parcel(2, (0.17, 0.00, 0.27), (0.23, 0.21, 0.17), 16.0, mat_kraft_b, mat_rib_forest)

    # Merge sled frame + each individual parcel -> 4 clean animatable mesh nodes!
    merge_descendant_meshes(body, "Sled_Frame")
    merge_descendant_meshes(g0, "SledGift_0_Mesh")
    merge_descendant_meshes(g1, "SledGift_1_Mesh")
    merge_descendant_meshes(g2, "SledGift_2_Mesh")

    out_path = os.path.join(OUT_DIR, "sled.glb")
    return export_glb_with_stats(out_path)


# ============================================================================
# Asset 3: Interactive Hinged Tree Base Kraft Gift Box (`gift_box.glb`)
# ============================================================================

def build_gift_box():
    clear_scene()
    mat_kraft = make_kraft_paper_material("Mat_KraftPaper", tint=(1.0, 0.99, 0.96), seed=541)
    mat_lining = build_pbr_material(
        "Mat_InnerLining",
        albedo_rgba=None,
        base_color=(0.94, 0.85, 0.68, 1.0),
        roughness=0.82,
        metallic=0.0,
        emission_color=(1.0, 0.78, 0.40, 1.0),
        emission_strength=0.12,
    )
    # Default wine-red ribbon (TreeBaseGifts clones Mat_Ribbon per box for wine-red / forest-green / warm-gold!)
    mat_ribbon = make_fabric_material("Mat_Ribbon", (0.52, 0.09, 0.14), knitted=False, seed=681)

    root = make_empty("GiftRoot", (0, 0, 0))
    base = make_empty("BoxBase", (0, 0, 0), root)

    # Unit kraft box: footprint 1.0 x 1.0, hollow box base height 0.66, bottom strictly at z=0
    w, d, h_base = 1.0, 1.0, 0.66
    wall = 0.055

    # Hollow 4 walls + solid floor (real physical walls when lid opens!)
    make_beveled_box("Base_Floor", (w, d, wall), 0.008, mat_kraft, (0, 0, wall * 0.5), parent=base)
    make_beveled_box("Base_Wall_Front", (w, wall, h_base), 0.008, mat_kraft, (0, -(d - wall) * 0.5, h_base * 0.5), parent=base)
    make_beveled_box("Base_Wall_Back", (w, wall, h_base), 0.008, mat_kraft, (0, (d - wall) * 0.5, h_base * 0.5), parent=base)
    make_beveled_box("Base_Wall_Left", (wall, d - wall * 2, h_base), 0.008, mat_kraft, (-(w - wall) * 0.5, 0, h_base * 0.5), parent=base)
    make_beveled_box("Base_Wall_Right", (wall, d - wall * 2, h_base), 0.008, mat_kraft, ((w - wall) * 0.5, 0, h_base * 0.5), parent=base)

    # Warm cream tissue-paper inner lining floor + inner lower trim
    make_beveled_box("Inner_Lining", (w - wall * 2.1, d - wall * 2.1, 0.06), 0.01, mat_lining, (0, 0, wall + 0.03), parent=base)

    # Side ribbons wrapping cleanly around outer walls of BoxBase (stop right under lid rim!)
    rib_w = 0.135
    rib_t = 0.012
    # Front/back vertical ribbon strips
    make_beveled_box("Base_Rib_Front", (rib_w, rib_t, h_base * 0.99), 0.002, mat_ribbon, (0, -(d * 0.5 + rib_t * 0.4), h_base * 0.5), parent=base)
    make_beveled_box("Base_Rib_Back", (rib_w, rib_t, h_base * 0.99), 0.002, mat_ribbon, (0, (d * 0.5 + rib_t * 0.4), h_base * 0.5), parent=base)
    # Left/right vertical ribbon strips
    make_beveled_box("Base_Rib_Left", (rib_t, rib_w, h_base * 0.99), 0.002, mat_ribbon, (-(w * 0.5 + rib_t * 0.4), 0, h_base * 0.5), parent=base)
    make_beveled_box("Base_Rib_Right", (rib_t, rib_w, h_base * 0.99), 0.002, mat_ribbon, ((w * 0.5 + rib_t * 0.4), 0, h_base * 0.5), parent=base)

    # Hinged LidPivot placed EXACTLY at the back top rim: (0, +0.525, 0.65) in Blender -> (0, 0.65, -0.525) in glTF!
    # Rotating LidPivot.rotation.x negatively in Three.js smoothly swings the lid UP and BACK!
    lid_w, lid_d, lid_h = 1.07, 1.07, 0.165
    hinge_y = lid_d * 0.5
    hinge_z = h_base - 0.015
    lid_pivot = make_empty("LidPivot", (0.0, hinge_y, hinge_z), root)

    # Local coordinates relative to LidPivot (center of lid is at y = -hinge_y, top plate at z = lid_h * 0.5)
    lip = 0.045
    # Lid top cap + 4 overhanging skirt lips (hollow underneath!)
    make_beveled_box("Lid_Top", (lid_w, lid_d, 0.042), 0.008, mat_kraft, (0, -hinge_y, lid_h - 0.021), parent=lid_pivot)
    make_beveled_box("Lid_Lip_Front", (lid_w, lip, lid_h - 0.03), 0.006, mat_kraft, (0, -hinge_y - (lid_d - lip) * 0.5, (lid_h - 0.03) * 0.5), parent=lid_pivot)
    make_beveled_box("Lid_Lip_Back", (lid_w, lip, lid_h - 0.03), 0.006, mat_kraft, (0, -hinge_y + (lid_d - lip) * 0.5, (lid_h - 0.03) * 0.5), parent=lid_pivot)
    make_beveled_box("Lid_Lip_Left", (lip, lid_d - lip * 2, lid_h - 0.03), 0.006, mat_kraft, (-(lid_w - lip) * 0.5, -hinge_y, (lid_h - 0.03) * 0.5), parent=lid_pivot)
    make_beveled_box("Lid_Lip_Right", (lip, lid_d - lip * 2, lid_h - 0.03), 0.006, mat_kraft, ((lid_w - lip) * 0.5, -hinge_y, (lid_h - 0.03) * 0.5), parent=lid_pivot)

    # Cross ribbons over the lid + sculpted bow
    make_beveled_box("Lid_Rib_A", (lid_w + 0.016, rib_w, lid_h + 0.014), 0.002, mat_ribbon, (0, -hinge_y, lid_h * 0.5 + 0.005), parent=lid_pivot)
    make_beveled_box("Lid_Rib_B", (rib_w, lid_d + 0.016, lid_h + 0.014), 0.002, mat_ribbon, (0, -hinge_y, lid_h * 0.5 + 0.005), parent=lid_pivot)
    make_sculpted_bow("Lid_Bow", 1.12, mat_ribbon, (0, -hinge_y, lid_h + 0.012), lid_pivot)

    # Merge into 2 clean multi-material meshes: Gift_BaseMesh (under BoxBase) + Gift_LidMesh (under LidPivot)
    merge_descendant_meshes(base, "Gift_BaseMesh")
    merge_descendant_meshes(lid_pivot, "Gift_LidMesh")

    out_path = os.path.join(OUT_DIR, "gift_box.glb")
    return export_glb_with_stats(out_path)


if __name__ == "__main__":
    manifest = {
        "snowman": build_snowman(),
        "sled": build_sled(),
        "gift_box": build_gift_box(),
    }
    manifest_path = os.path.join(OUT_DIR, "manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print("\n=== OUTDOOR V3 PHASE 3 GLB BUILD COMPLETE ===")
    print(json.dumps(manifest, indent=2))
