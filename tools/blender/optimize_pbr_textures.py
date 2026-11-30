"""Phase 2A: Optimize Poly Haven CC0 1K photographic PBR maps into compact web-ready WebP
(768x768) under `public/textures/vintage/` and inspect Poly Haven CC0 model bounding boxes."""
import json
import os
import sys
import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(__file__))
import common

PH_ROOT = os.path.join(common.REPO_ROOT, "assets-source", "polyhaven")

TEXTURE_JOBS = [
    ("dark_wooden_planks", "wall_wood", 768),
    ("old_wood_floor", "floor_wood", 768),
    ("castle_brick_01", "stone_hearth", 768),
    ("brown_leather", "leather", 512),
    ("velour_velvet", "velvet", 512),
    ("knitted_fleece", "knit", 512),
]


def convert_to_webp(src: str, dst: str, size: int, quality: int = 84) -> int:
    s = bpy.context.scene.render.image_settings
    s.file_format = "WEBP"
    s.color_mode = "RGB"
    s.quality = quality
    img = bpy.data.images.load(src)
    img.scale(size, size)
    img.save_render(dst)
    bpy.data.images.remove(img)
    return os.path.getsize(dst)


def main() -> None:
    common.ensure_dirs()
    manifest_path = os.path.join(PH_ROOT, "manifest.json")
    with open(manifest_path, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    report = {"textures": {}, "models": {}}

    for ph_id, out_prefix, res in TEXTURE_JOBS:
        entry = manifest["textures"].get(ph_id)
        if not entry:
            continue
        out_entry = {"originalBytes": 0, "optimizedBytes": 0, "files": {}}
        for map_key, suffix in (("Diffuse", "diff"), ("nor_gl", "nor"), ("Rough", "rough")):
            finfo = entry["files"].get(map_key)
            if not finfo:
                continue
            src = finfo["path"]
            dst = os.path.join(common.TEXTURES_DIR, f"{out_prefix}_{suffix}.webp")
            # Keep normal maps crisp (quality 90)
            q = 90 if suffix == "nor" else 84
            opt_bytes = convert_to_webp(src, dst, res, quality=q)
            out_entry["originalBytes"] += finfo["bytes"]
            out_entry["optimizedBytes"] += opt_bytes
            out_entry["files"][suffix] = {
                "path": dst,
                "origKB": round(finfo["bytes"] / 1024, 1),
                "optKB": round(opt_bytes / 1024, 1),
            }
            print(f"[PBR] {out_prefix}_{suffix}.webp: {finfo['bytes']/1024:.1f} KB -> {opt_bytes/1024:.1f} KB")
        report["textures"][ph_id] = out_entry

    # Inspect bounding boxes & face counts of downloaded Poly Haven CC0 3D models
    for mid, minfo in manifest["models"].items():
        common.clear_scene()
        bpy.ops.import_scene.gltf(filepath=minfo["gltfPath"])
        meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
        bb_min = Vector((1e9, 1e9, 1e9))
        bb_max = Vector((-1e9, -1e9, -1e9))
        tris = 0
        for o in meshes:
            tris += sum(max(0, len(p.vertices) - 2) for p in o.data.polygons)
            for corner in o.bound_box:
                wc = o.matrix_world @ Vector(corner)
                bb_min.x = min(bb_min.x, wc.x)
                bb_min.y = min(bb_min.y, wc.y)
                bb_min.z = min(bb_min.z, wc.z)
                bb_max.x = max(bb_max.x, wc.x)
                bb_max.y = max(bb_max.y, wc.y)
                bb_max.z = max(bb_max.z, wc.z)
        dims = bb_max - bb_min
        report["models"][mid] = {
            "meshes": [o.name for o in meshes],
            "tris": tris,
            "dims": [round(dims.x, 3), round(dims.y, 3), round(dims.z, 3)],
            "min": [round(bb_min.x, 3), round(bb_min.y, 3), round(bb_min.z, 3)],
            "max": [round(bb_max.x, 3), round(bb_max.y, 3), round(bb_max.z, 3)],
        }
        print(f"[ModelInspect] {mid}: tris={tris}, dims=({dims.x:.3f}, {dims.y:.3f}, {dims.z:.3f}), meshes={len(meshes)}")

    with open(os.path.join(PH_ROOT, "optimize_report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)


if __name__ == "__main__":
    main()
