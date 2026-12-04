"""
Outdoor Scene Phase 1 — Blender 5.3 Hybrid 3D Asset & PBR Texture Pipeline.

Generates:
  1. `public/scenes/outdoor/textures/snow_{diff,nor,rough}.webp` (from Poly Haven CC0 `snow_02`)
  2. `public/scenes/outdoor/models/outdoor_spruces.glb` (SpruceA, SpruceB, SpruceC — instancing-ready)
  3. `public/scenes/outdoor/models/vintage_cabin_exterior.glb` (Hero Vintage Noel exterior cabin)
  4. `public/scenes/outdoor/models/outdoor_props.glb` (LanternPost, PathLantern, SnowFence, TimberBridge,
     GiftVelvet, GiftChampagne, GiftMidnight, VintageSled)

Run via:
  "D:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" --background --python tools/outdoor/build_outdoor_assets.py
"""
import json
import math
import os
import random
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler
import numpy as np

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
PBR_SRC = os.path.join(REPO_ROOT, "assets-source", "outdoor_pbr")
WORK_TEX = os.path.join(REPO_ROOT, "assets-source", "outdoor_pbr", "_processed")
OUT_TEX_DIR = os.path.join(REPO_ROOT, "public", "scenes", "outdoor", "textures")
OUT_MODEL_DIR = os.path.join(REPO_ROOT, "public", "scenes", "outdoor", "models")

os.makedirs(WORK_TEX, exist_ok=True)
os.makedirs(OUT_TEX_DIR, exist_ok=True)
os.makedirs(OUT_MODEL_DIR, exist_ok=True)


# ---------------------------------------------------------------------------
# 1. Texture Helpers (Resize / WebP Export / Procedural Spruce & Window Maps)
# ---------------------------------------------------------------------------
def save_bpy_image(img, filepath, file_format="JPEG", quality=82, color_mode="RGB"):
    scene = bpy.context.scene
    rs = scene.render.image_settings
    prev_fmt = rs.file_format
    prev_q = rs.quality
    prev_cm = rs.color_mode
    rs.file_format = file_format
    rs.quality = quality
    rs.color_mode = color_mode
    img.save_render(filepath=filepath, scene=scene)
    rs.file_format = prev_fmt
    rs.quality = prev_q
    rs.color_mode = prev_cm


def save_image_direct(img, filepath, file_format="WEBP", quality=84, color_mode="RGB"):
    """Save image directly without scene color management transform (critical for Normal & Roughness!)."""
    img.file_format = file_format
    scene = bpy.context.scene
    rs = scene.render.image_settings
    rs.file_format = file_format
    rs.quality = quality
    rs.color_mode = color_mode
    img.filepath_raw = filepath
    # Use raw save_render only when needed; for data maps write via Image.save_as or packed raw
    if file_format == "PNG":
        img.file_format = "PNG"
        img.save()
    else:
        # Temporarily set view_transform to Raw so normal/roughness maps are NOT gamma/AgX distorted!
        vs = scene.view_settings
        prev_vt = vs.view_transform
        prev_look = vs.look
        prev_exp = vs.exposure
        vs.view_transform = "Raw"
        vs.look = "None"
        vs.exposure = 0.0
        try:
            img.save_render(filepath=filepath, scene=scene)
        finally:
            vs.view_transform = prev_vt
            vs.look = prev_look
            vs.exposure = prev_exp


def prepare_pbr_maps():
    """Resize Poly Haven CC0 1K maps to crisp 512px runtime maps and generate procedural textures."""
    paths = {}
    sets = [
        ("snow", "snow_02", 512, True),
        ("wood", "weathered_brown_planks", 512, False),
        ("stone", "castle_brick_01", 512, False),
        ("bark", "bark_willow_02", 512, False),
    ]

    for alias, folder, size, export_terrain_webp in sets:
        paths[alias] = {}
        for kind, fname, is_data in [
            ("diff", "diffuse.jpg", False),
            ("nor", "nor_gl.jpg", True),
            ("rough", "rough.jpg", True),
        ]:
            src = os.path.join(PBR_SRC, folder, fname)
            img = bpy.data.images.load(src, check_existing=False)
            if is_data:
                img.colorspace_settings.name = "Non-Color"
            img.scale(size, size)

            # Save compact JPEG into _processed for GLB embedding
            work_path = os.path.join(WORK_TEX, f"{alias}_{kind}.jpg")
            if is_data:
                save_image_direct(img, work_path, "JPEG", 82, "RGB")
            else:
                # For diffuse maps, also keep raw sRGB pixels accurately by reading & saving via Raw
                save_image_direct(img, work_path, "JPEG", 84, "RGB")
            paths[alias][kind] = work_path

            if export_terrain_webp:
                out_webp = os.path.join(OUT_TEX_DIR, f"{alias}_{kind}.webp")
                save_image_direct(img, out_webp, "WEBP", 86 if kind != "rough" else 82, "RGB")

            bpy.data.images.remove(img)

    # Generate high-resolution Frosted Alpine Spruce Bough Foliage RGBA (512x512 PNG)
    spruce_path = os.path.join(WORK_TEX, "spruce_bough_rgba.png")
    generate_spruce_bough_texture(spruce_path, size=512)
    paths["spruce_foliage"] = spruce_path

    # Generate warm cozy multi-pane Cabin Window Interior Glow (256x256 JPEG)
    win_path = os.path.join(WORK_TEX, "cabin_window_glow.jpg")
    generate_cabin_window_texture(win_path, size=256)
    paths["cabin_window"] = win_path

    return paths


def generate_spruce_bough_texture(filepath, size=512):
    """Procedurally renders a lush, dark alpine spruce spray with crisp needles and snow frosting."""
    rng = np.random.default_rng(202612)
    rgba = np.zeros((size, size, 4), dtype=np.float32)

    def draw_stroke(x0, y0, x1, y1, width, color, alpha=1.0):
        steps = max(2, int(math.hypot(x1 - x0, y1 - y0) * 1.4))
        ts = np.linspace(0.0, 1.0, steps)
        xs = x0 + (x1 - x0) * ts
        ys = y0 + (y1 - y0) * ts
        rad = max(0.8, width * 0.5)
        irad = int(math.ceil(rad)) + 1
        c = np.array(color, dtype=np.float32)
        for px, py in zip(xs, ys):
            ix0 = max(0, int(px) - irad)
            ix1 = min(size, int(px) + irad + 1)
            iy0 = max(0, int(py) - irad)
            iy1 = min(size, int(py) + irad + 1)
            if ix0 >= ix1 or iy0 >= iy1:
                continue
            gx, gy = np.meshgrid(np.arange(ix0, ix1), np.arange(iy0, iy1))
            dist = np.sqrt((gx - px) ** 2 + (gy - py) ** 2)
            mask = np.clip((rad + 0.65 - dist) / 1.15, 0.0, 1.0) * alpha
            # Over compositing
            dst_a = rgba[iy0:iy1, ix0:ix1, 3:4]
            m3 = mask[:, :, None]
            out_a = m3 + dst_a * (1.0 - m3)
            safe_a = np.maximum(out_a, 1e-5)
            rgba[iy0:iy1, ix0:ix1, :3] = (c * m3 + rgba[iy0:iy1, ix0:ix1, :3] * dst_a * (1.0 - m3)) / safe_a
            rgba[iy0:iy1, ix0:ix1, 3:4] = out_a

    # Central woody twig + 5 pairs of sub-twigs radiating fan-wise from base (bottom center -> top)
    twigs = [
        # (x0, y0, x1, y1, width)
        (0.50, 0.04, 0.50, 0.93, 7.5),
        (0.50, 0.14, 0.14, 0.44, 5.2),
        (0.50, 0.14, 0.86, 0.44, 5.2),
        (0.50, 0.28, 0.11, 0.63, 4.8),
        (0.50, 0.28, 0.89, 0.63, 4.8),
        (0.50, 0.44, 0.18, 0.78, 4.4),
        (0.50, 0.44, 0.82, 0.78, 4.4),
        (0.50, 0.60, 0.28, 0.88, 3.8),
        (0.50, 0.60, 0.72, 0.88, 3.8),
        (0.50, 0.74, 0.38, 0.94, 3.2),
        (0.50, 0.74, 0.62, 0.94, 3.2),
        # Secondary mini sub-shoots filling out lush fan volume
        (0.32, 0.30, 0.24, 0.56, 3.4),
        (0.68, 0.30, 0.76, 0.56, 3.4),
        (0.28, 0.48, 0.18, 0.72, 3.2),
        (0.72, 0.48, 0.82, 0.72, 3.2),
    ]

    # Pass 1: Deep shadowed back needles for solid silhouette density
    for (tx0, ty0, tx1, ty1, tw) in twigs:
        dx, dy = (tx1 - tx0) * size, (ty1 - ty0) * size
        length = math.hypot(dx, dy)
        base_ang = math.atan2(dy, dx)
        n_needles = int(length * 0.46)
        for _ in range(n_needles):
            u = rng.uniform(0.05, 1.0)
            bx = (tx0 + (tx1 - tx0) * u) * size
            by = (ty0 + (ty1 - ty0) * u) * size
            side = -1.0 if rng.random() < 0.5 else 1.0
            ang = base_ang + side * rng.uniform(0.35, 1.08) + rng.uniform(-0.12, 0.12)
            nlen = rng.uniform(22.0, 48.0) * (1.0 - 0.35 * u)
            nx = bx + math.cos(ang) * nlen
            ny = by + math.sin(ang) * nlen
            tone = rng.uniform(0.72, 1.12) * (0.76 + 0.32 * u)
            col = (0.065 * tone, 0.155 * tone, 0.125 * tone)
            draw_stroke(bx, by, nx, ny, rng.uniform(2.6, 4.0), col, alpha=0.95)

    # Pass 2: Woody stems
    for (tx0, ty0, tx1, ty1, tw) in twigs:
        draw_stroke(tx0 * size, ty0 * size, tx1 * size, ty1 * size, tw, (0.14, 0.095, 0.07), alpha=1.0)

    # Pass 3: Mid-tone rich alpine spruce needles
    for (tx0, ty0, tx1, ty1, tw) in twigs:
        dx, dy = (tx1 - tx0) * size, (ty1 - ty0) * size
        length = math.hypot(dx, dy)
        base_ang = math.atan2(dy, dx)
        n_needles = int(length * 0.52)
        for _ in range(n_needles):
            u = rng.uniform(0.08, 1.0)
            bx = (tx0 + (tx1 - tx0) * u) * size
            by = (ty0 + (ty1 - ty0) * u) * size
            side = -1.0 if rng.random() < 0.5 else 1.0
            ang = base_ang + side * rng.uniform(0.28, 0.96)
            nlen = rng.uniform(18.0, 40.0) * (1.0 - 0.32 * u)
            nx = bx + math.cos(ang) * nlen
            ny = by + math.sin(ang) * nlen
            tone = rng.uniform(0.85, 1.25) * (0.78 + 0.28 * u)
            col = (0.095 * tone, 0.22 * tone, 0.175 * tone)
            draw_stroke(bx, by, nx, ny, rng.uniform(2.1, 3.2), col, alpha=0.96)

    # Pass 4: Crisp frosted alpine snow dusting along upper/outer needle tips
    for (tx0, ty0, tx1, ty1, tw) in twigs:
        dx, dy = (tx1 - tx0) * size, (ty1 - ty0) * size
        length = math.hypot(dx, dy)
        base_ang = math.atan2(dy, dx)
        n_frost = int(length * 0.16)
        for _ in range(n_frost):
            u = rng.uniform(0.32, 1.0)
            bx = (tx0 + (tx1 - tx0) * u) * size
            by = (ty0 + (ty1 - ty0) * u) * size
            side = -1.0 if rng.random() < 0.5 else 1.0
            ang = base_ang + side * rng.uniform(0.25, 0.88)
            nlen = rng.uniform(14.0, 32.0) * (1.0 - 0.22 * u)
            start_f = rng.uniform(0.30, 0.55)
            sx = bx + math.cos(ang) * nlen * start_f
            sy = by + math.sin(ang) * nlen * start_f
            nx = bx + math.cos(ang) * nlen
            ny = by + math.sin(ang) * nlen
            frost = rng.uniform(0.76, 0.94)
            col = (0.78 * frost, 0.86 * frost, 0.96 * frost)
            draw_stroke(sx, sy, nx, ny, rng.uniform(2.0, 3.4), col, alpha=0.82)

    img = bpy.data.images.new("SpruceBoughRGBA", width=size, height=size, alpha=True)
    img.pixels.foreach_set(rgba.ravel())
    img.pack()
    save_image_direct(img, filepath, "PNG", 90, "RGBA")
    bpy.data.images.remove(img)


def generate_cabin_window_texture(filepath, size=256):
    """Generates a cozy warm honey-gold interior window pane glow illuminating all panes naturally."""
    y, x = np.mgrid[0:size, 0:size].astype(np.float32) / float(size - 1)
    # Broad warm room illumination filling the whole window with cozy hearth-lit lower bias
    dx = (x - 0.5) * 1.35
    dy = (y - 0.42) * 1.25
    rad = np.sqrt(dx * dx + dy * dy)
    base_warm = np.clip(1.0 - (rad ** 1.7) * 0.34, 0.48, 1.0)

    # Gentle cozy curtain hint only at the outermost 7% edges
    curtain = 1.0 - 0.24 * np.exp(-((x) / 0.065) ** 2) - 0.24 * np.exp(-((1.0 - x) / 0.065) ** 2)
    # Subtle warm interior lamp / Christmas tree bokeh warmth inside the room
    bokeh = (
        0.16 * np.exp(-(((x - 0.32) ** 2 + (y - 0.42) ** 2) / 0.045))
        + 0.18 * np.exp(-(((x - 0.68) ** 2 + (y - 0.38) ** 2) / 0.05))
        + 0.14 * np.exp(-(((x - 0.50) ** 2 + (y - 0.58) ** 2) / 0.06))
    )

    lum = np.clip((base_warm * 0.90 + bokeh) * curtain, 0.36, 1.0)
    r = np.clip(lum * 1.08 + 0.06, 0.0, 1.0)
    g = np.clip((lum ** 1.12) * 0.84 + 0.03, 0.0, 1.0)
    b = np.clip((lum ** 1.55) * 0.46, 0.0, 1.0)

    rgba = np.ones((size, size, 4), dtype=np.float32)
    rgba[:, :, 0] = r
    rgba[:, :, 1] = g
    rgba[:, :, 2] = b

    img = bpy.data.images.new("CabinWindowGlow", width=size, height=size, alpha=False)
    img.pixels.foreach_set(rgba.ravel())
    save_image_direct(img, filepath, "JPEG", 88, "RGB")
    bpy.data.images.remove(img)


# ---------------------------------------------------------------------------
# 2. Blender Scene / Material / Geometry Utilities
# ---------------------------------------------------------------------------
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def load_img(filepath, is_data=False):
    name = os.path.basename(filepath)
    if name in bpy.data.images:
        img = bpy.data.images[name]
    else:
        img = bpy.data.images.load(filepath)
    img.colorspace_settings.name = "Non-Color" if is_data else "sRGB"
    return img


def make_pbr_mat(
    name,
    diff_path=None,
    nor_path=None,
    rough_path=None,
    base_color=(1, 1, 1, 1),
    tint=(1, 1, 1),
    roughness=0.8,
    metallic=0.0,
    normal_strength=0.85,
    uv_scale=(1.0, 1.0),
    alpha_clip=False,
    emission_color=None,
    emission_strength=0.0,
    emission_tex_path=None,
):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
    nt.links.new(tex_coord.outputs["UV"], mapping.inputs["Vector"])

    if diff_path:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = load_img(diff_path, is_data=False)
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        if tint != (1, 1, 1):
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.inputs["Factor"].default_value = 1.0
            mix.inputs["B"].default_value = (tint[0], tint[1], tint[2], 1.0)
            nt.links.new(tex.outputs["Color"], mix.inputs["A"])
            nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
        else:
            nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])

        if alpha_clip:
            nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
            mat.blend_method = "CLIP" if hasattr(mat, "blend_method") else "HASHED"
            if hasattr(mat, "alpha_threshold"):
                mat.alpha_threshold = 0.42
            mat.use_backface_culling = False

    if nor_path:
        ntex = nt.nodes.new("ShaderNodeTexImage")
        ntex.image = load_img(nor_path, is_data=True)
        nt.links.new(mapping.outputs["Vector"], ntex.inputs["Vector"])
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = normal_strength
        nt.links.new(ntex.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    if rough_path:
        rtex = nt.nodes.new("ShaderNodeTexImage")
        rtex.image = load_img(rough_path, is_data=True)
        nt.links.new(mapping.outputs["Vector"], rtex.inputs["Vector"])
        nt.links.new(rtex.outputs["Color"], bsdf.inputs["Roughness"])

    if emission_tex_path:
        etex = nt.nodes.new("ShaderNodeTexImage")
        etex.image = load_img(emission_tex_path, is_data=False)
        nt.links.new(mapping.outputs["Vector"], etex.inputs["Vector"])
        nt.links.new(etex.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    elif emission_color is not None and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*emission_color, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength

    return mat


def create_mesh_obj(name, bm, mat=None, smooth=False, parent=None):
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    if parent is not None:
        obj.parent = parent
    return obj


def box_uv_project(bm, scale=0.45):
    uv_layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * scale, co.y * scale
            elif ax >= ay and ax >= az:
                u, v = co.y * scale, co.z * scale
            else:
                u, v = co.x * scale, co.z * scale
            loop[uv_layer].uv = (u, v)


def add_box(bm, center, size, rot=(0.0, 0.0, 0.0), bevel=0.0):
    mat = Matrix.Translation(center) @ Euler(rot, "XYZ").to_matrix().to_4x4() @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    if bevel > 0.0:
        verts = ret["verts"]
        edges = list({e for v in verts for e in v.link_edges})
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=2, affect="EDGES", clamp_overlap=True)
    return ret["verts"]


def add_snow_pillow(bm, p0, p1, width, height, segs=6, seed=1, fluff=0.03, ring_pts=6):
    """Creates a smooth rounded organic snow cushion spanning from p0 to p1."""
    rng = random.Random(seed)
    p0 = Vector(p0)
    p1 = Vector(p1)
    axis = p1 - p0
    length = axis.length
    if length < 1e-4:
        return
    fwd = axis.normalized()
    up = Vector((0, 0, 1))
    if abs(fwd.dot(up)) > 0.95:
        up = Vector((0, 1, 0))
    right = fwd.cross(up).normalized()
    up = right.cross(fwd).normalized()

    rings = []
    for i in range(segs + 1):
        t = i / segs
        # Taper cleanly at both ends for organic pillow shape
        end_taper = math.sin(t * math.pi) ** 0.42
        w = width * 0.5 * max(0.08, end_taper) * (1.0 + rng.uniform(-0.08, 0.08))
        h = height * max(0.10, end_taper) * (1.0 + rng.uniform(-0.12, 0.14))
        c = p0.lerp(p1, t)
        ring = []
        for j in range(ring_pts):
            ang = (j / ring_pts) * math.pi * 2.0
            rx = math.cos(ang) * w
            # Flatten bottom slightly, puff upper dome
            sn = math.sin(ang)
            rz = (sn * h * 0.72) if sn >= 0 else (sn * h * 0.24)
            jitter = rng.uniform(-fluff, fluff) * end_taper
            pt = c + right * rx + up * (rz + jitter)
            ring.append(bm.verts.new(pt))
        rings.append(ring)

    # Connect rings
    for i in range(segs):
        r0 = rings[i]
        r1 = rings[i + 1]
        for j in range(ring_pts):
            jn = (j + 1) % ring_pts
            bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))

    # Cap ends
    c0 = bm.verts.new(p0 - fwd * (width * 0.12))
    c1 = bm.verts.new(p1 + fwd * (width * 0.12))
    for j in range(ring_pts):
        jn = (j + 1) % ring_pts
        bm.faces.new((c0, rings[0][jn], rings[0][j]))
        bm.faces.new((c1, rings[-1][j], rings[-1][jn]))


def export_selected_glb(filepath, objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_jpeg_quality=82,
        export_image_quality=82,
    )
    kb = os.path.getsize(filepath) / 1024.0
    tris = sum(len(o.data.polygons) for o in objs if o.type == "MESH")
    print(f"[GLB] Exported {os.path.basename(filepath)} ({kb:.1f} KB, ~{tris} faces)")


# ---------------------------------------------------------------------------
# 3. Asset Bundle 1: 3 Snow-Laden Alpine Spruce Archetypes (Instancing-Ready)
# ---------------------------------------------------------------------------
def build_spruce_archetype(name, seed, base_radius, height, whorls, mats):
    rng = random.Random(seed)
    parent = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(parent)

    bm_bark = bmesh.new()
    bm_fol = bmesh.new()
    bm_snow = bmesh.new()
    uv_fol = bm_fol.loops.layers.uv.verify()

    # A. Tapered organic trunk (buried -0.75 below z=0 so zero floating on sloped terrain!)
    trunk_segs = 10
    radial = 8
    trunk_rings = []
    lean_x = rng.uniform(-0.14, 0.14)
    lean_y = rng.uniform(-0.14, 0.14)
    for i in range(trunk_segs + 1):
        t = i / trunk_segs
        z = -0.75 + t * (height * 0.94 + 0.75)
        r = (0.34 if t < 0.1 else 0.28) * ((1.0 - t * 0.88) ** 1.15)
        cx = lean_x * (t ** 1.6)
        cy = lean_y * (t ** 1.6)
        ring = []
        for j in range(radial):
            ang = (j / radial) * math.pi * 2.0
            ring.append(bm_bark.verts.new((cx + math.cos(ang) * r, cy + math.sin(ang) * r, z)))
        trunk_rings.append(ring)

    for i in range(trunk_segs):
        for j in range(radial):
            jn = (j + 1) % radial
            bm_bark.faces.new((trunk_rings[i][j], trunk_rings[i][jn], trunk_rings[i + 1][jn], trunk_rings[i + 1][j]))
    box_uv_project(bm_bark, scale=0.6)

    # Helper to append a curved multi-segment arched pine frond card with proper UVs
    def add_curved_frond(origin, yaw, length, width, droop, lift, roll=0.0):
        c_yaw, s_yaw = math.cos(yaw), math.sin(yaw)
        fwd = Vector((c_yaw, s_yaw, 0.0))
        side = Vector((-s_yaw, c_yaw, 0.0))
        up = Vector((0.0, 0.0, 1.0))

        # Roll around forward axis for rich 3D crossed volume
        sr, cr = math.sin(roll), math.cos(roll)
        side_r = side * cr + up * sr
        up_r = -side * sr + up * cr

        rows = []
        n_seg = 3
        for s in range(n_seg + 1):
            u = s / n_seg
            # Classic alpine spruce droop curve: sags in middle under snow weight, tips curl slightly up
            z_off = -droop * math.sin(u * math.pi * 0.88) + lift * (u ** 2.4)
            w_u = width * (0.28 + 0.72 * math.sin(max(0.06, u) * math.pi * 0.82))
            center = origin + fwd * (length * u) + Vector((0, 0, z_off))
            # Subtle V-cup cross section (3 verts across width) for 3D light catch
            p_l = center - side_r * (w_u * 0.5) - up_r * (w_u * 0.08)
            p_m = center + up_r * (w_u * 0.06)
            p_r = center + side_r * (w_u * 0.5) - up_r * (w_u * 0.08)
            rows.append((bm_fol.verts.new(p_l), bm_fol.verts.new(p_m), bm_fol.verts.new(p_r), u))

        for s in range(n_seg):
            l0, m0, r0, v0 = rows[s]
            l1, m1, r1, v1 = rows[s + 1]
            f1 = bm_fol.faces.new((l0, m0, m1, l1))
            f2 = bm_fol.faces.new((m0, r0, r1, m1))
            uvs1 = [(0.0, v0), (0.5, v0), (0.5, v1), (0.0, v1)]
            uvs2 = [(0.5, v0), (1.0, v0), (1.0, v1), (0.5, v1)]
            for loop, uv in zip(f1.loops, uvs1):
                loop[uv_fol].uv = uv
            for loop, uv in zip(f2.loops, uvs2):
                loop[uv_fol].uv = uv

        # Return mid & tip points for draping sculpted snow pillow right on top!
        p_snow_0 = origin + fwd * (length * 0.24) + Vector((0, 0, -droop * 0.52 + 0.09))
        p_snow_1 = origin + fwd * (length * 0.94) + Vector((0, 0, -droop * 0.36 + lift + 0.05))
        return p_snow_0, p_snow_1

    # B. Whorls of drooping alpine boughs + sculpted snow pillows (dense all the way to the crown!)
    for w_idx in range(whorls):
        h_norm = w_idx / max(1, whorls - 1)  # 0 (bottom) -> 1 (near crown)
        z = 0.55 + h_norm * (height * 0.89)
        cx = lean_x * (h_norm ** 1.6)
        cy = lean_y * (h_norm ** 1.6)

        # Lush alpine conifer silhouette tapering naturally to a crisp full snow-tipped point
        tier_radius = base_radius * ((1.0 - h_norm * 0.88) ** 0.84) * rng.uniform(0.93, 1.08)
        n_boughs = max(5, int(round(10.0 - h_norm * 4.5)))
        yaw_offset = w_idx * 1.24 + rng.uniform(-0.20, 0.20)

        for b in range(n_boughs):
            yaw = yaw_offset + (b / n_boughs) * math.pi * 2.0 + rng.uniform(-0.16, 0.16)
            b_len = max(0.55, tier_radius * rng.uniform(0.88, 1.12))
            b_width = b_len * rng.uniform(0.78, 0.96)
            droop = b_len * (0.26 - 0.14 * h_norm) * rng.uniform(0.85, 1.15)
            lift = b_len * (0.14 + 0.10 * h_norm)
            origin = Vector((cx + math.cos(yaw) * 0.06, cy + math.sin(yaw) * 0.06, z + rng.uniform(-0.10, 0.10)))

            # Primary draped bough frond + pitched companion frond for rich needle fullness
            s0, s1 = add_curved_frond(origin, yaw, b_len, b_width, droop, lift, roll=rng.uniform(-0.12, 0.12))
            add_curved_frond(
                origin + Vector((0, 0, 0.07)),
                yaw + rng.uniform(-0.18, 0.18),
                b_len * 0.86,
                b_width * 0.80,
                droop * 0.55,
                lift * 1.2,
                roll=rng.choice([-0.46, 0.46]),
            )

            # Soft low-profile sculpted snow blanket resting along the upper branch surface
            snow_w = b_width * rng.uniform(0.46, 0.60)
            snow_h = max(0.08, b_len * rng.uniform(0.085, 0.125))
            add_snow_pillow(
                bm_snow,
                s0,
                s1,
                width=snow_w,
                height=snow_h,
                segs=3,
                seed=seed * 1000 + w_idx * 31 + b,
                fluff=0.02,
                ring_pts=6,
            )

    # C. Lush pointed snow-frosted conifer spire (no bare stick top!)
    for tier_z, tier_r in [(height * 0.89, 0.92), (height * 0.935, 0.68), (height * 0.97, 0.44)]:
        crown_o = Vector((lean_x, lean_y, tier_z))
        for k in range(5):
            yaw = k * (math.pi * 2.0 / 5.0) + tier_z * 1.3
            add_curved_frond(crown_o, yaw, tier_r, tier_r * 0.92, droop=-0.22, lift=0.38, roll=0.34)
    add_snow_pillow(
        bm_snow,
        Vector((lean_x, lean_y, height * 0.92)),
        Vector((lean_x, lean_y, height * 1.02)),
        width=0.44,
        height=0.28,
        segs=4,
        seed=seed + 999,
        fluff=0.018,
    )

    box_uv_project(bm_snow, scale=0.65)

    obj_bark = create_mesh_obj(f"{name}_Bark", bm_bark, mats["bark"], smooth=True, parent=parent)
    obj_fol = create_mesh_obj(f"{name}_Foliage", bm_fol, mats["foliage"], smooth=False, parent=parent)
    obj_snow = create_mesh_obj(f"{name}_Snow", bm_snow, mats["snow"], smooth=True, parent=parent)
    return [parent, obj_bark, obj_fol, obj_snow]


def build_spruce_bundle(tex_paths):
    clear_scene()
    mats = {
        "bark": make_pbr_mat(
            "SpruceBark",
            diff_path=tex_paths["bark"]["diff"],
            nor_path=tex_paths["bark"]["nor"],
            rough_path=tex_paths["bark"]["rough"],
            tint=(0.55, 0.48, 0.44),
            roughness=0.92,
            normal_strength=0.9,
        ),
        "foliage": make_pbr_mat(
            "SpruceFoliage",
            diff_path=tex_paths["spruce_foliage"],
            roughness=0.84,
            alpha_clip=True,
        ),
        "snow": make_pbr_mat(
            "TreeSnow",
            diff_path=tex_paths["snow"]["diff"],
            nor_path=tex_paths["snow"]["nor"],
            rough_path=tex_paths["snow"]["rough"],
            tint=(0.82, 0.88, 0.96),
            roughness=0.82,
            normal_strength=0.65,
        ),
    }

    objs = []
    objs += build_spruce_archetype("SpruceA", seed=101, base_radius=2.65, height=10.0, whorls=14, mats=mats)
    objs += build_spruce_archetype("SpruceB", seed=202, base_radius=3.15, height=10.0, whorls=13, mats=mats)
    objs += build_spruce_archetype("SpruceC", seed=303, base_radius=2.30, height=10.0, whorls=13, mats=mats)

    out_path = os.path.join(OUT_MODEL_DIR, "outdoor_spruces.glb")
    export_selected_glb(out_path, objs)


# ---------------------------------------------------------------------------
# 4. Asset Bundle 2: Hero Vintage Noel Exterior Cabin
# ---------------------------------------------------------------------------
def build_cabin_bundle(tex_paths):
    clear_scene()
    mats = {
        "wood_wall": make_pbr_mat(
            "CabinTimberWall",
            diff_path=tex_paths["wood"]["diff"],
            nor_path=tex_paths["wood"]["nor"],
            rough_path=tex_paths["wood"]["rough"],
            tint=(0.52, 0.40, 0.31),
            roughness=0.86,
            normal_strength=0.95,
        ),
        "wood_trim": make_pbr_mat(
            "CabinDarkTrim",
            diff_path=tex_paths["wood"]["diff"],
            nor_path=tex_paths["wood"]["nor"],
            tint=(0.30, 0.21, 0.16),
            roughness=0.82,
            normal_strength=0.7,
        ),
        "stone": make_pbr_mat(
            "CabinStone",
            diff_path=tex_paths["stone"]["diff"],
            nor_path=tex_paths["stone"]["nor"],
            rough_path=tex_paths["stone"]["rough"],
            tint=(0.60, 0.56, 0.54),
            roughness=0.92,
            normal_strength=1.1,
        ),
        "snow": make_pbr_mat(
            "CabinSnow",
            diff_path=tex_paths["snow"]["diff"],
            nor_path=tex_paths["snow"]["nor"],
            rough_path=tex_paths["snow"]["rough"],
            tint=(0.84, 0.90, 0.98),
            roughness=0.80,
            normal_strength=0.75,
        ),
        "window_glow": make_pbr_mat(
            "CabinWindowGlow",
            diff_path=tex_paths["cabin_window"],
            roughness=0.22,
            emission_tex_path=tex_paths["cabin_window"],
            emission_strength=3.4,
        ),
        "attic_glow": make_pbr_mat(
            "CabinAtticGlow",
            diff_path=tex_paths["cabin_window"],
            roughness=0.26,
            emission_tex_path=tex_paths["cabin_window"],
            emission_strength=2.3,
        ),
        "iron": make_pbr_mat(
            "CabinIron",
            base_color=(0.08, 0.075, 0.07, 1.0),
            metallic=0.82,
            roughness=0.38,
        ),
        "lantern_flame": make_pbr_mat(
            "CabinPorchFlame",
            base_color=(1.0, 0.85, 0.52, 1.0),
            roughness=0.2,
            emission_color=(1.0, 0.72, 0.34),
            emission_strength=5.2,
        ),
        "icicle": make_pbr_mat(
            "CabinIcicle",
            base_color=(0.76, 0.88, 0.98, 1.0),
            roughness=0.14,
            metallic=0.05,
        ),
        "wreath": make_pbr_mat(
            "CabinWreath",
            base_color=(0.09, 0.22, 0.14, 1.0),
            roughness=0.85,
        ),
        "ribbon": make_pbr_mat(
            "CabinRibbon",
            base_color=(0.48, 0.08, 0.14, 1.0),
            roughness=0.42,
        ),
    }

    root = bpy.data.objects.new("VintageCabinExterior", None)
    bpy.context.scene.collection.objects.link(root)

    bm_wall = bmesh.new()
    bm_trim = bmesh.new()
    bm_stone = bmesh.new()
    bm_snow = bmesh.new()
    bm_win = bmesh.new()
    bm_attic = bmesh.new()
    bm_iron = bmesh.new()
    bm_flame = bmesh.new()
    bm_ice = bmesh.new()
    bm_wreath = bmesh.new()
    bm_ribbon = bmesh.new()

    # Main Cabin Dimensions (Front faces -Y in Blender -> +Z in Three.js)
    W, D = 7.6, 5.8
    hw, hd = W * 0.5, D * 0.5
    z_base = 0.55
    z_eave = 3.75
    z_ridge = 6.95

    # 1. Deep Stone Masonry Foundation Skirt (extends down to z = -1.8 for sloped hill grounding!)
    add_box(bm_stone, (0, 0, (z_base - 1.8) * 0.5), (W + 0.28, D + 0.28, z_base + 1.8), bevel=0.05)
    # Stone porch foundation & 3 front porch steps (left-front wing: x in [-3.7, 0.4], y in [-4.95, -2.9])
    add_box(bm_stone, (-1.65, -3.9, (z_base - 1.8) * 0.5), (4.25, 2.25, z_base + 1.8), bevel=0.04)
    # 3 descending stone steps in front of porch door
    for s_idx in range(3):
        sz = z_base - 0.14 - s_idx * 0.22
        sy = -5.18 - s_idx * 0.36
        add_box(bm_stone, (-1.65, sy, sz - 0.35), (1.75, 0.42, 0.72), bevel=0.025)

    # 2. Main Timber Walls + Gable Ends (gable faces left/right X, main roof slopes front/back Y)
    add_box(bm_wall, (0, 0, (z_base + z_eave) * 0.5), (W, D, z_eave - z_base))

    # Build solid triangular gable prism for upper attic walls
    def add_gable_prism(bm, x0, x1, y_half, z_bot, z_top):
        v0 = bm.verts.new((x0, -y_half, z_bot))
        v1 = bm.verts.new((x0, y_half, z_bot))
        v2 = bm.verts.new((x0, 0.0, z_top))
        v3 = bm.verts.new((x1, -y_half, z_bot))
        v4 = bm.verts.new((x1, y_half, z_bot))
        v5 = bm.verts.new((x1, 0.0, z_top))
        bm.faces.new((v0, v2, v1))
        bm.faces.new((v3, v4, v5))
        bm.faces.new((v0, v3, v5, v2))
        bm.faces.new((v1, v2, v5, v4))
        bm.faces.new((v0, v1, v4, v3))

    add_gable_prism(bm_wall, -hw, hw, hd, z_eave - 0.02, z_ridge)

    # Horizontal decorative log/timber sill beams & corner posts
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_box(bm_trim, (sx * (hw + 0.04), sy * (hd + 0.04), (z_base + z_eave) * 0.5), (0.28, 0.28, z_eave - z_base + 0.12), bevel=0.025)
    add_box(bm_trim, (0, -hd - 0.06, z_base + 0.06), (W + 0.32, 0.18, 0.18), bevel=0.02)
    add_box(bm_trim, (0, -hd - 0.06, z_eave - 0.08), (W + 0.36, 0.22, 0.22), bevel=0.02)

    # 3. Tall Rustic Stone Chimney on Left Side (matches Vintage Noel V4 indoor fireplace on left wall!)
    chim_x = -hw - 0.42
    chim_y = 0.25
    add_box(bm_stone, (chim_x, chim_y, (3.2 - 1.8) * 0.5), (1.45, 1.65, 5.0), bevel=0.05)
    add_box(bm_stone, (chim_x, chim_y, 5.6), (1.12, 1.24, 5.1), bevel=0.045)
    # Chimney crown & rim
    add_box(bm_stone, (chim_x, chim_y, 8.22), (1.36, 1.48, 0.22), bevel=0.03)
    add_box(bm_iron, (chim_x, chim_y, 8.40), (0.76, 0.84, 0.18), bevel=0.02)
    # Subtle snow collar on chimney shoulder & top edge
    add_snow_pillow(bm_snow, (chim_x - 0.55, chim_y - 0.65, 3.24), (chim_x - 0.55, chim_y + 0.65, 3.24), 0.44, 0.24, segs=5, seed=11)
    add_snow_pillow(bm_snow, (chim_x - 0.58, chim_y - 0.62, 8.34), (chim_x + 0.58, chim_y - 0.62, 8.34), 0.32, 0.16, segs=5, seed=12)

    # 4. Steep Pitched Gable Roof + Thick Sculpted Snow Blanket
    ov_x = 0.72
    ov_y = 0.72
    roof_len = W + ov_x * 2.0
    slope_dy = hd + ov_y
    slope_dz = z_ridge - z_eave + (ov_y / hd) * (z_ridge - z_eave)
    slope_len = math.hypot(slope_dy, slope_dz)
    slope_ang = math.atan2(z_ridge - z_eave, hd)
    eave_z = z_ridge - slope_dz

    for side in (-1, 1):  # -1 = front (-Y), +1 = back (+Y)
        mid_y = side * slope_dy * 0.5
        mid_z = (z_ridge + eave_z) * 0.5
        rot_x = -side * slope_ang
        # Dark timber roof deck & fascia
        add_box(bm_trim, (0, mid_y, mid_z), (roof_len, slope_len, 0.24), rot=(rot_x, 0, 0), bevel=0.02)

        # Subdivided organic snow blanket resting on roof slope
        nx, ny = 14, 7
        verts_top = []
        verts_bot = []
        rng_r = random.Random(500 + side)
        nx_vec = Vector((0, side * math.sin(slope_ang), math.cos(slope_ang)))  # outward normal of slope
        for ix in range(nx + 1):
            ux = ix / nx
            px = (ux - 0.5) * (roof_len + 0.16)
            row_t = []
            row_b = []
            for iy in range(ny + 1):
                uy = iy / ny  # 0 at ridge, 1 at eave lip
                py = side * (uy * (slope_dy + 0.12))
                pz = z_ridge - uy * (slope_dz + 0.08) + 0.12
                # Thick soft pillowy snow profile, puffier near lower eave drift
                edge_x = math.sin(ux * math.pi) ** 0.25
                thick = (0.28 + 0.16 * math.sin(uy * math.pi * 0.9) + rng_r.uniform(-0.04, 0.05)) * max(0.35, edge_x)
                # Gentle curved lip drooping at very eave
                droop_z = -0.10 * (uy ** 4.0)
                base_pt = Vector((px, py, pz + droop_z))
                top_pt = base_pt + nx_vec * thick
                row_b.append(bm_snow.verts.new(base_pt))
                row_t.append(bm_snow.verts.new(top_pt))
            verts_bot.append(row_b)
            verts_top.append(row_t)

        for ix in range(nx):
            for iy in range(ny):
                # Top surface
                if side < 0:
                    bm_snow.faces.new((verts_top[ix][iy], verts_top[ix][iy + 1], verts_top[ix + 1][iy + 1], verts_top[ix + 1][iy]))
                    bm_snow.faces.new((verts_bot[ix][iy], verts_bot[ix + 1][iy], verts_bot[ix + 1][iy + 1], verts_bot[ix][iy + 1]))
                else:
                    bm_snow.faces.new((verts_top[ix][iy], verts_top[ix + 1][iy], verts_top[ix + 1][iy + 1], verts_top[ix][iy + 1]))
                    bm_snow.faces.new((verts_bot[ix][iy], verts_bot[ix][iy + 1], verts_bot[ix + 1][iy + 1], verts_bot[ix + 1][iy]))
        # Stitch outer border walls of snow blanket
        for ix in range(nx):
            bm_snow.faces.new((verts_bot[ix][ny], verts_top[ix][ny], verts_top[ix + 1][ny], verts_bot[ix + 1][ny]))
            bm_snow.faces.new((verts_bot[ix][0], verts_bot[ix + 1][0], verts_top[ix + 1][0], verts_top[ix][0]))
        for iy in range(ny):
            bm_snow.faces.new((verts_bot[0][iy], verts_bot[0][iy + 1], verts_top[0][iy + 1], verts_top[0][iy]))
            bm_snow.faces.new((verts_bot[nx][iy], verts_top[nx][iy], verts_top[nx][iy + 1], verts_bot[nx][iy + 1]))

    # Soft continuous snow ridge crest
    add_snow_pillow(bm_snow, (-roof_len * 0.49, 0, z_ridge + 0.24), (roof_len * 0.49, 0, z_ridge + 0.24), 0.72, 0.36, segs=10, seed=42)

    # 5. Upper Attic Dormer on Front Slope (Secret Attic structural foreshadowing!)
    dx_c = -1.35
    dw = 2.05
    dd = 2.25
    dz_bot = 4.25
    dz_eave = 5.45
    dz_top = 6.28
    dy_front = -2.65
    add_box(bm_wall, (dx_c, dy_front + dd * 0.42, (dz_bot + dz_eave) * 0.5), (dw, dd, dz_eave - dz_bot))
    # Dormer front gable triangle (facing -Y)
    v_fl = bm_wall.verts.new((dx_c - dw * 0.5, dy_front - 0.08, dz_eave))
    v_fr = bm_wall.verts.new((dx_c + dw * 0.5, dy_front - 0.08, dz_eave))
    v_ft = bm_wall.verts.new((dx_c, dy_front - 0.08, dz_top))
    v_bl = bm_wall.verts.new((dx_c - dw * 0.5, dy_front + dd, dz_eave))
    v_br = bm_wall.verts.new((dx_c + dw * 0.5, dy_front + dd, dz_eave))
    v_bt = bm_wall.verts.new((dx_c, dy_front + dd, dz_top))
    bm_wall.faces.new((v_fl, v_fr, v_ft))
    bm_wall.faces.new((v_bl, v_bt, v_br))
    bm_wall.faces.new((v_fl, v_ft, v_bt, v_bl))
    bm_wall.faces.new((v_fr, v_br, v_bt, v_ft))

    # Dormer pitched mini roof + snow cap
    d_ang = math.atan2(dz_top - dz_eave, dw * 0.5)
    d_slen = math.hypot(dw * 0.5 + 0.34, dz_top - dz_eave + 0.22)
    for sx in (-1, 1):
        add_box(
            bm_trim,
            (dx_c + sx * (dw * 0.28 + 0.1), dy_front + dd * 0.38, (dz_eave + dz_top) * 0.5 + 0.04),
            (d_slen, dd + 0.55, 0.14),
            rot=(0, sx * d_ang, 0),
            bevel=0.015,
        )
        add_snow_pillow(
            bm_snow,
            (dx_c + sx * 0.55, dy_front - 0.25, dz_eave + 0.42),
            (dx_c + sx * 0.55, dy_front + dd * 0.85, dz_eave + 0.42),
            0.95,
            0.34,
            segs=5,
            seed=70 + sx,
        )
    add_snow_pillow(bm_snow, (dx_c, dy_front - 0.26, dz_top + 0.16), (dx_c, dy_front + dd * 0.8, dz_top + 0.16), 0.55, 0.26, segs=4, seed=79)

    # 6. Covered Front Timber Porch (Left-Front wing: x in [-3.65, 0.35], y in [-4.9, -2.9])
    porch_y = -4.85
    porch_roof_z_front = 2.95
    porch_roof_z_back = 3.72
    p_ang = math.atan2(porch_roof_z_back - porch_roof_z_front, 2.35)
    add_box(bm_trim, (-1.65, -3.95, (porch_roof_z_front + porch_roof_z_back) * 0.5), (4.45, 2.55, 0.18), rot=(p_ang, 0, 0), bevel=0.02)
    # Continuous smooth sculpted snow sheet covering the porch roof cleanly (no segmented bumps!)
    pnx, pny = 8, 4
    p_top, p_bot = [], []
    rng_p = random.Random(880)
    p_norm = Vector((0, -math.sin(p_ang), math.cos(p_ang)))
    for ix in range(pnx + 1):
        ux = ix / pnx
        px = -3.92 + ux * 4.54
        rt, rb = [], []
        for iy in range(pny + 1):
            uy = iy / pny
            py = -2.85 - uy * 2.32
            pz = porch_roof_z_back - uy * (porch_roof_z_back - porch_roof_z_front) + 0.08
            edge_x = math.sin(ux * math.pi) ** 0.22
            thick = (0.24 + 0.09 * math.sin(uy * math.pi * 0.85) + rng_p.uniform(-0.02, 0.025)) * max(0.38, edge_x)
            droop = -0.07 * (uy ** 3.5)
            bpt = Vector((px, py, pz + droop))
            tpt = bpt + p_norm * thick
            rb.append(bm_snow.verts.new(bpt))
            rt.append(bm_snow.verts.new(tpt))
        p_bot.append(rb)
        p_top.append(rt)
    for ix in range(pnx):
        for iy in range(pny):
            bm_snow.faces.new((p_top[ix][iy], p_top[ix][iy + 1], p_top[ix + 1][iy + 1], p_top[ix + 1][iy]))
            bm_snow.faces.new((p_bot[ix][iy], p_bot[ix + 1][iy], p_bot[ix + 1][iy + 1], p_bot[ix][iy + 1]))
    for ix in range(pnx):
        bm_snow.faces.new((p_bot[ix][pny], p_top[ix][pny], p_top[ix + 1][pny], p_bot[ix + 1][pny]))
        bm_snow.faces.new((p_bot[ix][0], p_bot[ix + 1][0], p_top[ix + 1][0], p_top[ix][0]))
    for iy in range(pny):
        bm_snow.faces.new((p_bot[0][iy], p_bot[0][iy + 1], p_top[0][iy + 1], p_top[0][iy]))
        bm_snow.faces.new((p_bot[pnx][iy], p_top[pnx][iy], p_top[pnx][iy + 1], p_bot[pnx][iy + 1]))

    # 3 chamfered porch columns + side railings
    for cx in (-3.62, -2.45, -0.85, 0.32):
        add_box(bm_stone, (cx, porch_y, z_base + 0.18), (0.34, 0.34, 0.36), bevel=0.02)
        add_box(bm_trim, (cx, porch_y, (z_base + 0.36 + porch_roof_z_front) * 0.5), (0.19, 0.19, porch_roof_z_front - z_base - 0.36), bevel=0.015)

    # Front porch rails (flanking stairs gap x in [-2.45, -0.85])
    for rx0, rx1 in [(-3.62, -2.45), (-0.85, 0.32)]:
        rmx = (rx0 + rx1) * 0.5
        rlen = abs(rx1 - rx0)
        add_box(bm_trim, (rmx, porch_y, z_base + 0.92), (rlen, 0.11, 0.11), bevel=0.012)
        add_box(bm_trim, (rmx, porch_y, z_base + 0.42), (rlen, 0.09, 0.09), bevel=0.01)
        add_snow_pillow(bm_snow, (rx0, porch_y, z_base + 1.02), (rx1, porch_y, z_base + 1.02), 0.22, 0.14, segs=4, seed=90)
    # Left porch side rail
    add_box(bm_trim, (-3.62, -3.9, z_base + 0.92), (0.11, 1.9, 0.11), bevel=0.012)
    add_snow_pillow(bm_snow, (-3.62, -4.8, z_base + 1.02), (-3.62, -3.0, z_base + 1.02), 0.22, 0.14, segs=4, seed=91)

    # Recessed Front Wooden Door + Festive Holiday Wreath & Velvet Bow
    door_x = -1.65
    add_box(bm_trim, (door_x, -hd - 0.04, z_base + 1.12), (1.38, 0.18, 2.26), bevel=0.02)
    add_box(bm_wall, (door_x, -hd - 0.07, z_base + 1.10), (1.10, 0.12, 2.08), bevel=0.015)
    # Mini door window glowing warmly
    add_box(bm_win, (door_x, -hd - 0.11, z_base + 1.56), (0.52, 0.04, 0.54))
    # Wreath torus on door
    ret_w = bmesh.ops.create_circle(bm_wreath, cap_ends=False, radius=0.28, segments=14)
    # Build chunky evergreen ring via small rotated boxes around circle
    bm_wreath.clear()
    for wi in range(14):
        wa = (wi / 14.0) * math.pi * 2.0
        wx = door_x + math.cos(wa) * 0.26
        wz = z_base + 1.02 + math.sin(wa) * 0.26
        add_box(bm_wreath, (wx, -hd - 0.15, wz), (0.13, 0.11, 0.13), rot=(0, wa, 0), bevel=0.02)
    add_box(bm_ribbon, (door_x, -hd - 0.19, z_base + 1.26), (0.22, 0.08, 0.10), bevel=0.015)

    # Hanging Warm Antique Porch Lantern
    pl_x, pl_y, pl_z = -0.78, -4.15, 2.52
    add_box(bm_iron, (pl_x, pl_y, pl_z + 0.35), (0.04, 0.04, 0.42))
    add_box(bm_iron, (pl_x, pl_y, pl_z + 0.14), (0.34, 0.34, 0.07), bevel=0.015)
    add_box(bm_iron, (pl_x, pl_y, pl_z - 0.22), (0.26, 0.26, 0.06), bevel=0.01)
    add_box(bm_flame, (pl_x, pl_y, pl_z - 0.04), (0.18, 0.18, 0.28), bevel=0.02)

    # 7. Recessed Multi-Pane Warm Glowing Timber Windows (true 4-bar hollow casing so glowing panes shine cleanly!)
    def add_window(center, width, height, cols, rows, facing="-Y", is_attic=False):
        cx, cy, cz = center
        bm_pane = bm_attic if is_attic else bm_win
        frame_t = 0.13
        if facing == "-Y":
            # 4-bar hollow timber casing surrounding the glowing glass pane
            add_box(bm_trim, (cx, cy - 0.11, cz + height * 0.5 + frame_t * 0.5), (width + frame_t * 2.2, 0.22, frame_t), bevel=0.018)
            add_box(bm_trim, (cx, cy - 0.11, cz - height * 0.5 - frame_t * 0.5), (width + frame_t * 2.2, 0.22, frame_t), bevel=0.018)
            add_box(bm_trim, (cx - width * 0.5 - frame_t * 0.5, cy - 0.11, cz), (frame_t, 0.22, height + 0.04), bevel=0.018)
            add_box(bm_trim, (cx + width * 0.5 + frame_t * 0.5, cy - 0.11, cz), (frame_t, 0.22, height + 0.04), bevel=0.018)
            # Projecting snow-dusted window sill
            add_box(bm_trim, (cx, cy - 0.19, cz - height * 0.5 - frame_t - 0.02), (width + 0.42, 0.30, 0.11), bevel=0.018)
            add_snow_pillow(bm_snow, (cx - width * 0.48, cy - 0.25, cz - height * 0.5 - 0.05), (cx + width * 0.48, cy - 0.25, cz - height * 0.5 - 0.05), 0.24, 0.12, segs=4, seed=int(abs(cx * 10 + cz * 7)))
            # Glowing interior pane facing outward (-Y) right inside the hollow timber frame
            uv_l = bm_pane.loops.layers.uv.verify()
            py_pane = cy - 0.075
            v0 = bm_pane.verts.new((cx - width * 0.5, py_pane, cz - height * 0.5))
            v1 = bm_pane.verts.new((cx + width * 0.5, py_pane, cz - height * 0.5))
            v2 = bm_pane.verts.new((cx + width * 0.5, py_pane, cz + height * 0.5))
            v3 = bm_pane.verts.new((cx - width * 0.5, py_pane, cz + height * 0.5))
            # Counter-clockwise viewed from -Y -> normal points cleanly along -Y!
            f = bm_pane.faces.new((v0, v1, v2, v3))
            for lp, uv in zip(f.loops, [(0, 0), (1, 0), (1, 1), (0, 1)]):
                lp[uv_l].uv = uv
            # Real 3D wooden mullions standing proud in front of the glowing pane
            for c in range(1, cols):
                mx = cx - width * 0.5 + (c / cols) * width
                add_box(bm_trim, (mx, cy - 0.125, cz), (0.068, 0.07, height))
            for r in range(1, rows):
                mz = cz - height * 0.5 + (r / rows) * height
                add_box(bm_trim, (cx, cy - 0.125, mz), (width, 0.07, 0.068))
        elif facing == "+X":
            add_box(bm_trim, (cx + 0.11, cy, cz + height * 0.5 + frame_t * 0.5), (0.22, width + frame_t * 2.2, frame_t), bevel=0.018)
            add_box(bm_trim, (cx + 0.11, cy, cz - height * 0.5 - frame_t * 0.5), (0.22, width + frame_t * 2.2, frame_t), bevel=0.018)
            add_box(bm_trim, (cx + 0.11, cy - width * 0.5 - frame_t * 0.5, cz), (0.22, frame_t, height + 0.04), bevel=0.018)
            add_box(bm_trim, (cx + 0.11, cy + width * 0.5 + frame_t * 0.5, cz), (0.22, frame_t, height + 0.04), bevel=0.018)
            add_box(bm_trim, (cx + 0.19, cy, cz - height * 0.5 - frame_t - 0.02), (0.30, width + 0.42, 0.11), bevel=0.018)
            add_snow_pillow(bm_snow, (cx + 0.25, cy - width * 0.48, cz - height * 0.5 - 0.05), (cx + 0.25, cy + width * 0.48, cz - height * 0.5 - 0.05), 0.24, 0.12, segs=4, seed=int(abs(cy * 10 + cz * 7)))
            uv_l = bm_pane.loops.layers.uv.verify()
            px_pane = cx + 0.075
            v0 = bm_pane.verts.new((px_pane, cy - width * 0.5, cz - height * 0.5))
            v1 = bm_pane.verts.new((px_pane, cy + width * 0.5, cz - height * 0.5))
            v2 = bm_pane.verts.new((px_pane, cy + width * 0.5, cz + height * 0.5))
            v3 = bm_pane.verts.new((px_pane, cy - width * 0.5, cz + height * 0.5))
            f = bm_pane.faces.new((v0, v1, v2, v3))
            for lp, uv in zip(f.loops, [(0, 0), (1, 0), (1, 1), (0, 1)]):
                lp[uv_l].uv = uv
            for c in range(1, cols):
                my = cy - width * 0.5 + (c / cols) * width
                add_box(bm_trim, (cx + 0.125, my, cz), (0.07, 0.068, height))
            for r in range(1, rows):
                mz = cz - height * 0.5 + (r / rows) * height
                add_box(bm_trim, (cx + 0.125, cy, mz), (0.07, width, 0.068))

    # Front wide 8-pane main parlor window (right of porch)
    add_window((1.95, -hd, 2.08), width=2.35, height=1.58, cols=4, rows=2, facing="-Y", is_attic=False)
    # Upper attic dormer 4-pane window (Secret Attic hint — placed cleanly proud of dormer front wall!)
    add_window((dx_c, dy_front - 0.19, 4.92), width=1.24, height=1.10, cols=2, rows=2, facing="-Y", is_attic=True)
    # Right side wall 6-pane main window (matches V4 Indoor right-side winter window!)
    add_window((hw, -0.25, 2.10), width=2.15, height=1.60, cols=3, rows=2, facing="+X", is_attic=False)
    # Right gable upper cozy window
    add_window((hw, 0.0, 4.85), width=1.24, height=1.28, cols=2, rows=2, facing="+X", is_attic=True)

    # 8. Subtle Frosted Eave Icicles
    rng_ice = random.Random(777)
    for ii in range(13):
        ix = -3.7 + ii * 0.64 + rng_ice.uniform(-0.12, 0.12)
        ilen = rng_ice.uniform(0.24, 0.52)
        iy = -hd - ov_y + 0.06
        iz = eave_z - ilen * 0.45
        bmesh.ops.create_cone(
            bm_ice,
            cap_ends=True,
            cap_tris=False,
            segments=5,
            radius1=0.008,
            radius2=0.038,
            depth=ilen,
            matrix=Matrix.Translation((ix, iy, iz)),
        )

    for bm_item, sc in [(bm_wall, 0.42), (bm_trim, 0.55), (bm_stone, 0.48), (bm_snow, 0.40)]:
        box_uv_project(bm_item, scale=sc)

    objs = [
        root,
        create_mesh_obj("Cabin_Wall", bm_wall, mats["wood_wall"], smooth=False, parent=root),
        create_mesh_obj("Cabin_Trim", bm_trim, mats["wood_trim"], smooth=False, parent=root),
        create_mesh_obj("Cabin_Stone", bm_stone, mats["stone"], smooth=False, parent=root),
        create_mesh_obj("Cabin_Snow", bm_snow, mats["snow"], smooth=True, parent=root),
        create_mesh_obj("Cabin_Windows", bm_win, mats["window_glow"], smooth=False, parent=root),
        create_mesh_obj("Cabin_AtticWindows", bm_attic, mats["attic_glow"], smooth=False, parent=root),
        create_mesh_obj("Cabin_Iron", bm_iron, mats["iron"], smooth=False, parent=root),
        create_mesh_obj("Cabin_PorchFlame", bm_flame, mats["lantern_flame"], smooth=True, parent=root),
        create_mesh_obj("Cabin_Icicles", bm_ice, mats["icicle"], smooth=True, parent=root),
        create_mesh_obj("Cabin_Wreath", bm_wreath, mats["wreath"], smooth=True, parent=root),
        create_mesh_obj("Cabin_Ribbon", bm_ribbon, mats["ribbon"], smooth=True, parent=root),
    ]

    out_path = os.path.join(OUT_MODEL_DIR, "vintage_cabin_exterior.glb")
    export_selected_glb(out_path, objs)


# ---------------------------------------------------------------------------
# 5. Asset Bundle 3: Restrained High-Craft Foreground & Clearing Props
# ---------------------------------------------------------------------------
def build_lantern_prop(name, post_height, lantern_scale, mats):
    parent = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(parent)

    bm_wood = bmesh.new()
    bm_iron = bmesh.new()
    bm_flame = bmesh.new()
    bm_snow = bmesh.new()

    # Chamfered weathered timber post extending -0.85 underground so it seats cleanly on any snow mound
    pw = 0.24 * lantern_scale
    add_box(bm_wood, (0, 0, (post_height - 0.85) * 0.5), (pw, pw, post_height + 0.85), bevel=0.025)
    # Decorative flared wood post cap
    add_box(bm_wood, (0, 0, post_height + 0.05), (pw * 1.48, pw * 1.48, 0.12), bevel=0.02)

    # Iron base plate
    lz = post_height + 0.13
    s = lantern_scale
    add_box(bm_iron, (0, 0, lz), (0.34 * s, 0.34 * s, 0.06 * s), bevel=0.012)

    # Tapered 4-mullion antique lantern cage
    h_cage = 0.68 * s
    r_bot = 0.14 * s
    r_top = 0.20 * s
    for sx in (-1, 1):
        for sy in (-1, 1):
            p0 = Vector((sx * r_bot, sy * r_bot, lz + 0.03 * s))
            p1 = Vector((sx * r_top, sy * r_top, lz + h_cage))
            mid = (p0 + p1) * 0.5
            vec = p1 - p0
            q = Vector((0, 0, 1)).rotation_difference(vec.normalized())
            mat = Matrix.Translation(mid) @ q.to_matrix().to_4x4() @ Matrix.Diagonal((0.028 * s, 0.028 * s, vec.length, 1.0))
            bmesh.ops.create_cube(bm_iron, size=1.0, matrix=mat)

    # Upper cornice frame + stepped pagoda roof + finial ring
    z_top = lz + h_cage
    add_box(bm_iron, (0, 0, z_top), (0.46 * s, 0.46 * s, 0.06 * s), bevel=0.012)
    bmesh.ops.create_cone(
        bm_iron,
        cap_ends=True,
        cap_tris=False,
        segments=4,
        radius1=0.34 * s,
        radius2=0.07 * s,
        depth=0.28 * s,
        matrix=Matrix.Translation((0, 0, z_top + 0.17 * s)) @ Matrix.Rotation(math.pi * 0.25, 4, "Z"),
    )
    bmesh.ops.create_icosphere(
        bm_iron,
        subdivisions=2,
        radius=0.065 * s,
        matrix=Matrix.Translation((0, 0, z_top + 0.35 * s)),
    )

    # Glowing inner warm amber candle core + frosted inner glass luminescence
    bmesh.ops.create_cone(
        bm_flame,
        cap_ends=True,
        cap_tris=False,
        segments=10,
        radius1=0.115 * s,
        radius2=0.145 * s,
        depth=0.52 * s,
        matrix=Matrix.Translation((0, 0, lz + h_cage * 0.48)),
    )

    # Sculpted snow cap resting softly on the lantern roof & post collar
    add_snow_pillow(
        bm_snow,
        (-0.20 * s, -0.02, z_top + 0.16 * s),
        (0.20 * s, 0.02, z_top + 0.16 * s),
        width=0.38 * s,
        height=0.18 * s,
        segs=5,
        seed=301,
        fluff=0.015,
    )
    add_snow_pillow(
        bm_snow,
        (-pw * 0.65, -pw * 0.55, post_height + 0.12),
        (pw * 0.65, -pw * 0.55, post_height + 0.12),
        width=0.14 * s,
        height=0.09 * s,
        segs=4,
        seed=302,
        fluff=0.01,
    )

    box_uv_project(bm_wood, scale=0.6)
    box_uv_project(bm_snow, scale=0.8)

    return [
        parent,
        create_mesh_obj(f"{name}_Wood", bm_wood, mats["wood"], smooth=False, parent=parent),
        create_mesh_obj(f"{name}_Iron", bm_iron, mats["iron"], smooth=False, parent=parent),
        create_mesh_obj(f"{name}_Flame", bm_flame, mats["flame"], smooth=True, parent=parent),
        create_mesh_obj(f"{name}_Snow", bm_snow, mats["snow"], smooth=True, parent=parent),
    ]


def build_fence_prop(name, mats):
    parent = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(parent)

    bm_wood = bmesh.new()
    bm_snow = bmesh.new()
    rng = random.Random(404)

    xs = [-2.4, 0.0, 2.4]
    for i, px in enumerate(xs):
        h = 1.42 + rng.uniform(-0.06, 0.07)
        tilt_x = rng.uniform(-0.04, 0.04)
        tilt_y = rng.uniform(-0.03, 0.03)
        add_box(bm_wood, (px, 0, (h - 0.85) * 0.5), (0.20, 0.20, h + 0.85), rot=(tilt_x, tilt_y, rng.uniform(-0.05, 0.05)), bevel=0.025)
        add_snow_pillow(bm_snow, (px - 0.10, 0, h + 0.04), (px + 0.10, 0, h + 0.04), 0.28, 0.16, segs=4, seed=410 + i, fluff=0.015)

    # 2 weathered split horizontal rails
    for rz in (0.56, 1.08):
        for seg_i in range(2):
            x0, x1 = xs[seg_i], xs[seg_i + 1]
            mx = (x0 + x1) * 0.5
            add_box(bm_wood, (mx, 0.11, rz), (x1 - x0 + 0.14, 0.09, 0.16), rot=(0, rng.uniform(-0.015, 0.015), 0), bevel=0.018)
        if rz > 0.9:
            # Continuous organic snow pillow resting along upper rail
            add_snow_pillow(bm_snow, (-2.35, 0.11, rz + 0.10), (2.35, 0.11, rz + 0.10), 0.24, 0.17, segs=12, seed=420, fluff=0.022)

    box_uv_project(bm_wood, scale=0.55)
    box_uv_project(bm_snow, scale=0.65)
    return [
        parent,
        create_mesh_obj(f"{name}_Wood", bm_wood, mats["wood"], smooth=False, parent=parent),
        create_mesh_obj(f"{name}_Snow", bm_snow, mats["snow"], smooth=True, parent=parent),
    ]


def build_bridge_prop(name, mats):
    """Low arched snow-dusted rustic timber footbridge spanning along local X axis."""
    parent = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(parent)

    bm_wood = bmesh.new()
    bm_snow = bmesh.new()

    length = 4.6
    width = 2.05
    arch_h = 0.48
    n_planks = 15

    def arch_z(x):
        u = x / (length * 0.5)
        return arch_h * max(0.0, 1.0 - u * u)

    def arch_pitch(x):
        # dz/dx = -2 * arch_h * x / (L/2)^2
        hl = length * 0.5
        return math.atan(-2.0 * arch_h * x / (hl * hl))

    # Deck planks + arched under-stringers
    for i in range(n_planks):
        t = (i + 0.5) / n_planks
        x = (t - 0.5) * length
        z = arch_z(x)
        pitch = arch_pitch(x)
        add_box(bm_wood, (x, 0, z), (0.26, width, 0.09), rot=(0, -pitch, 0), bevel=0.012)

    # Side stringers & snow-dusted deck edge drifts
    for sy in (-1, 1):
        y_edge = sy * (width * 0.46)
        pts_rail = []
        pts_deck = []
        for s in range(7):
            u = s / 6.0
            x = (u - 0.5) * (length + 0.2)
            z = arch_z(x)
            pts_deck.append((x, y_edge, z + 0.06))
            pts_rail.append((x, y_edge, z + 0.88))
        # Curved stringer & curved top rail segments
        for s in range(6):
            for p_list, rw, rh, z_off in [(pts_deck, 0.14, 0.22, -0.14), (pts_rail, 0.12, 0.12, 0.0), (pts_rail, 0.09, 0.09, -0.40)]:
                p0 = Vector(p_list[s]) + Vector((0, 0, z_off))
                p1 = Vector(p_list[s + 1]) + Vector((0, 0, z_off))
                mid = (p0 + p1) * 0.5
                vec = p1 - p0
                pitch = math.atan2(vec.z, vec.x)
                add_box(bm_wood, mid, (vec.length + 0.06, rw, rh), rot=(0, -pitch, 0), bevel=0.014)
            # Snow cushion on top rails & deck edge
            add_snow_pillow(
                bm_snow,
                Vector(pts_rail[s]) + Vector((0, 0, 0.08)),
                Vector(pts_rail[s + 1]) + Vector((0, 0, 0.08)),
                0.22,
                0.13,
                segs=3,
                seed=510 + s + sy * 10,
                fluff=0.015,
            )
            add_snow_pillow(
                bm_snow,
                Vector(pts_deck[s]) + Vector((0, -sy * 0.12, 0.03)),
                Vector(pts_deck[s + 1]) + Vector((0, -sy * 0.12, 0.03)),
                0.32,
                0.11,
                segs=3,
                seed=540 + s + sy * 10,
                fluff=0.015,
            )

        # 4 vertical posts per side (extending below deck so bridge grounds into snow banks)
        for px in (-2.15, -0.75, 0.75, 2.15):
            pz = arch_z(px)
            add_box(bm_wood, (px, y_edge, pz + 0.24), (0.15, 0.15, 1.55), bevel=0.015)

    box_uv_project(bm_wood, scale=0.55)
    box_uv_project(bm_snow, scale=0.65)
    return [
        parent,
        create_mesh_obj(f"{name}_Wood", bm_wood, mats["wood"], smooth=False, parent=parent),
        create_mesh_obj(f"{name}_Snow", bm_snow, mats["snow"], smooth=True, parent=parent),
    ]


def build_gift_prop(name, dims, box_mat, ribbon_mat):
    parent = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(parent)
    w, d, h = dims

    bm_box = bmesh.new()
    bm_rib = bmesh.new()

    # Main box body + overhanging lid
    add_box(bm_box, (0, 0, h * 0.45), (w, d, h * 0.90), bevel=0.03)
    add_box(bm_box, (0, 0, h * 0.91), (w + 0.06, d + 0.06, h * 0.18), bevel=0.025)

    # Satin cross ribbons
    rw = min(w, d) * 0.18
    add_box(bm_rib, (0, 0, h * 0.50), (w + 0.08, rw, h + 0.03), bevel=0.01)
    add_box(bm_rib, (0, 0, h * 0.50), (rw, d + 0.08, h + 0.03), bevel=0.01)

    # Sculpted 4-loop volumetric bow on top
    add_box(bm_rib, (0, 0, h + 0.05), (rw * 1.15, rw * 1.15, 0.09), bevel=0.025)
    for k in range(4):
        ang = k * (math.pi * 0.5) + math.pi * 0.25
        lx = math.cos(ang) * (rw * 1.35)
        ly = math.sin(ang) * (rw * 1.35)
        add_box(bm_rib, (lx, ly, h + 0.11), (rw * 1.7, rw * 0.85, 0.11), rot=(0.24, 0.18, ang), bevel=0.03)

    box_uv_project(bm_box, scale=1.0)
    box_uv_project(bm_rib, scale=1.0)
    return [
        parent,
        create_mesh_obj(f"{name}_Box", bm_box, box_mat, smooth=False, parent=parent),
        create_mesh_obj(f"{name}_Ribbon", bm_rib, ribbon_mat, smooth=True, parent=parent),
    ]


def build_sled_prop(name, mats):
    """Heirloom curved-runner wooden winter sled."""
    parent = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(parent)
    bm_wood = bmesh.new()
    bm_iron = bmesh.new()

    # 2 curved iron-shod runners along X (-0.82 to +0.88)
    for sy in (-0.34, 0.34):
        pts = [
            Vector((-0.82, sy, 0.05)),
            Vector((-0.30, sy, 0.04)),
            Vector((0.28, sy, 0.04)),
            Vector((0.68, sy, 0.12)),
            Vector((0.88, sy, 0.32)),
            Vector((0.76, sy, 0.44)),
        ]
        for i in range(len(pts) - 1):
            p0, p1 = pts[i], pts[i + 1]
            mid = (p0 + p1) * 0.5
            vec = p1 - p0
            pitch = math.atan2(vec.z, vec.x)
            add_box(bm_iron, mid, (vec.length + 0.04, 0.045, 0.05), rot=(0, -pitch, 0), bevel=0.008)
        # Vertical wooden deck supports
        for sx in (-0.56, 0.0, 0.52):
            add_box(bm_wood, (sx, sy, 0.18), (0.06, 0.06, 0.28), bevel=0.008)

    # Cross bars + 5 weathered deck slats
    for sx in (-0.56, 0.0, 0.52):
        add_box(bm_wood, (sx, 0, 0.31), (0.07, 0.78, 0.05), bevel=0.008)
    for k in range(5):
        sy = -0.32 + k * 0.16
        add_box(bm_wood, (-0.04, sy, 0.35), (1.42, 0.11, 0.035), bevel=0.008)

    box_uv_project(bm_wood, scale=0.8)
    return [
        parent,
        create_mesh_obj(f"{name}_Wood", bm_wood, mats["wood"], smooth=False, parent=parent),
        create_mesh_obj(f"{name}_Iron", bm_iron, mats["iron"], smooth=False, parent=parent),
    ]


def build_props_bundle(tex_paths):
    clear_scene()
    mats = {
        "wood": make_pbr_mat(
            "PropWeatheredWood",
            diff_path=tex_paths["wood"]["diff"],
            nor_path=tex_paths["wood"]["nor"],
            rough_path=tex_paths["wood"]["rough"],
            tint=(0.48, 0.37, 0.29),
            roughness=0.86,
            normal_strength=0.95,
        ),
        "iron": make_pbr_mat(
            "PropAntiqueIron",
            base_color=(0.11, 0.095, 0.08, 1.0),
            metallic=0.84,
            roughness=0.34,
        ),
        "flame": make_pbr_mat(
            "PropLanternFlame",
            base_color=(1.0, 0.88, 0.58, 1.0),
            roughness=0.18,
            emission_color=(1.0, 0.74, 0.34),
            emission_strength=6.2,
        ),
        "snow": make_pbr_mat(
            "PropSnow",
            diff_path=tex_paths["snow"]["diff"],
            nor_path=tex_paths["snow"]["nor"],
            rough_path=tex_paths["snow"]["rough"],
            tint=(0.84, 0.90, 0.98),
            roughness=0.80,
            normal_strength=0.72,
        ),
        "gift_velvet": make_pbr_mat(
            "GiftVelvetBurgundy",
            base_color=(0.21, 0.022, 0.042, 1.0),
            roughness=0.62,
            metallic=0.05,
        ),
        "gift_champagne": make_pbr_mat(
            "GiftChampagnePaper",
            base_color=(0.62, 0.46, 0.24, 1.0),
            roughness=0.38,
            metallic=0.32,
        ),
        "gift_midnight": make_pbr_mat(
            "GiftMidnightSatin",
            base_color=(0.04, 0.09, 0.20, 1.0),
            roughness=0.44,
            metallic=0.18,
        ),
        "ribbon_gold": make_pbr_mat(
            "RibbonChampagneGold",
            base_color=(0.88, 0.72, 0.42, 1.0),
            roughness=0.24,
            metallic=0.76,
            emission_color=(0.85, 0.65, 0.32),
            emission_strength=0.12,
        ),
        "ribbon_burgundy": make_pbr_mat(
            "RibbonBurgundy",
            base_color=(0.48, 0.09, 0.15, 1.0),
            roughness=0.38,
            metallic=0.14,
        ),
    }

    objs = []
    objs += build_lantern_prop("LanternPost", post_height=1.75, lantern_scale=1.18, mats=mats)
    objs += build_lantern_prop("PathLantern", post_height=1.15, lantern_scale=0.82, mats=mats)
    objs += build_fence_prop("SnowFence", mats=mats)
    objs += build_bridge_prop("TimberBridge", mats=mats)
    objs += build_gift_prop("GiftVelvet", (1.10, 0.96, 1.05), mats["gift_velvet"], mats["ribbon_gold"])
    objs += build_gift_prop("GiftChampagne", (0.92, 0.92, 0.76), mats["gift_champagne"], mats["ribbon_burgundy"])
    objs += build_gift_prop("GiftMidnight", (0.88, 1.12, 0.88), mats["gift_midnight"], mats["ribbon_gold"])
    objs += build_sled_prop("VintageSled", mats=mats)

    out_path = os.path.join(OUT_MODEL_DIR, "outdoor_props.glb")
    export_selected_glb(out_path, objs)


def main():
    clear_scene()
    print("=== Preparing Outdoor PBR & Procedural Textures ===")
    tex_paths = prepare_pbr_maps()
    print("=== Building Bundle 1: Snow-Laden Alpine Spruces ===")
    build_spruce_bundle(tex_paths)
    print("=== Building Bundle 2: Vintage Noel Exterior Cabin ===")
    build_cabin_bundle(tex_paths)
    print("=== Building Bundle 3: Restrained Foreground & Path Props ===")
    build_props_bundle(tex_paths)

    summary = {
        "textures": sorted(os.listdir(OUT_TEX_DIR)),
        "models": {
            f: round(os.path.getsize(os.path.join(OUT_MODEL_DIR, f)) / 1024.0, 1)
            for f in sorted(os.listdir(OUT_MODEL_DIR))
        },
    }
    print("=== OUTDOOR ASSET BUILD COMPLETE ===")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
