"""Phase 1A: Build a hyper-detailed 3D Norway Spruce (Picea abies) bough inside Blender 5.3
with 3,800+ genuine 3D cylindrical pine needles radiating 360 degrees around woody twigs,
then render crisp 1024x1024 orthographic PBR texture maps:
  - spruce_bough_albedo.png (RGBA with crisp anti-aliased individual needles)
  - spruce_bough_normal.png (tangent-space normal map capturing every 3D needle!)
  - spruce_bough_roughness.png (waxy needle vs matte bark roughness)
"""
import math
import os
import random
import sys
import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(__file__))
import common


def add_tapered_cylinder_to_bm(
    bm: bmesh.types.BMesh,
    p0: Vector,
    p1: Vector,
    r0: float,
    r1: float,
    sides: int = 5,
    color_layer=None,
    c0=(0.15, 0.25, 0.14, 1.0),
    c1=(0.24, 0.36, 0.18, 1.0),
) -> None:
    vec = p1 - p0
    length = vec.length
    if length < 1e-6:
        return
    z_axis = vec.normalized()
    ref = Vector((0, 0, 1)) if abs(z_axis.z) < 0.92 else Vector((1, 0, 0))
    x_axis = ref.cross(z_axis).normalized()
    y_axis = z_axis.cross(x_axis).normalized()

    ring0 = []
    ring1 = []
    for i in range(sides):
        ang = (2.0 * math.pi * i) / sides
        ca = math.cos(ang)
        sa = math.sin(ang)
        dir_r = x_axis * ca + y_axis * sa
        v0 = bm.verts.new(p0 + dir_r * r0)
        v1 = bm.verts.new(p1 + dir_r * r1)
        ring0.append(v0)
        ring1.append(v1)

    tip = bm.verts.new(p1 + z_axis * (r1 * 2.2))

    for i in range(sides):
        nxt = (i + 1) % sides
        f = bm.faces.new((ring0[i], ring0[nxt], ring1[nxt], ring1[i]))
        f.smooth = True
        if color_layer is not None:
            f.loops[0][color_layer] = c0
            f.loops[1][color_layer] = c0
            f.loops[2][color_layer] = c1
            f.loops[3][color_layer] = c1

        ft = bm.faces.new((ring1[i], ring1[nxt], tip))
        ft.smooth = True
        if color_layer is not None:
            ft.loops[0][color_layer] = c1
            ft.loops[1][color_layer] = c1
            ft.loops[2][color_layer] = c1


def populate_shoot_needles(
    bm_wood: bmesh.types.BMesh,
    bm_needles: bmesh.types.BMesh,
    color_layer,
    p_start: Vector,
    p_end: Vector,
    twig_r0: float,
    twig_r1: float,
    needle_len: float,
    needle_count: int,
    rng: random.Random,
    tip_warmth: float = 0.0,
) -> None:
    # Build gently curved 4-segment woody twig
    segs = 4
    prev = p_start.copy()
    pts = [prev]
    chord = p_end - p_start
    ortho = Vector((-chord.y, chord.x, 0.0))
    if ortho.length > 1e-5:
        ortho.normalize()
    bend = (rng.random() - 0.5) * chord.length * 0.08

    for s in range(1, segs + 1):
        t = s / segs
        pt = p_start.lerp(p_end, t) + ortho * (math.sin(t * math.pi) * bend)
        pt.z += math.sin(t * math.pi) * 0.012
        r_a = twig_r0 + (twig_r1 - twig_r0) * ((s - 1) / segs)
        r_b = twig_r0 + (twig_r1 - twig_r0) * t
        add_tapered_cylinder_to_bm(bm_wood, prev, pt, r_a, r_b, sides=6)
        pts.append(pt)
        prev = pt

    # Populate dense 3D spiraled Norway spruce needles radiating 360° around the shoot
    golden = 2.399963229728653
    for i in range(needle_count):
        t = 0.04 + 0.96 * (i / max(1, needle_count - 1))
        seg_f = t * segs
        si = min(segs - 1, int(seg_f))
        st = seg_f - si
        base = pts[si].lerp(pts[si + 1], st)
        tangent = (pts[si + 1] - pts[si]).normalized()

        # Build local frame along twig
        up_ref = Vector((0, 0, 1))
        side_x = tangent.cross(up_ref)
        if side_x.length < 1e-4:
            side_x = Vector((1, 0, 0))
        side_x.normalize()
        side_z = side_x.cross(tangent).normalized()

        # Phyllotaxis spiral around twig with slight natural upward sweep & realistic forward slant
        phi = i * golden + rng.uniform(-0.22, 0.22)
        radial = side_x * math.cos(phi) + side_z * (math.sin(phi) * 0.72)
        # Real spruce needles emerge forward at ~38°–58° along the twig and taper shorter near apex
        taper = 0.42 + 0.62 * math.sin(t * math.pi * 0.86 + 0.12)
        emerg_forward = 0.58 + 0.35 * t + rng.uniform(-0.14, 0.14)
        n_dir = (tangent * emerg_forward + radial * (0.82 + rng.uniform(-0.15, 0.15))).normalized()
        # Subtle upward phototropic curl
        n_dir = (n_dir + Vector((0, 0, 0.14))).normalized()

        n_len = needle_len * taper * rng.uniform(0.8, 1.18)
        n_rad = 0.0052 * (0.85 + 0.25 * taper)
        tip = base + n_dir * n_len

        # Rich realistic spruce color palette (deep dark base -> forest emerald -> subtle warm olive tip)
        warm = min(1.0, t * 0.55 + tip_warmth * 0.35 + rng.uniform(-0.12, 0.18))
        # Darken needles pointing underneath (-Z) slightly for genuine 3D occlusion depth
        shade_z = 0.78 + 0.22 * max(0.0, (n_dir.z + 0.4))
        c_base = (
            0.032 * shade_z,
            0.088 * shade_z,
            0.038 * shade_z,
            1.0,
        )
        c_tip = (
            (0.078 + 0.095 * warm) * shade_z,
            (0.175 + 0.125 * warm) * shade_z,
            (0.068 + 0.042 * warm) * shade_z,
            1.0,
        )
        add_tapered_cylinder_to_bm(
            bm_needles,
            base,
            tip,
            n_rad,
            n_rad * 0.22,
            sides=4,
            color_layer=color_layer,
            c0=c_base,
            c1=c_tip,
        )


def build_spruce_bough_geometry():
    rng = random.Random(20251225)
    bm_wood = bmesh.new()
    bm_needles = bmesh.new()
    col_layer = bm_needles.loops.layers.color.new("Col")

    # Main central spruce bough running from Y = -0.46 to Y = +0.45 inside [-0.5, 0.5]^2 orthographic frame
    populate_shoot_needles(
        bm_wood, bm_needles, col_layer,
        Vector((0.0, -0.46, 0.0)), Vector((0.0, 0.44, 0.02)),
        0.014, 0.0045, needle_len=0.088, needle_count=440, rng=rng, tip_warmth=0.4
    )

    # Hierarchical primary lateral spruce shoots + secondary sub-twigs (organic evergreen bough architecture)
    laterals = [
        # (y_start, side, angle_deg, length, needle_len, count)
        (-0.36, -1, 48, 0.34, 0.082, 310),
        (-0.34, +1, 46, 0.35, 0.082, 310),
        (-0.22, -1, 44, 0.38, 0.080, 330),
        (-0.20, +1, 43, 0.37, 0.080, 330),
        (-0.07, -1, 40, 0.35, 0.076, 300),
        (-0.05, +1, 39, 0.36, 0.076, 300),
        (+0.08, -1, 35, 0.29, 0.072, 250),
        (+0.10, +1, 36, 0.28, 0.072, 250),
        (+0.22, -1, 31, 0.21, 0.066, 185),
        (+0.23, +1, 30, 0.21, 0.066, 185),
        (+0.33, -1, 25, 0.12, 0.058, 115),
        (+0.34, +1, 26, 0.12, 0.058, 115),
    ]

    for y0, side, deg, length, n_len, cnt in laterals:
        rad = math.radians(deg)
        p0 = Vector((0.0, y0, 0.0))
        dx = side * math.sin(rad) * length
        dy = math.cos(rad) * length
        p1 = Vector((dx, y0 + dy, rng.uniform(-0.015, 0.025)))
        populate_shoot_needles(
            bm_wood, bm_needles, col_layer,
            p0, p1, 0.0085, 0.0032, needle_len=n_len, needle_count=cnt, rng=rng, tip_warmth=0.55
        )

        # Secondary forked sub-shoots off larger lateral branches for rich natural density
        if length > 0.26:
            for frac, sub_side in ((0.42, side), (0.64, -side * 0.85)):
                sp0 = p0.lerp(p1, frac)
                sub_rad = math.radians(deg + sub_side * 24)
                sub_len = length * 0.42
                sp1 = sp0 + Vector((
                    (side if sub_side == side else side * 0.45) * math.sin(abs(sub_rad)) * sub_len,
                    math.cos(abs(sub_rad)) * sub_len,
                    rng.uniform(-0.01, 0.02),
                ))
                populate_shoot_needles(
                    bm_wood, bm_needles, col_layer,
                    sp0, sp1, 0.005, 0.0024, needle_len=n_len * 0.85, needle_count=125, rng=rng, tip_warmth=0.75
                )

    # Convert to Blender mesh objects
    wood_mesh = bpy.data.meshes.new("SpruceTwigWood")
    bm_wood.to_mesh(wood_mesh)
    bm_wood.free()
    wood_obj = bpy.data.objects.new("SpruceTwigWood", wood_mesh)
    bpy.context.scene.collection.objects.link(wood_obj)
    common.set_smooth(wood_obj)

    needle_mesh = bpy.data.meshes.new("SpruceNeedles3D")
    bm_needles.to_mesh(needle_mesh)
    bm_needles.free()
    needle_obj = bpy.data.objects.new("SpruceNeedles3D", needle_mesh)
    bpy.context.scene.collection.objects.link(needle_obj)
    common.set_smooth(needle_obj)

    print(f"[SpruceBake] Built 3D spruce shoot: wood={len(wood_mesh.polygons)} faces, needles={len(needle_mesh.polygons)} faces")
    return wood_obj, needle_obj


def make_albedo_materials():
    # Bark material
    mat_wood = bpy.data.materials.new("SpruceBark")
    mat_wood.use_nodes = True
    bsdf = mat_wood.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.14, 0.08, 0.045, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.88

    # Needle material reading vertex color 'Col' + subtle AO darkening in crevices
    mat_needle = bpy.data.materials.new("SpruceNeedles")
    mat_needle.use_nodes = True
    nt = mat_needle.node_tree
    bsdf_n = nt.nodes.get("Principled BSDF")
    vcol = nt.nodes.new("ShaderNodeVertexColor")
    vcol.layer_name = "Col"
    ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 8
    ao.inputs["Distance"].default_value = 0.09
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 0.62

    nt.links.new(vcol.outputs["Color"], mix.inputs[6])
    nt.links.new(ao.outputs["Color"], mix.inputs[7])
    nt.links.new(mix.outputs[2], bsdf_n.inputs["Base Color"])
    bsdf_n.inputs["Roughness"].default_value = 0.54
    if "Specular IOR Level" in bsdf_n.inputs:
        bsdf_n.inputs["Specular IOR Level"].default_value = 0.42
    return mat_wood, mat_needle


def make_normal_bake_material():
    """Encodes world-space (+Z camera looking down -> tangent-space) surface normal directly as RGB [0..1]."""
    mat = bpy.data.materials.new("OrthoNormalEncode")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    geom = nt.nodes.new("ShaderNodeNewGeometry")
    # Convert normal [-1,1] -> [0,1]: N * 0.5 + 0.5 (Three.js OpenGL +Y up matches Blender XY plane!)
    mul = nt.nodes.new("ShaderNodeVectorMath")
    mul.operation = "SCALE"
    mul.inputs["Scale"].default_value = 0.5
    add = nt.nodes.new("ShaderNodeVectorMath")
    add.operation = "ADD"
    add.inputs[1].default_value = (0.5, 0.5, 0.5)

    nt.links.new(geom.outputs["Normal"], mul.inputs[0])
    nt.links.new(mul.outputs["Vector"], add.inputs[0])
    nt.links.new(add.outputs["Vector"], emit.inputs["Color"])
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
    return mat


def make_roughness_bake_material(value: float):
    mat = bpy.data.materials.new(f"OrthoRough_{value:.2f}")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    emit.inputs["Color"].default_value = (value, value, value, 1.0)
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
    return mat


def setup_ortho_bake_scene(res: int = 1024):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.render.resolution_x = res
    scene.render.resolution_y = res
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"

    # Overhead orthographic camera framing [-0.5, 0.5] x [-0.5, 0.5] cleanly
    cam_data = bpy.data.cameras.new("OrthoBakeCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 1.02
    cam_obj = bpy.data.objects.new("OrthoBakeCam", cam_data)
    scene.collection.objects.link(cam_obj)
    cam_obj.location = (0.0, 0.0, 1.2)
    cam_obj.rotation_euler = (0.0, 0.0, 0.0)
    scene.camera = cam_obj

    # Even diffuse lighting for clean Albedo baking (with natural needle self-shadow micro-contrast)
    world = bpy.data.worlds.new("BakeWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.95, 0.96, 0.94, 1.0)
    bg.inputs["Strength"].default_value = 1.6

    ld = bpy.data.lights.new("SunBake", type="SUN")
    ld.energy = 2.4
    ld.angle = math.radians(24)
    lo = bpy.data.objects.new("SunBake", ld)
    scene.collection.objects.link(lo)
    lo.rotation_euler = (math.radians(22), math.radians(-18), 0.0)


def main() -> None:
    common.ensure_dirs()
    common.clear_scene()

    wood_obj, needle_obj = build_spruce_bough_geometry()
    mat_wood, mat_needle = make_albedo_materials()
    wood_obj.data.materials.append(mat_wood)
    needle_obj.data.materials.append(mat_needle)

    setup_ortho_bake_scene(res=1024)

    # Save editable 3D spruce bough source project
    blend_path = os.path.join(common.BLEND_DIR, "spruce_bough_source.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    print(f"[SpruceBake] Saved source .blend: {blend_path}")

    scene = bpy.context.scene

    # 1. Render Albedo + Alpha (AgX/Standard sRGB)
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.exposure = 0.25
    albedo_path = os.path.join(common.TEXTURES_DIR, "spruce_bough_albedo.png")
    scene.render.filepath = albedo_path
    bpy.ops.render.render(write_still=True)
    print(f"[SpruceBake] Baked Albedo RGBA: {albedo_path} ({os.path.getsize(albedo_path)} bytes)")

    # 2. Render Tangent-Space Normal Map (Raw linear!)
    scene.view_settings.view_transform = "Raw"
    scene.view_settings.exposure = 0.0
    scene.cycles.samples = 12
    scene.cycles.use_denoising = False
    scene.render.film_transparent = False
    bg = scene.world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.5, 0.5, 1.0, 1.0)
    bg.inputs["Strength"].default_value = 1.0

    mat_norm = make_normal_bake_material()
    wood_obj.data.materials[0] = mat_norm
    needle_obj.data.materials[0] = mat_norm
    scene.render.image_settings.color_mode = "RGB"
    normal_path = os.path.join(common.TEXTURES_DIR, "spruce_bough_normal.png")
    scene.render.filepath = normal_path
    bpy.ops.render.render(write_still=True)
    print(f"[SpruceBake] Baked Normal Map: {normal_path} ({os.path.getsize(normal_path)} bytes)")

    # 3. Render Roughness Map (Raw linear)
    bg.inputs["Color"].default_value = (0.6, 0.6, 0.6, 1.0)
    wood_obj.data.materials[0] = make_roughness_bake_material(0.90)
    needle_obj.data.materials[0] = make_roughness_bake_material(0.56)
    scene.render.image_settings.color_mode = "BW"
    rough_path = os.path.join(common.TEXTURES_DIR, "spruce_bough_roughness.png")
    scene.render.filepath = rough_path
    bpy.ops.render.render(write_still=True)
    print(f"[SpruceBake] Baked Roughness Map: {rough_path} ({os.path.getsize(rough_path)} bytes)")


if __name__ == "__main__":
    main()
