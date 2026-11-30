"""Shared Blender 5.3 utilities for Vintage Noel hybrid 3D pipeline."""
import math
import os
import bpy
from mathutils import Vector

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
BLEND_DIR = os.path.join(REPO_ROOT, "assets-source", "blender")
MODELS_DIR = os.path.join(REPO_ROOT, "public", "models", "vintage")
TEXTURES_DIR = os.path.join(REPO_ROOT, "public", "textures", "vintage")
PREVIEW_DIR = r"C:\Users\zhangzhe\.gemini\antigravity\brain\d8d84173-2197-4143-b9fd-a66b1f13a250\scratch"


def ensure_dirs() -> None:
    for d in (BLEND_DIR, MODELS_DIR, TEXTURES_DIR, PREVIEW_DIR):
        os.makedirs(d, exist_ok=True)


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def set_smooth(obj: bpy.types.Object) -> None:
    if obj.type != "MESH" or not obj.data:
        return
    mesh = obj.data
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()


def make_principled_material(
    name: str,
    base_color=(0.75, 0.6, 0.35, 1.0),
    metallic: float = 0.0,
    roughness: float = 0.5,
    coat_weight: float = 0.0,
    coat_roughness: float = 0.15,
    emission_color=None,
    emission_strength: float = 0.0,
    sheen_weight: float = 0.0,
    sheen_tint=None,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat_weight
    if "Coat Roughness" in bsdf.inputs:
        bsdf.inputs["Coat Roughness"].default_value = coat_roughness
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = sheen_weight
    if sheen_tint is not None and "Sheen Tint" in bsdf.inputs:
        bsdf.inputs["Sheen Tint"].default_value = sheen_tint
    if emission_color is not None and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = emission_color
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def load_image_cached(filepath: str, colorspace: str = "sRGB") -> bpy.types.Image:
    abs_path = os.path.abspath(filepath)
    for img in bpy.data.images:
        if os.path.abspath(bpy.path.abspath(img.filepath)) == abs_path:
            return img
    img = bpy.data.images.load(abs_path)
    try:
        img.colorspace_settings.name = colorspace
    except Exception:
        pass
    return img


def setup_studio_preview_render(
    cam_loc=(0.0, -2.5, 1.0),
    target=(0.0, 0.0, 0.5),
    lens: float = 42.0,
    res_x: int = 800,
    res_y: int = 600,
    samples: int = 24,
) -> bpy.types.Object:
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

    # Subtle warm dark studio world
    world = bpy.data.worlds.new("PreviewWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.015, 0.011, 0.009, 1.0)
        bg.inputs["Strength"].default_value = 0.45

    # Warm key + cool rim + soft fill
    def add_area(name, loc, rot_target, energy, size, color):
        ld = bpy.data.lights.new(name=name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.location = Vector(loc)
        direction = Vector(rot_target) - lo.location
        lo.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        return lo

    dist = (Vector(cam_loc) - Vector(target)).length
    scale = max(0.35, dist / 2.6)
    add_area(
        "PreviewKey",
        (target[0] + 1.8 * scale, target[1] - 2.0 * scale, target[2] + 1.9 * scale),
        target,
        140.0 * scale * scale,
        1.4 * scale,
        (1.0, 0.86, 0.68),
    )
    add_area(
        "PreviewRim",
        (target[0] - 2.1 * scale, target[1] + 1.5 * scale, target[2] + 1.5 * scale),
        target,
        65.0 * scale * scale,
        1.2 * scale,
        (0.65, 0.82, 1.0),
    )
    add_area(
        "PreviewFill",
        (target[0] - 1.6 * scale, target[1] - 1.6 * scale, target[2] + 0.5 * scale),
        target,
        35.0 * scale * scale,
        1.8 * scale,
        (1.0, 0.72, 0.48),
    )

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = lens
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    scene.collection.objects.link(cam_obj)
    cam_obj.location = Vector(cam_loc)
    direction = Vector(target) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj
    return cam_obj


def export_glb(
    filepath: str,
    selected_only: bool = False,
    image_format: str = "WEBP",
    image_quality: int = 85,
) -> int:
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        use_selection=selected_only,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_image_format=image_format,
        export_image_quality=image_quality,
        export_yup=True,
        export_cameras=False,
        export_lights=False,
    )
    return os.path.getsize(filepath)
