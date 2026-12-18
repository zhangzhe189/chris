"""
Render standalone studio showcase cards for the three exported Phase 3 GLB models
(imports the actual exported .glb files to verify glTF fidelity & hierarchy!).
"""
import math
import os
import bpy
from mathutils import Vector, Euler

PROJECT_ROOT = r"d:\Users\zhangzhe\vsproj\personal\chrismastree\chris"
MODELS_DIR = os.path.join(PROJECT_ROOT, "public", "models", "outdoor_v3")
OUT_DIR = r"C:\Users\zhangzhe\.gemini\antigravity\brain\b920c9df-d6bc-4706-8626-6c2b965b0c85\outdoor_v3_phase3_acceptance"
os.makedirs(OUT_DIR, exist_ok=True)


def setup_studio(cam_loc, cam_target, lens=55.0):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 40
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 960
    scene.render.resolution_y = 680
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"

    # Deep midnight twilight studio background
    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.015, 0.028, 0.062, 1.0)
        bg.inputs[1].default_value = 0.85

    # Soft snowy studio plinth ground catching natural soft shadow
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=4.2, depth=0.06, location=(0, 0, -0.03))
    floor = bpy.context.active_object
    m_fl = bpy.data.materials.new("StudioSnow")
    m_fl.use_nodes = True
    bsdf = m_fl.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.64, 0.72, 0.84, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.88
    floor.data.materials.append(m_fl)

    # Cozy warm lantern key light + cool moonlight rim light + gentle fill
    def add_light(name, ltype, energy, color, loc, rot=(0, 0, 0), size=1.4):
        ld = bpy.data.lights.new(name=name, type=ltype)
        ld.energy = energy
        ld.color = color
        if ltype == "AREA":
            ld.size = size
        lo = bpy.data.objects.new(name=name, object_data=ld)
        lo.location = loc
        lo.rotation_euler = Euler(rot, "XYZ")
        scene.collection.objects.link(lo)
        return lo

    add_light("KeyWarm", "AREA", 110.0, (1.0, 0.82, 0.56), (-2.4, -2.8, 2.6), (math.radians(52), 0, math.radians(-38)), size=2.2)
    add_light("RimCool", "AREA", 85.0, (0.55, 0.74, 1.0), (2.6, 2.2, 2.8), (math.radians(-48), 0, math.radians(140)), size=2.4)
    add_light("FillSoft", "AREA", 36.0, (0.85, 0.90, 1.0), (2.4, -2.0, 1.4), (math.radians(68), 0, math.radians(48)), size=2.5)

    # Camera aiming at target
    cd = bpy.data.cameras.new("Cam")
    cd.lens = lens
    co = bpy.data.objects.new("Cam", cd)
    co.location = cam_loc
    direction = Vector(cam_target) - Vector(cam_loc)
    co.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(co)
    scene.camera = co


def render_snowman():
    setup_studio(cam_loc=(-1.55, -3.55, 1.38), cam_target=(0.0, 0.0, 0.84), lens=52.0)
    bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS_DIR, "snowman.glb"))
    # Slight friendly greeting tilt on HeadGroup to showcase independent hierarchy!
    head = bpy.data.objects.get("HeadGroup")
    if head:
        head.rotation_mode = "XYZ"
        head.rotation_euler = Euler((math.radians(5), math.radians(-10), math.radians(8)), "XYZ")
    bpy.context.scene.render.filepath = os.path.join(OUT_DIR, "showcase_01_snowman.png")
    bpy.ops.render.render(write_still=True)


def render_sled():
    setup_studio(cam_loc=(-1.75, -2.15, 1.02), cam_target=(0.02, 0.0, 0.34), lens=52.0)
    bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS_DIR, "sled.glb"))
    bpy.context.scene.render.filepath = os.path.join(OUT_DIR, "showcase_02_sled.png")
    bpy.ops.render.render(write_still=True)


def render_gifts():
    setup_studio(cam_loc=(0.0, -3.85, 1.72), cam_target=(0.0, 0.0, 0.56), lens=50.0)
    # 1. Left closed gift (forest green ribbon)
    bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS_DIR, "gift_box.glb"))
    root_a = bpy.data.objects.get("GiftRoot")
    if root_a:
        root_a.rotation_mode = "XYZ"
        root_a.location = (-0.74, 0.05, 0.0)
        root_a.rotation_euler = Euler((0, 0, math.radians(24)), "XYZ")
        root_a.scale = (0.78, 0.78, 0.86)
    # Recolor first imported Mat_Ribbon to forest green
    for m in bpy.data.materials:
        if "Mat_Ribbon" in m.name and m.use_nodes:
            bsdf = m.node_tree.nodes.get("Principled BSDF")
            if bsdf:
                for lnk in list(m.node_tree.links):
                    if lnk.to_socket == bsdf.inputs["Base Color"]:
                        m.node_tree.links.remove(lnk)
                bsdf.inputs["Base Color"].default_value = (0.08, 0.28, 0.16, 1.0)

    # 2. Right OPENED gift (wine-red ribbon + hinged lid at -62 deg + warm inner glow!)
    before_objs = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS_DIR, "gift_box.glb"))
    new_objs = [o for o in bpy.data.objects if o not in before_objs]
    root_b = next((o for o in new_objs if o.name.startswith("GiftRoot")), None)
    lid_b = next((o for o in new_objs if o.name.startswith("LidPivot")), None)
    if root_b:
        root_b.rotation_mode = "XYZ"
        root_b.location = (0.66, -0.05, 0.0)
        root_b.rotation_euler = Euler((0, 0, math.radians(-18)), "XYZ")
        root_b.scale = (0.86, 0.86, 0.80)
    if lid_b:
        # Open hinged lid cleanly backward! (rotation_mode must be XYZ after glTF import!)
        lid_b.rotation_mode = "XYZ"
        lid_b.rotation_euler = Euler((math.radians(-62), 0, 0), "XYZ")

    # Warm point light nestled inside opened box cavity
    ld = bpy.data.lights.new(name="GiftInnerGlow", type="POINT")
    ld.energy = 28.0
    ld.color = (1.0, 0.76, 0.34)
    ld.shadow_soft_size = 0.18
    lo = bpy.data.objects.new(name="GiftInnerGlow", object_data=ld)
    lo.location = (0.64, -0.05, 0.45)
    bpy.context.scene.collection.objects.link(lo)

    bpy.context.scene.render.filepath = os.path.join(OUT_DIR, "showcase_03_gifts.png")
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    render_snowman()
    render_sled()
    render_gifts()
    print("=== STUDIO SHOWCASES RENDERED ===")
