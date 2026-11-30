"""Phase 0 Verification: Build a sculpted antique-gold fluted ornament in Blender 5.3,
save .blend, render Cycles preview, and export optimized GLB for Three.js verification."""
import math
import os
import sys
import bmesh
import bpy

sys.path.insert(0, os.path.dirname(__file__))
import common


def build_fluted_bauble() -> bpy.types.Object:
    # 1. Sculpted fluted heirloom glass/gold bauble body
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=48, v_segments=24, radius=0.14)
    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        r_xy = math.hypot(x, y)
        if r_xy > 1e-4:
            ang = math.atan2(y, x)
            lat = 1.0 - min(1.0, abs(z) / 0.14)
            # 16 crisp vertical Victorian flutes tapering cleanly toward poles
            flute = 1.0 + 0.052 * math.cos(16 * ang) * (lat ** 0.75)
            # Subtle heirloom finial taper at bottom pole
            if z < -0.06:
                flute *= 0.94 + 0.06 * ((z + 0.14) / 0.08)
            v.co.x *= flute
            v.co.y *= flute
            v.co.z *= 1.06

    mesh = bpy.data.meshes.new("FlutedBaubleMesh")
    bm.to_mesh(mesh)
    bm.free()

    body = bpy.data.objects.new("FlutedBaubleBody", mesh)
    bpy.context.scene.collection.objects.link(body)
    common.set_smooth(body)

    mat_gold = common.make_principled_material(
        "AntiqueFlutedGold",
        base_color=(0.76, 0.58, 0.28, 1.0),
        metallic=0.88,
        roughness=0.28,
        coat_weight=0.2,
    )
    body.data.materials.append(mat_gold)

    # 2. Scalloped antique brass crown cap + collar
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.036, depth=0.032, location=(0, 0, 0.155))
    cap = bpy.context.active_object
    cap.name = "BaubleCrownCap"
    common.set_smooth(cap)
    mat_brass = common.make_principled_material(
        "AgedBrassCap",
        base_color=(0.64, 0.48, 0.24, 1.0),
        metallic=0.92,
        roughness=0.36,
    )
    cap.data.materials.append(mat_brass)

    # 3. Delicate suspension eyelet ring
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.022,
        minor_radius=0.0045,
        major_segments=20,
        minor_segments=10,
        location=(0, 0, 0.186),
        rotation=(math.pi / 2, 0, 0),
    )
    ring = bpy.context.active_object
    ring.name = "BaubleEyelet"
    common.set_smooth(ring)
    ring.data.materials.append(mat_brass)

    # Parent under root empty
    root = bpy.data.objects.new("Phase0TestOrnament", None)
    bpy.context.scene.collection.objects.link(root)
    for child in (body, cap, ring):
        child.parent = root

    return root


def main() -> None:
    common.ensure_dirs()
    common.clear_scene()

    root = build_fluted_bauble()
    root.location = (0.0, 0.0, 0.18)

    # Save editable .blend source file
    blend_path = os.path.join(common.BLEND_DIR, "phase0_test_ornament.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    print(f"[Phase0] Saved .blend: {blend_path} ({os.path.getsize(blend_path)} bytes)")

    # Export GLB cleanly (before adding preview lights/camera)
    glb_path = os.path.join(common.MODELS_DIR, "phase0_test_ornament.glb")
    glb_size = common.export_glb(glb_path, selected_only=False)
    print(f"[Phase0] Exported GLB: {glb_path} ({glb_size} bytes)")

    # Render Cycles preview image for visual verification
    common.setup_studio_preview_render(
        cam_loc=(0.0, -0.62, 0.28),
        target=(0.0, 0.0, 0.2),
        lens=50.0,
        res_x=512,
        res_y=512,
        samples=24,
    )
    preview_path = os.path.join(common.PREVIEW_DIR, "phase0_blender_preview.png")
    bpy.context.scene.render.filepath = preview_path
    bpy.ops.render.render(write_still=True)
    print(f"[Phase0] Rendered Blender preview: {preview_path} ({os.path.getsize(preview_path)} bytes)")


if __name__ == "__main__":
    main()
