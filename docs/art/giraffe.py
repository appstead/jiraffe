# jiraffe's giraffe: a realistic head and neck, bent down to look at what is in front of it (the cards it peeks at),
# with fur, a reticulated coat, lashes and tufted ossicones; Cycles, a transparent background.
# `Blender -b --factory-startup --python giraffe.py -- <out.png> <size> [samples]`
import math
import random
import sys

import bpy
from mathutils import Euler, Matrix, Vector

ARGS = sys.argv[sys.argv.index('--') + 1:]
OUT, SIZE = ARGS[0], int(ARGS[1])
SAMPLES = int(ARGS[2]) if len(ARGS) > 2 else 256
random.seed(7)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
rig = bpy.data.objects.new('rig', None)
scene.collection.objects.link(rig)

# The head's own frame: x along the face towards the nose, z up from the forehead. It hangs from the top of the neck,
# bent down by TILT; the neck rises from the shoulders, leaning forward.
TILT = math.radians(62)
HEAD = Matrix.Translation((0.0, 0.0, 0.0)) @ Matrix.Rotation(TILT, 4, 'Y')
NECK_TOP, NECK_BASE = Vector((-0.06, 0, -0.06)), Vector((-0.55, 0, -1.75))


def head_point(p):
    return HEAD @ Vector(p)


# The coat: liver-chestnut patches parted by cream lines, irregular, smaller and paler on the face.
def coat_group():
    g = bpy.data.node_groups.new('coat', 'ShaderNodeTree')
    g.interface.new_socket('Color', in_out='OUTPUT', socket_type='NodeSocketColor')
    g.interface.new_socket('Line', in_out='OUTPUT', socket_type='NodeSocketFloat')
    n, link = g.nodes, g.links.new
    out = n.new('NodeGroupOutput')
    tc = n.new('ShaderNodeTexCoord')
    tc.object = rig
    co = tc.outputs['Object']
    # How much of the face a point is: near the head's centre the patches shrink and the muzzle goes tan.
    centre = head_point((0.22, 0, -0.02))
    dist = n.new('ShaderNodeVectorMath')
    dist.operation = 'DISTANCE'
    dist.inputs[1].default_value = centre
    link(co, dist.inputs[0])
    face = n.new('ShaderNodeMapRange')
    face.inputs['From Min'].default_value = 0.42
    face.inputs['From Max'].default_value = 0.26
    link(dist.outputs['Value'], face.inputs['Value'])
    scale = n.new('ShaderNodeMapRange')
    scale.inputs['To Min'].default_value = 7.5
    scale.inputs['To Max'].default_value = 15.0
    link(face.outputs['Result'], scale.inputs['Value'])
    # Ragged edges: the coordinates wander before the cells are found.
    noise = n.new('ShaderNodeTexNoise')
    noise.noise_dimensions = '3D'
    noise.inputs['Scale'].default_value = 9.0
    noise.inputs['Detail'].default_value = 6.0
    link(co, noise.inputs['Vector'])
    centred = n.new('ShaderNodeVectorMath')
    centred.operation = 'SUBTRACT'
    centred.inputs[1].default_value = (0.5, 0.5, 0.5)
    link(noise.outputs['Color'], centred.inputs[0])
    wobble = n.new('ShaderNodeVectorMath')
    wobble.operation = 'SCALE'
    wobble.inputs['Scale'].default_value = 0.035
    link(centred.outputs['Vector'], wobble.inputs[0])
    moved = n.new('ShaderNodeVectorMath')
    moved.operation = 'ADD'
    link(co, moved.inputs[0])
    link(wobble.outputs['Vector'], moved.inputs[1])
    edge = n.new('ShaderNodeTexVoronoi')
    edge.feature = 'DISTANCE_TO_EDGE'
    link(moved.outputs['Vector'], edge.inputs['Vector'])
    link(scale.outputs['Result'], edge.inputs['Scale'])
    cell = n.new('ShaderNodeTexVoronoi')
    cell.feature = 'F1'
    link(moved.outputs['Vector'], cell.inputs['Vector'])
    link(scale.outputs['Result'], cell.inputs['Scale'])
    inside = n.new('ShaderNodeMapRange')
    inside.inputs['From Min'].default_value = 0.022
    inside.inputs['From Max'].default_value = 0.045
    link(edge.outputs['Distance'], inside.inputs['Value'])
    tone = n.new('ShaderNodeValToRGB')
    tone.color_ramp.elements[0].color = (0.09, 0.032, 0.011, 1)
    tone.color_ramp.elements[1].color = (0.24, 0.09, 0.028, 1)
    sep = n.new('ShaderNodeSeparateColor')
    link(cell.outputs['Color'], sep.inputs['Color'])
    link(sep.outputs['Red'], tone.inputs['Fac'])
    # Inside a patch the colour deepens towards its middle, as on a real coat.
    deep = n.new('ShaderNodeMix')
    deep.data_type = 'RGBA'
    deep.blend_type = 'MULTIPLY'
    deep.inputs['Factor'].default_value = 0.35
    link(tone.outputs['Color'], deep.inputs['A'])
    mid = n.new('ShaderNodeMapRange')
    mid.inputs['From Min'].default_value = 0.25
    mid.inputs['From Max'].default_value = 0.05
    mid.inputs['To Min'].default_value = 0.75
    link(edge.outputs['Distance'], mid.inputs['Value'])
    gray = n.new('ShaderNodeCombineColor')
    for ch in ('Red', 'Green', 'Blue'):
        link(mid.outputs['Result'], gray.inputs[ch])
    link(gray.outputs['Color'], deep.inputs['B'])
    cream = (0.6, 0.48, 0.33, 1)
    mix = n.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    mix.inputs['A'].default_value = cream
    link(inside.outputs['Result'], mix.inputs['Factor'])
    link(deep.outputs['Result'], mix.inputs['B'])
    # The muzzle and the lower face: plain tan, the patches fading out.
    muzzle_d = n.new('ShaderNodeVectorMath')
    muzzle_d.operation = 'DISTANCE'
    muzzle_d.inputs[1].default_value = head_point((0.52, 0, -0.08))
    link(co, muzzle_d.inputs[0])
    muzzle = n.new('ShaderNodeMapRange')
    muzzle.inputs['From Min'].default_value = 0.2
    muzzle.inputs['From Max'].default_value = 0.08
    link(muzzle_d.outputs['Value'], muzzle.inputs['Value'])
    tan = n.new('ShaderNodeMix')
    tan.data_type = 'RGBA'
    tan.inputs['B'].default_value = (0.2, 0.12, 0.07, 1)
    link(muzzle.outputs['Result'], tan.inputs['Factor'])
    link(mix.outputs['Result'], tan.inputs['A'])
    link(tan.outputs['Result'], out.inputs['Color'])
    line = n.new('ShaderNodeMath')
    line.operation = 'SUBTRACT'
    line.inputs[0].default_value = 1.0
    link(inside.outputs['Result'], line.inputs[1])
    link(line.outputs['Value'], out.inputs['Line'])
    return g


COAT = coat_group()


def skin_material():
    m = bpy.data.materials.new('skin')
    m.use_nodes = True
    nt = m.node_tree
    n, link = nt.nodes, nt.links.new
    p = n['Principled BSDF']
    grp = n.new('ShaderNodeGroup')
    grp.node_tree = COAT
    link(grp.outputs['Color'], p.inputs['Base Color'])
    p.inputs['Roughness'].default_value = 0.72
    p.inputs['Subsurface Weight'].default_value = 0.06
    p.inputs['Subsurface Radius'].default_value = (0.02, 0.008, 0.004)
    p.inputs['Sheen Weight'].default_value = 0.6
    p.inputs['Sheen Roughness'].default_value = 0.4
    p.inputs['Sheen Tint'].default_value = (0.95, 0.85, 0.7, 1)
    # Short fur and the folds of the skin: fine noise for the hair, a coarse one for the hide.
    fine = n.new('ShaderNodeTexNoise')
    fine.inputs['Scale'].default_value = 900.0
    fine.inputs['Detail'].default_value = 2.0
    coarse = n.new('ShaderNodeTexNoise')
    coarse.inputs['Scale'].default_value = 40.0
    coarse.inputs['Detail'].default_value = 8.0
    tc = n.new('ShaderNodeTexCoord')
    tc.object = rig
    link(tc.outputs['Object'], fine.inputs['Vector'])
    link(tc.outputs['Object'], coarse.inputs['Vector'])
    b1 = n.new('ShaderNodeBump')
    b1.inputs['Strength'].default_value = 0.12
    b1.inputs['Distance'].default_value = 0.001
    link(coarse.outputs['Fac'], b1.inputs['Height'])
    b2 = n.new('ShaderNodeBump')
    b2.inputs['Strength'].default_value = 0.25
    b2.inputs['Distance'].default_value = 0.0005
    link(fine.outputs['Fac'], b2.inputs['Height'])
    link(b1.outputs['Normal'], b2.inputs['Normal'])
    link(b2.outputs['Normal'], p.inputs['Normal'])
    return m


def hair_material(name, color=None, melanin=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    n, link = nt.nodes, nt.links.new
    n.remove(n['Principled BSDF'])
    h = n.new('ShaderNodeBsdfHairPrincipled')
    h.parametrization = 'COLOR' if color is None and melanin is None else ('MELANIN' if melanin is not None else 'COLOR')
    h.inputs['Roughness'].default_value = 0.35
    h.inputs['Radial Roughness'].default_value = 0.5
    if melanin is not None:
        h.inputs['Melanin'].default_value = melanin
        h.inputs['Melanin Redness'].default_value = 0.55
    elif color is not None:
        h.inputs['Color'].default_value = (*color, 1)
    else:
        grp = n.new('ShaderNodeGroup')
        grp.node_tree = COAT
        link(grp.outputs['Color'], h.inputs['Color'])
    link(h.outputs['BSDF'], n['Material Output'].inputs['Surface'])
    return m


def principled(name, color, roughness, coat=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = (*color, 1)
    p.inputs['Roughness'].default_value = roughness
    p.inputs['Coat Weight'].default_value = coat
    return m


SKIN = skin_material()
FUR = hair_material('fur')
MANE = hair_material('mane', melanin=0.75)
TUFT = hair_material('tuft', melanin=0.97)
LASH = hair_material('lash', melanin=0.98)
EYE = principled('eye', (0.03, 0.015, 0.008), 0.03, coat=1.0)
NOSE = principled('nose', (0.08, 0.05, 0.04), 0.45)
EAR_IN = principled('ear-in', (0.55, 0.42, 0.32), 0.8)

skin_parts, others = [], []


def blob(loc, radii, rot=(0, 0, 0), frame=None, keep=None):
    """An ellipsoid, in the head's frame unless another frame is given; part of the skin unless kept apart."""
    bpy.ops.mesh.primitive_uv_sphere_add(radius=1, segments=48, ring_count=24)
    o = bpy.context.object
    f = HEAD if frame is None else frame
    o.matrix_world = f @ Matrix.Translation(loc) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*radii, 1))
    if keep:
        o.data.materials.append(keep)
        bpy.ops.object.shade_smooth()
        others.append(o)
    else:
        skin_parts.append(o)
    return o


WORLD = Matrix.Identity(4)

# The neck: deeper front to back than it is wide, thickening towards the shoulders.
for i in range(40):
    t = i / 39
    c = NECK_TOP.lerp(NECK_BASE, t)
    axis = NECK_BASE - NECK_TOP
    ang = math.atan2(axis.x, axis.z)
    blob(c, (0.1 + 0.18 * t ** 1.3, 0.075 + 0.13 * t ** 1.3, 0.12), rot=(0, ang, 0), frame=WORLD)
# The throat bulges under the jaw where the neck meets the head.
blob(head_point((-0.02, 0, -0.13)), (0.1, 0.07, 0.09), frame=WORLD)

# The skull: cranium, the median boss on the forehead, the wide cheeks, the long face, the lips.
blob((0.02, 0, 0.0), (0.16, 0.105, 0.12))
blob((0.13, 0, 0.085), (0.07, 0.045, 0.035))
blob((0.0, 0, -0.07), (0.14, 0.095, 0.075))
for x, rw, rh, z in ((0.14, 0.085, 0.1, -0.01), (0.24, 0.072, 0.088, -0.025), (0.34, 0.062, 0.078, -0.04), (0.44, 0.058, 0.07, -0.055)):
    blob((x, 0, z), (0.08, rw, rh))
blob((0.06, 0, -0.105), (0.12, 0.07, 0.04))
blob((0.25, 0, -0.105), (0.17, 0.048, 0.03))
blob((0.49, 0, -0.06), (0.06, 0.056, 0.066))
blob((0.51, 0, -0.103), (0.046, 0.054, 0.034))
blob((0.46, 0, -0.14), (0.05, 0.045, 0.022))
# Eye sockets and brows: the eyes sit high on the sides, under a ridge of bone.
for s in (-1, 1):
    blob((0.07, s * 0.08, 0.035), (0.05, 0.028, 0.042))
    blob((0.08, s * 0.1, 0.07), (0.045, 0.018, 0.014), rot=(0, 0.15, 0))
    blob((0.075, s * 0.1, 0.0), (0.04, 0.016, 0.012))

# One skin: the parts remeshed into a single surface, smoothed, then subdivided.
bpy.ops.object.select_all(action='DESELECT')
for o in skin_parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = skin_parts[0]
bpy.ops.object.join()
skin = bpy.context.object
skin.name = 'skin'
skin.data.materials.append(SKIN)
# The joined skin keeps the first part's transform; hair lengths are in object space, so make it the world's.
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
rm = skin.modifiers.new('remesh', 'REMESH')
rm.mode = 'VOXEL'
rm.voxel_size = 0.006
sm = skin.modifiers.new('smooth', 'CORRECTIVE_SMOOTH')
sm.iterations = 30
sm.use_only_smooth = True
bpy.ops.object.modifier_apply(modifier='remesh')
bpy.ops.object.modifier_apply(modifier='smooth')
bpy.ops.object.shade_smooth()

# Eyes: dark, glossy, half under their lids; long lashes on the upper lid.
for s in (-1, 1):
    blob((0.075, s * 0.106, 0.034), (0.028, 0.02, 0.024), keep=EYE)
    for k in range(12):
        u = (k / 11 - 0.5) * 1.6
        root = Vector((0.075 + 0.026 * math.sin(u), s * (0.12 + 0.004 * math.cos(u)), 0.034 + 0.022 * math.cos(u)))
        tip = root + Vector((0.006 + 0.01 * math.sin(u), s * 0.012, 0.022 + random.uniform(-0.004, 0.004)))
        mid = (root + tip) / 2 + Vector((0, s * 0.008, -0.002))
        data = bpy.data.curves.new('lash', 'CURVE')
        data.dimensions = '3D'
        data.bevel_depth = 0.0007
        sp = data.splines.new('POLY')
        sp.points.add(2)
        for pt, c in zip(sp.points, (root, mid, tip)):
            pt.co = (*(HEAD @ c), 1)
        sp.points[2].radius = 0.2
        lash = bpy.data.objects.new('lash', data)
        scene.collection.objects.link(lash)
        lash.data.materials.append(LASH)
        others.append(lash)
# Nostrils: dark slits along the top of the muzzle.
for s in (-1, 1):
    blob((0.505, s * 0.042, -0.035), (0.02, 0.006, 0.009), rot=(0, 0.5, s * 0.35), keep=NOSE)
blob((0.545, 0, -0.1), (0.008, 0.04, 0.003), keep=NOSE)


def furry(obj, *, length, count, children, material, radius=0.0004, rough=0.002, clump=0.0, render_emitter=True):
    """Hair strands grown along an object's normals: Cycles renders them as curves."""
    obj.data.materials.append(material)
    obj.modifiers.new('hair', 'PARTICLE_SYSTEM')
    ps = obj.particle_systems[-1]
    st = ps.settings
    st.type = 'HAIR'
    st.count = count
    st.hair_length = length
    st.material_slot = material.name
    st.child_type = 'INTERPOLATED'
    st.child_percent = 1
    st.rendered_child_count = children
    st.roughness_1 = rough
    st.roughness_endpoint = rough * 2
    st.clump_factor = clump
    st.root_radius = 1.0
    st.tip_radius = 0.1
    st.radius_scale = radius
    st.display_step = 3
    obj.show_instancer_for_render = render_emitter
    st.render_step = 4
    return ps


# Ears: leaves cupped to the front, held out and a little back; pale inside, furred.
ears = []


def leaf(base, tip, width, thick, material):
    """A pointed leaf from base to tip, its face turned up from the forehead, widest a third of the way out."""
    base, tip = Vector(base), Vector(tip)
    bpy.ops.mesh.primitive_cone_add(vertices=48, radius1=width, radius2=0.003, depth=(tip - base).length)
    o = bpy.context.object
    for v in o.data.vertices:
        v.co.x *= thick / width
        # Fuller near the base, then tapering to the point.
        t = v.co.z / (tip - base).length + 0.5
        v.co.y *= 1.0 + 0.5 * math.sin(math.pi * min(t * 1.4, 1.0))
    # Local z along the ear, local x (the thin axis) up from the forehead: with the head bent, the cup faces forward.
    along = (tip - base).normalized()
    face = Vector((0, 0, 1))
    face = (face - along * face.dot(along)).normalized()
    side = along.cross(face)
    turn = Matrix((face, side, along)).transposed().to_4x4()
    o.matrix_world = HEAD @ Matrix.Translation((base + tip) / 2) @ turn
    o.modifiers.new('subdivide', 'SUBSURF').levels = 2
    o.data.materials.append(material)
    bpy.ops.object.shade_smooth()
    others.append(o)
    return o


for s in (-1, 1):
    ears.append(leaf((-0.04, s * 0.09, 0.075), (-0.2, s * 0.21, 0.07), 0.075, 0.016, SKIN))
    leaf((-0.045, s * 0.093, 0.084), (-0.19, s * 0.2, 0.079), 0.058, 0.006, EAR_IN)
# Ossicones: skin-covered horns with black tufts.
tufts = []
for s in (-1, 1):
    base, top = Vector((-0.03, s * 0.045, 0.1)), Vector((-0.075, s * 0.07, 0.27))
    bpy.ops.mesh.primitive_cone_add(vertices=40, radius1=0.026, radius2=0.021, depth=(top - base).length)
    o = bpy.context.object
    o.matrix_world = HEAD @ Matrix.Translation((base + top) / 2) @ (top - base).to_track_quat('Z', 'Y').to_matrix().to_4x4()
    o.data.materials.append(SKIN)
    bpy.ops.object.shade_smooth()
    others.append(o)
    tuft = blob(tuple(top + Vector((0, 0, 0.004))), (0.024, 0.024, 0.014), keep=TUFT)
    bpy.ops.object.select_all(action='DESELECT')
    tuft.select_set(True)
    bpy.context.view_layer.objects.active = tuft
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    tufts.append(tuft)

# The mane: short, upright, dark, along the back of the neck from the poll down.
axis = (NECK_BASE - NECK_TOP).normalized()
back = Vector((-axis.z, 0, axis.x))
if back.x > 0:
    back = -back
pts = []
for i in range(40):
    t = i / 39
    c = NECK_TOP.lerp(NECK_BASE, 0.03 + 0.6 * t)
    r = 0.1 + 0.18 * (0.03 + 0.6 * t) ** 1.3
    pts.append(c + back * (r * 0.93))
mesh = bpy.data.meshes.new('mane')
verts, faces = [], []
for i, p in enumerate(pts):
    verts += [tuple(p + Vector((0, -0.012, 0))), tuple(p + Vector((0, 0.012, 0)))]
    if i:
        faces.append((2 * i - 2, 2 * i - 1, 2 * i + 1, 2 * i))
mesh.from_pydata(verts, [], faces)
mesh.update()
# Its strands grow along its normal: out of the back of the neck, not into it.
if mesh.polygons[0].normal.dot(back) < 0:
    mesh.flip_normals()
mane = bpy.data.objects.new('mane', mesh)
scene.collection.objects.link(mane)
others.append(mane)
mane.data.materials.append(MANE)

for o in [skin, *others]:
    o.parent = rig
rig.rotation_euler = (0, 0, math.radians(-24))
bpy.context.view_layer.update()

furry(skin, length=0.006, count=60000, children=8, material=FUR, radius=0.0002, rough=0.0015)
furry(mane, length=0.06, count=1500, children=20, material=MANE, radius=0.0008, rough=0.012, clump=0.15, render_emitter=False)
# A mane is ragged: strands of uneven length, not a trimmed sheet.
mst = mane.particle_systems[0].settings
mst.child_length = 0.75
mst.child_length_threshold = 0.4
mst.roughness_2 = 0.02
mst.roughness_2_threshold = 0.3
for ear in ears:
    furry(ear, length=0.004, count=6000, children=6, material=FUR, radius=0.00015, rough=0.001)
for tuft in tufts:
    furry(tuft, length=0.016, count=300, children=12, material=TUFT, radius=0.0005, rough=0.002, clump=0.6)

cam_data = bpy.data.cameras.new('cam')
cam = bpy.data.objects.new('cam', cam_data)
scene.collection.objects.link(cam)
target = rig.matrix_world @ (head_point((0.25, 0, -0.03)) + Vector((0, 0, -0.12)))
cam_data.lens = 70
cam.location = target + Vector((0.25, -3.0, 0.75))
cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
scene.camera = cam

# Daylight: a sky and its sun, warm, from the upper left; a cool rim from behind to part the head from a dark page.
world = bpy.data.worlds.new('world')
world.use_nodes = True
sky = world.node_tree.nodes.new('ShaderNodeTexSky')
sky.sky_type = 'MULTIPLE_SCATTERING'
sky.sun_elevation = math.radians(32)
sky.sun_rotation = math.radians(-140)
bg = world.node_tree.nodes['Background']
bg.inputs['Strength'].default_value = 0.08
world.node_tree.links.new(sky.outputs['Color'], bg.inputs['Color'])
scene.world = world


def light(name, kind, loc, energy, color, size=1.0):
    data = bpy.data.lights.new(name, kind)
    data.energy, data.color = energy, color
    if kind == 'AREA':
        data.size = size
    else:
        data.angle = math.radians(3)
    o = bpy.data.objects.new(name, data)
    o.location = target + Vector(loc)
    o.rotation_euler = (target - o.location).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(o)


light('sun', 'SUN', (-3, -2.5, 3.5), 4.2, (1.0, 0.9, 0.78))
light('rim', 'AREA', (1.8, 2.2, 1.2), 160, (0.55, 0.72, 1.0), 1.5)
light('fill', 'AREA', (1.5, -2.5, -0.5), 40, (0.85, 0.9, 1.0), 2.5)

r = scene.render
r.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'METAL'
prefs.get_devices()
for d in prefs.devices:
    d.use = d.type == 'METAL'
scene.cycles.device = 'GPU'
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
r.resolution_x = r.resolution_y = SIZE
r.film_transparent = True
r.image_settings.file_format = 'PNG'
r.image_settings.color_mode = 'RGBA'
r.filepath = OUT
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.view_settings.exposure = -0.5
bpy.ops.render.render(write_still=True)
print('RENDERED', OUT)
