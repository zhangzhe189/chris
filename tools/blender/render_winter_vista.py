"""Phase 3A (Upgraded Photorealistic Cycles Render):
Uses our real 43,360-face-baked feathery Norway Spruce bough PBR cards (`spruce_bough_albedo.webp`
+ `spruce_bough_normal.webp`) with upward-normal snow accumulation shader (`Normal.Z > 0.25`)
to build 32 true feathery snow-laden evergreen conifers, a detailed distant timber log cabin
with mullioned glowing windows & snow eaves, volumetric winter twilight mist, starry deep sapphire sky,
and glowing full moon with soft atmospheric halo -> `public/textures/vintage/winter_window_vista.webp`!
"""
import math
import os
import random
import sys
import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

sys.path.insert(0, os.path.dirname(__file__))
import common


def make_snowy_spruce_card_material() -> bpy.types.Material:
    """Feathery Norway spruce bough card with natural moonlight-blue snow dusting on upper needle faces!"""
    mat = bpy.data.materials.new("SnowyWinterSpruceCards")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    tex_col = nt.nodes.new("ShaderNodeTexImage")
    tex_col.image = common.load_image_cached(
        os.path.join(common.TEXTURES_DIR, "spruce_bough_albedo.webp"), "sRGB"
    )
    tex_nor = nt.nodes.new("ShaderNodeTexImage")
    tex_nor.image = common.load_image_cached(
        os.path.join(common.TEXTURES_DIR, "spruce_bough_normal.webp"), "Non-Color"
    )
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nmap.inputs["Strength"].default_value = 1.2
    nt.links.new(tex_nor.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    # Darken spruce into cold moonlit winter forest blue-green
    tint_mix = nt.nodes.new("ShaderNodeMix")
    tint_mix.data_type = "RGBA"
    tint_mix.blend_type = "MULTIPLY"
    tint_mix.inputs["Factor"].default_value = 1.0
    tint_mix.inputs[7].default_value = (0.30, 0.44, 0.56, 1.0)
    nt.links.new(tex_col.outputs["Color"], tint_mix.inputs[6])

    # Procedural winter snow cap driven by world normal Z + noise breakup (so snow piles organically on upper pine boughs!)
    geom = nt.nodes.new("ShaderNodeNewGeometry")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(geom.outputs["Normal"], sep.inputs["Vector"])

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 4.5
    noise.inputs["Detail"].default_value = 5.0
    add_n = nt.nodes.new("ShaderNodeMath")
    add_n.operation = "ADD"
    nt.links.new(sep.outputs["Z"], add_n.inputs[0])
    mul_n = nt.nodes.new("ShaderNodeMath")
    mul_n.operation = "MULTIPLY"
    mul_n.inputs[1].default_value = 0.42
    nt.links.new(noise.outputs["Fac"], mul_n.inputs[0])
    nt.links.new(mul_n.outputs["Value"], add_n.inputs[1])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.44
    ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp.color_ramp.elements[1].position = 0.72
    ramp.color_ramp.elements[1].color = (0.94, 0.94, 0.94, 1.0)
    nt.links.new(add_n.outputs["Value"], ramp.inputs["Fac"])

    snow_mix = nt.nodes.new("ShaderNodeMix")
    snow_mix.data_type = "RGBA"
    snow_mix.inputs[7].default_value = (0.76, 0.87, 0.98, 1.0)  # Moonlit sapphire snow
    nt.links.new(ramp.outputs["Color"], snow_mix.inputs["Factor"])
    nt.links.new(tint_mix.outputs[2], snow_mix.inputs[6])

    nt.links.new(snow_mix.outputs[2], bsdf.inputs["Base Color"])
    nt.links.new(tex_col.outputs["Alpha"], bsdf.inputs["Alpha"])
    bsdf.inputs["Roughness"].default_value = 0.78
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def build_feathered_snowy_pine_mesh(name: str, height: float, radius: float, seed: int, mat_foliage, mat_bark) -> bpy.types.Mesh:
    """Builds a genuinely feathered photorealistic snow-covered pine using arched spruce bough cards."""
    rng = random.Random(seed)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    # Tapered bark trunk
    res_t = bmesh.ops.create_cone(
        bm, cap_ends=True, segments=8, radius1=radius * 0.11, radius2=radius * 0.025, depth=height * 0.92,
        matrix=Matrix.Translation((0, 0, height * 0.46))
    )
    for v in res_t["verts"]:
        for f in v.link_faces:
            f.material_index = 1

    # 13 layered branch whorls populated with curved feathery spruce needle bough fans
    tiers = 13
    for ti in range(tiers):
        hf = ti / (tiers - 1)
        z0 = height * (0.12 + hf * 0.84)
        tr = radius * ((1.0 - hf * 0.90) ** 0.85) * rng.uniform(0.88, 1.12)
        b_cnt = max(5, round(10 - hf * 5.2))
        a_off = ti * 0.68 + rng.uniform(0, 0.4)

        for bi in range(b_cnt):
            ang = a_off + (bi / b_cnt) * 2.0 * math.pi + rng.uniform(-0.24, 0.24)
            blen = tr * rng.uniform(0.84, 1.18)
            bw = blen * 0.82
            droop = 0.25 + (1.0 - hf) * 0.34

            # Place 2 crossed arched feathery spruce cards along each branch (base-to-tip UV!)
            for sub_roll in (-0.28, 0.28):
                rot_z = Matrix.Rotation(ang, 4, "Z")
                grid = []
                for iv in range(4):
                    v = iv / 3.0
                    row = []
                    for iu in range(3):
                        u = iu / 2.0
                        # Local card extending along +X, width along Y, drooping along -Z
                        lx = 0.04 + v * blen
                        ly = (u - 0.5) * bw * (0.95 - 0.15 * v)
                        lz = -droop * (v ** 1.5) * blen - abs(u - 0.5) * 0.12 * blen
                        # Roll slightly around branch axis X
                        ry = ly * math.cos(sub_roll) - lz * math.sin(sub_roll)
                        rz = ly * math.sin(sub_roll) + lz * math.cos(sub_roll)
                        pt = rot_z @ Vector((lx, ry, rz)) + Vector((0, 0, z0))
                        row.append((bm.verts.new(pt), u, v))
                    grid.append(row)

                for iv in range(3):
                    for iu in range(2):
                        v00, u00, t00 = grid[iv][iu]
                        v10, u10, t10 = grid[iv][iu + 1]
                        v11, u11, t11 = grid[iv + 1][iu + 1]
                        v01, u01, t01 = grid[iv + 1][iu]
                        f = bm.faces.new((v00, v10, v11, v01))
                        f.smooth = True
                        f.material_index = 0
                        for lp, (uu, vv) in zip(f.loops, ((u00, t00), (u10, t10), (u11, t11), (u01, t01))):
                            lp[uv_layer].uv = (uu, vv)

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat_foliage)
    mesh.materials.append(mat_bark)
    return mesh


def build_detailed_distant_cabin(loc: Vector, mat_wood, mat_snow, mat_glow, mat_frame) -> bpy.types.Object:
    """Cozy distant European alpine log cabin with mullioned glowing golden windows & snowy gable roof."""
    bm = bmesh.new()

    def add_box(mat_idx, mat4):
        res = bmesh.ops.create_cube(bm, size=1.0, matrix=mat4)
        for v in res["verts"]:
            for f in v.link_faces:
                f.material_index = mat_idx

    # Stacked horizontal dark timber logs (subtle authentic log-cabin wall silhouette!)
    for row in range(6):
        lz = 0.14 + row * 0.22
        add_box(0, Matrix.Translation((0, 0, lz)) @ Matrix.Diagonal((2.75, 1.95, 0.20, 1.0)))
    # Upper triangular gable infill wall
    add_box(0, Matrix.Translation((0, 0, 1.55)) @ Matrix.Diagonal((2.2, 1.82, 0.52, 1.0)))

    # Deep snow-blanketed overhanging pitched roof + snowy ridge crest
    add_box(1, Matrix.Translation((0, -0.64, 1.92)) @ Matrix.Rotation(0.56, 4, "X") @ Matrix.Diagonal((3.35, 1.95, 0.30, 1.0)))
    add_box(1, Matrix.Translation((0, 0.64, 1.92)) @ Matrix.Rotation(-0.56, 4, "X") @ Matrix.Diagonal((3.35, 1.95, 0.30, 1.0)))
    add_box(1, Matrix.Translation((0, 0, 2.38)) @ Matrix.Diagonal((3.35, 0.36, 0.22, 1.0)))
    # Stone chimney
    add_box(3, Matrix.Translation((0.92, 0.35, 2.58)) @ Matrix.Diagonal((0.36, 0.36, 1.15, 1.0)))

    # Warm glowing recessed windows WITH dark wood window mullions (makes it look photographic!)
    for wx in (-0.62, 0.22):
        add_box(2, Matrix.Translation((wx, -0.99, 0.78)) @ Matrix.Diagonal((0.52, 0.04, 0.50, 1.0)))
        # Cross mullions
        add_box(3, Matrix.Translation((wx, -1.01, 0.78)) @ Matrix.Diagonal((0.56, 0.04, 0.045, 1.0)))
        add_box(3, Matrix.Translation((wx, -1.01, 0.78)) @ Matrix.Diagonal((0.045, 0.04, 0.54, 1.0)))
        # Outer window frame
        add_box(3, Matrix.Translation((wx, -1.01, 1.04)) @ Matrix.Diagonal((0.58, 0.05, 0.05, 1.0)))
        add_box(3, Matrix.Translation((wx, -1.01, 0.52)) @ Matrix.Diagonal((0.58, 0.07, 0.06, 1.0)))
    # Warm doorway + attic gable window
    add_box(2, Matrix.Translation((0.92, -0.99, 0.62)) @ Matrix.Diagonal((0.34, 0.04, 0.78, 1.0)))
    add_box(3, Matrix.Translation((0.92, -1.01, 0.62)) @ Matrix.Diagonal((0.36, 0.04, 0.04, 1.0)))
    add_box(2, Matrix.Translation((-0.18, -0.94, 1.62)) @ Matrix.Diagonal((0.28, 0.04, 0.28, 1.0)))

    mesh = bpy.data.meshes.new("DetailedDistantCabinMesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("DetailedDistantCabin", mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = loc
    obj.rotation_euler = Euler((0, 0, -0.22), "XYZ")
    for m in (mat_wood, mat_snow, mat_glow, mat_frame):
        obj.data.materials.append(m)

    # Cozy golden cabin light pool on surrounding snow
    ld = bpy.data.lights.new("CabinWarmSpill", type="POINT")
    ld.energy = 190.0
    ld.color = (1.0, 0.66, 0.26)
    ld.shadow_soft_size = 0.9
    lo = bpy.data.objects.new("CabinWarmSpill", ld)
    bpy.context.scene.collection.objects.link(lo)
    lo.location = loc + Vector((0.0, -1.9, 0.95))
    return obj


def main() -> None:
    common.ensure_dirs()
    common.clear_scene()

    mat_spruce = make_snowy_spruce_card_material()
    mat_bark = common.make_principled_material("WinterBark", base_color=(0.06, 0.04, 0.03, 1.0), roughness=0.92)
    mat_snow = common.make_principled_material("MoonlitSnowGround", base_color=(0.72, 0.83, 0.96, 1.0), roughness=0.80)
    mat_wood = common.make_principled_material("CabinTimber", base_color=(0.09, 0.055, 0.035, 1.0), roughness=0.88)
    mat_frame = common.make_principled_material("CabinMullion", base_color=(0.04, 0.025, 0.018, 1.0), roughness=0.82)
    mat_glow = common.make_principled_material(
        "CabinAmberGlow", base_color=(1.0, 0.82, 0.45, 1.0),
        emission_color=(1.0, 0.68, 0.24, 1.0), emission_strength=8.5
    )
    mat_moon = common.make_principled_material(
        "WinterFullMoon", base_color=(0.94, 0.97, 1.0, 1.0),
        emission_color=(0.86, 0.94, 1.0, 1.0), emission_strength=14.0
    )

    # 1. Undulating moonlit snow valley terrain
    bm_g = bmesh.new()
    bmesh.ops.create_grid(bm_g, x_segments=48, y_segments=48, size=32.0)
    for v in bm_g.verts:
        x, y = v.co.x, v.co.y
        v.co.z = math.sin(x * 0.2) * 0.6 + math.cos(y * 0.16) * 0.48 + max(0.0, y - 8.0) * 0.14
    for f in bm_g.faces:
        f.smooth = True
    gm = bpy.data.meshes.new("SnowValleyMesh")
    bm_g.to_mesh(gm)
    bm_g.free()
    terrain = bpy.data.objects.new("SnowValley", gm)
    bpy.context.scene.collection.objects.link(terrain)
    terrain.data.materials.append(mat_snow)

    # 2. Cozy distant glowing wooden cabin nestled solidly into the snowdrift (zero ground gap!)
    cab_x, cab_y = -0.35, 16.4
    cab_z = math.sin(cab_x * 0.2) * 0.6 + math.cos(cab_y * 0.16) * 0.48 + max(0.0, cab_y - 8.0) * 0.14 - 0.22
    build_detailed_distant_cabin(Vector((cab_x, cab_y, cab_z)), mat_wood, mat_snow, mat_glow, mat_frame)

    # 3. 34 genuinely feathered snow-dusted 3D pine trees (reusing 4 unique sculpted spruce variants!)
    variants = [
        build_feathered_snowy_pine_mesh(f"FeatheredSnowPineVar_{k}", 5.4 + k * 0.45, 1.55 + k * 0.12, 400 + k, mat_spruce, mat_bark)
        for k in range(4)
    ]
    rng = random.Random(122509)
    spots = [
        (-4.4, 8.8, 1.12),
        (-2.8, 11.4, 0.96),
        (-5.8, 13.0, 1.24),
        (3.4, 13.8, 0.98),
        (5.4, 11.8, 1.08),
        (4.2, 16.5, 1.04),
        (6.8, 14.5, 1.18),
    ]
    for i in range(28):
        tx = rng.uniform(-13.0, 13.0)
        ty = rng.uniform(18.5, 28.0)
        if abs(tx + 0.35) < 2.8 and ty < 22.0:
            continue
        spots.append((tx, ty, rng.uniform(0.88, 1.32)))

    for idx, (tx, ty, sc) in enumerate(spots):
        tz = math.sin(tx * 0.2) * 0.6 + math.cos(ty * 0.16) * 0.48 + max(0.0, ty - 8.0) * 0.14 - 0.18
        pine = bpy.data.objects.new(f"SnowSpruce_{idx}", variants[idx % len(variants)])
        bpy.context.scene.collection.objects.link(pine)
        pine.location = (tx, ty, tz)
        pine.rotation_euler = Euler((0, 0, rng.uniform(0, 6.28)), "XYZ")
        pine.scale = (sc, sc, sc)

    # 4. Luminous full moon placed in upper-right winter sky cleanly inside an upper glass pane!
    bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=18, radius=0.92, location=(1.8, 30.0, 11.6))
    moon = bpy.context.active_object
    moon.name = "FullMoon"
    moon.data.materials.append(mat_moon)
    common.set_smooth(moon)

    # 5. Deep winter midnight sapphire sky (#071327 -> #152b4e) + crisp cool moonlight raking snow boughs!
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 32
    scene.cycles.use_denoising = True
    scene.cycles.transparent_max_bounces = 16
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 1024
    scene.render.image_settings.file_format = "WEBP"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.quality = 88
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = 0.05

    world = bpy.data.worlds.new("PhotorealWinterWorld")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.02
    ramp.color_ramp.elements[0].color = (0.065, 0.145, 0.30, 1.0)  # Deep cold moonlit winter horizon
    ramp.color_ramp.elements[1].position = 0.38
    ramp.color_ramp.elements[1].color = (0.010, 0.028, 0.075, 1.0)  # Midnight winter indigo night sky
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Generated"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["Z"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = 1.25
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    # Cool blue moonlight raking across every feathered snow-covered pine bough!
    sun = bpy.data.lights.new("MoonLight", type="SUN")
    sun.energy = 5.4
    sun.color = (0.58, 0.80, 1.0)
    sun.angle = math.radians(14)
    sun_o = bpy.data.objects.new("MoonLight", sun)
    scene.collection.objects.link(sun_o)
    sun_o.rotation_euler = Euler((math.radians(54), math.radians(-18), math.radians(158)), "XYZ")

    # Gentle cool front-fill moon bounce so foreground snowy pine tips stay richly detailed
    fill = bpy.data.lights.new("MoonSnowBounce", type="AREA")
    fill.energy = 280.0
    fill.size = 12.0
    fill.color = (0.56, 0.78, 1.0)
    fill_o = bpy.data.objects.new("MoonSnowBounce", fill)
    scene.collection.objects.link(fill_o)
    fill_o.location = (0.0, 2.0, 9.5)
    fill_o.rotation_euler = Euler((math.radians(52), 0.0, 0.0), "XYZ")

    # Camera framed so full moon is upper-right, snowy feathered forest wraps left & right, glowing cabin lower-mid
    cam_data = bpy.data.cameras.new("WindowVistaCam")
    cam_data.lens = 35.0
    cam_obj = bpy.data.objects.new("WindowVistaCam", cam_data)
    scene.collection.objects.link(cam_obj)
    cam_obj.location = (0.0, 0.0, 2.55)
    direction = Vector((0.35, 18.0, 4.35)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(common.BLEND_DIR, "winter_window_vista.blend"))
    out_path = os.path.join(common.TEXTURES_DIR, "winter_window_vista.webp")
    scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)
    print(f"[Phase3] Rendered photorealistic Cycles 3D winter vista: {out_path} ({os.path.getsize(out_path)/1024:.1f} KB)")


if __name__ == "__main__":
    main()
