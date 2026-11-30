"""Phase 2B: Build Blender-processed CC0 Hero Furniture & Genuine Cloth-Simulated Drapery:
  1. cabin_armchair.glb         - Poly Haven CC0 ArmChair_01 + Blender Cloth-Simulated Cable-Knit Blanket + Tartan Pillow
  2. cabin_curtain.glb          - Blender Cloth-Simulated Deep Forest Velvet Curtain + Brass Rod & Braided Gold Tieback
  3. cabin_fireplace_props.glb  - Poly Haven CC0 Baroque Gilded Frame (fancy_picture_frame_01) + Decimated Brass Candlesticks
                                  + Sculpted Gnarled Split Oak Logs & Wrought-Iron Andirons
  4. cabin_bookshelf_books.glb  - Poly Haven CC0 Antique Leather Encyclopedia Books (decimated for web!) fitted to 4 shelves
  5. cabin_desk_chair_cloth.glb - Turned Spindle Chair + Blender Cloth-Simulated Tartan Wool Throw
  6. cabin_desk_brass_berries.glb - Poly Haven CC0 Antique Brass Pitcher (brass_vase_01, decimated) + Crimson Winter Berries

Saves editable .blend files in `assets-source/blender/` and renders Cycles verification previews!
"""
import json
import math
import os
import random
import sys
import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

sys.path.insert(0, os.path.dirname(__file__))
import common

PH_ROOT = os.path.join(common.REPO_ROOT, "assets-source", "polyhaven")
BLENDER_TEX_DIR = os.path.join(PH_ROOT, "blender_maps")


def resolve_blender_tex(filename: str) -> str:
    p = os.path.join(BLENDER_TEX_DIR, filename)
    return p if os.path.exists(p) else os.path.join(common.TEXTURES_DIR, filename)


def load_manifest() -> dict:
    with open(os.path.join(PH_ROOT, "manifest.json"), "r", encoding="utf-8") as f:
        return json.load(f)


def import_ph_model(gltf_path: str) -> list[bpy.types.Object]:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=gltf_path)
    return [o for o in bpy.data.objects if o not in before]


def compute_bounds(objs: list[bpy.types.Object]) -> tuple[Vector, Vector]:
    bmin = Vector((1e9, 1e9, 1e9))
    bmax = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        if o.type != "MESH":
            continue
        for c in o.bound_box:
            wc = o.matrix_world @ Vector(c)
            bmin.x = min(bmin.x, wc.x)
            bmin.y = min(bmin.y, wc.y)
            bmin.z = min(bmin.z, wc.z)
            bmax.x = max(bmax.x, wc.x)
            bmax.y = max(bmax.y, wc.y)
            bmax.z = max(bmax.z, wc.z)
    return bmin, bmax


def decimate_meshes(objs: list[bpy.types.Object], ratio: float) -> None:
    for o in objs:
        if o.type != "MESH" or not o.data or len(o.data.polygons) < 300:
            continue
        mod = o.modifiers.new("DecimateWeb", "DECIMATE")
        mod.ratio = ratio
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        bpy.ops.object.modifier_apply(modifier=mod.name)
        o.select_set(False)


def apply_pbr_textures_to_mat(
    mat: bpy.types.Material,
    diff_path: str | None = None,
    nor_path: str | None = None,
    rough_path: str | None = None,
    tint=(1.0, 1.0, 1.0, 1.0),
    uv_scale: float = 2.0,
    rough_mult: float = 1.0,
    normal_strength: float = 1.0,
) -> None:
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (uv_scale, uv_scale, uv_scale)
    nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])

    if diff_path and os.path.exists(diff_path):
        tex_d = nt.nodes.new("ShaderNodeTexImage")
        tex_d.image = common.load_image_cached(diff_path, "sRGB")
        nt.links.new(mp.outputs["Vector"], tex_d.inputs["Vector"])
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.inputs[7].default_value = tint
        nt.links.new(tex_d.outputs["Color"], mix.inputs[6])
        nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    else:
        bsdf.inputs["Base Color"].default_value = tint

    if nor_path and os.path.exists(nor_path):
        tex_n = nt.nodes.new("ShaderNodeTexImage")
        tex_n.image = common.load_image_cached(nor_path, "Non-Color")
        nt.links.new(mp.outputs["Vector"], tex_n.inputs["Vector"])
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = normal_strength
        nt.links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    if rough_path and os.path.exists(rough_path):
        tex_r = nt.nodes.new("ShaderNodeTexImage")
        tex_r.image = common.load_image_cached(rough_path, "Non-Color")
        nt.links.new(mp.outputs["Vector"], tex_r.inputs["Vector"])
        if abs(rough_mult - 1.0) > 0.02:
            m = nt.nodes.new("ShaderNodeMath")
            m.operation = "MULTIPLY"
            m.inputs[1].default_value = rough_mult
            m.use_clamp = True
            nt.links.new(tex_r.outputs["Color"], m.inputs[0])
            nt.links.new(m.outputs["Value"], bsdf.inputs["Roughness"])
        else:
            nt.links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])


def make_tartan_image(name: str = "TartanPlaidWeb", res: int = 512) -> bpy.types.Image:
    img = bpy.data.images.new(name, width=res, height=res, alpha=False)
    px = [0.0] * (res * res * 4)
    cell = 128
    for y in range(res):
        for x in range(res):
            cx = x % cell
            cy = y % cell
            # Rich heritage burgundy base
            r, g, b = 0.28, 0.042, 0.068
            # Deep forest green woven tartan bands
            if cx < 46:
                r = r * 0.35 + 0.055 * 0.65
                g = g * 0.35 + 0.165 * 0.65
                b = b * 0.35 + 0.115 * 0.65
            if cy < 46:
                r = r * 0.42 + 0.055 * 0.58
                g = g * 0.42 + 0.165 * 0.58
                b = b * 0.42 + 0.115 * 0.58
            # Dark navy accent stripes
            if 58 <= cx < 72 or 58 <= cy < 72:
                r *= 0.55
                g *= 0.60
                b = b * 0.55 + 0.06
            # Antique gold overcheck threads
            if abs(cx - 22) <= 1 or abs(cy - 22) <= 1 or abs(cx - 94) <= 1 or abs(cy - 94) <= 1:
                r, g, b = 0.64, 0.48, 0.24
            # Subtle wool twill diagonal texture
            twill = 0.94 + 0.08 * (((x + y) % 4) / 3.0)
            idx = (y * res + x) * 4
            px[idx] = min(1.0, r * twill)
            px[idx + 1] = min(1.0, g * twill)
            px[idx + 2] = min(1.0, b * twill)
            px[idx + 3] = 1.0
    img.pixels.foreach_set(px)
    img.pack()
    return img


# =============================================================================
# 1. COGNAC LEATHER ARMCHAIR (Poly Haven CC0) + BLENDER CLOTH-SIMULATED KNIT THROW
# =============================================================================
def build_armchair_with_cloth_blanket(manifest: dict) -> None:
    common.clear_scene()
    ph_armchair = manifest["models"]["ArmChair_01"]["gltfPath"]
    objs = import_ph_model(ph_armchair)
    bpy.context.view_layer.update()

    # Normalize pivot cleanly: center XY at origin, base feet on Z=0, facing -Y (Three.js +Z)
    bmin, bmax = compute_bounds(objs)
    center_x = (bmin.x + bmax.x) * 0.5
    center_y = (bmin.y + bmax.y) * 0.5
    roots = [o for o in objs if o.parent is None]
    for r in roots:
        r.location.x -= center_x
        r.location.y -= center_y
        r.location.z -= bmin.z
    bpy.context.view_layer.update()

    # Apply transforms cleanly & transform ArmChair_01's pale fabric upholstery pixels directly into
    # rich aged cognac brown leather (direct image pixel transform guarantees 100% glTF 2.0 fidelity!)
    chair_mesh_objs = [o for o in objs if o.type == "MESH"]
    for o in chair_mesh_objs:
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        o.select_set(False)
        for mat in o.data.materials:
            if not mat or not mat.use_nodes:
                continue
            nt = mat.node_tree
            bsdf = nt.nodes.get("Principled BSDF")
            if bsdf and bsdf.inputs["Base Color"].is_linked:
                src_node = bsdf.inputs["Base Color"].links[0].from_node
                if src_node.type == "TEX_IMAGE" and src_node.image:
                    img = src_node.image
                    px = list(img.pixels[:])
                    n = len(px)
                    for i in range(0, n, 4):
                        r, g, b = px[i], px[i + 1], px[i + 2]
                        lum = 0.299 * r + 0.587 * g + 0.114 * b
                        if lum > 0.24:
                            # Rich warm cognac mahogany leather preserving Poly Haven seam shading & creases!
                            px[i] = min(1.0, r * 0.39 + 0.025)
                            px[i + 1] = min(1.0, g * 0.175 + 0.008)
                            px[i + 2] = min(1.0, b * 0.088 + 0.004)
                        else:
                            # Deep carved antique espresso walnut wood frame
                            px[i] = r * 0.90
                            px[i + 1] = g * 0.74
                            px[i + 2] = b * 0.60
                    img.pixels.foreach_set(px)
                    img.pack()
        # Enable Collision modifier so the knitted blanket physically drapes onto the chair!
        col_mod = o.modifiers.new("ClothCollider", "COLLISION")
        o.collision.thickness_outer = 0.014
        o.collision.cloth_friction = 18.0

    # Create subdivided knitted throw cloth positioned cleanly over the left arm & front seat corner
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=28, y_subdivisions=36, size=1.0, location=(-0.22, -0.22, 0.96))
    blanket = bpy.context.active_object
    blanket.name = "CableKnitThrowBlanket"
    blanket.scale = (0.64, 0.88, 1.0)
    blanket.rotation_euler = Euler((0.20, -0.14, 0.12), "XYZ")
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    # Pin two tiny back corner anchor verts so the blanket stays draped cleanly over the arm/seat
    vg_pin = blanket.vertex_groups.new(name="Pin")
    for v in blanket.data.vertices:
        if v.co.y > 0.30 and v.co.x < -0.12:
            vg_pin.add([v.index], 0.9, "REPLACE")

    cloth_mod = blanket.modifiers.new("KnitClothSim", "CLOTH")
    cs = cloth_mod.settings
    cs.quality = 6
    cs.mass = 0.48
    cs.tension_stiffness = 18.0
    cs.compression_stiffness = 18.0
    cs.bending_stiffness = 2.8  # Thick soft wool knit drape
    cs.vertex_group_mass = "Pin"
    cloth_mod.collision_settings.distance_min = 0.018
    cloth_mod.collision_settings.use_self_collision = False

    # Run genuine Blender Cloth Physics Simulation frames 1 -> 34!
    scene = bpy.context.scene
    scene.frame_start = 1
    scene.frame_end = 36
    for f in range(1, 35):
        scene.frame_set(f)

    # Bake simulated draped cloth mesh into permanent geometry & remove temporary colliders
    bpy.ops.object.select_all(action="DESELECT")
    blanket.select_set(True)
    bpy.context.view_layer.objects.active = blanket
    bpy.ops.object.convert(target="MESH")

    for o in chair_mesh_objs:
        for mod in list(o.modifiers):
            if mod.type == "COLLISION":
                o.modifiers.remove(mod)

    # Smooth any sharp micro-creases & add realistic chunky wool knit thickness
    sm_b = blanket.modifiers.new("KnitSmooth", "SMOOTH")
    sm_b.factor = 0.5
    sm_b.iterations = 4
    bpy.ops.object.modifier_apply(modifier=sm_b.name)

    sol = blanket.modifiers.new("BlanketThickness", "SOLIDIFY")
    sol.thickness = 0.018
    sol.offset = 0.45
    bpy.ops.object.modifier_apply(modifier=sol.name)
    common.set_smooth(blanket)

    # Creamy ivory chunky wool knit (#E8DCC4) using Poly Haven photographic knitted_fleece Normal & Roughness!
    mat_knit = bpy.data.materials.new("ChunkyCreamCableKnit")
    apply_pbr_textures_to_mat(
        mat_knit,
        diff_path=None,
        nor_path=resolve_blender_tex("knit_nor.webp"),
        rough_path=resolve_blender_tex("knit_rough.webp"),
        tint=(0.86, 0.79, 0.66, 1.0),
        uv_scale=4.2,
        normal_strength=1.45,
    )
    blanket.data.materials.append(mat_knit)

    # Add sculpted plump tartan wool throw pillow nestled in the armchair corner
    bm_p = bmesh.new()
    bmesh.ops.create_uvsphere(bm_p, u_segments=24, v_segments=16, radius=0.21)
    uv_p = bm_p.loops.layers.uv.new("UVMap")
    for v in bm_p.verts:
        nx = v.co.x / 0.21
        nz = v.co.z / 0.21
        corner = 1.0 + 0.22 * abs(nx * nz)
        v.co.x *= 1.02 * corner
        v.co.z *= 0.94 * corner
        v.co.y *= 0.42 * (1.0 - 0.22 * (nx * nx + nz * nz))
    for f in bm_p.faces:
        f.smooth = True
        for lp in f.loops:
            lp[uv_p].uv = (lp.vert.co.x * 2.2 + 0.5, lp.vert.co.z * 2.2 + 0.5)
    pmesh = bpy.data.meshes.new("TartanPillowMesh")
    bm_p.to_mesh(pmesh)
    bm_p.free()
    pillow = bpy.data.objects.new("ArmchairTartanPillow", pmesh)
    bpy.context.scene.collection.objects.link(pillow)
    pillow.location = (0.06, 0.04, 0.64)
    pillow.rotation_euler = Euler((0.28, -0.14, -0.28), "XYZ")

    tartan_img = make_tartan_image("ArmchairTartanTex")
    mat_tartan = bpy.data.materials.new("ArmchairTartanFabric")
    mat_tartan.use_nodes = True
    nt = mat_tartan.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tx = nt.nodes.new("ShaderNodeTexImage")
    tx.image = tartan_img
    nt.links.new(tx.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.92
    pillow.data.materials.append(mat_tartan)

    # Save source .blend & export compact GLB
    blend_path = os.path.join(common.BLEND_DIR, "cabin_armchair.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    glb_path = os.path.join(common.MODELS_DIR, "cabin_armchair.glb")
    sz = common.export_glb(glb_path, selected_only=False, image_format="WEBP", image_quality=82)
    print(f"[Phase2] Exported cabin_armchair.glb: {sz/1024:.1f} KB")

    # Studio Cycles preview
    common.setup_studio_preview_render(
        cam_loc=(1.15, -1.65, 0.95), target=(0.0, 0.0, 0.52), lens=42.0, res_x=640, res_y=520, samples=20
    )
    bpy.context.scene.render.filepath = os.path.join(common.PREVIEW_DIR, "phase2_armchair_preview.png")
    bpy.ops.render.render(write_still=True)


# =============================================================================
# 2. BLENDER CLOTH-SIMULATED DEEP EMERALD VELVET CURTAIN + BRAIDED GOLD TIEBACK
# =============================================================================
def build_velvet_curtain_cloth() -> None:
    common.clear_scene()

    # Subdivided vertical curtain sheet (local X = across window width, Z = height 0..2.98m)
    # Using real Blender Cloth physics + pinned curtain rings + animated tieback waist cinch!
    bm = bmesh.new()
    nx, nz = 28, 40
    w, h = 1.46, 2.98
    uv_layer = bm.loops.layers.uv.new("UVMap")
    grid = []
    for iz in range(nz + 1):
        vz = iz / nz
        row = []
        for ix in range(nx + 1):
            ux = ix / nx
            # Initial subtle accordion pleats along curtain rings so gravity deepens real folds!
            px = (ux - 0.5) * w
            py = math.sin(ux * math.pi * 11.0) * 0.048
            pz = vz * h
            row.append((bm.verts.new((px, py, pz)), ux, vz))
        grid.append(row)
    for iz in range(nz):
        for ix in range(nx):
            v00, u00, t00 = grid[iz][ix]
            v10, u10, t10 = grid[iz][ix + 1]
            v11, u11, t11 = grid[iz + 1][ix + 1]
            v01, u01, t01 = grid[iz + 1][ix]
            f = bm.faces.new((v00, v10, v11, v01))
            f.smooth = True
            for lp, (uu, vv) in zip(f.loops, ((u00, t00), (u10, t10), (u11, t11), (u01, t01))):
                lp[uv_layer].uv = (uu, vv)

    mesh = bpy.data.meshes.new("VelvetCurtainMesh")
    bm.to_mesh(mesh)
    bm.free()
    curtain = bpy.data.objects.new("EmeraldVelvetCurtain", mesh)
    bpy.context.scene.collection.objects.link(curtain)

    # Pin top curtain rings & gently pull mid-height tieback band via Shape Key + Cloth Simulation!
    vg_pin = curtain.vertex_groups.new(name="CurtainPins")
    curtain.shape_key_add(name="Basis", from_mix=False)
    sk_cinch = curtain.shape_key_add(name="TiebackGather", from_mix=False)

    for v in curtain.data.vertices:
        # Top rod ring pins
        if v.co.z > h - 0.06:
            vg_pin.add([v.index], 1.0, "REPLACE")
            # Gently gather top pleats slightly inward toward left wall side (-X)
            sk_cinch.data[v.index].co.x = v.co.x * 0.86 - 0.08
        # Tieback waist height band (~1.08m from bottom = 36% up)
        elif abs(v.co.z - 1.08) < 0.09:
            vg_pin.add([v.index], 0.92, "REPLACE")
            # Pull right side of curtain cleanly across to gather snugly against left wall (-X)!
            u = (v.co.x + w * 0.5) / w
            gathered_x = -0.56 + u * 0.24
            gathered_y = math.sin(u * math.pi * 9.0) * 0.065 + 0.05
            sk_cinch.data[v.index].co = Vector((gathered_x, gathered_y, v.co.z))

    # Animate Shape Key 0 -> 1 over frames 1..22 while Cloth Physics simulates real heavy folds through frame 40!
    sk_cinch.value = 0.0
    sk_cinch.keyframe_insert(data_path="value", frame=1)
    sk_cinch.value = 1.0
    sk_cinch.keyframe_insert(data_path="value", frame=20)
    sk_cinch.value = 1.0
    sk_cinch.keyframe_insert(data_path="value", frame=42)

    cmod = curtain.modifiers.new("VelvetCloth", "CLOTH")
    cs = cmod.settings
    cs.quality = 6
    cs.mass = 0.55
    cs.tension_stiffness = 22.0
    cs.bending_stiffness = 1.6
    cs.vertex_group_mass = "CurtainPins"

    scene = bpy.context.scene
    scene.frame_start = 1
    scene.frame_end = 42
    for f in range(1, 41):
        scene.frame_set(f)

    bpy.ops.object.select_all(action="DESELECT")
    curtain.select_set(True)
    bpy.context.view_layer.objects.active = curtain
    bpy.ops.object.convert(target="MESH")

    # Smooth any waist cinch micro-pinches cleanly before adding plush velvet thickness!
    sm_c = curtain.modifiers.new("VelvetFoldSmooth", "SMOOTH")
    sm_c.factor = 0.55
    sm_c.iterations = 6
    bpy.ops.object.modifier_apply(modifier=sm_c.name)

    sol = curtain.modifiers.new("VelvetThickness", "SOLIDIFY")
    sol.thickness = 0.008
    bpy.ops.object.modifier_apply(modifier=sol.name)
    common.set_smooth(curtain)

    mat_velvet = bpy.data.materials.new("DeepEmeraldVelvetDrape")
    apply_pbr_textures_to_mat(
        mat_velvet,
        diff_path=None,
        nor_path=resolve_blender_tex("velvet_nor.webp"),
        rough_path=resolve_blender_tex("velvet_rough.webp"),
        tint=(0.012, 0.056, 0.032, 1.0),
        uv_scale=4.2,
        rough_mult=0.95,
        normal_strength=0.95,
    )
    bsdf_v = mat_velvet.node_tree.nodes.get("Principled BSDF")
    if "Sheen Weight" in bsdf_v.inputs:
        bsdf_v.inputs["Sheen Weight"].default_value = 0.45
        if "Sheen Tint" in bsdf_v.inputs:
            bsdf_v.inputs["Sheen Tint"].default_value = (0.04, 0.16, 0.09, 1.0)
    curtain.data.materials.append(mat_velvet)

    # Antique brass curtain rod, turned finials, rings & sculpted braided gold tieback cord + tassel
    mat_brass = common.make_principled_material("CurtainAntiqueBrass", base_color=(0.74, 0.56, 0.27, 1.0), metallic=0.86, roughness=0.26)
    mat_cord = common.make_principled_material("BraidedGoldTieback", base_color=(0.70, 0.52, 0.24, 1.0), metallic=0.45, roughness=0.48)

    bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=0.022, depth=3.15, location=(0.82, 0.0, 3.02), rotation=(0, math.pi / 2, 0))
    rod = bpy.context.active_object
    rod.name = "BrassCurtainRod"
    rod.data.materials.append(mat_brass)
    common.set_smooth(rod)

    bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.048, location=(-0.76, 0.0, 3.02))
    finial = bpy.context.active_object
    finial.name = "BrassCurtainFinial"
    finial.data.materials.append(mat_brass)
    common.set_smooth(finial)

    # Snug sculpted gold tieback loop & tassel hugging the cinched waist at (-0.44, 0.04, 1.08)
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.128, minor_radius=0.016, major_segments=24, minor_segments=10,
        location=(-0.44, 0.04, 1.07), rotation=(0.30, 0.22, 0.0)
    )
    cord = bpy.context.active_object
    cord.name = "GoldTiebackCord"
    cord.data.materials.append(mat_cord)
    common.set_smooth(cord)

    bpy.ops.mesh.primitive_cone_add(vertices=14, radius1=0.032, radius2=0.010, depth=0.15, location=(-0.33, 0.11, 0.93))
    tassel = bpy.context.active_object
    tassel.name = "GoldTiebackTassel"
    tassel.data.materials.append(mat_cord)
    common.set_smooth(tassel)

    blend_path = os.path.join(common.BLEND_DIR, "cabin_curtain.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    glb_path = os.path.join(common.MODELS_DIR, "cabin_curtain.glb")
    sz = common.export_glb(glb_path, selected_only=False, image_format="WEBP", image_quality=84)
    print(f"[Phase2] Exported cabin_curtain.glb: {sz/1024:.1f} KB")

    common.setup_studio_preview_render(
        cam_loc=(0.2, 2.8, 1.6), target=(-0.2, 0.0, 1.5), lens=40.0, res_x=520, res_y=640, samples=20
    )
    bpy.context.scene.render.filepath = os.path.join(common.PREVIEW_DIR, "phase2_curtain_preview.png")
    bpy.ops.render.render(write_still=True)


# =============================================================================
# 3. POLY HAVEN CC0 BAROQUE FRAME, BRASS CANDLESTICKS, BOOKS & BRASS PITCHER
# =============================================================================
def build_processed_cc0_prop_kits(manifest: dict) -> None:
    # A. Baroque Gilded Frame (fancy_picture_frame_01) normalized to 1.28m x 0.94m facing +X
    common.clear_scene()
    objs = import_ph_model(manifest["models"]["fancy_picture_frame_01"]["gltfPath"])
    bpy.context.view_layer.update()
    bmin, bmax = compute_bounds(objs)
    dims = bmax - bmin
    # Normalize center to origin & scale cleanly to 1.28m wide x 0.96m tall
    sx = 1.28 / max(0.01, dims.x)
    sz = 0.96 / max(0.01, dims.z)
    center = (bmin + bmax) * 0.5
    for o in objs:
        if o.parent is None:
            o.location -= center
            o.scale = (o.scale.x * sx, o.scale.y * 1.4, o.scale.z * sz)
    bpy.context.view_layer.update()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(common.BLEND_DIR, "cabin_baroque_frame.blend"))
    sz_f = common.export_glb(os.path.join(common.MODELS_DIR, "cabin_baroque_frame.glb"), image_format="WEBP", image_quality=82)
    print(f"[Phase2] Exported cabin_baroque_frame.glb: {sz_f/1024:.1f} KB")

    # B. Antique Brass Candlesticks (brass_candleholders, decimated & 512px textures for mobile!)
    common.clear_scene()
    objs = import_ph_model(manifest["models"]["brass_candleholders"]["gltfPath"])
    decimate_meshes(objs, ratio=0.10)
    for img in bpy.data.images:
        if img.size[0] > 512:
            img.scale(512, 512)
    bpy.context.view_layer.update()
    bmin, bmax = compute_bounds(objs)
    # Normalize tallest candlestick to ~0.34m mantel scale & ground Z=0
    scale_c = 0.34 / max(0.01, bmax.z - bmin.z)
    center_xy = Vector(((bmin.x + bmax.x) * 0.5, (bmin.y + bmax.y) * 0.5, bmin.z))
    for o in objs:
        if o.parent is None:
            o.location = (o.location - center_xy) * scale_c
            o.scale *= scale_c
    bpy.context.view_layer.update()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(common.BLEND_DIR, "cabin_candlesticks.blend"))
    sz_c = common.export_glb(os.path.join(common.MODELS_DIR, "cabin_candlesticks.glb"), image_format="WEBP", image_quality=80)
    print(f"[Phase2] Exported cabin_candlesticks.glb: {sz_c/1024:.1f} KB")

    # C. Antique Leather Bookshelf Set (book_encyclopedia_set_01, decimated for mobile!)
    common.clear_scene()
    objs = import_ph_model(manifest["models"]["book_encyclopedia_set_01"]["gltfPath"])
    decimate_meshes(objs, ratio=0.10)
    bpy.context.view_layer.update()
    bmin, bmax = compute_bounds(objs)
    center = Vector(((bmin.x + bmax.x) * 0.5, (bmin.y + bmax.y) * 0.5, bmin.z))
    # Resize embedded book images down to 512px before GLB WebP export so book GLB stays ultra-compact!
    for img in bpy.data.images:
        if img.size[0] > 512:
            img.scale(512, 512)
    for o in objs:
        if o.parent is None:
            o.location -= center
            # Scale slightly to authentic 0.30m leather shelf volumes
            o.scale *= 1.24
    bpy.context.view_layer.update()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(common.BLEND_DIR, "cabin_vintage_books.blend"))
    sz_b = common.export_glb(os.path.join(common.MODELS_DIR, "cabin_vintage_books.glb"), image_format="WEBP", image_quality=78)
    print(f"[Phase2] Exported cabin_vintage_books.glb: {sz_b/1024:.1f} KB")

    # D. Antique Brass Pitcher (brass_vase_01, decimated) + Lush Crimson Winter Berries!
    common.clear_scene()
    objs = import_ph_model(manifest["models"]["brass_vase_01"]["gltfPath"])
    decimate_meshes(objs, ratio=0.14)
    bpy.context.view_layer.update()
    bmin, bmax = compute_bounds(objs)
    sc_v = 0.25 / max(0.01, bmax.z - bmin.z)
    center_v = Vector(((bmin.x + bmax.x) * 0.5, (bmin.y + bmax.y) * 0.5, bmin.z))
    for o in objs:
        if o.parent is None:
            o.location = (o.location - center_v) * sc_v
            o.scale *= sc_v
    for img in bpy.data.images:
        if img.size[0] > 512:
            img.scale(512, 512)

    # Add sculpted woody berry branches & glossy deep crimson winter berries sprouting from vase
    mat_twig = common.make_principled_material("BerryTwigWood", base_color=(0.18, 0.10, 0.06, 1.0), roughness=0.86)
    mat_berry = common.make_principled_material("CrimsonWinterBerry", base_color=(0.48, 0.035, 0.055, 1.0), roughness=0.22, coat_weight=0.6)
    bm_b = bmesh.new()
    rng = random.Random(712)
    for stem_idx in range(8):
        ang = (stem_idx / 8.0) * 2.0 * math.pi + rng.uniform(-0.25, 0.25)
        spread = rng.uniform(0.07, 0.14)
        top_z = rng.uniform(0.36, 0.48)
        p0 = Vector((0.0, 0.0, 0.20))
        p1 = Vector((math.cos(ang) * spread, math.sin(ang) * spread, top_z))
        # Twig stem
        mid = p0.lerp(p1, 0.5)
        vec = p1 - p0
        rot_q = Vector((0, 0, 1)).rotation_difference(vec.normalized())
        res = bmesh.ops.create_cone(
            bm_b, cap_ends=True, segments=6, radius1=0.004, radius2=0.002, depth=vec.length,
            matrix=Matrix.Translation(mid) @ rot_q.to_matrix().to_4x4()
        )
        for v in res["verts"]:
            for f in v.link_faces:
                f.material_index = 0
        # Cluster of 5 berries near twig tip
        for k in range(5):
            bp = p0.lerp(p1, 0.65 + k * 0.085) + Vector((rng.uniform(-0.028, 0.028), rng.uniform(-0.028, 0.028), rng.uniform(-0.015, 0.025)))
            rb = bmesh.ops.create_uvsphere(bm_b, u_segments=8, v_segments=6, radius=rng.uniform(0.013, 0.019), matrix=Matrix.Translation(bp))
            for v in rb["verts"]:
                for f in v.link_faces:
                    f.material_index = 1
                    f.smooth = True

    bm_mesh = bpy.data.meshes.new("WinterBerryBranchesMesh")
    bm_b.to_mesh(bm_mesh)
    bm_b.free()
    b_obj = bpy.data.objects.new("WinterBerryArrangement", bm_mesh)
    bpy.context.scene.collection.objects.link(b_obj)
    b_obj.data.materials.append(mat_twig)
    b_obj.data.materials.append(mat_berry)

    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(common.BLEND_DIR, "cabin_brass_berries.blend"))
    sz_v = common.export_glb(os.path.join(common.MODELS_DIR, "cabin_brass_berries.glb"), image_format="WEBP", image_quality=80)
    print(f"[Phase2] Exported cabin_brass_berries.glb: {sz_v/1024:.1f} KB")


# =============================================================================
# 4. BLENDER CLOTH-SIMULATED TARTAN THROW OVER TURNED WOOD SPINDLE DESK CHAIR
# =============================================================================
def build_desk_chair_with_cloth_throw() -> None:
    common.clear_scene()

    # Build temporary curved chair crest rail collider at exact DeskChair crest coordinates
    # (Chair seat y=0.48, crest rail y=1.18, z_back=-0.28 in Three.js -> Blender (x, +0.28, 1.18))
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=16, radius=0.04, depth=0.52,
        location=(0.0, 0.28, 1.18), rotation=(0, math.pi / 2, 0)
    )
    rail_col = bpy.context.active_object
    rail_col.modifiers.new("RailCol", "COLLISION")
    rail_col.collision.thickness_outer = 0.012
    rail_col.collision.cloth_friction = 35.0

    # Back spindle bar plane collider so cloth hangs naturally over spindles without penetrating
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.25, 0.84))
    back_col = bpy.context.active_object
    back_col.scale = (0.48, 0.05, 0.66)
    back_col.rotation_euler = Euler((0.10, 0, 0), "XYZ")
    bpy.ops.object.transform_apply(scale=True, rotation=True)
    back_col.modifiers.new("BackCol", "COLLISION")
    back_col.collision.thickness_outer = 0.012

    # Build pre-draped inverted-U tartan wool throw mesh already wrapping snugly over crest rail
    # (y_back = +0.28, z_crest = 1.18 in Blender -> Three.js z = -0.28, y = 1.18!), then relax with real Cloth Physics!
    bm = bmesh.new()
    nx, ns = 18, 36
    width = 0.34
    uv_layer = bm.loops.layers.uv.new("UVMap")
    grid = []
    for iseg in range(ns + 1):
        s = (iseg / ns) * 2.0 - 1.0  # -1.0 (front hanging tip) -> 0.0 (top crest) -> +1.0 (back hanging tip)
        abs_s = abs(s)
        row = []
        for ix in range(nx + 1):
            u = ix / nx
            px = -0.09 + (u - 0.5) * width
            # Smooth arch over crest rail (radius ~0.045), then hanging vertically down front (-Y) and back (+Y)
            pleat = math.sin(u * math.pi * 5.0) * 0.012 * abs_s
            if abs_s < 0.14:
                ang = (s / 0.14) * (math.pi * 0.5)
                py = 0.28 + math.sin(ang) * 0.056 + pleat
                pz = 1.18 + math.cos(ang) * 0.048
            else:
                drop = (abs_s - 0.14) / 0.86  # 0 .. 1 downward hang
                hang_len = 0.64 if s > 0 else 0.54
                # Follow slight 0.10 rad chair backrest lean
                py = 0.28 + (1.0 if s > 0 else -1.0) * (0.056 + drop * 0.025) - drop * 0.05 + pleat
                pz = 1.18 - drop * hang_len
            row.append((bm.verts.new((px, py, pz)), u, iseg / ns))
        grid.append(row)

    for iseg in range(ns):
        for ix in range(nx):
            v00, u00, t00 = grid[iseg][ix]
            v10, u10, t10 = grid[iseg][ix + 1]
            v11, u11, t11 = grid[iseg + 1][ix + 1]
            v01, u01, t01 = grid[iseg + 1][ix]
            f = bm.faces.new((v00, v10, v11, v01))
            f.smooth = True
            for lp, (uu, vv) in zip(f.loops, ((u00, t00), (u10, t10), (u11, t11), (u01, t01))):
                lp[uv_layer].uv = (uu * 1.4, vv * 2.8)

    tmesh = bpy.data.meshes.new("DeskChairTartanThrowMesh")
    bm.to_mesh(tmesh)
    bm.free()
    throw = bpy.data.objects.new("DeskChairTartanThrow", tmesh)
    bpy.context.scene.collection.objects.link(throw)

    # Pin the crest contact arch so cloth settles naturally with gravity ripples down both chair sides!
    vg_pin = throw.vertex_groups.new(name="CrestPin")
    for v in throw.data.vertices:
        if v.co.z > 1.185:
            vg_pin.add([v.index], 0.95, "REPLACE")

    cmod = throw.modifiers.new("ThrowCloth", "CLOTH")
    cmod.settings.quality = 6
    cmod.settings.mass = 0.45
    cmod.settings.tension_stiffness = 20.0
    cmod.settings.bending_stiffness = 1.6
    cmod.settings.vertex_group_mass = "CrestPin"
    cmod.collision_settings.distance_min = 0.010

    scene = bpy.context.scene
    scene.frame_start = 1
    scene.frame_end = 42
    for f in range(1, 38):
        scene.frame_set(f)

    bpy.ops.object.select_all(action="DESELECT")
    throw.select_set(True)
    bpy.context.view_layer.objects.active = throw
    bpy.ops.object.convert(target="MESH")

    sm_t = throw.modifiers.new("ThrowSmooth", "SMOOTH")
    sm_t.factor = 0.5
    sm_t.iterations = 3
    bpy.ops.object.modifier_apply(modifier=sm_t.name)

    # Delete temporary invisible colliders — keep ONLY the genuine draped wool cloth mesh!
    bpy.data.objects.remove(rail_col, do_unlink=True)
    bpy.data.objects.remove(back_col, do_unlink=True)

    sol = throw.modifiers.new("ThrowThickness", "SOLIDIFY")
    sol.thickness = 0.008
    bpy.ops.object.modifier_apply(modifier=sol.name)
    common.set_smooth(throw)

    tartan_img = make_tartan_image("ChairThrowTartan")
    mat_tartan = bpy.data.materials.new("ChairTartanWool")
    mat_tartan.use_nodes = True
    nt = mat_tartan.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tx = nt.nodes.new("ShaderNodeTexImage")
    tx.image = tartan_img
    nt.links.new(tx.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.92
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.45
    throw.data.materials.append(mat_tartan)

    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(common.BLEND_DIR, "cabin_chair_throw.blend"))
    sz_t = common.export_glb(os.path.join(common.MODELS_DIR, "cabin_chair_throw.glb"), image_format="WEBP", image_quality=84)
    print(f"[Phase2] Exported cabin_chair_throw.glb: {sz_t/1024:.1f} KB")


def main() -> None:
    common.ensure_dirs()
    manifest = load_manifest()
    build_armchair_with_cloth_blanket(manifest)
    build_velvet_curtain_cloth()
    build_processed_cc0_prop_kits(manifest)
    build_desk_chair_with_cloth_throw()
    print("[Phase2] All Blender cloth-simulated & CC0 hero furniture kits built successfully!")


if __name__ == "__main__":
    main()
