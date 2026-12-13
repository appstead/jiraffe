# jiraffe's giraffe: a stylized giraffe whose patches are cards (rectangular cells), rendered with a transparent
# background. `-- <out.png> <size> full|head|peek`: the whole animal, its head, or its head bent down over something
# in front of it (the cards it peeks at), its neck to be hidden behind them.
import math
import sys

import bpy
from mathutils import Vector

ARGS = sys.argv[sys.argv.index('--') + 1:]
OUT, SIZE, MODE = ARGS[0], int(ARGS[1]), (ARGS[2] if len(ARGS) > 2 else 'full')

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
rig = bpy.data.objects.new('rig', None)
scene.collection.objects.link(rig)


def principled(name, color, roughness=0.5, metallic=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = (*color, 1)
    p.inputs['Roughness'].default_value = roughness
    p.inputs['Metallic'].default_value = metallic
    return m


def coat():
    """Cream lines between card-shaped patches: Chebyshev Voronoi, the border where F2 and F1 meet."""
    m = bpy.data.materials.new('coat')
    m.use_nodes = True
    nt = m.node_tree
    n, link = nt.nodes, nt.links.new
    p = n['Principled BSDF']
    p.inputs['Roughness'].default_value = 0.62
    tc = n.new('ShaderNodeTexCoord')
    tc.object = rig
    cells = []
    for feature in ('F1', 'F2'):
        v = n.new('ShaderNodeTexVoronoi')
        v.feature = feature
        v.distance = 'CHEBYCHEV'
        v.inputs['Scale'].default_value = 3.1
        v.inputs['Randomness'].default_value = 0.55
        link(tc.outputs['Object'], v.inputs['Vector'])
        cells.append(v)
    edge = n.new('ShaderNodeMath')
    edge.operation = 'SUBTRACT'
    link(cells[1].outputs['Distance'], edge.inputs[0])
    link(cells[0].outputs['Distance'], edge.inputs[1])
    inside = n.new('ShaderNodeMapRange')
    inside.inputs['From Min'].default_value = 0.035
    inside.inputs['From Max'].default_value = 0.06
    link(edge.outputs['Value'], inside.inputs['Value'])
    # Patches fade towards the hooves and under the belly, as on a real giraffe.
    xyz = n.new('ShaderNodeSeparateXYZ')
    link(tc.outputs['Object'], xyz.inputs['Vector'])
    low = n.new('ShaderNodeMapRange')
    low.inputs['From Min'].default_value = 0.35
    low.inputs['From Max'].default_value = 1.3
    link(xyz.outputs['Z'], low.inputs['Value'])
    patch = n.new('ShaderNodeMath')
    patch.operation = 'MULTIPLY'
    link(inside.outputs['Result'], patch.inputs[0])
    link(low.outputs['Result'], patch.inputs[1])
    tone = n.new('ShaderNodeValToRGB')
    tone.color_ramp.elements[0].color = (0.36, 0.13, 0.035, 1)
    tone.color_ramp.elements[1].color = (0.62, 0.27, 0.06, 1)
    shade = n.new('ShaderNodeSeparateColor')
    link(cells[0].outputs['Color'], shade.inputs['Color'])
    link(shade.outputs['Red'], tone.inputs['Fac'])
    mix = n.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    mix.inputs['A'].default_value = (0.93, 0.8, 0.58, 1)
    link(patch.outputs['Value'], mix.inputs['Factor'])
    link(tone.outputs['Color'], mix.inputs['B'])
    link(mix.outputs['Result'], p.inputs['Base Color'])
    bump = n.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.15
    link(patch.outputs['Value'], bump.inputs['Height'])
    link(bump.outputs['Normal'], p.inputs['Normal'])
    return m


COAT = coat()
DARK = principled('dark', (0.06, 0.035, 0.02), roughness=0.55)
EYE = principled('eye', (0.005, 0.005, 0.008), roughness=0.08)
body_parts, extras = [], []


def ell(loc, scale, rot=(0, 0, 0), keep=None):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=1, location=loc, rotation=rot, segments=40, ring_count=20)
    o = bpy.context.object
    o.scale = scale
    (body_parts if keep is None else extras).append(o)
    if keep:
        o.data.materials.append(keep)
        bpy.ops.object.shade_smooth()
    return o


def limb(a, b, r1, r2, keep=None):
    a, b = Vector(a), Vector(b)
    d = b - a
    bpy.ops.mesh.primitive_cone_add(vertices=40, radius1=r1, radius2=r2, depth=d.length, location=(a + b) / 2)
    o = bpy.context.object
    o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    (body_parts if keep is None else extras).append(o)
    if keep:
        o.data.materials.append(keep)
        bpy.ops.object.shade_smooth()
    for end, r in ((a, r1), (b, r2)):
        if keep is None:
            ell(end, (r, r, r))
    return o


# Facing +X. Body, chest and rump; the shoulders stand higher than the hips.
ell((0, 0, 2.3), (1.1, 0.5, 0.56), rot=(0, math.radians(-9), 0))
ell((0.72, 0, 2.48), (0.55, 0.47, 0.58))
ell((-0.78, 0, 2.2), (0.48, 0.45, 0.5))
# The neck and the head, its nose a little down; peeking, the head bends further down at the top of the neck.
TILT = math.radians(48) if MODE == 'peek' else 0.0
PIVOT = Vector((1.72, 0, 4.5))


def h(p):
    q = Vector(p) - PIVOT
    return PIVOT + Vector((q.x * math.cos(TILT) + q.z * math.sin(TILT), q.y, -q.x * math.sin(TILT) + q.z * math.cos(TILT)))


def hr(rot):
    return (rot[0], rot[1] + TILT, rot[2])


limb((0.78, 0, 2.6), (1.72, 0, 4.5), 0.36, 0.15)
ell(h((1.8, 0, 4.68)), (0.23, 0.17, 0.2), rot=hr((0, 0, 0)))
limb(h((1.8, 0, 4.68)), h((2.42, 0, 4.42)), 0.19, 0.12)
ell(h((2.42, 0, 4.42)), (0.15, 0.12, 0.12))
for s in (-1, 1):
    ell(h((1.74, s * 0.24, 4.85)), (0.05, 0.15, 0.06), rot=hr((s * 0.35, 0, s * 0.25)))
    limb(h((1.84, s * 0.08, 4.84)), h((1.8, s * 0.12, 5.14)), 0.04, 0.032)
    ell(h((1.8, s * 0.12, 5.16)), (0.055, 0.055, 0.05), keep=DARK)
    ell(h((1.95, s * 0.135, 4.76)), (0.04, 0.035, 0.04), rot=hr((0, 0, 0)), keep=EYE)
# Legs: walking, the near front leg forward. (hip, knee, foot)
LEGS = [((0.78, -0.2, 2.0), (0.92, -0.22, 1.0), (1.08, -0.22, 0.1)), ((0.72, 0.2, 2.0), (0.7, 0.22, 1.0), (0.62, 0.22, 0.1)),
        ((-0.82, -0.2, 2.05), (-0.98, -0.22, 1.05), (-0.78, -0.22, 0.1)), ((-0.85, 0.2, 2.05), (-0.95, 0.22, 1.05), (-1.05, 0.22, 0.1))]
for i, (hip, knee, foot) in enumerate(LEGS):
    limb(hip, knee, 0.17 if i > 1 else 0.13, 0.075)
    limb(knee, foot, 0.075, 0.058)
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.075, depth=0.12, location=(foot[0], foot[1], 0.06))
    o = bpy.context.object
    o.data.materials.append(DARK)
    extras.append(o)
# The tail with its tuft, and the mane along the back of the neck.
limb((-1.2, 0, 2.42), (-1.38, 0, 1.6), 0.03, 0.022, keep=COAT)
ell((-1.4, 0, 1.5), (0.06, 0.06, 0.13), keep=DARK)
d = (Vector((1.72, 0, 4.5)) - Vector((0.78, 0, 2.6))).normalized()
back = Vector((-d.z, 0, d.x))
for i in range(12):
    t = i / 11
    c = Vector((0.78, 0, 2.6)).lerp(Vector((1.72, 0, 4.55)), 0.08 + 0.9 * t)
    r = 0.36 + (0.15 - 0.36) * (0.08 + 0.9 * t)
    ell(c + back * (r * 0.95), (0.07, 0.035, 0.09), rot=(0, math.atan2(d.x, d.z), 0), keep=DARK)

# One skin: the parts joined and remeshed into a single surface, then smoothed.
bpy.ops.object.select_all(action='DESELECT')
for o in body_parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = body_parts[0]
bpy.ops.object.join()
skin = bpy.context.object
skin.data.materials.append(COAT)
rm = skin.modifiers.new('remesh', 'REMESH')
rm.mode = 'VOXEL'
rm.voxel_size = 0.012 if MODE in ('head', 'peek') else 0.018
sm = skin.modifiers.new('smooth', 'CORRECTIVE_SMOOTH')
sm.iterations = 12
sm.smooth_type = 'LENGTH_WEIGHTED'
sm.use_only_smooth = True
skin.modifiers.new('subdivide', 'SUBSURF').render_levels = 1
bpy.ops.object.shade_smooth()
for o in [skin, *extras]:
    o.parent = rig
rig.rotation_euler = (0, 0, math.radians(-42 if MODE == 'peek' else -28))
bpy.context.view_layer.update()

cam_data = bpy.data.cameras.new('cam')
cam = bpy.data.objects.new('cam', cam_data)
scene.collection.objects.link(cam)
if MODE == 'head':
    target = rig.matrix_world @ Vector((2.05, 0, 4.72))
    cam_data.lens = 85
    cam.location = target + Vector((1.2, -3.6, 0.35))
elif MODE == 'peek':
    target = rig.matrix_world @ h(Vector((1.95, 0, 4.45))) - Vector((0, 0, 0.6))
    cam_data.lens = 60
    cam.location = target + Vector((0.35, -5.0, 1.1))
else:
    target = rig.matrix_world @ Vector((0.55, 0, 2.72))
    cam_data.lens = 55
    cam.location = target + Vector((1.2, -11.0, 0.8))
cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
scene.camera = cam


def light(name, loc, energy, color, size):
    data = bpy.data.lights.new(name, 'AREA')
    data.energy, data.color, data.size = energy, color, size
    o = bpy.data.objects.new(name, data)
    o.location = target + Vector(loc)
    o.rotation_euler = (target - o.location).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(o)


k = 0.6 if MODE in ('head', 'peek') else 1.0
light('key', (-5, -6, 5), 1600 * k, (1.0, 0.88, 0.74), 4)
light('rim', (5, 5, 4), 2200 * k, (0.42, 0.66, 1.0), 3)
light('rim2', (-5, 5, 1), 1200 * k, (0.42, 0.66, 1.0), 3)
light('fill', (4, -7, -1), 380 * k, (0.85, 0.88, 1.0), 5)

world = bpy.data.worlds.new('world')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.02, 0.025, 0.035, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.7
scene.world = world

r = scene.render
r.engine = 'BLENDER_EEVEE'
r.resolution_x = r.resolution_y = SIZE
r.film_transparent = True
r.image_settings.file_format = 'PNG'
r.image_settings.color_mode = 'RGBA'
r.filepath = OUT
scene.view_settings.view_transform = 'Standard'
scene.eevee.taa_render_samples = 96
bpy.ops.render.render(write_still=True)
print('RENDERED', OUT)
