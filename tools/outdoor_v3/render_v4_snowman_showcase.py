"""
Outdoor V3 Phase 4 — Neutral Studio 3-Point Lighting Showcase Renderer

Imports the ACTUAL exported GLB file(s) into Blender Cycles to verify 100% glTF fidelity:
  1. snowman_v4_studio_34.png      — Hero 3/4 full-body neutral studio showcase (1280x1024)
  2. snowman_v4_studio_closeup.png — Tight upper-body/face/scarf/hat detail inspection (1024x960)
  3. snowman_v4_before_after.png   — Side-by-side Phase 3 vs Phase 4 comparison (1440x860)
"""

import math
import os
import sys
import bpy
from mathutils import Vector, Euler

PROJECT_ROOT = r"d:\Users\zhangzhe\vsproj\personal\chrismastree\chris"
TOOLS_DIR = os.path.join(PROJECT_ROOT, "tools", "outdoor_v3")
PUBLIC_DIR = os.path.join(PROJECT_ROOT, "public", "models", "outdoor_v3")
OUT_DIR = r"C:\Users\zhangzhe\.gemini\antigravity\brain\b920c9df-d6bc-4706-8626-6c2b965b0c85\outdoor_v3_phase4_snowman"
os.makedirs(OUT_DIR, exist_ok=True)

USE_DEPLOYED = "--deployed" in sys.argv
NEW_GLB = os.path.join(PUBLIC_DIR, "snowman.glb") if USE_DEPLOYED else os.path.join(TOOLS_DIR, "snowman_refined_candidate.glb")
OLD_GLB = os.path.join(TOOLS_DIR, "backups", "snowman_phase3_backup.glb")


def setup_neutral_studio(cam_loc, cam_target, res_x=1280, res_y=1024, lens=58.0, samples=56):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Base Contrast"

    # Soft neutral mid-slate photography studio world (gentle ambient wrap so dark felt & white snow BOTH shine!)
    world = bpy.data.worlds.new("NeutralStudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.16, 0.18, 0.21, 1.0)
        bg.inputs[1].default_value = 0.65

    # Seamless curved neutral studio sweep backdrop (matte cool-neutral warm-gray #3c424b)
    bpy.ops.mesh.primitive_plane_add(size=18.0, location=(0, 2.0, 0.0))
    floor = bpy.context.active_object
    floor.name = "StudioFloor"
    m_fl = bpy.data.materials.new("NeutralSweepMat")
    m_fl.use_nodes = True
    bsdf = m_fl.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.24, 0.26, 0.30, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.88
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.15
    floor.data.materials.append(m_fl)

    # Curved studio cyclorama back wall behind snowman for soft gradient tonal separation
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=6.5, depth=8.0, location=(0, 1.2, 3.8))
    cyc = bpy.context.active_object
    cyc.name = "StudioCyc"
    m_cyc = bpy.data.materials.new("NeutralCycMat")
    m_cyc.use_nodes = True
    bsdf_c = m_cyc.node_tree.nodes["Principled BSDF"]
    bsdf_c.inputs["Base Color"].default_value = (0.20, 0.22, 0.26, 1.0)
    bsdf_c.inputs["Roughness"].default_value = 0.95
    cyc.data.materials.append(m_cyc)

    def add_area_light(name, energy, color, loc, target, size=2.2):
        ld = bpy.data.lights.new(name=name, type="AREA")
        ld.energy = energy
        ld.color = color
        ld.shape = "DISK"
        ld.size = size
        lo = bpy.data.objects.new(name=name, object_data=ld)
        lo.location = loc
        direction = Vector(target) - Vector(loc)
        lo.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(lo)
        return lo

    # Classic 3-point product photography lighting:
    # 1. Key Light (soft warm-neutral studio softbox from front-left 3/4)
    add_area_light("KeySoftbox", 135.0, (1.0, 0.93, 0.84), (-2.6, -2.9, 2.7), (0.0, 0.0, 0.85), size=2.4)
    # 2. Fill Light (soft cool-neutral fill from front-right, lifts shadows & reveals knit/felt texture)
    add_area_light("FillSoftbox", 55.0, (0.86, 0.92, 1.0), (2.9, -2.2, 1.65), (0.0, 0.0, 0.82), size=3.0)
    # 3. Rim / Backlight (clean crisp edge separation on snow silhouette, felt hat & wool fringes)
    add_area_light("RimSoftbox", 95.0, (0.84, 0.91, 1.0), (1.9, 2.7, 2.95), (0.0, 0.0, 0.95), size=2.0)

    # Camera aiming at target
    cd = bpy.data.cameras.new("Cam")
    cd.lens = lens
    co = bpy.data.objects.new("Cam", cd)
    co.location = cam_loc
    direction = Vector(cam_target) - Vector(cam_loc)
    co.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(co)
    scene.camera = co


def render_hero_34():
    setup_neutral_studio(
        cam_loc=(-1.35, -3.55, 1.24),
        cam_target=(0.0, 0.0, 0.84),
        res_x=1280,
        res_y=1024,
        lens=58.0,
        samples=64,
    )
    bpy.ops.import_scene.gltf(filepath=NEW_GLB)
    # Neutral resting pose with a whisper of charming living presence
    head = bpy.data.objects.get("HeadGroup")
    if head:
        head.rotation_mode = "XYZ"
        head.rotation_euler = Euler((math.radians(2.0), math.radians(-5.0), math.radians(4.0)), "XYZ")
    bpy.context.scene.render.filepath = os.path.join(OUT_DIR, "snowman_v4_studio_34.png")
    bpy.ops.render.render(write_still=True)


def render_closeup():
    setup_neutral_studio(
        cam_loc=(-0.72, -1.78, 1.18),
        cam_target=(0.04, -0.04, 1.06),
        res_x=1024,
        res_y=960,
        lens=64.0,
        samples=64,
    )
    bpy.ops.import_scene.gltf(filepath=NEW_GLB)
    bpy.context.scene.render.filepath = os.path.join(OUT_DIR, "snowman_v4_studio_closeup.png")
    bpy.ops.render.render(write_still=True)


def render_before_after():
    setup_neutral_studio(
        cam_loc=(-0.55, -4.45, 1.30),
        cam_target=(0.0, 0.0, 0.83),
        res_x=1440,
        res_y=860,
        lens=56.0,
        samples=48,
    )
    # Left: Phase 3 original backup
    if os.path.exists(OLD_GLB):
        bpy.ops.import_scene.gltf(filepath=OLD_GLB)
        old_root = bpy.data.objects.get("SnowmanRoot")
        if old_root:
            old_root.rotation_mode = "XYZ"
            old_root.location = (-0.86, 0.0, 0.0)
            old_root.rotation_euler = Euler((0, 0, math.radians(-16)), "XYZ")

    # Right: Phase 4 refined snowman
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=NEW_GLB)
    new_objs = [o for o in bpy.data.objects if o not in before]
    new_root = next((o for o in new_objs if o.name.startswith("SnowmanRoot")), None)
    if new_root:
        new_root.rotation_mode = "XYZ"
        new_root.location = (0.86, 0.0, 0.0)
        new_root.rotation_euler = Euler((0, 0, math.radians(-16)), "XYZ")

    bpy.context.scene.render.filepath = os.path.join(OUT_DIR, "snowman_v4_before_after.png")
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    render_hero_34()
    render_closeup()
    render_before_after()
    print("=== PHASE 4 STUDIO SHOWCASES RENDERED ===")
