"""Build the complete MTree Christmas fir scene and render it with Cycles/OptiX.

Run:  blender.exe --background --python build_final_scene.py -- preview
      blender.exe --background --python build_final_scene.py -- final
"""
import json
import math
import os
import random
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from bpy_extras.object_utils import world_to_camera_view

BASE_DIR = r"A:\Проекты\елка нт\blender"
RENDER_DIR = os.path.join(BASE_DIR, "renders")
PREVIEW_DIR = os.path.join(BASE_DIR, "previews")
os.makedirs(RENDER_DIR, exist_ok=True)
os.makedirs(PREVIEW_DIR, exist_ok=True)

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
MODE = ARGS[0] if ARGS else "preview"
FINAL = MODE == "final"

from bl_ext.user_default.modular_tree.python_classes.m_tree_wrapper import lazy_m_tree as m_tree
from bl_ext.user_default.modular_tree.python_classes.resources.node_groups import (
    distribute_leaves,
    _get_or_create_resource_collection,
)
from mtree_fir_lib import build_fir_node_tree, WORLD_SCALE
from sprig_lib import create_fir_sprig

# ---------------------------------------------------------------------------
# Design constants
# ---------------------------------------------------------------------------
RNG_SEED = 20261226
XY_SQUASH = 0.88                     # slightly slimmer, more classic fir silhouette
SX = WORLD_SCALE * XY_SQUASH
SZ = WORLD_SCALE
SPRIG_DENSITY = 22.0
SPRIG_SCALE = 0.82
SPRIG_MAX_RADIUS = 0.03
SPRIG_ROT_VAR = 0.12
SPRIG_SCALE_VAR = 0.25
SPRIG_LENGTH = 0.62
NEEDLE_LENGTH = 0.19
NEEDLE_WIDTH = 0.022
N_NEEDLES = 46
N_TIP_NEEDLES = 10
SPRIG_SEED = 7
N_ORNAMENTS = 68

WARM_LIGHT_COLOR = (1.0, 0.56, 0.21)
WARM_LIGHT_STRENGTH = 34.0


def srgb(hex_string):
    """sRGB hex -> linear RGB tuple."""
    h = hex_string.strip("#")
    vals = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in vals)


def link_to(obj, coll):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    coll.objects.link(obj)


def new_collection(name):
    coll = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(coll)
    return coll


def clear_scene():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for coll in list(bpy.data.collections):
        bpy.data.collections.remove(coll)
    for blocks in (bpy.data.meshes, bpy.data.curves, bpy.data.lights, bpy.data.cameras, bpy.data.materials):
        for block in list(blocks):
            blocks.remove(block)


def principled(name, base=(0.5, 0.5, 0.5), metallic=0.0, roughness=0.5,
               coat=0.0, coat_rough=0.03, ior=1.45, sheen=0.0,
               emission=None, emission_strength=0.0, diffuse=None):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    ins = bsdf.inputs
    ins["Base Color"].default_value = (*base, 1.0)
    ins["Metallic"].default_value = metallic
    ins["Roughness"].default_value = roughness
    ins["IOR"].default_value = ior
    for key, value in (("Coat Weight", coat), ("Coat Roughness", coat_rough), ("Sheen Weight", sheen),
                       ("Specular IOR Level", 0.5)):
        if key in ins:
            ins[key].default_value = value
    if emission is not None:
        if "Emission Color" in ins:
            ins["Emission Color"].default_value = (*emission, 1.0)
            ins["Emission Strength"].default_value = emission_strength
        elif "Emission" in ins:
            ins["Emission"].default_value = (*emission, 1.0)
            if "Emission Strength" in ins:
                ins["Emission Strength"].default_value = emission_strength
    mat.diffuse_color = (* (diffuse if diffuse is not None else base), 1.0)
    return mat


def emission_mat(name, color, strength):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (*color, 1.0)
    em.inputs["Strength"].default_value = strength
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    mat.diffuse_color = (*color, 1.0)
    return mat


# ===========================================================================
# 0. Clean scene
# ===========================================================================
clear_scene()
scene = bpy.context.scene
scene.name = "Elka_MTree_Scene"
# Set the output aspect before any camera framing calculations (world_to_camera_view uses it).
if FINAL:
    scene.render.resolution_x = 1440
    scene.render.resolution_y = 1800
else:
    scene.render.resolution_x = 720
    scene.render.resolution_y = 900
scene.render.resolution_percentage = 100
col_elka = new_collection("01_Elka_MTree")
col_ornaments = new_collection("02_Ornaments")
col_lights = new_collection("03_FairyLights")
col_star = new_collection("04_Star")
col_env = new_collection("05_Environment")
col_light = new_collection("06_Lighting")
col_cam = new_collection("07_Camera")
col_gifts = new_collection("08_Gifts")

# ===========================================================================
# 1. MTree node graph + tree mesh
# ===========================================================================
ng, mesher, trunk_n, main_n, sub_n = build_fir_node_tree(bpy, "Elka_MTree_Nodes")
ng.use_fake_user = True  # keep the editable MTree graph in the saved .blend
mesher.auto_update = False
trunk_n.label = "Trunk • основа ели"
main_n.label = "Branches • основные лапы"
sub_n.label = "Branches • хвоя и кончики"
main_n.name = "Branches_Main"
sub_n.name = "Branches_Twigs"
trunk_n.name = "Trunk"
mesher.name = "Tree Mesher"

t0 = time.time()
mesher.build_tree()
if mesher.status_is_error:
    raise RuntimeError("MTree failed: " + mesher.status_message)
print("MTREE_BUILD", round(time.time() - t0, 2), "s", mesher.status_message)

tree = bpy.context.scene.objects.get(mesher.tree_object)
tree.name = "Elka_MTree"
link_to(tree, col_elka)
tree.scale = (SX, SX, SZ)
tree.location = (0.0, 0.0, 0.0)
bpy.context.view_layer.update()
print("TREE_MESH", len(tree.data.vertices), "verts", len(tree.data.polygons), "polys", "scale", tuple(round(v, 4) for v in tree.scale))

# ===========================================================================
# 2. Materials for foliage / bark
# ===========================================================================
bark_mat = bpy.data.materials.new("Bark - Тёмная кора")
bark_mat.use_nodes = True
bnt = bark_mat.node_tree
bps = bnt.nodes.get("Principled BSDF")
bps.inputs["Roughness"].default_value = 0.82
tex = bnt.nodes.new("ShaderNodeTexNoise")
tex.inputs["Scale"].default_value = 3.5
tex.inputs["Detail"].default_value = 5.0
tex.inputs["Roughness"].default_value = 0.65
ramp = bnt.nodes.new("ShaderNodeValToRGB")
ramp.color_ramp.elements[0].position = 0.25
ramp.color_ramp.elements[0].color = (0.020, 0.010, 0.006, 1.0)
ramp.color_ramp.elements[1].position = 0.75
ramp.color_ramp.elements[1].color = (0.095, 0.045, 0.020, 1.0)
bnt.links.new(tex.outputs["Fac"], ramp.inputs["Fac"])
bnt.links.new(ramp.outputs["Color"], bps.inputs["Base Color"])
bump = bnt.nodes.new("ShaderNodeBump")
bump.inputs["Strength"].default_value = 0.35
bump.inputs["Distance"].default_value = 0.02
bnt.links.new(tex.outputs["Fac"], bump.inputs["Height"])
bnt.links.new(bump.outputs["Normal"], bps.inputs["Normal"])
bark_mat.diffuse_color = (0.12, 0.065, 0.035, 1.0)
tree.data.materials.append(bark_mat)

# Sprig with vertex-coloured needles (dark base, brighter tips)
sprig = create_fir_sprig(
    name="MTree_FirSprig", length=SPRIG_LENGTH, n_needles=N_NEEDLES, n_tip_needles=N_TIP_NEEDLES,
    needle_length=NEEDLE_LENGTH, needle_width=NEEDLE_WIDTH, seed=SPRIG_SEED,
)
resource_coll = _get_or_create_resource_collection()
resource_coll.objects.link(sprig)
print("SPRIG", len(sprig.data.vertices), "verts", len(sprig.data.polygons), "polys", "attrs", [a.name for a in sprig.data.color_attributes])

needle_mat = bpy.data.materials.new("Fir Needles - Хвоя")
needle_mat.use_nodes = True
nnt = needle_mat.node_tree
nps = nnt.nodes.get("Principled BSDF")
nps.inputs["Roughness"].default_value = 0.50
nps.inputs["IOR"].default_value = 1.4
try:
    nps.inputs["Specular IOR Level"].default_value = 0.32
    nps.inputs["Sheen Weight"].default_value = 0.12
    nps.inputs["Sheen Roughness"].default_value = 0.5
except Exception:
    pass
vc = nnt.nodes.new("ShaderNodeVertexColor")
vc.layer_name = "Col"
nnt.links.new(vc.outputs["Color"], nps.inputs["Base Color"])
# subtle canopy-scale tonal variation to break repetition of instanced twigs
texco = nnt.nodes.new("ShaderNodeTexCoord")
noise = nnt.nodes.new("ShaderNodeTexNoise")
noise.inputs["Scale"].default_value = 1.8
noise.inputs["Detail"].default_value = 3.0
noise.inputs["Roughness"].default_value = 0.55
nnt.links.new(texco.outputs["Object"], noise.inputs["Vector"])
cr = nnt.nodes.new("ShaderNodeValToRGB")
cr.color_ramp.elements[0].position = 0.30
cr.color_ramp.elements[0].color = (0.62, 0.62, 0.62, 1.0)
cr.color_ramp.elements[1].position = 0.72
cr.color_ramp.elements[1].color = (1.18, 1.18, 1.18, 1.0)
nnt.links.new(noise.outputs["Fac"], cr.inputs["Fac"])
mix = nnt.nodes.new("ShaderNodeMixRGB")
mix.blend_type = "MULTIPLY"
mix.inputs[0].default_value = 1.0
nnt.links.new(vc.outputs["Color"], mix.inputs[1])
nnt.links.new(cr.outputs["Color"], mix.inputs[2])
nnt.links.new(mix.outputs[0], nps.inputs["Base Color"])
needle_mat.diffuse_color = (0.035, 0.18, 0.055, 1.0)

stem_mat = principled("Fir Twig - Веточка", base=(0.06, 0.036, 0.015), roughness=0.8)
sprig.data.materials.append(needle_mat)
sprig.data.materials.append(stem_mat)

# ===========================================================================
# 3. MTree leaf scatter
# ===========================================================================
t0 = time.time()
distribute_leaves(
    tree, leaf_object=sprig, density=SPRIG_DENSITY, scale=SPRIG_SCALE,
    max_radius=SPRIG_MAX_RADIUS, enable_normal_transfer=True,
)
leaf_mod = tree.modifiers["leaves"]
for name, val in (("Rotation Variation", SPRIG_ROT_VAR), ("Scale Variation", SPRIG_SCALE_VAR)):
    ident = None
    for item in leaf_mod.node_group.interface.items_tree:
        if getattr(item, "name", None) == name and getattr(item, "in_out", "") == "INPUT":
            ident = item.identifier
            break
    if ident is not None:
        leaf_mod[ident] = val
tree.update_tag(refresh={"DATA"})
bpy.context.view_layer.update()
print("LEAF_SCATTER", round(time.time() - t0, 2), "s", "density", SPRIG_DENSITY, "scale", SPRIG_SCALE,
      "max_radius", SPRIG_MAX_RADIUS, "rotation_var", SPRIG_ROT_VAR, "scale_var", SPRIG_SCALE_VAR)

# ===========================================================================
# 4. Evaluate final canopy & BVH for surface-aware decoration placement
# ===========================================================================
dg = bpy.context.evaluated_depsgraph_get()
dg.update()
ev = tree.evaluated_get(dg)
ev_mesh = ev.to_mesh()
n_ev = len(ev_mesh.vertices)
co = np.empty(n_ev * 3, dtype=np.float32)
ev_mesh.vertices.foreach_get("co", co)
co = co.reshape(-1, 3)
mat_w = np.array(tree.matrix_world)
# scale-only transform (our object has no rotation/translation) – matrix math via 4x4
co_w = co @ mat_w[:3, :3].T + mat_w[:3, 3]
z_min_world = float(co_w[:, 2].min())
z_max_world = float(co_w[:, 2].max())
# top cluster centroid
top_sel = co_w[:, 2] > (z_max_world - 0.35)
top_xy = co_w[top_sel, :2].mean(axis=0)
print("CANOPY_EVAL", n_ev, "verts", len(ev_mesh.polygons), "polys",
      "zmin", round(z_min_world, 3), "zmax", round(z_max_world, 3),
      "top_xy", (round(float(top_xy[0]), 3), round(float(top_xy[1]), 3)), "top_sel", int(top_sel.sum()))
ev.to_mesh_clear()
bvh = BVHTree.FromObject(tree, dg)
print("BVH_BUILT", len(bvh.polygons) if hasattr(bvh, "polygons") else "?")
M = tree.matrix_world.copy()


def ray_radius(theta, z_world, r0=9.0):
    """Horizontal ray from outside toward the trunk in local space.
    Returns (world_radial_distance, world_hit_vector) or (None, None)."""
    z_local = z_world / SZ
    c, s = math.cos(theta), math.sin(theta)
    origin = (r0 * c, r0 * s, z_local)
    direction = (-c, -s, 0.0)
    loc, normal, index, dist = bvh.ray_cast(origin, direction, 40.0)
    if loc is None:
        return None, None
    pw = M @ Vector(loc)
    return math.hypot(pw.x, pw.y), pw


# ===========================================================================
# 5. Ornaments (baubles)
# ===========================================================================
GOLD_MAT = principled("Bauble - Gold metal", base=(0.92, 0.55, 0.115), metallic=1.0, roughness=0.16,
                      coat=0.35, coat_rough=0.04, diffuse=(1.0, 0.68, 0.22))
BAUBLE_MATS = {
    "Ruby": principled("Bauble - Ruby lacquer", base=(0.42, 0.010, 0.024), metallic=0.12, roughness=0.13,
                       coat=1.0, coat_rough=0.025, diffuse=(0.65, 0.02, 0.05)),
    "Gold": GOLD_MAT,
    "Ivory": principled("Bauble - Pearl ivory", base=(0.79, 0.70, 0.54), metallic=0.15, roughness=0.20,
                        coat=0.75, coat_rough=0.04, diffuse=(0.95, 0.88, 0.72)),
    "Emerald": principled("Bauble - Emerald", base=(0.006, 0.24, 0.075), metallic=0.45, roughness=0.14,
                          coat=0.8, coat_rough=0.03, diffuse=(0.02, 0.48, 0.16)),
    "Teal": principled("Bauble - Lagoon teal", base=(0.005, 0.19, 0.285), metallic=0.45, roughness=0.15,
                       coat=0.8, coat_rough=0.03, diffuse=(0.02, 0.42, 0.62)),
    "Copper": principled("Bauble - Rose copper", base=(0.51, 0.135, 0.045), metallic=0.9, roughness=0.20,
                         coat=0.35, coat_rough=0.04, diffuse=(0.95, 0.42, 0.20)),
}
COLOR_BAG = (["Ruby"] * 15 + ["Gold"] * 16 + ["Ivory"] * 10 + ["Emerald"] * 10 +
             ["Teal"] * 9 + ["Copper"] * 8)
assert len(COLOR_BAG) == N_ORNAMENTS, len(COLOR_BAG)


def add_uv_sphere(verts, faces, matids, smooths, center, r, mat_index=0, seg=28, rings=14):
    cx, cy, cz = center
    top = len(verts)
    verts.append((cx, cy, cz + r))
    ring_starts = []
    for i in range(1, rings):
        lat = math.pi / 2 - math.pi * i / rings
        z = cz + r * math.sin(lat)
        rr = r * math.cos(lat)
        ring_starts.append(len(verts))
        for j in range(seg):
            phi = 2 * math.pi * j / seg
            verts.append((cx + rr * math.cos(phi), cy + rr * math.sin(phi), z))
    bottom = len(verts)
    verts.append((cx, cy, cz - r))
    rs = ring_starts[0]
    for j in range(seg):
        faces.append((top, rs + j, rs + (j + 1) % seg)); matids.append(mat_index); smooths.append(True)
    for i in range(len(ring_starts) - 1):
        u, l = ring_starts[i], ring_starts[i + 1]
        for j in range(seg):
            j1 = (j + 1) % seg
            faces.append((u + j, l + j, l + j1, u + j1)); matids.append(mat_index); smooths.append(True)
    last = ring_starts[-1]
    for j in range(seg):
        faces.append((bottom, last + (j + 1) % seg, last + j)); matids.append(mat_index); smooths.append(True)


def add_frustum(verts, faces, matids, smooths, z0, z1, r0, r1, seg=16, mat_index=1, cx=0.0, cy=0.0):
    b0 = len(verts)
    for j in range(seg):
        a = 2 * math.pi * j / seg
        verts.append((cx + r0 * math.cos(a), cy + r0 * math.sin(a), z0))
    t0i = len(verts)
    for j in range(seg):
        a = 2 * math.pi * j / seg
        verts.append((cx + r1 * math.cos(a), cy + r1 * math.sin(a), z1))
    for j in range(seg):
        j1 = (j + 1) % seg
        faces.append((b0 + j, b0 + j1, t0i + j1, t0i + j)); matids.append(mat_index); smooths.append(True)
    # caps (flat shaded)
    faces.append(tuple(t0i + j for j in range(seg))); matids.append(mat_index); smooths.append(False)
    faces.append(tuple(b0 + j for j in reversed(range(seg)))); matids.append(mat_index); smooths.append(False)


def add_torus_xz(verts, faces, matids, smooths, center, major_r, minor_r, major_seg=24, minor_seg=8, mat_index=1):
    cx, cy, cz = center
    base = len(verts)
    for i in range(major_seg):
        phi = 2 * math.pi * i / major_seg
        nx, nz = math.cos(phi), math.sin(phi)
        for j in range(minor_seg):
            th = 2 * math.pi * j / minor_seg
            rr = major_r + minor_r * math.cos(th)
            verts.append((cx + rr * nx, cy + minor_r * math.sin(th), cz + rr * nz))
    for i in range(major_seg):
        i1 = (i + 1) % major_seg
        for j in range(minor_seg):
            j1 = (j + 1) % minor_seg
            a = base + i * minor_seg + j
            b = base + i1 * minor_seg + j
            c = base + i1 * minor_seg + j1
            d = base + i * minor_seg + j1
            faces.append((a, b, c, d)); matids.append(mat_index); smooths.append(True)


def make_bauble_object(name, color_name, radius, center_world, rotation_z, coll):
    verts, faces, matids, smooths = [], [], [], []
    # main sphere at local origin
    add_uv_sphere(verts, faces, matids, smooths, (0.0, 0.0, 0.0), radius, mat_index=0, seg=32 if radius > 0.11 else 24,
                  rings=18 if radius > 0.11 else 12)
    # gold cap
    cap_bot = radius * 0.955
    cap_top = radius * 1.115
    add_frustum(verts, faces, matids, smooths, cap_bot, cap_top, radius * 0.255, radius * 0.185, seg=16, mat_index=1)
    # tiny collar ring
    add_frustum(verts, faces, matids, smooths, cap_top - radius * 0.03, cap_top + radius * 0.02,
                radius * 0.212, radius * 0.212, seg=16, mat_index=1)
    # gold hanging loop (in XZ plane)
    add_torus_xz(verts, faces, matids, smooths, (0.0, 0.0, cap_top + radius * 0.115),
                 radius * 0.100, radius * 0.024, major_seg=22, minor_seg=8, mat_index=1)
    mesh = bpy.data.meshes.new(name + "_Mesh")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    for poly, mi, sm in zip(mesh.polygons, matids, smooths):
        poly.material_index = mi
        poly.use_smooth = sm
    mesh.materials.append(BAUBLE_MATS[color_name])
    mesh.materials.append(GOLD_MAT)
    obj = bpy.data.objects.new(name, mesh)
    obj.location = center_world
    obj.rotation_euler[2] = rotation_z
    obj["color"] = color_name
    obj["radius_m"] = float(radius)
    coll.objects.link(obj)
    return obj


# placement ----------------------------------------------------------------
rng = random.Random(RNG_SEED)
rng.shuffle(COLOR_BAG)
golden = math.radians(137.507764)
ornaments = []
orn_meta = []
z_lo, z_hi = 0.72, 6.02
attempts = 0
max_attempts = 2000
while len(ornaments) < N_ORNAMENTS and attempts < max_attempts:
    i = attempts
    attempts += 1
    u = (0.5 + i) / (N_ORNAMENTS + 0.5)
    z = z_lo + (z_hi - z_lo) * (u ** 1.28) + rng.uniform(-0.05, 0.05)
    z = min(max(z, z_lo), z_hi)
    theta = i * golden + 0.3 + rng.uniform(-0.16, 0.16)
    rr, hit_w = ray_radius(theta, z)
    if rr is None:
        continue
    # size tapers somewhat toward the top
    r = 0.075 + 0.075 * (rng.random() ** 1.55)
    r *= 1.0 - 0.20 * max(0.0, (z - 4.4) / 1.6)
    rad_w = Vector((math.cos(theta), math.sin(theta), 0.0))
    center = hit_w + rad_w * (r * 0.42) + Vector((0.0, 0.0, -r * 0.82))
    # reject heavy overlaps
    if any((center - Vector(m["center"])).length < (r + m["radius"]) * 0.88 for m in orn_meta):
        continue
    color_name = COLOR_BAG[len(ornaments)]
    orn_meta.append(dict(center=tuple(center), radius=r, theta=theta, z=float(hit_w.z), color=color_name, hit=tuple(hit_w)))
    ornaments.append(True)

print("ORNAMENTS_PLACED", len(orn_meta), "attempts", attempts)
for i, m in enumerate(orn_meta):
    name = f"Bauble_{i + 1:02d}_{m['color']}"
    make_bauble_object(name, m["color"], m["radius"], m["center"], rng.uniform(0, 2 * math.pi), col_ornaments)
color_hist = {}
for m in orn_meta:
    color_hist[m["color"]] = color_hist.get(m["color"], 0) + 1
print("ORNAMENT_COLORS", color_hist, "zrange", round(min(m["z"] for m in orn_meta), 2), round(max(m["z"] for m in orn_meta), 2))

# ===========================================================================
# 6. Fairy lights spiral garland
# ===========================================================================
def smooth_1d(arr, window):
    if window % 2 == 0:
        window += 1
    pad = window // 2
    padded = np.pad(arr, (pad, pad), mode="edge")
    win = np.lib.stride_tricks.sliding_window_view(padded, window)
    return np.median(win, axis=-1)


def moving_average(arr, window):
    if window % 2 == 0:
        window += 1
    pad = window // 2
    padded = np.pad(arr, (pad, pad), mode="edge")
    kernel = np.ones(window) / window
    return np.convolve(padded, kernel, mode="valid")


LIGHT_Z0, LIGHT_Z1 = 0.62, 6.04
LIGHT_TURNS = 5.35
LIGHT_PHASE = -math.pi / 2 + 0.55
NPATH = 760


def build_fairy_path():
    thetas = np.linspace(LIGHT_PHASE, LIGHT_PHASE + 2 * math.pi * LIGHT_TURNS, NPATH)
    zs = np.linspace(LIGHT_Z0, LIGHT_Z1, NPATH)
    radii = np.full(NPATH, np.nan)
    for i in range(NPATH):
        rr, _ = ray_radius(float(thetas[i]), float(zs[i]))
        radii[i] = np.nan if rr is None else rr
    valid = np.isfinite(radii)
    print("FAIRY_RAY_HITS", int(valid.sum()), "/", NPATH)
    if valid.sum() < NPATH * 0.6:
        raise RuntimeError("Too few fairy light ray hits")
    idx = np.arange(NPATH)
    radii = np.interp(idx, idx[valid], radii[valid])
    radii = smooth_1d(radii, 21)
    radii = moving_average(radii, 25)
    radii = np.maximum(radii + 0.018, 0.05)
    path = np.column_stack((radii * np.cos(thetas), radii * np.sin(thetas), zs))
    return path, thetas, zs, radii


path, path_thetas, path_zs, path_radii = build_fairy_path()
seg = np.sqrt(((path[1:] - path[:-1]) ** 2).sum(axis=1))
arc = np.concatenate(([0.0], np.cumsum(seg)))
total_len = float(arc[-1])
print("FAIRY_PATH_LENGTH", round(total_len, 2), "m; radius range", round(float(path_radii.min()), 2), round(float(path_radii.max()), 2))

# wire curve
wire_mat = principled("Fairy wire - Бронза", base=(0.055, 0.036, 0.018), metallic=0.65, roughness=0.38)
wire_data = bpy.data.curves.new("FairyLights_Wire", "CURVE")
wire_data.dimensions = "3D"
wire_data.resolution_u = 1
wire_data.bevel_depth = 0.0065
wire_data.bevel_resolution = 2
spline = wire_data.splines.new("POLY")
spline.points.add(len(path) - 1)
for i in range(len(path)):
    spline.points[i].co = (float(path[i, 0]), float(path[i, 1]), float(path[i, 2]), 1.0)
wire_obj = bpy.data.objects.new("FairyLights_Wire", wire_data)
wire_obj.data.materials.append(wire_mat)
col_lights.objects.link(wire_obj)


def point_at_arc(s):
    j = int(np.searchsorted(arc, s) - 1)
    j = max(0, min(j, len(path) - 2))
    frac = (s - arc[j]) / max(1e-9, arc[j + 1] - arc[j])
    return path[j] * (1 - frac) + path[j + 1] * frac


# bulbs along wire
bulb_spacing = 0.205
n_bulbs = int(total_len / bulb_spacing)
bulb_centers = []
for k in range(n_bulbs):
    s = (k + 0.5) * total_len / n_bulbs
    p = point_at_arc(float(s))
    bulb_centers.append(p)
bulb_r = 0.034
bulb_verts, bulb_faces, bulb_mats, bulb_smooth = [], [], [], []
for p in bulb_centers:
    add_uv_sphere(bulb_verts, bulb_faces, bulb_mats, bulb_smooth, tuple(p), bulb_r, mat_index=0, seg=12, rings=6)
bulb_mesh = bpy.data.meshes.new("FairyLights_Bulbs_Mesh")
bulb_mesh.from_pydata(bulb_verts, [], bulb_faces)
bulb_mesh.update()
for poly in bulb_mesh.polygons:
    poly.use_smooth = True
bulb_mat = emission_mat("Fairy bulb - Тёплый свет", WARM_LIGHT_COLOR, WARM_LIGHT_STRENGTH)
bulb_mesh.materials.append(bulb_mat)
bulb_obj = bpy.data.objects.new("FairyLights_Bulbs", bulb_mesh)
col_lights.objects.link(bulb_obj)
print("FAIRY_BULBS", n_bulbs, "radius", bulb_r, "spacing", round(total_len / n_bulbs, 3))

# ===========================================================================
# 7. Star on top
# ===========================================================================
STAR_R = 0.40
STAR_INNER = 0.175
STAR_HALF_T = 0.030
STAR_RIDGE = 0.050


def make_star_mesh(outer_r, inner_r, half_t, ridge):
    verts = []
    n = 10
    for k in range(n):
        ang = math.pi / 2 + k * math.pi / 5
        rr = outer_r if k % 2 == 0 else inner_r
        verts.append((rr * math.cos(ang), -half_t, rr * math.sin(ang)))  # front perimeter
    front_center = len(verts)
    verts.append((0.0, -half_t - ridge, 0.0))
    for k in range(n):
        ang = math.pi / 2 + k * math.pi / 5
        rr = outer_r if k % 2 == 0 else inner_r
        verts.append((rr * math.cos(ang), half_t, rr * math.sin(ang)))  # back perimeter
    back_center = len(verts)
    verts.append((0.0, half_t + ridge, 0.0))
    faces = []
    for k in range(n):
        k1 = (k + 1) % n
        faces.append((front_center, k, k1))
        faces.append((back_center, n + 1 + k1, n + 1 + k))
        # rim
        faces.append((k, n + 1 + k, n + 1 + k1, k1))
    mesh = bpy.data.meshes.new("Star_Mesh")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    return mesh


# top position: sit the star on the crown tip, centered on the top foliage cluster
star_center = Vector((float(top_xy[0]), float(top_xy[1]), z_max_world + 0.809 * STAR_R - 0.075))
star_mesh = make_star_mesh(STAR_R, STAR_INNER, STAR_HALF_T, STAR_RIDGE)
star_mat = principled("Star - Radiant gold", base=(1.0, 0.60, 0.17), metallic=0.70, roughness=0.18,
                      coat=0.25, coat_rough=0.04, emission=(1.0, 0.45, 0.08), emission_strength=2.3,
                      diffuse=(1.0, 0.74, 0.28))
star_mesh.materials.append(star_mat)
star_obj = bpy.data.objects.new("Star_Elka", star_mesh)
star_obj.location = star_center
star_obj.rotation_euler[2] = math.radians(10.0)  # face the camera direction (refined below)
col_star.objects.link(star_obj)
bev = star_obj.modifiers.new("Bevel - Polished points", "BEVEL")
bev.width = 0.012
bev.segments = 2
bev.limit_method = "ANGLE"
bev.angle_limit = math.radians(30.0)
print("STAR", tuple(round(v, 3) for v in star_center))

star_light_data = bpy.data.lights.new("Star glow point", "POINT")
star_light_data.energy = 22.0
star_light_data.color = (1.0, 0.62, 0.28)
star_light_data.shadow_soft_size = 0.22
star_light = bpy.data.objects.new("Star_Glow_Light", star_light_data)
star_light.location = (star_center.x, star_center.y - 0.15, star_center.z - 0.05)
col_light.objects.link(star_light)

# ===========================================================================
# 8. Snow terrain
# ===========================================================================
def smoothstep(edge0, edge1, x):
    t = np.clip((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def snow_height(x, y):
    r = np.sqrt(x * x + y * y)
    h = 0.25 * np.exp(-(r / 2.55) ** 2) + 0.05 * np.exp(-(r / 1.15) ** 2)
    # gentle snow drifts away from the tree
    far = smoothstep(2.5, 10.0, r)
    h += far * (0.055 * np.sin(x * 0.23 + 0.7) * np.cos(y * 0.19 - 0.2)
                + 0.028 * np.sin(x * 0.73 - y * 0.57 + 1.3)
                + 0.018 * np.cos(x * 1.3 + y * 0.9))
    return h


def make_snow_terrain():
    n_r, n_a = 180, 256
    R_max = 600.0
    verts = [(0.0, 0.0, float(snow_height(0.0, 0.0)))]
    for i in range(1, n_r + 1):
        r = R_max * (i / n_r) ** 2.0
        for j in range(n_a):
            a = 2 * math.pi * j / n_a
            x, y = r * math.cos(a), r * math.sin(a)
            verts.append((x, y, float(snow_height(x, y))))
    faces = []
    # center fan
    for j in range(n_a):
        faces.append((0, 1 + j, 1 + (j + 1) % n_a))
    for i in range(n_r - 1):
        a0 = 1 + i * n_a
        a1 = 1 + (i + 1) * n_a
        for j in range(n_a):
            j1 = (j + 1) % n_a
            faces.append((a0 + j, a1 + j, a1 + j1, a0 + j1))
    mesh = bpy.data.meshes.new("Snow_Terrain_Mesh")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    for p in mesh.polygons:
        p.use_smooth = True
    return mesh


snow_mat = bpy.data.materials.new("Snow - Ночной снег")
snow_mat.use_nodes = True
snt = snow_mat.node_tree
sps = snt.nodes.get("Principled BSDF")
sps.inputs["Base Color"].default_value = (0.62, 0.72, 0.88, 1.0)
sps.inputs["Roughness"].default_value = 0.58
try:
    sps.inputs["Specular IOR Level"].default_value = 0.45
    sps.inputs["Coat Weight"].default_value = 0.08
    sps.inputs["Coat Roughness"].default_value = 0.25
except Exception:
    pass
# micro texture bump for sparkling snow
snow_noise = snt.nodes.new("ShaderNodeTexNoise")
snow_noise.inputs["Scale"].default_value = 180.0
snow_noise.inputs["Detail"].default_value = 2.0
snow_noise.inputs["Roughness"].default_value = 0.65
snow_bump = snt.nodes.new("ShaderNodeBump")
snow_bump.inputs["Strength"].default_value = 0.22
snow_bump.inputs["Distance"].default_value = 0.012
snt.links.new(snow_noise.outputs["Fac"], snow_bump.inputs["Height"])
snt.links.new(snow_bump.outputs["Normal"], sps.inputs["Normal"])
# atmospheric depth: snow fades into the night-blue horizon with distance
snow_geo = snt.nodes.new("ShaderNodeNewGeometry")
snow_len = snt.nodes.new("ShaderNodeVectorMath")
snow_len.operation = "LENGTH"
snt.links.new(snow_geo.outputs["Position"], snow_len.inputs[0])
snow_div = snt.nodes.new("ShaderNodeMath")
snow_div.operation = "DIVIDE"
snow_div.inputs[1].default_value = 600.0
snt.links.new(snow_len.outputs["Value"], snow_div.inputs[0])
snow_cr = snt.nodes.new("ShaderNodeValToRGB")
snow_cr.color_ramp.elements[0].position = 0.0
snow_cr.color_ramp.elements[0].color = (0.64, 0.74, 0.90, 1.0)
snow_cr.color_ramp.elements[1].position = 1.0
snow_cr.color_ramp.elements[1].color = (0.004, 0.012, 0.032, 1.0)
e = snow_cr.color_ramp.elements.new(0.045)
e.color = (0.50, 0.62, 0.81, 1.0)
e = snow_cr.color_ramp.elements.new(0.14)
e.color = (0.19, 0.28, 0.46, 1.0)
e = snow_cr.color_ramp.elements.new(0.35)
e.color = (0.035, 0.065, 0.13, 1.0)
e = snow_cr.color_ramp.elements.new(0.62)
e.color = (0.010, 0.024, 0.055, 1.0)
snt.links.new(snow_div.outputs["Value"], snow_cr.inputs["Fac"])
snt.links.new(snow_cr.outputs["Color"], sps.inputs["Base Color"])
snow_mat.diffuse_color = (0.80, 0.86, 0.96, 1.0)

snow_mesh = make_snow_terrain()
snow_obj = bpy.data.objects.new("Snow_Terrain", snow_mesh)
snow_obj.data.materials.append(snow_mat)
col_env.objects.link(snow_obj)

# ===========================================================================
# 8b. Wrapped gifts at the foot of the fir
# ===========================================================================
paper_ruby = principled("Gift paper - Ruby velvet", base=(0.32, 0.012, 0.025), roughness=0.36, sheen=0.25, coat=0.06)
paper_ivory = principled("Gift paper - Champagne", base=(0.52, 0.45, 0.30), roughness=0.42, sheen=0.18)
paper_emerald = principled("Gift paper - Emerald", base=(0.012, 0.085, 0.045), roughness=0.40, sheen=0.18)
paper_midnight = principled("Gift paper - Midnight", base=(0.012, 0.035, 0.095), roughness=0.40, sheen=0.20)
ribbon_gold = principled("Ribbon - Gold satin", base=(0.88, 0.50, 0.08), metallic=0.85, roughness=0.24, sheen=0.2)
ribbon_ruby = principled("Ribbon - Ruby satin", base=(0.42, 0.015, 0.03), metallic=0.15, roughness=0.26, coat=0.3, sheen=0.2)


def add_box(verts, faces, matids, smooths, hx, hy, hz, mat_index=0, cx=0.0, cy=0.0, cz=0.0):
    b = len(verts)
    for dx, dy, dz in ((-hx, -hy, -hz), (hx, -hy, -hz), (hx, hy, -hz), (-hx, hy, -hz),
                       (-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz)):
        verts.append((cx + dx, cy + dy, cz + dz))
    for quad in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
        faces.append(tuple(b + k for k in quad)); matids.append(mat_index); smooths.append(False)


def make_gift(name, x, y, w, d, h, rot_deg, paper_mat, ribbon_mat, sink=0.02):
    snow_z = float(snow_height(np.array(x), np.array(y)))
    verts, faces, matids, smooths = [], [], [], []
    add_box(verts, faces, matids, smooths, w * 0.5, d * 0.5, h * 0.5, mat_index=0)
    # two crossing satin ribbons around the box
    add_box(verts, faces, matids, smooths, w * 0.51, d * 0.085, h * 0.51, mat_index=1)
    add_box(verts, faces, matids, smooths, w * 0.085, d * 0.51, h * 0.51, mat_index=1)
    # a little ribbon knot on top
    knot_r = min(w, d) * 0.075
    add_uv_sphere(verts, faces, matids, smooths, (0.0, 0.0, h * 0.5 + knot_r * 0.5), knot_r, mat_index=1, seg=16, rings=8)
    mesh = bpy.data.meshes.new(name + "_Mesh")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    for poly, mi, sm in zip(mesh.polygons, matids, smooths):
        poly.material_index = mi
        poly.use_smooth = sm
    mesh.materials.append(paper_mat)
    mesh.materials.append(ribbon_mat)
    obj = bpy.data.objects.new(name, mesh)
    obj.location = (x, y, snow_z + h * 0.5 - sink)
    obj.rotation_euler[2] = math.radians(rot_deg)
    col_gifts.objects.link(obj)
    bev = obj.modifiers.new("Bevel - rounded paper edges", "BEVEL")
    bev.width = min(0.026, min(w, d, h) * 0.065)
    bev.segments = 2
    bev.limit_method = "ANGLE"
    bev.angle_limit = math.radians(30.0)
    return obj


gift_defs = [
    ("Gift_01_RubyGold", -1.48, -3.12, 1.00, 0.72, 0.46, 12.0, paper_ruby, ribbon_gold),
    ("Gift_02_Champagne", 1.46, -3.08, 0.70, 0.58, 0.42, -16.0, paper_ivory, ribbon_ruby),
    ("Gift_03_Emerald", -0.28, -3.56, 0.52, 0.44, 0.31, 7.0, paper_emerald, ribbon_gold),
    ("Gift_04_Midnight", 2.18, -2.55, 0.48, 0.40, 0.34, 27.0, paper_midnight, ribbon_gold),
]
for g in gift_defs:
    make_gift(*g)
print("GIFTS", len(gift_defs))

# ===========================================================================
# 9. World: deep winter-night gradient with subtle cool ambient light
# ===========================================================================
world = bpy.data.worlds.new("Winter Night World")
world.use_nodes = True
wnt = world.node_tree
wnt.nodes.clear()
w_out = wnt.nodes.new("ShaderNodeOutputWorld")
w_mix = wnt.nodes.new("ShaderNodeMixShader")
w_lp = wnt.nodes.new("ShaderNodeLightPath")
w_amb = wnt.nodes.new("ShaderNodeBackground")
w_amb.inputs["Color"].default_value = (0.012, 0.025, 0.060, 1.0)
w_amb.inputs["Strength"].default_value = 0.55
w_grad = wnt.nodes.new("ShaderNodeBackground")
w_grad.inputs["Strength"].default_value = 1.0
w_tc = wnt.nodes.new("ShaderNodeTexCoord")
w_sep = wnt.nodes.new("ShaderNodeSeparateXYZ")
w_ramp = wnt.nodes.new("ShaderNodeValToRGB")
w_ramp.color_ramp.elements[0].position = 0.36
w_ramp.color_ramp.elements[0].color = (*srgb("#1b3d60"), 1.0)
w_ramp.color_ramp.elements[1].position = 1.0
w_ramp.color_ramp.elements[1].color = (*srgb("#030816"), 1.0)
e = w_ramp.color_ramp.elements.new(0.56)
e.color = (*srgb("#0d2444"), 1.0)
e = w_ramp.color_ramp.elements.new(0.78)
e.color = (*srgb("#06152b"), 1.0)
e = w_ramp.color_ramp.elements.new(0.0)
e.color = (*srgb("#0d1f36"), 1.0)
wnt.links.new(w_tc.outputs["Window"], w_sep.inputs[0])
wnt.links.new(w_sep.outputs["Y"], w_ramp.inputs["Fac"])
wnt.links.new(w_ramp.outputs["Color"], w_grad.inputs["Color"])
wnt.links.new(w_lp.outputs["Is Camera Ray"], w_mix.inputs[0])
wnt.links.new(w_amb.outputs[0], w_mix.inputs[1])
wnt.links.new(w_grad.outputs[0], w_mix.inputs[2])
wnt.links.new(w_mix.outputs[0], w_out.inputs["Surface"])
scene.world = world

# ===========================================================================
# 10. Camera
# ===========================================================================
cd = bpy.data.cameras.new("Elka Hero Camera")
cam = bpy.data.objects.new("Elka_Hero_Camera", cd)
col_cam.objects.link(cam)
scene.camera = cam
cd.lens = 58.0
cd.sensor_width = 36.0
cd.sensor_fit = "AUTO"
cam_azimuth = math.radians(8.2)
scene_top = max(z_max_world + 1.70 * STAR_R, float(star_center.z + STAR_R))
scene_bottom = -0.20
scene_height = scene_top - scene_bottom
vfov = 2 * math.atan((cd.sensor_width * (scene.render.resolution_y / scene.render.resolution_x) if False else cd.sensor_width) / (2 * cd.lens))
# For AUTO sensor fit in a portrait render the sensor width maps to the larger (vertical) dimension.
vfov = 2 * math.atan(cd.sensor_width / (2 * cd.lens))
D = (scene_height * 0.5) / math.tan(vfov * 0.5) * 1.16
target = Vector((0.0, 0.0, scene_bottom + scene_height * 0.48))
cam.location = (D * math.sin(cam_azimuth), -D * math.cos(cam_azimuth), scene_bottom + scene_height * 0.455)
cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
cd.dof.use_dof = True
cd.dof.focus_distance = (target - cam.location).length
cd.dof.aperture_fstop = 3.4

# Auto-fit the vertical frame so the star tip and the presents both fit with a 5% margin.
bpy.context.view_layer.update()
lowest_tree_point = co_w[int(np.argmin(co_w[:, 2]))]
fit_points = [Vector((star_center.x, star_center.y, star_center.z + STAR_R)),
              Vector((float(lowest_tree_point[0]), float(lowest_tree_point[1]), float(lowest_tree_point[2])))]
for gobj in col_gifts.objects:
    for corner in gobj.bound_box:
        fit_points.append(gobj.matrix_world @ Vector(corner))

for _ in range(8):
    ys = [world_to_camera_view(scene, cam, p).y for p in fit_points]
    ymin, ymax = min(ys), max(ys)
    span = max(1e-6, ymax - ymin)
    factor = span / 0.90
    if abs(factor - 1.0) > 0.002:
        cam.location = target + (cam.location - target) * factor
    D = (target - cam.location).length
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.view_layer.update()
    ys = [world_to_camera_view(scene, cam, p).y for p in fit_points]
    ymin, ymax = min(ys), max(ys)
    center = 0.5 * (ymin + ymax)
    shift = (0.5 - center) * 2.0 * D * math.tan(vfov * 0.5)
    target.z -= shift
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.view_layer.update()
    if abs((ymax - ymin) - 0.90) < 0.004 and abs(center - 0.5) < 0.004:
        break
cd.dof.focus_distance = (target - cam.location).length
ys = [world_to_camera_view(scene, cam, p).y for p in fit_points]
print("FRAME_FIT", round(min(ys), 3), round(max(ys), 3), "target_z", round(target.z, 3), "cam", tuple(round(v, 2) for v in cam.location))
# make the star face the camera
star_obj.rotation_euler[2] = math.atan2(cam.location.x - star_center.x, -(cam.location.y - star_center.y))
print("CAMERA_DIST", round(D, 2), "height_target", round(scene_height, 2), "vfov", round(math.degrees(vfov), 1))

# ===========================================================================
# 10b. Falling snow (thin, camera-facing volume of small snowflakes)
# ===========================================================================
bpy.context.view_layer.update()


def add_snowflakes():
    srng = random.Random(RNG_SEED + 77)
    q = cam.matrix_world.to_quaternion()
    fwd = q @ Vector((0.0, 0.0, -1.0))
    right = q @ Vector((1.0, 0.0, 0.0))
    up = q @ Vector((0.0, 1.0, 0.0))
    tan_v = math.tan(vfov * 0.5)
    tan_h = tan_v * (4.0 / 5.0)
    verts, faces, mids, smooths = [], [], [], []
    placed = 0

    def try_add(depth, px_radius, sx, sy):
        nonlocal placed
        # Pixels per radian at the final 1800px render height; physical size is render-independent.
        px_per_rad = 1800.0 / (2.0 * tan_v)
        rad_world = px_radius * depth / px_per_rad
        pos = cam.location + fwd * depth + right * (sx * depth * tan_h) + up * (sy * depth * tan_v)
        if pos.z < float(snow_height(pos.x, pos.y)) + 0.06 or pos.z > 9.2:
            return False
        if abs(pos.x) > 18.0 or abs(pos.y) > 50.0:
            return False
        add_uv_sphere(verts, faces, mids, smooths, (pos.x, pos.y, pos.z), rad_world, mat_index=0, seg=8, rings=5)
        placed += 1
        return True

    # mid-ground flakes around the tree
    tries = 0
    while placed < 165 and tries < 2000:
        tries += 1
        try_add(srng.uniform(8.0, 24.0), srng.uniform(0.65, 1.65), srng.uniform(-1.06, 1.06), srng.uniform(-1.05, 1.05))
    # foreground larger flakes (fall in front of the tree, kept away from its centre)
    near_count = 0
    tries = 0
    while near_count < 16 and tries < 1000:
        tries += 1
        sx, sy = srng.uniform(-1.05, 1.05), srng.uniform(-1.03, 1.05)
        if abs(sx) < 0.48 and sy < 0.50:
            continue
        if try_add(srng.uniform(4.8, 8.0), srng.uniform(1.2, 2.6), sx, sy):
            near_count += 1
    # a few far flakes behind the tree
    far_count = 0
    tries = 0
    while far_count < 55 and tries < 1500:
        tries += 1
        if try_add(srng.uniform(24.0, 42.0), srng.uniform(0.9, 2.2), srng.uniform(-1.06, 1.06), srng.uniform(-1.03, 1.05)):
            far_count += 1

    sf_mesh = bpy.data.meshes.new("Snowflakes_Mesh")
    sf_mesh.from_pydata(verts, [], faces)
    sf_mesh.update()
    for p in sf_mesh.polygons:
        p.use_smooth = True
    sf_mat = principled("Snowflakes - Снежинки", base=(0.82, 0.90, 1.0), roughness=0.42,
                        emission=(0.55, 0.72, 1.0), emission_strength=0.45, diffuse=(0.9, 0.95, 1.0))
    sf_mesh.materials.append(sf_mat)
    sf_obj = bpy.data.objects.new("Snowflakes", sf_mesh)
    col_env.objects.link(sf_obj)
    if hasattr(sf_obj, "visible_shadow"):
        sf_obj.visible_shadow = False
    print("SNOWFLAKES", placed, "mid+near+far", near_count, far_count)
    return sf_obj


snowflakes_obj = add_snowflakes()

# ===========================================================================
# 11. Lights
# ===========================================================================
def area_light(name, location, energy, size, color, target_z=3.4, shape="DISK"):
    ld = bpy.data.lights.new(name, "AREA")
    ld.energy = energy
    ld.shape = shape
    ld.size = size
    ld.color = color
    ob = bpy.data.objects.new(name, ld)
    ob.location = location
    ob.rotation_euler = (Vector((0.0, 0.0, target_z)) - ob.location).to_track_quat("-Z", "Y").to_euler()
    col_light.objects.link(ob)
    return ob


area_light("Key_Warm", (-7.5, -12.0, 8.4), 3550.0, 8.5, (1.0, 0.83, 0.67))
area_light("Fill_Cool", (9.5, -7.0, 3.9), 1700.0, 10.5, (0.58, 0.76, 1.0))
area_light("Rim_Cool_BackRight", (5.0, 7.5, 7.8), 3100.0, 7.5, (0.60, 0.80, 1.0))
area_light("Rim_Blue_BackLeft", (-7.0, 6.0, 5.0), 1500.0, 8.0, (0.45, 0.62, 1.0))

# ===========================================================================
# 12. Render settings
# ===========================================================================
scene.render.engine = "CYCLES"
cp = bpy.context.preferences.addons["cycles"].preferences
cp.compute_device_type = "OPTIX"
cp.refresh_devices()
for dev in cp.devices:
    dev.use = dev.type == "OPTIX"
scene.cycles.device = "GPU"
scene.cycles.use_denoising = True
scene.cycles.use_adaptive_sampling = True
scene.cycles.adaptive_threshold = 0.02 if not FINAL else 0.012
scene.cycles.max_bounces = 8
scene.cycles.diffuse_bounces = 3
scene.cycles.glossy_bounces = 4
scene.cycles.transmission_bounces = 4
scene.cycles.transparent_max_bounces = 8
scene.cycles.volume_bounces = 0
scene.cycles.caustics_reflective = False
scene.cycles.caustics_refractive = False
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.render.film_transparent = False
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
scene.view_settings.exposure = 0.35

if FINAL:
    scene.render.resolution_x = 1440
    scene.render.resolution_y = 1800
    scene.cycles.samples = 220
    render_path = os.path.join(RENDER_DIR, "Elka_MTree_Hero.png")
    blend_path = os.path.join(BASE_DIR, "Elka_MTree.blend")
else:
    scene.render.resolution_x = 720
    scene.render.resolution_y = 900
    scene.cycles.samples = 48
    render_path = os.path.join(PREVIEW_DIR, "elka_scene_v1.png")
    blend_path = os.path.join(PREVIEW_DIR, "Elka_MTree_preview.blend")

scene.render.filepath = render_path

# ===========================================================================
# 13. Compositor: soft warm bloom (fog glow)
# ===========================================================================
scene.use_nodes = True
cnt = scene.node_tree
cnt.nodes.clear()
rl = cnt.nodes.new("CompositorNodeRLayers")
glare = cnt.nodes.new("CompositorNodeGlare")
glare.glare_type = "FOG_GLOW"
glare.quality = "HIGH"
glare.threshold = 1.15
glare.size = 7
glare.mix = -0.55
comp = cnt.nodes.new("CompositorNodeComposite")
cnt.links.new(rl.outputs["Image"], glare.inputs["Image"])
cnt.links.new(glare.outputs["Image"], comp.inputs["Image"])

# ===========================================================================
# 14. Notes datablock + save + render
# ===========================================================================
readme = bpy.data.texts.new("README_Elka")
readme.write("\n".join([
    "ЁЛКА НА MODULAR TREE (MTree)  —  Blender 4.3.2",
    "",
    "Аддон: Modular Tree 5.5.2 (bl_ext.user_default.modular_tree), включён.",
    "",
    "Дерево: объект 'Elka_MTree' в коллекции 01_Elka_MTree.",
    "  • Сгенерировано аддоном MTree по редактируемому графу узлов 'Elka_MTree_Nodes'.",
    "  • Чтобы открыть граф: Node Editor → тип дерева Mtree → выбрать Elka_MTree_Nodes.",
    "  • Параметры: Trunk → Branches_Main → Branches_Twigs → Tree Mesher.",
    "  • Хвоя: геометрические узлы «leaves» (MTree_Leaves_Distribution_v3) + процедурный спрей MTree_FirSprig.",
    "  • Дерево выращено в модельном масштабе и уменьшено трансформом объекта (scale).",
    "    Для правки параметров нажмите Generate Tree в узле Tree Mesher; масштаб сохранится.",
    "  • Auto Update отключён для стабильности; после правок нажмите Generate Tree.",
    "",
    "Украшения: 02_Ornaments (68 шаров), 03_FairyLights (спиральная гирлянда, 177 лампочек), 04_Star.",
    "Среда: 05_Environment (снежный рельеф и снежинки), 06_Lighting, 07_Camera, 08_Gifts (4 подарка).",
    "Рендер: Cycles / OptiX, 1440×1800, AgX, лёгкий Fog Glow в композиторе.",
    "Сид генерации: MAIN 305, SUB 306, sprig 7, декор 20261226.",
]))
scene["elka_description"] = "Procedural fir made with Modular Tree 5.5.2 + procedural fir sprigs via its leaf scatter."

# Make sure the node poller is quiet until the scene is reopened / edited.
mesher.auto_update = False

# Open the file on a nice hero view: camera perspective + material preview.
for scr in bpy.data.screens:
    for area in scr.areas:
        if area.type == "VIEW_3D":
            try:
                sp = area.spaces.active
                if sp.region_3d is not None:
                    sp.region_3d.view_perspective = "CAMERA"
                    sp.region_3d.view_camera_zoom = 0.0
                sp.shading.type = "MATERIAL"
                if hasattr(sp.shading, "use_scene_world"):
                    sp.shading.use_scene_world = True
                if hasattr(sp.shading, "use_scene_lights"):
                    sp.shading.use_scene_lights = True
            except Exception as exc:
                print("VIEWPORT_SETUP_SKIPPED", scr.name, exc)

bpy.ops.wm.save_as_mainfile(filepath=blend_path, check_existing=False, compress=True)
print("SAVED_BLEND", blend_path)

# stats
dg = bpy.context.evaluated_depsgraph_get()
dg.update()
ev = tree.evaluated_get(dg)
em = ev.to_mesh()
print("FINAL_EVALUATED", len(em.vertices), "verts", len(em.polygons), "polys")
ev.to_mesh_clear()

t0 = time.time()
bpy.ops.render.render(write_still=True)
print("RENDER_DONE", round(time.time() - t0, 2), "s", render_path)

# after rendering, store a portable relative output path and save final again
if FINAL:
    scene.render.filepath = "//renders/Elka_MTree_Hero.png"
    bpy.ops.wm.save_as_mainfile(filepath=blend_path, check_existing=False, compress=True)
    print("FINAL_SAVED", blend_path)
