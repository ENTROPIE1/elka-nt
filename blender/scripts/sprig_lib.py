"""Procedural fir sprig (a small bottle-brush twig of needles) for MTree's leaf system.

The leaf distribution geometry nodes align the local +Z axis with the branch
direction, so the sprig grows along +Z from its origin.
"""
import math
import random

import bpy


def create_fir_sprig(
    name="MTree_FirSprig",
    length=0.62,
    n_needles=46,
    n_tip_needles=10,
    needle_length=0.19,
    needle_width=0.022,
    seed=7,
    stem_base_radius=0.012,
    stem_tip_radius=0.002,
):
    rng = random.Random(seed)
    verts = []
    faces = []
    mat_index = []
    colors = []

    # --- central twig: tapered four-sided stem ---------------------------
    n_rings = 7
    sides = 4
    ring_start = 0
    for r in range(n_rings):
        t = r / (n_rings - 1)
        z = t * length
        rad = stem_base_radius * (1 - t) ** 0.75 + stem_tip_radius
        for s in range(sides):
            a = math.pi / 4 + s * math.pi / 2
            verts.append((math.cos(a) * rad, math.sin(a) * rad, z))
            colors.append((0.030, 0.018, 0.008, 1.0))
    for r in range(n_rings - 1):
        for s in range(sides):
            a = ring_start + r * sides + s
            b = ring_start + r * sides + (s + 1) % sides
            c = ring_start + (r + 1) * sides + (s + 1) % sides
            d = ring_start + (r + 1) * sides + s
            faces.append((a, b, c, d))
            mat_index.append(1)
    # little end cap at the top
    top = ring_start + (n_rings - 1) * sides
    faces.append((top, top + 1, top + 2, top + 3))
    mat_index.append(1)

    def stem_radius_at(z):
        t = max(0.0, min(1.0, z / length))
        return stem_base_radius * (1 - t) ** 0.75 + stem_tip_radius

    def add_needle(base, phi, beta, ln, width, roll):
        radial = (math.cos(phi), math.sin(phi), 0.0)
        tangent = (-math.sin(phi), math.cos(phi), 0.0)
        sb, cb = math.sin(beta), math.cos(beta)
        d = (sb * radial[0], sb * radial[1], cb)
        # width direction: mostly tangential, rolled slightly around the needle
        # axis so the blades catch light differently.
        cr = math.cos(roll)
        sr = math.sin(roll)
        # d x tangent (unit, perpendicular to both)
        n = (d[1] * tangent[2] - d[2] * tangent[1],
             d[2] * tangent[0] - d[0] * tangent[2],
             d[0] * tangent[1] - d[1] * tangent[0])
        wd = (tangent[0] * cr + n[0] * sr,
              tangent[1] * cr + n[1] * sr,
              tangent[2] * cr + n[2] * sr)
        wl = math.sqrt(sum(v * v for v in wd)) or 1.0
        wd = tuple(v / wl for v in wd)

        i0 = len(verts)
        verts.append(base)
        mx, my, mz = base[0] + d[0] * ln * 0.30, base[1] + d[1] * ln * 0.30, base[2] + d[2] * ln * 0.30
        hw = width * 0.5
        verts.append((mx - wd[0] * hw, my - wd[1] * hw, mz - wd[2] * hw))
        verts.append((base[0] + d[0] * ln, base[1] + d[1] * ln, base[2] + d[2] * ln))
        verts.append((mx + wd[0] * hw, my + wd[1] * hw, mz + wd[2] * hw))
        tint = rng.uniform(0.82, 1.20)
        c_base = (0.0065 * tint, 0.040 * tint, 0.017 * tint, 1.0)
        c_mid = (0.020 * tint, 0.095 * tint, 0.034 * tint, 1.0)
        c_tip = (0.085 * tint, 0.27 * tint, 0.075 * tint, 1.0)
        colors.extend([c_base, c_mid, c_tip, c_mid])
        faces.append((i0, i0 + 1, i0 + 2))
        mat_index.append(0)
        faces.append((i0, i0 + 2, i0 + 3))
        mat_index.append(0)

    # --- spiral needles along the twig -----------------------------------
    gold = math.radians(137.5)
    for i in range(n_needles):
        t = (i + 0.5) / n_needles
        t = 0.035 + 0.94 * t
        phi = i * gold + rng.uniform(-0.18, 0.18)
        beta = math.radians(70.0 - 26.0 * t + rng.uniform(-7.0, 7.0))
        ln = needle_length * (1.0 - 0.30 * t) * rng.uniform(0.82, 1.12)
        width = needle_width * rng.uniform(0.78, 1.15)
        z = t * length
        rr = stem_radius_at(z) * 0.75
        base = (math.cos(phi) * rr, math.sin(phi) * rr, z)
        add_needle(base, phi, beta, ln, width, rng.uniform(-0.28, 0.28))

    # --- forward pointing tip tuft ----------------------------------------
    for i in range(n_tip_needles):
        phi = i * gold * 1.31 + 0.7 + rng.uniform(-0.25, 0.25)
        beta = math.radians(rng.uniform(14.0, 42.0))
        ln = needle_length * rng.uniform(0.55, 0.90)
        width = needle_width * rng.uniform(0.8, 1.08)
        z = length * rng.uniform(0.88, 0.985)
        rr = stem_radius_at(z) * 0.6
        base = (math.cos(phi) * rr, math.sin(phi) * rr, z)
        add_needle(base, phi, beta, ln, width, rng.uniform(-0.3, 0.3))

    mesh = bpy.data.meshes.new(name + "_Mesh")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    col_attr = mesh.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="POINT")
    for i, c in enumerate(colors):
        col_attr.data[i].color = c
    for p, mi in zip(mesh.polygons, mat_index):
        p.material_index = mi
    obj = bpy.data.objects.new(name, mesh)
    return obj
