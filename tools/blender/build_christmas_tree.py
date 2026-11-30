"""Phase 1B: Build the complete Blender-crafted Hero Christmas Tree & Vintage Gifts Suite:
  1. tree_spruce_plume.glb      - Curved 3-fin 3D Norway spruce branchlet card (for crisp InstancedMesh foliage)
  2. tree_trunk_boughs.glb      - Gnarled bark trunk, curved drooping primary boughs & vintage scrolled iron stand
  3. tree_velvet_ribbons.glb    - Thick wrinkled burgundy velvet ribbon swags & sculpted multi-pleat folded bows
  4. tree_heirloom_ornaments.glb- Fluted gold / frosted champagne / blown burgundy glass baubles, Subsurf rocking horse,
                                  Victorian nutcracker, alpine timber cottages, filigree snowflakes, turned bells,
                                  scaled pinecones & beveled antique-gold star topper
  5. tree_vintage_gifts.glb     - 13 hand-wrapped slightly-creased vintage gifts (body + lid + pleated bow hierarchy)
                                  with embedded high-res botanical/velvet wrap textures & contact AO shadow

Also saves `assets-source/blender/christmas_tree_phase1.blend` and renders a Cycles preview
`scratch/phase1_tree_blender_preview.png` for intermediate visual verification!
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

# Shared envelope matching RealisticChristmasTree.tsx (Y-up in Three.js <-> Z-up in Blender!)
# Note: glTF exporter converts Blender (X, Y, Z) -> Three.js (X, Z, -Y).
# So in Blender: X = left/right, Z = height up, -Y = front facing camera (+Z in Three.js)!
TREE_BASE_Z = 0.56
TREE_TOP_Z = 3.12
TREE_H = TREE_TOP_Z - TREE_BASE_Z


def outer_radius_at_z(z: float) -> float:
    h = max(0.0, min(1.0, (z - TREE_BASE_Z) / TREE_H))
    return 1.14 * ((1.0 - h * 0.92) ** 0.86) + 0.055


def pos_on_tree(z: float, three_angle: float, r_offset: float = 0.0) -> Vector:
    """Converts Three.js (angle=0 at front +Z) into Blender coords (front = -Y, up = +Z)."""
    r = outer_radius_at_z(z) + r_offset
    tx = math.sin(three_angle) * r
    tz_three = math.cos(three_angle) * r
    # Three (tx, z, tz_three) -> Blender (tx, -tz_three, z)
    return Vector((tx, -tz_three, z))


def add_subsurf(obj: bpy.types.Object, levels: int = 1) -> None:
    mod = obj.modifiers.new("Subsurf", "SUBSURF")
    mod.levels = levels
    mod.render_levels = levels


def create_collection(name: str) -> bpy.types.Collection:
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    return col


def link_obj(obj: bpy.types.Object, col: bpy.types.Collection) -> bpy.types.Object:
    col.objects.link(obj)
    return obj


# =============================================================================
# 1. CURVED 3-FIN 3D NORWAY SPRUCE PLUME (InstancedMesh unit geometry)
# =============================================================================
def build_spruce_plume(col: bpy.types.Collection) -> bpy.types.Object:
    """Creates a lush 3D arched 3-card spruce bough plume (36 tris) mapped cleanly to
    our Blender-baked 3D spruce needle Albedo + Normal + Roughness atlas."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    # Three gracefully angled & arched spruce planes forming genuine 3D conifer volume (zero flat X-cards!)
    fin_specs = [
        # (roll_angle_rad, pitch_droop, width, length, z_lift)
        (0.0, 0.095, 0.31, 0.39, 0.0),
        (0.56, 0.075, 0.28, 0.36, 0.014),
        (-0.56, 0.075, 0.28, 0.36, 0.014),
    ]

    seg_v = 3
    for roll, droop, w, length, z_lift in fin_specs:
        cr = math.cos(roll)
        sr = math.sin(roll)
        grid = []
        for iv in range(seg_v + 1):
            v = iv / seg_v  # 0 base -> 1 tip (mapped along Blender +Z so up-axis alignment matches Three.js +Y!)
            row = []
            # Natural conifer frond arch
            arch = -droop * (v ** 1.7)
            for iu in range(3):
                u = iu / 2.0  # 0 left, 0.5 midrib, 1 right
                lx = (u - 0.5) * w * (0.98 - 0.12 * v)
                # Slight transverse V-cup along central shoot rib
                cup = abs(u - 0.5) * 0.042
                ly = arch - cup - z_lift
                # Roll around shoot axis (Z)
                rx = lx * cr - ly * sr
                ry = lx * sr + ly * cr
                rz = v * length
                vert = bm.verts.new((rx, ry, rz))
                row.append((vert, u, v))
            grid.append(row)

        for iv in range(seg_v):
            for iu in range(2):
                v00, u00, t00 = grid[iv][iu]
                v10, u10, t10 = grid[iv][iu + 1]
                v11, u11, t11 = grid[iv + 1][iu + 1]
                v01, u01, t01 = grid[iv + 1][iu]
                face = bm.faces.new((v00, v10, v11, v01))
                face.smooth = True
                for loop, (uu, vv) in zip(face.loops, ((u00, t00), (u10, t10), (u11, t11), (u01, t01))):
                    loop[uv_layer].uv = (uu, vv)

    mesh = bpy.data.meshes.new("SprucePlumeMesh")
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new("SprucePlumeUnit", mesh)
    link_obj(obj, col)
    common.set_smooth(obj)
    return obj


# =============================================================================
# 2. SCULPTED GNARLED TRUNK, CURVED DROOPING BOUGHS & SCROLLED IRON STAND
# =============================================================================
def build_trunk_and_boughs(col: bpy.types.Collection) -> list[bpy.types.Object]:
    rng = random.Random(301225)
    objs = []

    mat_bark = common.make_principled_material(
        "SpruceBarkWood", base_color=(0.11, 0.065, 0.038, 1.0), metallic=0.0, roughness=0.92
    )
    mat_iron = common.make_principled_material(
        "CastIronStand", base_color=(0.06, 0.055, 0.055, 1.0), metallic=0.72, roughness=0.52
    )

    # Gnarled slightly organic tapering trunk (Z = 0.05 .. 3.16)
    bm = bmesh.new()
    rings = 16
    sides = 12
    prev_ring = []
    for r_idx in range(rings + 1):
        t = r_idx / rings
        z = 0.06 + t * 3.10
        rad = (0.105 * ((1.0 - t * 0.86) ** 0.9) + 0.016)
        sway_x = math.sin(t * math.pi * 1.4) * 0.022
        sway_y = math.cos(t * math.pi * 1.1) * 0.016
        cur_ring = []
        for s in range(sides):
            ang = (2.0 * math.pi * s) / sides
            flute = 1.0 + (0.12 * (1.0 - t) * math.sin(5 * ang + t * 3.0))
            vx = sway_x + math.cos(ang) * rad * flute
            vy = sway_y + math.sin(ang) * rad * flute
            cur_ring.append(bm.verts.new((vx, vy, z)))
        if prev_ring:
            for s in range(sides):
                ns = (s + 1) % sides
                f = bm.faces.new((prev_ring[s], prev_ring[ns], cur_ring[ns], cur_ring[s]))
                f.smooth = True
        prev_ring = cur_ring

    # Add 14 whorls of naturally curved drooping 3D primary woody boughs
    tiers = 14
    for tier in range(tiers):
        hf = tier / (tiers - 1)
        z0 = TREE_BASE_Z + hf * TREE_H * 0.95
        target_r = max(0.09, outer_radius_at_z(z0) - 0.16)
        b_cnt = max(5, round(13 - hf * 7.2))
        ang_off = tier * 0.63 + rng.uniform(0.0, 0.28)
        for bi in range(b_cnt):
            ang = ang_off + (bi / b_cnt) * 2.0 * math.pi + rng.uniform(-0.18, 0.18)
            blen = target_r * rng.uniform(0.86, 1.08)
            droop = (0.12 + (1.0 - hf) * 0.18) * blen
            r_base = 0.021 * (1.0 - hf * 0.62)

            segs = 4
            b_prev = []
            for si in range(segs + 1):
                st = si / segs
                # Graceful downward bow with slight upturn right at growing tip!
                cur_r = 0.03 + blen * st
                cur_z = z0 - droop * math.sin(st * math.pi * 0.72) + (0.045 * (st ** 3) * blen)
                center = Vector((math.cos(ang) * cur_r, math.sin(ang) * cur_r, cur_z))
                sr = r_base * (1.0 - st * 0.74)
                tang = Vector((math.cos(ang), math.sin(ang), -0.25 + 0.3 * st)).normalized()
                side_v = Vector((-math.sin(ang), math.cos(ang), 0.0))
                up_v = side_v.cross(tang).normalized()
                ring = []
                for k in range(5):
                    ka = (2.0 * math.pi * k) / 5
                    p = center + (side_v * math.cos(ka) + up_v * math.sin(ka)) * sr
                    ring.append(bm.verts.new(p))
                if b_prev:
                    for k in range(5):
                        nk = (k + 1) % 5
                        f = bm.faces.new((b_prev[k], b_prev[nk], ring[nk], ring[k]))
                        f.smooth = True
                b_prev = ring

    mesh = bpy.data.meshes.new("TreeTrunkBoughsMesh")
    bm.to_mesh(mesh)
    bm.free()
    trunk_obj = bpy.data.objects.new("TreeTrunkAndBoughs", mesh)
    link_obj(trunk_obj, col)
    trunk_obj.data.materials.append(mat_bark)
    common.set_smooth(trunk_obj)
    objs.append(trunk_obj)

    # Vintage scrolled 4-leg cast-iron tree stand at base
    bm_s = bmesh.new()
    bmesh.ops.create_cone(
        bm_s, cap_ends=True, cap_tris=False, segments=16, radius1=0.19, radius2=0.125, depth=0.18,
        matrix=Matrix.Translation((0, 0, 0.09))
    )
    for leg in range(4):
        la = leg * (math.pi / 2) + math.pi / 4
        for step in range(5):
            t = step / 4.0
            rx = math.cos(la) * (0.14 + t * 0.24)
            ry = math.sin(la) * (0.14 + t * 0.24)
            rz = 0.14 * (1.0 - t) + 0.025 + math.sin(t * math.pi) * 0.03
            bmesh.ops.create_icosphere(
                bm_s, subdivisions=1, radius=0.024 * (1.0 - 0.25 * t),
                matrix=Matrix.Translation((rx, ry, rz))
            )
    s_mesh = bpy.data.meshes.new("CastIronStandMesh")
    bm_s.to_mesh(s_mesh)
    bm_s.free()
    stand_obj = bpy.data.objects.new("TreeCastIronStand", s_mesh)
    link_obj(stand_obj, col)
    stand_obj.data.materials.append(mat_iron)
    common.set_smooth(stand_obj)
    objs.append(stand_obj)

    return objs


# =============================================================================
# 3. BLENDER-SCULPTED BURGUNDY VELVET RIBBON SWAGS & PLEATED FOLDED BOWS
# =============================================================================
def build_velvet_ribbon_strip(
    name: str,
    pts: list[Vector],
    width: float,
    thickness: float,
    mat_velvet: bpy.types.Material,
    mat_trim: bpy.types.Material,
    col: bpy.types.Collection,
) -> bpy.types.Object:
    """Sculpts a genuine thick, gently gathered & softly creased burgundy velvet ribbon swag
    with subtle golden woven selvedge trim edges (ZERO flat tape look!)."""
    bm = bmesh.new()
    n_len = len(pts)
    n_w = 5  # cross-section subdivisions for organic velvet pillowing & center crease

    # Build top & bottom extruded surfaces
    top_grid = []
    bot_grid = []
    for i, pt in enumerate(pts):
        t = i / max(1, n_len - 1)
        if i == 0:
            tang = (pts[1] - pts[0]).normalized()
        elif i == n_len - 1:
            tang = (pts[-1] - pts[-2]).normalized()
        else:
            tang = (pts[i + 1] - pts[i - 1]).normalized()

        radial = Vector((pt.x, pt.y, 0.22)).normalized()
        binorm = tang.cross(radial).normalized()
        if binorm.length < 1e-4:
            binorm = Vector((0, 0, 1))

        # Organic cloth pinch/gather waves & slight twist along ribbon drape
        gather = 0.84 + 0.18 * math.sin(t * math.pi * 3.0 + 0.4)
        cur_w = width * gather
        twist = 0.24 * math.sin(t * math.pi * 4.0)
        b_rot = (binorm * math.cos(twist) + radial * math.sin(twist)).normalized()
        n_rot = tang.cross(b_rot).normalized()
        if n_rot.dot(radial) < 0:
            n_rot = -n_rot

        t_row = []
        b_row = []
        for j in range(n_w):
            u = (j / (n_w - 1)) - 0.5  # -0.5 .. +0.5
            # Soft pleated velvet cross-section wave + gentle ruffled wired edge
            pleat = math.cos(u * math.pi * 2.0) * 0.0085 + 0.004 * math.sin(t * 18.0 + u * 6.0)
            p_base = pt + b_rot * (u * cur_w) + n_rot * pleat
            t_row.append(bm.verts.new(p_base + n_rot * (thickness * 0.5)))
            b_row.append(bm.verts.new(p_base - n_rot * (thickness * 0.5)))
        top_grid.append(t_row)
        bot_grid.append(b_row)

    for i in range(n_len - 1):
        for j in range(n_w - 1):
            f1 = bm.faces.new((top_grid[i][j], top_grid[i + 1][j], top_grid[i + 1][j + 1], top_grid[i][j + 1]))
            f1.smooth = True
            f1.material_index = 0
            f2 = bm.faces.new((bot_grid[i][j + 1], bot_grid[i + 1][j + 1], bot_grid[i + 1][j], bot_grid[i][j]))
            f2.smooth = True
            f2.material_index = 0
        # Subtle fine antique-gold wired selvedge ONLY on the thin side edge thickness!
        fs1 = bm.faces.new((bot_grid[i][0], bot_grid[i + 1][0], top_grid[i + 1][0], top_grid[i][0]))
        fs1.material_index = 1
        fs2 = bm.faces.new((top_grid[i][-1], top_grid[i + 1][-1], bot_grid[i + 1][-1], bot_grid[i][-1]))
        fs2.material_index = 1

    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    link_obj(obj, col)
    obj.data.materials.append(mat_velvet)
    obj.data.materials.append(mat_trim)
    common.set_smooth(obj)
    return obj


def build_sculpted_velvet_bow(
    name: str,
    z: float,
    three_angle: float,
    scale: float,
    mat_velvet: bpy.types.Material,
    mat_trim: bpy.types.Material,
    col: bpy.types.Collection,
) -> bpy.types.Object:
    """Sculpts an authentic multi-pleat folded velvet ribbon bow (pinched knot, billowing folded
    cloth wings with organic sag, and undulating notched ribbon tails!)."""
    bm = bmesh.new()

    def add_folded_loop(side: float, y_off: float, tilt: float, loop_len: float, loop_h: float, rib_w: float):
        segs_u = 22
        segs_v = 5
        grid = []
        for iu in range(segs_u + 1):
            t = iu / segs_u  # 0 knot -> 0.5 outer folded arch -> 1.0 back into knot
            ang = t * 2.0 * math.pi
            # Teardrop pinched bow loop curve (pinched tight at knot, plump pillowy fold at outer ear!)
            sin_half = math.sin(t * math.pi)
            lx = side * (loop_len * (0.5 - 0.5 * math.cos(ang)) ** 0.72)
            # Soft gravity droop on the outer belly of the velvet loop
            lz = loop_h * math.sin(ang) * (0.55 + 0.45 * sin_half) - 0.022 * (sin_half ** 2)
            ly = -0.028 * sin_half + y_off

            # Ribbon pinches narrow right inside the knot & flares plushly at outer ear
            cur_w = rib_w * (0.34 + 0.66 * (sin_half ** 0.75))
            # Rotate loop slightly outward & down
            ct, st = math.cos(tilt * side), math.sin(tilt * side)
            rx = lx * ct - lz * st
            rz = lx * st + lz * ct

            row = []
            for iv in range(segs_v):
                v = (iv / (segs_v - 1)) - 0.5
                # Center longitudinal fabric pinch crease inside knot
                pleat_y = math.cos(v * math.pi * 2.0) * 0.008 * (1.0 - sin_half * 0.4)
                px = rx
                py = ly + v * cur_w * 0.35 + pleat_y
                pz = rz + v * cur_w * 0.88
                row.append(bm.verts.new((px, py, pz)))
            grid.append(row)

        for iu in range(segs_u):
            for iv in range(segs_v - 1):
                f = bm.faces.new((grid[iu][iv], grid[iu + 1][iv], grid[iu + 1][iv + 1], grid[iu][iv + 1]))
                f.smooth = True
                f.material_index = 0

    def add_ribbon_tail(side: float, length: float, rib_w: float):
        segs_u = 16
        segs_v = 5
        grid = []
        for iu in range(segs_u + 1):
            t = iu / segs_u
            # Natural fluttering S-curve cascade outward & downward
            tx = side * (0.015 + t * 0.095 + math.sin(t * math.pi * 1.4) * 0.018)
            tz = -0.015 - t * length
            ty = -0.018 - math.sin(t * math.pi * 1.6) * 0.024 - t * 0.02
            cur_w = rib_w * (0.48 + 0.58 * (t ** 0.6))
            row = []
            for iv in range(segs_v):
                v = (iv / (segs_v - 1)) - 0.5
                # Classic inverted V swallowtail notch at ribbon tip
                notch = (1.0 - abs(v) * 2.0) * 0.028 * (t ** 4)
                wave_y = math.cos(v * math.pi * 2.0) * 0.005
                row.append(bm.verts.new((tx + v * cur_w, ty + wave_y, tz + notch)))
            grid.append(row)

        for iu in range(segs_u):
            for iv in range(segs_v - 1):
                f = bm.faces.new((grid[iu][iv], grid[iu + 1][iv], grid[iu + 1][iv + 1], grid[iu][iv + 1]))
                f.smooth = True
                f.material_index = 0

    # Double-layer plush bow ears (main upper ears + subtle lower secondary ears)
    add_folded_loop(-1.0, 0.0, 0.16, 0.125, 0.056, 0.058)
    add_folded_loop(+1.0, 0.0, 0.16, 0.125, 0.056, 0.058)
    add_folded_loop(-1.0, -0.008, -0.26, 0.098, 0.044, 0.048)
    add_folded_loop(+1.0, -0.008, -0.26, 0.098, 0.044, 0.048)

    # Flowing notched ribbon tails
    add_ribbon_tail(-1.0, 0.24, 0.056)
    add_ribbon_tail(+1.0, 0.27, 0.056)

    # Wrapped pleated velvet center knot pillow
    bmesh.ops.create_uvsphere(
        bm, u_segments=14, v_segments=10, radius=0.028,
        matrix=Matrix.Translation((0, -0.022, 0.0)) @ Matrix.Diagonal((0.95, 0.8, 1.12, 1.0))
    )

    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    link_obj(obj, col)
    obj.data.materials.append(mat_velvet)
    obj.data.materials.append(mat_trim)
    common.set_smooth(obj)

    # Give cloth realistic velvet thickness via Solidify modifier!
    sol = obj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.0045
    sol.offset = 0.0

    obj.location = pos_on_tree(z, three_angle, r_offset=0.058)
    obj.rotation_euler = Euler((0.08, 0.0, three_angle), "XYZ")
    obj.scale = (scale, scale, scale)
    return obj


def build_all_ribbons(col: bpy.types.Collection) -> list[bpy.types.Object]:
    mat_velvet = common.make_principled_material(
        "BurgundyVelvetRibbon",
        base_color=(0.24, 0.022, 0.042, 1.0),
        metallic=0.02,
        roughness=0.82,
        sheen_weight=0.92,
        sheen_tint=(0.68, 0.16, 0.22, 1.0),
    )
    mat_trim = common.make_principled_material(
        "VelvetGoldSelvedge",
        base_color=(0.56, 0.38, 0.16, 1.0),
        metallic=0.65,
        roughness=0.38,
    )

    objs = []
    swag_specs = [
        ("RibbonSwag_Upper", 2.68, 2.34, -0.78, 0.88, 0.15, 0.072),
        ("RibbonSwag_UpperMid", 2.24, 1.80, 0.96, -0.96, 0.18, 0.084),
        ("RibbonSwag_MidHero", 1.72, 1.26, -1.04, 1.02, 0.22, 0.092),
        ("RibbonSwag_LowerSkirt", 1.15, 0.86, 1.12, -1.16, 0.16, 0.094),
        ("RibbonSwag_SideRight", 2.12, 1.56, 0.90, 2.70, 0.18, 0.078),
        ("RibbonSwag_SideLeft", 1.42, 0.96, -0.98, -2.75, 0.18, 0.080),
    ]

    for name, z0, z1, a0, a1, dip, w in swag_specs:
        pts = []
        steps = 44
        for i in range(steps + 1):
            t = i / steps
            ang = a0 + (a1 - a0) * t
            z = z0 + (z1 - z0) * t - math.sin(t * math.pi) * dip
            # Organic tuck in and out among spruce branch tips
            r_off = 0.044 + 0.028 * math.sin(t * math.pi * 3.0)
            pts.append(pos_on_tree(z, ang, r_off))
        objs.append(build_velvet_ribbon_strip(name, pts, w, 0.0045, mat_velvet, mat_trim, col))

    bow_specs = [
        ("VelvetBow_UpperLeft", 2.58, -0.38, 0.96),
        ("VelvetBow_MidLeftHero", 1.76, -0.44, 1.16),
        ("VelvetBow_MidRight", 1.58, 0.42, 0.92),
        ("VelvetBow_UpperRight", 2.18, 0.56, 0.88),
        ("VelvetBow_LowerLeft", 1.08, -0.68, 0.94),
        ("VelvetBow_LowerRight", 1.06, 0.62, 0.88),
    ]
    for name, bz, bang, bsc in bow_specs:
        objs.append(build_sculpted_velvet_bow(name, bz, bang, bsc, mat_velvet, mat_trim, col))

    return objs


# =============================================================================
# 4. BLENDER-SCULPTED HEIRLOOM ORNAMENTS (Diverse materials + Subsurf figurines!)
# =============================================================================
def build_fluted_bauble_mesh(name: str, style: str = "fluted") -> bpy.types.Mesh:
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=28, v_segments=16, radius=1.0)
    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        r_xy = math.hypot(x, y)
        if r_xy > 1e-4:
            ang = math.atan2(y, x)
            lat = max(0.0, 1.0 - abs(z))
            if style == "fluted":
                flute = 1.0 + 0.055 * math.cos(14 * ang) * (lat ** 0.75)
                v.co.x *= flute
                v.co.y *= flute
                v.co.z *= 1.06
            elif style == "frosted_onion":
                # Refined antique satin champagne finial sphere
                rib = 1.0 + 0.025 * math.cos(12 * ang) * lat
                bulge = 1.0 + 0.06 * math.exp(-((z + 0.12) ** 2) * 4.5)
                if z < -0.62:
                    t = (-z - 0.62) / 0.38
                    bulge *= (1.0 - 0.38 * (t ** 1.4))
                v.co.x *= rib * bulge
                v.co.y *= rib * bulge
                v.co.z *= 1.12
            else:
                # Blown glass with subtle organic equatorial dimple band
                dimple = 1.0 - 0.025 * math.exp(-((z * 4.5) ** 2))
                v.co.x *= dimple
                v.co.y *= dimple

    # Add crown cap + suspension eyelet directly into bauble mesh (material slot 1 = brass cap)
    cap_res = bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=14, radius1=0.26, radius2=0.23, depth=0.22,
        matrix=Matrix.Translation((0, 0, 1.08))
    )
    for vert in cap_res["verts"]:
        for f in vert.link_faces:
            f.material_index = 1

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()
    return mesh


def build_rocking_horse(col: bpy.types.Collection, z: float, three_angle: float) -> bpy.types.Object:
    """Subsurf carved European wooden rocking horse heirloom ornament."""
    mat_oak = common.make_principled_material(
        "CarvedOakWood", base_color=(0.58, 0.40, 0.24, 1.0), metallic=0.02, roughness=0.48
    )
    mat_saddle = common.make_principled_material(
        "HorseVelvetSaddle", base_color=(0.36, 0.05, 0.08, 1.0), metallic=0.02, roughness=0.78
    )
    mat_gold = common.make_principled_material(
        "HorseBrassTrim", base_color=(0.74, 0.56, 0.26, 1.0), metallic=0.86, roughness=0.28
    )

    bm = bmesh.new()

    def add_part(prim_fn, mat_idx=0, matrix=Matrix.Identity(4), **kwargs):
        res = prim_fn(bm, matrix=matrix, **kwargs)
        for v in res["verts"]:
            for f in v.link_faces:
                f.material_index = mat_idx
                f.smooth = True

    # Curved carved oak rocker blades (twin side rockers + cross stretchers)
    for sy in (-0.018, 0.018):
        segs = 14
        prev = None
        for i in range(segs + 1):
            t = (i / segs) - 0.5
            rx = t * 0.24
            rz = -0.075 + 0.068 * (t * 2.0) ** 2
            mat = Matrix.Translation((rx, sy, rz)) @ Matrix.Rotation(t * 0.7, 4, "Y") @ Matrix.Diagonal((0.022, 0.008, 0.012, 1.0))
            add_part(bmesh.ops.create_cube, 0, mat, size=1.0)

    # Carved wooden horse body (smooth barrel torso + chest + haunch)
    add_part(bmesh.ops.create_uvsphere, 0, Matrix.Translation((0.0, 0.0, 0.024)) @ Matrix.Diagonal((0.068, 0.026, 0.032, 1.0)), u_segments=14, v_segments=10, radius=1.0)
    add_part(bmesh.ops.create_uvsphere, 0, Matrix.Translation((-0.045, 0.0, 0.034)) @ Matrix.Diagonal((0.034, 0.025, 0.030, 1.0)), u_segments=12, v_segments=8, radius=1.0)
    add_part(bmesh.ops.create_uvsphere, 0, Matrix.Translation((0.048, 0.0, 0.028)) @ Matrix.Diagonal((0.032, 0.025, 0.029, 1.0)), u_segments=12, v_segments=8, radius=1.0)

    # Arched neck, sculpted head, ears & mane crest
    add_part(
        bmesh.ops.create_cone, 0,
        Matrix.Translation((-0.064, 0.0, 0.074)) @ Matrix.Rotation(-0.42, 4, "Y"),
        cap_ends=True, segments=10, radius1=0.021, radius2=0.015, depth=0.075
    )
    add_part(
        bmesh.ops.create_uvsphere, 0,
        Matrix.Translation((-0.092, 0.0, 0.104)) @ Matrix.Rotation(0.45, 4, "Y") @ Matrix.Diagonal((0.032, 0.016, 0.017, 1.0)),
        u_segments=12, v_segments=8, radius=1.0
    )
    # Ears
    for sy in (-0.009, 0.009):
        add_part(bmesh.ops.create_cone, 0, Matrix.Translation((-0.074, sy, 0.125)), cap_ends=True, segments=6, radius1=0.006, radius2=0.001, depth=0.022)
    # Flowing carved tail
    add_part(
        bmesh.ops.create_cone, 0,
        Matrix.Translation((0.082, 0.0, 0.012)) @ Matrix.Rotation(0.72, 4, "Y"),
        cap_ends=True, segments=8, radius1=0.016, radius2=0.004, depth=0.068
    )

    # Four angled carved legs meeting twin rockers
    for lx, sy, tilt in ((-0.055, -0.016, 0.34), (-0.055, 0.016, 0.34), (0.055, -0.016, -0.34), (0.055, 0.016, -0.34)):
        add_part(
            bmesh.ops.create_cone, 0,
            Matrix.Translation((lx, sy, -0.022)) @ Matrix.Rotation(tilt, 4, "Y"),
            cap_ends=True, segments=8, radius1=0.008, radius2=0.011, depth=0.092
        )

    # Burgundy velvet saddle blanket & antique brass stirrup accent
    add_part(
        bmesh.ops.create_cube, 1,
        Matrix.Translation((0.0, 0.0, 0.044)) @ Matrix.Diagonal((0.056, 0.056, 0.024, 1.0)), size=1.0
    )
    add_part(
        bmesh.ops.create_uvsphere, 2,
        Matrix.Translation((-0.098, 0.0, 0.096)) @ Matrix.Diagonal((0.012, 0.018, 0.012, 1.0)),
        u_segments=8, v_segments=6, radius=1.0
    )

    mesh = bpy.data.meshes.new("RockingHorseMesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("HeirloomRockingHorse", mesh)
    link_obj(obj, col)
    obj.data.materials.append(mat_oak)
    obj.data.materials.append(mat_saddle)
    obj.data.materials.append(mat_gold)
    add_subsurf(obj, 1)
    common.set_smooth(obj)

    obj.location = pos_on_tree(z, three_angle, r_offset=0.095)
    obj.rotation_euler = Euler((0.04, 0.0, three_angle * 0.75), "XYZ")
    obj.scale = (1.35, 1.35, 1.35)
    return obj


def build_nutcracker(col: bpy.types.Collection, z: float, three_angle: float) -> bpy.types.Object:
    """Sculpted Victorian Nutcracker Soldier ornament with shako hat, beard, gold braids & boots."""
    mat_red = common.make_principled_material("NutcrackerTunic", base_color=(0.48, 0.055, 0.08, 1.0), roughness=0.46)
    mat_black = common.make_principled_material("NutcrackerShako", base_color=(0.04, 0.038, 0.042, 1.0), roughness=0.52)
    mat_gold = common.make_principled_material("NutcrackerBrass", base_color=(0.78, 0.60, 0.28, 1.0), metallic=0.86, roughness=0.25)
    mat_skin = common.make_principled_material("NutcrackerFace", base_color=(0.82, 0.62, 0.45, 1.0), roughness=0.55)
    mat_beard = common.make_principled_material("NutcrackerBeard", base_color=(0.90, 0.87, 0.82, 1.0), roughness=0.88)

    bm = bmesh.new()

    def add_part(prim_fn, mat_idx, mat4, **kwargs):
        res = prim_fn(bm, matrix=mat4, **kwargs)
        for v in res["verts"]:
            for f in v.link_faces:
                f.material_index = mat_idx
                f.smooth = True

    # Brass stepped pedestal
    add_part(bmesh.ops.create_cone, 2, Matrix.Translation((0, 0, -0.125)), cap_ends=True, segments=16, radius1=0.044, radius2=0.038, depth=0.022)
    # Boots & legs
    for sx in (-0.017, 0.017):
        add_part(bmesh.ops.create_cone, 1, Matrix.Translation((sx, 0, -0.078)), cap_ends=True, segments=10, radius1=0.013, radius2=0.012, depth=0.076)
        add_part(bmesh.ops.create_uvsphere, 1, Matrix.Translation((sx, -0.008, -0.108)) @ Matrix.Diagonal((0.013, 0.02, 0.01, 1.0)), u_segments=8, v_segments=6, radius=1.0)
    # Red ceremonial tunic + flared coat skirt
    add_part(bmesh.ops.create_cone, 0, Matrix.Translation((0, 0, -0.006)), cap_ends=True, segments=16, radius1=0.037, radius2=0.030, depth=0.088)
    # Gold belt + buckle + 3 chest braid bars + shoulder epaulettes
    add_part(bmesh.ops.create_cone, 2, Matrix.Translation((0, 0, -0.026)), cap_ends=True, segments=16, radius1=0.036, radius2=0.036, depth=0.012)
    for bz in (-0.004, 0.012, 0.026):
        add_part(bmesh.ops.create_cube, 2, Matrix.Translation((0, -0.032, bz)) @ Matrix.Diagonal((0.038, 0.006, 0.006, 1.0)), size=1.0)
    for sx in (-0.038, 0.038):
        add_part(bmesh.ops.create_cone, 0, Matrix.Translation((sx, 0, 0.004)), cap_ends=True, segments=10, radius1=0.010, radius2=0.012, depth=0.068)
        add_part(bmesh.ops.create_uvsphere, 2, Matrix.Translation((sx, 0, 0.038)) @ Matrix.Diagonal((0.016, 0.015, 0.010, 1.0)), u_segments=8, v_segments=6, radius=1.0)
    # Head, sculpted nose, curled white mustache & flowing beard
    add_part(bmesh.ops.create_uvsphere, 3, Matrix.Translation((0, 0, 0.058)), u_segments=14, v_segments=10, radius=0.027)
    add_part(bmesh.ops.create_cone, 4, Matrix.Translation((0, -0.025, 0.034)) @ Matrix.Rotation(math.pi, 4, "X"), cap_ends=True, segments=10, radius1=0.019, radius2=0.003, depth=0.044)
    add_part(bmesh.ops.create_uvsphere, 4, Matrix.Translation((0, -0.028, 0.049)) @ Matrix.Diagonal((0.024, 0.008, 0.007, 1.0)), u_segments=10, v_segments=6, radius=1.0)
    # Tall Victorian shako hat with gold crest & brim
    add_part(bmesh.ops.create_cone, 1, Matrix.Translation((0, 0, 0.104)), cap_ends=True, segments=16, radius1=0.026, radius2=0.031, depth=0.062)
    add_part(bmesh.ops.create_cone, 2, Matrix.Translation((0, 0, 0.078)), cap_ends=True, segments=16, radius1=0.029, radius2=0.028, depth=0.01)
    add_part(bmesh.ops.create_uvsphere, 2, Matrix.Translation((0, -0.028, 0.112)) @ Matrix.Diagonal((0.012, 0.006, 0.018, 1.0)), u_segments=8, v_segments=6, radius=1.0)

    mesh = bpy.data.meshes.new("NutcrackerMesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("HeirloomNutcracker", mesh)
    link_obj(obj, col)
    for m in (mat_red, mat_black, mat_gold, mat_skin, mat_beard):
        obj.data.materials.append(m)
    common.set_smooth(obj)

    obj.location = pos_on_tree(z, three_angle, r_offset=0.095)
    obj.rotation_euler = Euler((0.0, 0.0, three_angle * 0.7), "XYZ")
    obj.scale = (1.35, 1.35, 1.35)
    return obj


def build_mini_alpine_cottage(name: str, col: bpy.types.Collection, z: float, three_angle: float, scale: float) -> bpy.types.Object:
    """Miniature timber Christmas cottage ornament with thick snowy gable roof, chimney & warm lit windows."""
    mat_wood = common.make_principled_material("MiniCottageTimber", base_color=(0.34, 0.20, 0.11, 1.0), roughness=0.82)
    mat_snow = common.make_principled_material("MiniCottageSnow", base_color=(0.88, 0.85, 0.78, 1.0), roughness=0.90)
    mat_glow = common.make_principled_material(
        "MiniCottageGlow", base_color=(1.0, 0.85, 0.52, 1.0), roughness=0.3,
        emission_color=(1.0, 0.72, 0.30, 1.0), emission_strength=2.2
    )
    mat_brass = common.make_principled_material("MiniCottageBrass", base_color=(0.74, 0.56, 0.26, 1.0), metallic=0.86, roughness=0.28)

    bm = bmesh.new()

    def add_part(prim_fn, mat_idx, mat4, **kwargs):
        res = prim_fn(bm, matrix=mat4, **kwargs)
        for v in res["verts"]:
            for f in v.link_faces:
                f.material_index = mat_idx

    # Timber log cabin body + overhanging upper gable
    add_part(bmesh.ops.create_cube, 0, Matrix.Diagonal((0.115, 0.105, 0.10, 1.0)), size=1.0)
    # Steep A-frame thick snowy roof slabs
    add_part(bmesh.ops.create_cube, 1, Matrix.Translation((-0.044, 0, 0.084)) @ Matrix.Rotation(-0.68, 4, "Y") @ Matrix.Diagonal((0.115, 0.135, 0.018, 1.0)), size=1.0)
    add_part(bmesh.ops.create_cube, 1, Matrix.Translation((0.044, 0, 0.084)) @ Matrix.Rotation(0.68, 4, "Y") @ Matrix.Diagonal((0.115, 0.135, 0.018, 1.0)), size=1.0)
    # Ridge cap & stone chimney
    add_part(bmesh.ops.create_cube, 1, Matrix.Translation((0, 0, 0.122)) @ Matrix.Diagonal((0.024, 0.138, 0.02, 1.0)), size=1.0)
    add_part(bmesh.ops.create_cube, 0, Matrix.Translation((0.032, 0.015, 0.128)) @ Matrix.Diagonal((0.022, 0.022, 0.048, 1.0)), size=1.0)
    # Warm glowing recessed windows & arched doorway (on -Y front face!)
    add_part(bmesh.ops.create_cube, 2, Matrix.Translation((-0.028, -0.054, 0.012)) @ Matrix.Diagonal((0.026, 0.005, 0.028, 1.0)), size=1.0)
    add_part(bmesh.ops.create_cube, 2, Matrix.Translation((0.028, -0.054, 0.012)) @ Matrix.Diagonal((0.026, 0.005, 0.028, 1.0)), size=1.0)
    add_part(bmesh.ops.create_cube, 2, Matrix.Translation((0.0, -0.054, -0.022)) @ Matrix.Diagonal((0.024, 0.005, 0.044, 1.0)), size=1.0)
    # Hanging eyelet
    add_part(bmesh.ops.create_cone, 3, Matrix.Translation((0, 0, 0.145)), cap_ends=True, segments=10, radius1=0.010, radius2=0.006, depth=0.025)

    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    link_obj(obj, col)
    for m in (mat_wood, mat_snow, mat_glow, mat_brass):
        obj.data.materials.append(m)

    obj.location = pos_on_tree(z, three_angle, r_offset=0.088)
    obj.rotation_euler = Euler((0.0, 0.0, three_angle * 0.85), "XYZ")
    obj.scale = (scale, scale, scale)
    return obj


def build_filigree_snowflake_mesh() -> bpy.types.Mesh:
    """Delicate 6-armed dendritic crystalline filigree snowflake pendant."""
    bm = bmesh.new()
    for i in range(6):
        ang = i * (math.pi / 3.0)
        rot = Matrix.Rotation(ang, 4, "Y")
        # Main crystal arm (in X-Z plane facing -Y)
        bmesh.ops.create_cube(bm, size=1.0, matrix=rot @ Matrix.Translation((0, 0, 0.036)) @ Matrix.Diagonal((0.006, 0.0045, 0.072, 1.0)))
        # Two dendritic side spurs along each arm
        for sz, slen in ((0.034, 0.024), (0.054, 0.018)):
            for side in (-1, 1):
                m = rot @ Matrix.Translation((0, 0, sz)) @ Matrix.Rotation(side * 0.72, 4, "Y") @ Matrix.Translation((0, 0, slen * 0.5)) @ Matrix.Diagonal((0.0045, 0.004, slen, 1.0))
                bmesh.ops.create_cube(bm, size=1.0, matrix=m)
    bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=6, radius=0.014)
    mesh = bpy.data.meshes.new("FiligreeSnowflakeMesh")
    bm.to_mesh(mesh)
    bm.free()
    return mesh


def build_turned_bell_mesh() -> bpy.types.Mesh:
    """Lathe-turned classic Victorian brass bell with flared lip & inner clapper."""
    bm = bmesh.new()
    profile = [
        (0.005, 0.042),
        (0.014, 0.036),
        (0.020, 0.020),
        (0.026, -0.004),
        (0.038, -0.026),
        (0.043, -0.032),
        (0.036, -0.032),
        (0.022, -0.004),
    ]
    segs = 16
    rings = []
    for rad, pz in profile:
        ring = [bm.verts.new((math.cos(2 * math.pi * k / segs) * rad, math.sin(2 * math.pi * k / segs) * rad, pz)) for k in range(segs)]
        rings.append(ring)
    for r_idx in range(len(rings) - 1):
        for k in range(segs):
            nk = (k + 1) % segs
            f = bm.faces.new((rings[r_idx][k], rings[r_idx][nk], rings[r_idx + 1][nk], rings[r_idx + 1][k]))
            f.smooth = True
    bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=6, radius=0.010, matrix=Matrix.Translation((0, 0, -0.032)))
    mesh = bpy.data.meshes.new("TurnedBrassBellMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()
    return mesh


def build_scaled_pinecone_mesh() -> bpy.types.Mesh:
    """Layered natural overlapping conifer pinecone scales."""
    bm = bmesh.new()
    golden = 2.399963
    total = 28
    for i in range(total):
        t = i / (total - 1)
        z = -0.042 + t * 0.084
        r = 0.028 * math.sin(t * math.pi * 0.88 + 0.14)
        ang = i * golden
        mat = (
            Matrix.Translation((math.cos(ang) * r, math.sin(ang) * r, z))
            @ Matrix.Rotation(ang, 4, "Z")
            @ Matrix.Rotation(0.55 - 0.25 * t, 4, "Y")
            @ Matrix.Diagonal((0.016, 0.011, 0.007, 1.0))
        )
        bmesh.ops.create_uvsphere(bm, u_segments=6, v_segments=4, radius=1.0, matrix=mat)
    mesh = bpy.data.meshes.new("ScaledPineconeMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()
    return mesh


def build_star_topper(col: bpy.types.Collection) -> bpy.types.Object:
    """Refined beveled double-star antique gold metal topper (controlled warm glow, NO blowout!)."""
    mat_gold = common.make_principled_material(
        "StarTopperAntiqueGold",
        base_color=(0.82, 0.65, 0.34, 1.0),
        metallic=0.88,
        roughness=0.24,
        emission_color=(0.96, 0.74, 0.36, 1.0),
        emission_strength=0.42,  # Subtle warm gleam — NOT overexposed white!
    )
    mat_brass = common.make_principled_material(
        "StarTopperStem", base_color=(0.68, 0.50, 0.24, 1.0), metallic=0.90, roughness=0.30
    )

    bm = bmesh.new()

    def add_star_layer(outer_r, inner_r, peak_y, rot_offset=0.0):
        ring_v = []
        for i in range(10):
            r = outer_r if i % 2 == 0 else inner_r
            ang = i * math.pi / 5.0 + math.pi / 2.0 + rot_offset
            ring_v.append(bm.verts.new((math.cos(ang) * r, 0.0, math.sin(ang) * r)))
        front = bm.verts.new((0.0, -peak_y, 0.0))
        back = bm.verts.new((0.0, peak_y, 0.0))
        for i in range(10):
            ni = (i + 1) % 10
            bm.faces.new((front, ring_v[i], ring_v[ni]))
            bm.faces.new((back, ring_v[ni], ring_v[i]))

    # Primary crisp 5-point faceted star + recessed secondary delicate 5-point starburst ray accent
    add_star_layer(0.24, 0.092, 0.068, 0.0)
    add_star_layer(0.14, 0.062, 0.044, math.pi / 5.0)

    # Turned brass spiral coil stem below star
    stem_res = bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=12, radius1=0.024, radius2=0.012, depth=0.14,
        matrix=Matrix.Translation((0, 0, -0.20))
    )
    for v in stem_res["verts"]:
        for f in v.link_faces:
            f.material_index = 1

    mesh = bpy.data.meshes.new("StarTopperMesh")
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new("TreeStarTopper", mesh)
    link_obj(obj, col)
    obj.data.materials.append(mat_gold)
    obj.data.materials.append(mat_brass)
    obj.location = (0.0, 0.0, 3.32)
    return obj


def build_all_ornaments(col: bpy.types.Collection) -> list[bpy.types.Object]:
    rng = random.Random(251228)
    objs = []

    # 3 genuinely distinct antique bauble materials (NO identical shiny plastic!)
    mat_gold_fluted = common.make_principled_material(
        "AntiqueFlutedGold", base_color=(0.74, 0.55, 0.25, 1.0), metallic=0.84, roughness=0.32
    )
    mat_frosted_champ = common.make_principled_material(
        "FrostedChampagneBauble", base_color=(0.68, 0.52, 0.30, 1.0), metallic=0.58, roughness=0.52
    )
    mat_burgundy_glass = common.make_principled_material(
        "BlownBurgundyGlass", base_color=(0.30, 0.022, 0.044, 1.0), metallic=0.14, roughness=0.22, coat_weight=0.65, coat_roughness=0.16
    )
    mat_brass_cap = common.make_principled_material(
        "AgedBrassCap", base_color=(0.64, 0.48, 0.23, 1.0), metallic=0.90, roughness=0.34
    )
    mat_snow_filigree = common.make_principled_material(
        "IvoryGoldSnowflake", base_color=(0.90, 0.82, 0.66, 1.0), metallic=0.58, roughness=0.34,
        emission_color=(0.85, 0.72, 0.48, 1.0), emission_strength=0.12
    )
    mat_pinecone = common.make_principled_material(
        "NaturalPinecone", base_color=(0.24, 0.13, 0.075, 1.0), metallic=0.0, roughness=0.92
    )

    m_fluted = build_fluted_bauble_mesh("BaubleFlutedMesh", "fluted")
    m_fluted.materials.append(mat_gold_fluted)
    m_fluted.materials.append(mat_brass_cap)

    m_frosted = build_fluted_bauble_mesh("BaubleFrostedMesh", "frosted_onion")
    m_frosted.materials.append(mat_frosted_champ)
    m_frosted.materials.append(mat_brass_cap)

    m_burgundy = build_fluted_bauble_mesh("BaubleBurgundyMesh", "glass")
    m_burgundy.materials.append(mat_burgundy_glass)
    m_burgundy.materials.append(mat_brass_cap)

    m_snow = build_filigree_snowflake_mesh()
    m_snow.materials.append(mat_snow_filigree)

    m_bell = build_turned_bell_mesh()
    m_bell.materials.append(mat_brass_cap)

    m_cone = build_scaled_pinecone_mesh()
    m_cone.materials.append(mat_pinecone)

    # Curated front hero baubles (balanced mix of antique fluted gold, frosted champagne & deep blown burgundy)
    hero_baubles = [
        (2.48, 0.14, 0.072, m_fluted),
        (2.26, -0.64, 0.078, m_burgundy),
        (2.12, 0.64, 0.075, m_burgundy),
        (1.96, -0.18, 0.080, m_frosted),
        (1.72, 0.22, 0.084, m_fluted),
        (1.52, -0.58, 0.084, m_burgundy),
        (1.48, -0.16, 0.086, m_fluted),
        (1.34, 0.08, 0.088, m_frosted),
        (1.18, 0.78, 0.080, m_burgundy),
        (0.98, 0.34, 0.090, m_fluted),
        (0.92, -0.84, 0.082, m_burgundy),
        (0.86, 0.88, 0.082, m_burgundy),
    ]
    for idx, (bz, bang, brad, mesh_ref) in enumerate(hero_baubles):
        o = bpy.data.objects.new(f"HeroBauble_{idx+1}", mesh_ref)
        link_obj(o, col)
        o.location = pos_on_tree(bz, bang, r_offset=0.055)
        o.scale = (brad, brad, brad)
        objs.append(o)

    # Secondary ambient baubles, turned brass bells & natural scaled pinecones around full tree
    for idx in range(56):
        hf = 0.08 + rng.random() * 0.82
        bz = TREE_BASE_Z + hf * TREE_H
        bang = rng.uniform(-math.pi, math.pi)
        pick = rng.random()
        if pick < 0.25:
            mesh_ref, sc = m_fluted, rng.uniform(0.052, 0.072)
        elif pick < 0.44:
            mesh_ref, sc = m_frosted, rng.uniform(0.050, 0.068)
        elif pick < 0.68:
            mesh_ref, sc = m_burgundy, rng.uniform(0.054, 0.074)
        elif pick < 0.84:
            mesh_ref, sc = m_bell, rng.uniform(0.95, 1.25)
        else:
            mesh_ref, sc = m_cone, rng.uniform(0.95, 1.32)

        o = bpy.data.objects.new(f"TreeOrnament_{idx+1}", mesh_ref)
        link_obj(o, col)
        o.location = pos_on_tree(bz, bang, r_offset=0.036)
        o.rotation_euler = Euler((rng.uniform(-0.18, 0.18), rng.uniform(-0.18, 0.18), bang), "XYZ")
        o.scale = (sc, sc, sc)
        objs.append(o)

    # Filigree 3D snowflake pendants
    for idx, (sz, sang, ssc) in enumerate([
        (2.64, 0.34, 0.96),
        (1.96, -0.56, 1.18),
        (2.36, 0.58, 1.06),
        (1.12, -0.78, 1.22),
        (1.22, 0.86, 1.12),
    ]):
        o = bpy.data.objects.new(f"Snowflake_{idx+1}", m_snow)
        link_obj(o, col)
        o.location = pos_on_tree(sz, sang, r_offset=0.078)
        o.rotation_euler = Euler((0.08, 0.0, sang), "XYZ")
        o.scale = (ssc, ssc, ssc)
        objs.append(o)

    # Hero Subsurf handcrafted figurines & beveled antique gold star topper!
    objs.append(build_rocking_horse(col, 1.86, 0.34))
    objs.append(build_nutcracker(col, 1.36, 0.56))
    objs.append(build_mini_alpine_cottage("MiniCottage_Upper", col, 2.24, -0.28, 1.20))
    objs.append(build_mini_alpine_cottage("MiniCottage_Lower", col, 1.00, -0.34, 1.26))
    objs.append(build_star_topper(col))

    return objs


# =============================================================================
# 5. BLENDER-SCULPTED VINTAGE GIFT BOXES (Body + Lid + Pleated Bow Hierarchy!)
# =============================================================================
def create_gift_wrap_image(name: str, style: str, res: int = 512) -> bpy.types.Image:
    """Generates rich seamless antique paper/botanical/velvet wrap textures packed into GLB as WebP."""
    img = bpy.data.images.new(name, width=res, height=res, alpha=False)
    rng = random.Random(101 if style == "kraft" else 202 if style == "forest" else 303)
    pixels = [0.0] * (res * res * 4)

    if style == "kraft":
        bg = (0.64, 0.48, 0.30)
        motif = (0.28, 0.17, 0.09)
        gold = (0.86, 0.72, 0.46)
    elif style == "forest":
        bg = (0.085, 0.21, 0.145)
        motif = (0.68, 0.53, 0.28)
        gold = (0.84, 0.70, 0.42)
    else:
        bg = (0.34, 0.065, 0.105)
        motif = (0.48, 0.22, 0.20)
        gold = (0.62, 0.46, 0.26)

    cell = 64
    for y in range(res):
        for x in range(res):
            grain = (rng.random() - 0.5) * 0.032
            # Subtle linen paper crosshatch
            weave = 0.012 if ((x % 4 == 0) or (y % 4 == 0)) else 0.0
            r = bg[0] + grain + weave
            g = bg[1] + grain * 0.85 + weave * 0.8
            b = bg[2] + grain * 0.7 + weave * 0.6

            # Botanical star/holly diamond print pattern
            row_id = y // cell
            cx = (x + (row_id % 2) * (cell // 2)) % cell - cell * 0.5
            cy = (y % cell) - cell * 0.5
            dist = math.hypot(cx, cy)
            ang = math.atan2(cy, cx)
            if style == "burgundy":
                # Subtle velvet damask diamond trellis
                dm = abs(cx) + abs(cy)
                if abs(dm - 22.0) < 1.6:
                    r = r * 0.65 + gold[0] * 0.35
                    g = g * 0.65 + gold[1] * 0.35
                    b = b * 0.65 + gold[2] * 0.35
                elif dist < 3.6:
                    r = r * 0.55 + gold[0] * 0.45
                    g = g * 0.55 + gold[1] * 0.45
                    b = b * 0.55 + gold[2] * 0.45
            else:
                # 6-point vintage botanical star & pine needles
                star_r = 12.5 * (0.45 + 0.55 * abs(math.cos(3.0 * ang)) ** 3)
                if dist < star_r:
                    r, g, b = motif[0] + grain, motif[1] + grain, motif[2] + grain
                if dist < 3.0:
                    r, g, b = gold
                elif abs(cx - 18.0) < 2.2 and abs(cy - 14.0) < 2.2:
                    r, g, b = gold

            idx = (y * res + x) * 4
            pixels[idx] = max(0.0, min(1.0, r))
            pixels[idx + 1] = max(0.0, min(1.0, g))
            pixels[idx + 2] = max(0.0, min(1.0, b))
            pixels[idx + 3] = 1.0

    img.pixels.foreach_set(pixels)
    img.pack()
    return img


def make_gift_wrap_material(name: str, img: bpy.types.Image, is_velvet: bool) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.84 if is_velvet else 0.72
    if is_velvet and "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.65
        if "Sheen Tint" in bsdf.inputs:
            bsdf.inputs["Sheen Tint"].default_value = (0.58, 0.12, 0.18, 1.0)
    return mat


def create_creased_box_mesh(name: str, w: float, d: float, h: float, seed: int) -> bpy.types.Mesh:
    """Builds a softly beveled & subtly hand-wrapped creased rectangular gift box (NOT a sharp CG cube!)."""
    rng = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((w, d, h, 1.0)))
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.008, segments=2, affect="EDGES")
    bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=1, use_grid_fill=True)

    # Subtle hand-wrapped paper tension creases along faces (never sharp plastic!)
    for v in bm.verts:
        nx = abs(v.co.x) / max(0.01, w * 0.5)
        ny = abs(v.co.y) / max(0.01, d * 0.5)
        nz = abs(v.co.z) / max(0.01, h * 0.5)
        # Keep bottom flat on Persian rug!
        if v.co.z < -h * 0.45:
            continue
        bump = (math.sin(v.co.x * 26.0 + seed) * math.cos(v.co.y * 24.0 + v.co.z * 20.0)) * 0.0032
        v.co.x += bump * (1.0 if nx > 0.8 else 0.3)
        v.co.y += bump * (1.0 if ny > 0.8 else 0.3)
        v.co.z += bump * 0.5 * (1.0 if nz > 0.8 else 0.2)

    # Simple cubic box projection UV mapping
    uv_layer = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                loop[uv_layer].uv = (co.x * 2.2 + 0.5, co.y * 2.2 + 0.5)
            elif ax >= ay:
                loop[uv_layer].uv = (co.y * 2.2 + 0.5, co.z * 2.2 + 0.5)
            else:
                loop[uv_layer].uv = (co.x * 2.2 + 0.5, co.z * 2.2 + 0.5)
        f.smooth = True

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    return mesh


def create_gift_bow_mesh(name: str, scale: float = 1.0) -> bpy.types.Mesh:
    """Sculpted 4-loop pleated satin gift bow with center knot & curled ribbon tails."""
    bm = bmesh.new()
    for i in range(4):
        ang = i * (math.pi / 2.0) + 0.35
        rot = Matrix.Rotation(ang, 4, "Z")
        segs_u = 14
        segs_v = 4
        grid = []
        for iu in range(segs_u + 1):
            t = iu / segs_u
            a = t * 2.0 * math.pi
            sh = math.sin(t * math.pi)
            lx = (0.068 * scale) * ((0.5 - 0.5 * math.cos(a)) ** 0.72)
            lz = (0.036 * scale) * math.sin(a) * (0.5 + 0.5 * sh) + 0.016 * scale
            cur_w = (0.032 * scale) * (0.35 + 0.65 * sh)
            row = []
            for iv in range(segs_v):
                v = (iv / (segs_v - 1)) - 0.5
                p = rot @ Vector((lx, v * cur_w, lz + math.cos(v * math.pi) * 0.004 * scale))
                row.append(bm.verts.new(p))
            grid.append(row)
        for iu in range(segs_u):
            for iv in range(segs_v - 1):
                f = bm.faces.new((grid[iu][iv], grid[iu + 1][iv], grid[iu + 1][iv + 1], grid[iu][iv + 1]))
                f.smooth = True

    # Two gently curling satin ribbon tails lying across box lid
    for side in (-1, 1):
        segs = 8
        prev = None
        for s in range(segs + 1):
            t = s / segs
            p = Vector((side * (0.02 + t * 0.095) * scale, side * 0.025 * math.sin(t * 3.0) * scale, (0.012 * (1.0 - t) + 0.004) * scale))
            w_vec = Vector((0, 0.015 * scale, 0))
            v0 = bm.verts.new(p - w_vec)
            v1 = bm.verts.new(p + w_vec)
            if prev:
                f = bm.faces.new((prev[0], v0, v1, prev[1]))
                f.smooth = True
            prev = (v0, v1)

    bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=8, radius=0.017 * scale, matrix=Matrix.Translation((0, 0, 0.014 * scale)))
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    return mesh


def build_all_gifts(col: bpy.types.Collection) -> list[bpy.types.Object]:
    img_kraft = create_gift_wrap_image("GiftWrapKraft", "kraft")
    img_forest = create_gift_wrap_image("GiftWrapForest", "forest")
    img_burgundy = create_gift_wrap_image("GiftWrapBurgundy", "burgundy")

    mats = {
        "kraft": make_gift_wrap_material("GiftKraftGoldMat", img_kraft, False),
        "forest": make_gift_wrap_material("GiftForestBotanicalMat", img_forest, False),
        "burgundy": make_gift_wrap_material("GiftBurgundyVelvetMat", img_burgundy, True),
    }
    rib_gold = common.make_principled_material(
        "GiftRibbonGoldSatin", base_color=(0.78, 0.60, 0.29, 1.0), metallic=0.45, roughness=0.34
    )
    rib_burg = common.make_principled_material(
        "GiftRibbonBurgundyVelvet", base_color=(0.24, 0.026, 0.046, 1.0), metallic=0.04, roughness=0.76, sheen_weight=0.85
    )

    # Matching exact 13 gift layout under tree (Three.js pos (tx, ty, tz) -> Blender (tx, -tz, 0))
    # Keeping SEPARATE body / lid / bow hierarchy per gift for Phase 3 interactive opening!
    gift_specs = [
        ("gift_1", (-0.66, 0.62), (0.42, 0.36, 0.42), 0.24, "kraft", rib_burg, "box"),
        ("gift_2", (-0.34, 0.96), (0.48, 0.34, 0.29), 0.08, "forest", rib_gold, "box"),
        ("gift_3", (0.22, 0.98), (0.36, 0.36, 0.23), -0.18, "burgundy", rib_gold, "round"),
        ("gift_4", (0.54, 0.88), (0.30, 0.28, 0.23), -0.32, "kraft", rib_burg, "box"),
        ("gift_5", (0.88, 0.68), (0.38, 0.32, 0.29), -0.45, "forest", rib_burg, "box"),
        ("gift_6", (0.44, 0.48), (0.38, 0.34, 0.42), 0.15, "burgundy", rib_gold, "box"),
        ("gift_7", (-0.04, 0.56), (0.42, 0.36, 0.34), -0.06, "kraft", rib_burg, "box"),
        ("gift_8", (-1.04, 0.66), (0.28, 0.26, 0.24), 0.42, "kraft", rib_gold, "box"),
        ("gift_9", (-1.06, 0.22), (0.36, 0.34, 0.32), 0.62, "forest", rib_gold, "box"),
        ("gift_10", (0.98, 0.22), (0.36, 0.34, 0.32), -0.52, "kraft", rib_burg, "box"),
        ("gift_11", (0.38, 0.78), (0.22, 0.22, 0.11), 0.35, "burgundy", rib_gold, "round"),
        ("gift_12", (-0.52, -0.05), (0.36, 0.32, 0.30), -0.35, "burgundy", rib_gold, "box"),
        ("gift_13", (0.48, -0.08), (0.38, 0.34, 0.30), 0.42, "forest", rib_gold, "box"),
    ]

    bow_mesh = create_gift_bow_mesh("SculptedGiftBowMesh", 1.15)
    objs = []

    for idx, (gid, (tx, tz_three), (w, d, h), rot_y, wrap_key, rib_mat, shape) in enumerate(gift_specs):
        # Stacking lift for gift_11 resting atop gift_3/gift_4
        z_floor = 0.23 if gid == "gift_11" else 0.0
        root = bpy.data.objects.new(gid, None)
        link_obj(root, col)
        root.location = (tx, -tz_three, z_floor)
        root.rotation_euler = Euler((0.0, 0.0, rot_y), "XYZ")
        objs.append(root)

        wrap_mat = mats[wrap_key]
        body_h = h * 0.82
        lid_h = h * 0.20

        if shape == "round":
            # Round velvet hatbox body
            bm_b = bmesh.new()
            bmesh.ops.create_cone(bm_b, cap_ends=True, segments=28, radius1=w * 0.5, radius2=w * 0.5, depth=body_h)
            uv = bm_b.loops.layers.uv.new("UVMap")
            for f in bm_b.faces:
                f.smooth = True
                for lp in f.loops:
                    co = lp.vert.co
                    lp[uv].uv = (math.atan2(co.y, co.x) / (2 * math.pi) + 0.5, co.z * 2.5 + 0.5)
            mb = bpy.data.meshes.new(f"{gid}_body_mesh")
            bm_b.to_mesh(mb)
            bm_b.free()
            body_obj = bpy.data.objects.new(f"{gid}_body", mb)
            link_obj(body_obj, col)
            body_obj.data.materials.append(wrap_mat)
            body_obj.location = (0, 0, body_h * 0.5)
            body_obj.parent = root

            # Round hatbox overlapping lid
            bm_l = bmesh.new()
            bmesh.ops.create_cone(bm_l, cap_ends=True, segments=28, radius1=w * 0.525, radius2=w * 0.525, depth=lid_h)
            bmesh.ops.bevel(bm_l, geom=[e for e in bm_l.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 0.001], offset=0.006, segments=2, affect="EDGES")
            uvl = bm_l.loops.layers.uv.new("UVMap")
            for f in bm_l.faces:
                f.smooth = True
                for lp in f.loops:
                    co = lp.vert.co
                    lp[uvl].uv = (co.x * 2.2 + 0.5, co.y * 2.2 + 0.5)
            ml = bpy.data.meshes.new(f"{gid}_lid_mesh")
            bm_l.to_mesh(ml)
            bm_l.free()
            lid_obj = bpy.data.objects.new(f"{gid}_lid", ml)
            link_obj(lid_obj, col)
            lid_obj.data.materials.append(wrap_mat)
            lid_obj.location = (0, 0, h - lid_h * 0.5)
            lid_obj.parent = root
        else:
            # Slightly creased hand-wrapped rectangular box body & separate overlapping lid
            mb = create_creased_box_mesh(f"{gid}_body_mesh", w, d, body_h, seed=500 + idx)
            body_obj = bpy.data.objects.new(f"{gid}_body", mb)
            link_obj(body_obj, col)
            body_obj.data.materials.append(wrap_mat)
            body_obj.location = (0, 0, body_h * 0.5)
            body_obj.parent = root

            ml = create_creased_box_mesh(f"{gid}_lid_mesh", w + 0.016, d + 0.016, lid_h, seed=800 + idx)
            lid_obj = bpy.data.objects.new(f"{gid}_lid", ml)
            link_obj(lid_obj, col)
            lid_obj.data.materials.append(wrap_mat)
            lid_obj.location = (0, 0, h - lid_h * 0.5)
            lid_obj.parent = root

        # Satin ribbon straps wrapping cleanly around body + lid
        bm_r = bmesh.new()
        bmesh.ops.create_cube(bm_r, size=1.0, matrix=Matrix.Translation((0, 0, h * 0.5)) @ Matrix.Diagonal((w + 0.024, 0.036, h + 0.008, 1.0)))
        bmesh.ops.create_cube(bm_r, size=1.0, matrix=Matrix.Translation((0, 0, h * 0.5)) @ Matrix.Diagonal((0.036, d + 0.024, h + 0.008, 1.0)))
        mr = bpy.data.meshes.new(f"{gid}_ribbon_mesh")
        bm_r.to_mesh(mr)
        bm_r.free()
        rib_obj = bpy.data.objects.new(f"{gid}_ribbon", mr)
        link_obj(rib_obj, col)
        rib_obj.data.materials.append(rib_mat)
        rib_obj.parent = root

        # Sculpted pleated bow mounted cleanly on lid top (parented to lid for future open animation!)
        bow_obj = bpy.data.objects.new(f"{gid}_bow", bow_mesh)
        link_obj(bow_obj, col)
        if len(bow_mesh.materials) == 0:
            bow_obj.data.materials.append(rib_mat)
        else:
            # Per-object material slot override so each gift keeps its own gold or burgundy ribbon bow!
            bow_obj.material_slots[0].link = "OBJECT"
            bow_obj.material_slots[0].material = rib_mat
        bow_obj.location = (0, 0, lid_h * 0.5 + 0.004)
        bow_scale = max(0.75, min(1.2, (w + d) * 1.45))
        bow_obj.scale = (bow_scale, bow_scale, bow_scale)
        bow_obj.parent = lid_obj

    return objs


def select_collection_objects(col: bpy.types.Collection) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    for obj in col.all_objects:
        obj.select_set(True)


def main() -> None:
    common.ensure_dirs()
    common.clear_scene()

    col_plume = create_collection("SprucePlume")
    col_trunk = create_collection("TrunkAndBoughs")
    col_ribbons = create_collection("VelvetRibbons")
    col_ornaments = create_collection("HeirloomOrnaments")
    col_gifts = create_collection("VintageGifts")

    plume_obj = build_spruce_plume(col_plume)
    build_trunk_and_boughs(col_trunk)
    build_all_ribbons(col_ribbons)
    build_all_ornaments(col_ornaments)
    build_all_gifts(col_gifts)

    # Save full editable master .blend source file
    blend_path = os.path.join(common.BLEND_DIR, "christmas_tree_phase1.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    print(f"[Phase1] Saved master .blend: {blend_path} ({os.path.getsize(blend_path)} bytes)")

    # Export each modular GLB asset cleanly for Three.js hybrid composition!
    exports = [
        (col_plume, "tree_spruce_plume.glb"),
        (col_trunk, "tree_trunk_boughs.glb"),
        (col_ribbons, "tree_velvet_ribbons.glb"),
        (col_ornaments, "tree_heirloom_ornaments.glb"),
        (col_gifts, "tree_vintage_gifts.glb"),
    ]
    for col, filename in exports:
        select_collection_objects(col)
        out_path = os.path.join(common.MODELS_DIR, filename)
        sz = common.export_glb(out_path, selected_only=True, image_format="WEBP", image_quality=85)
        print(f"[Phase1] Exported {filename}: {sz:,} bytes ({sz/1024:.1f} KB)")

    # Hide unit plume at origin before rendering Blender preview of ornaments + ribbons + gifts + trunk
    plume_obj.hide_render = True
    common.setup_studio_preview_render(
        cam_loc=(0.0, -5.2, 1.72),
        target=(0.0, 0.0, 1.65),
        lens=44.0,
        res_x=800,
        res_y=600,
        samples=24,
    )
    preview_path = os.path.join(common.PREVIEW_DIR, "phase1_blender_kit_preview.png")
    bpy.context.scene.render.filepath = preview_path
    bpy.ops.render.render(write_still=True)
    print(f"[Phase1] Rendered Blender kit preview: {preview_path}")


if __name__ == "__main__":
    main()
