"""Shared helpers for the MTree Christmas fir scene.

The fir is grown at a larger "modelling size" (K=2.2) because MTree's branch
splitting produces a much richer, more natural canopy there, then the tree
object is scaled down by 1/K to Christmas-tree size.
"""
import math

# ---------------------------------------------------------------------------
# Final fir configuration (values are in native/modelling units, height ~13.7)
# ---------------------------------------------------------------------------
K = 2.2
WORLD_SCALE = 1.0 / K

TRUNK = dict(
    length=5.6 * K,
    start_radius=0.22 * K,
    end_radius=0.03 * K,
    shape=0.9,
    up_attraction=0.9,
    resolution=5.0,
    randomness=0.03,
    seed=42,
)

# Primary branches: the skirt / tiers of the fir
MAIN = dict(
    seed=305,
    length=2.6 * K,
    density=3.5,
    start=0.06,
    end=0.96,
    start_angle=78.0,
    randomness=0.25,
    flatness=0.15,
    up_attraction=0.0,
    gravity=4.0,
    stiffness=0.40,
    split_proba=0.50,
    split_radius=0.50,
    split_angle=30.0,
    break_chance=0.005,
    resolution=4.0,
    start_radius=0.32,
    end_radius=0.05,
    angle_variation=-26.0,
    crown_shape="Conical",
)

# Secondary twigs fill the cone with fine growth
SUB = dict(
    seed=306,
    length=0.95 * K,
    density=7.5,
    start=0.05,
    end=0.98,
    start_angle=55.0,
    randomness=0.45,
    flatness=0.30,
    up_attraction=0.05,
    gravity=2.5,
    stiffness=0.50,
    split_proba=0.35,
    split_radius=0.80,
    split_angle=30.0,
    break_chance=0.010,
    resolution=4.0,
    start_radius=0.35,
    end_radius=0.05,
    angle_variation=8.0,
    crown_shape="Conical",
)


def const(m_tree, value):
    return m_tree.PropertyWrapper(m_tree.ConstantProperty(float(value)))


def make_branch_direct(m_tree, cfg):
    b = m_tree.BranchFunction()
    b.seed = int(cfg["seed"])
    b.length = const(m_tree, cfg["length"])
    b.start_angle = const(m_tree, cfg["start_angle"])
    b.randomness = const(m_tree, cfg["randomness"])
    b.start_radius = const(m_tree, cfg["start_radius"])
    b.end_radius = cfg["end_radius"]
    b.flatness = cfg["flatness"]
    b.break_chance = cfg["break_chance"]
    b.resolution = cfg["resolution"]
    b.distribution.start = cfg["start"]
    b.distribution.end = cfg["end"]
    b.distribution.density = cfg["density"]
    b.distribution.phillotaxis = 137.5
    b.gravity.strength = cfg["gravity"]
    b.gravity.stiffness = cfg["stiffness"]
    b.gravity.up_attraction = cfg["up_attraction"]
    b.split.probability = cfg["split_proba"]
    b.split.radius = cfg["split_radius"]
    b.split.angle = cfg["split_angle"]
    b.crown.shape = getattr(m_tree.CrownShape, cfg["crown_shape"])
    b.crown.angle_variation = cfg["angle_variation"]
    return b


def build_fir_direct(m_tree, trunk_cfg=None, main_cfg=None, sub_cfg=None):
    """Return (m_tree.Tree, native cpp mesh, stats) using the addon's C++ core."""
    import time

    trunk_cfg = trunk_cfg or TRUNK
    main_cfg = main_cfg or MAIN
    sub_cfg = sub_cfg or SUB
    t0 = time.time()
    trunk = m_tree.TrunkFunction()
    for k in ("length", "start_radius", "end_radius", "shape", "up_attraction", "resolution", "randomness"):
        setattr(trunk, k, trunk_cfg[k])
    trunk.seed = trunk_cfg["seed"]
    main = make_branch_direct(m_tree, main_cfg)
    sub = make_branch_direct(m_tree, sub_cfg)
    trunk.add_child(main)
    main.add_child(sub)
    tree = m_tree.Tree()
    tree.set_trunk_function(trunk)
    tree.execute_functions()
    mesher = m_tree.ManifoldMesher()
    mesher.radial_n_points = 24
    mesher.smooth_iterations = 2
    cpp_mesh = mesher.mesh_tree(tree)
    return tree, cpp_mesh, {"seconds": round(time.time() - t0, 2)}


def build_fir_node_tree(bpy, name="MTree_Elka"):
    """Create an editable Mtree node graph matching the direct configuration.

    Returns (node_tree, mesher_node, trunk_node, main_node, sub_node).
    """
    ng = bpy.data.node_groups.new(name, "mt_MtreeNodeTree")
    mesher = ng.nodes.new("mt_MesherNode")
    mesher.location = (0, 0)
    trunk_n = ng.nodes.new("mt_TrunkNode")
    trunk_n.location = (260, 0)
    main_n = ng.nodes.new("mt_BranchNode")
    main_n.location = (540, 0)
    sub_n = ng.nodes.new("mt_BranchNode")
    sub_n.location = (820, 0)

    ng.links.new(mesher.outputs[0], trunk_n.inputs[0])
    ng.links.new(trunk_n.outputs[0], main_n.inputs[0])
    ng.links.new(main_n.outputs[0], sub_n.inputs[0])

    def set_socket(node, prop_name, value):
        for s in node.inputs:
            if getattr(s, "is_property", False) and getattr(s, "property_name", None) == prop_name:
                if s.bl_idname == "mt_IntSocket":
                    s.property_value = int(round(value))
                else:
                    s.property_value = float(value)
                return True
        print("WARNING socket not found", node.name, prop_name)
        return False

    # Trunk
    for prop in ("seed", "length", "start_radius", "end_radius", "shape", "up_attraction", "resolution", "randomness"):
        set_socket(trunk_n, prop, TRUNK[prop])

    # Branch nodes
    def setup_branch(node, cfg):
        for prop in (
            "seed", "start", "end", "length", "branches_density", "start_angle",
            "randomness", "flatness", "up_attraction", "gravity_strength", "stiffness",
            "split_proba", "split_radius", "split_angle", "phillotaxis",
            "break_chance", "resolution", "start_radius",
        ):
            if prop == "branches_density":
                value = cfg["density"]
            elif prop == "gravity_strength":
                value = cfg["gravity"]
            elif prop == "phillotaxis":
                value = cfg.get("phillotaxis", 137.5)
            else:
                value = cfg[prop]
            set_socket(node, prop, value)
        node.crown_shape = cfg["crown_shape"].upper()
        node.angle_variation = cfg["angle_variation"]

    setup_branch(main_n, MAIN)
    setup_branch(sub_n, SUB)

    # Make the node layout readable and open the crown panel by default
    main_n.show_crown = True
    sub_n.show_crown = False
    mesher.radial_resolution = 24
    mesher.smoothness = 2
    mesher.auto_update = True
    return ng, mesher, trunk_n, main_n, sub_n
