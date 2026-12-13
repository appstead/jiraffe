# jiraffe's giraffe: the toy giraffe of a given .blend, leaning forward and turned to look down at what is in front of
# it (the cards it peeks at); Cycles, a transparent background.
# `Blender -b --factory-startup --disable-autoexec <giraffe.blend> --python giraffe.py -- <out.png> <size> [samples]`
import math
import sys

import bpy
from mathutils import Vector

ARGS = sys.argv[sys.argv.index('--') + 1:]
OUT, SIZE = ARGS[0], int(ARGS[1])
SAMPLES = int(ARGS[2]) if len(ARGS) > 2 else 256

scene = bpy.context.scene
giraffe = next(o for o in scene.objects if o.type == 'MESH')
# The file carries an imported take that would set the pose back at render time.
for o in scene.objects:
    o.animation_data_clear()
giraffe.parent = None
giraffe.location = (0, 0, 0)


def natural(material):
    """A matte coat in a giraffe's colours: the toy's salmon patches turn chestnut and its cream body warm tan."""
    nt = material.node_tree
    n, link = nt.nodes, nt.links.new
    p = next(x for x in n if x.bl_idname == 'ShaderNodeBsdfPrincipled')
    p.inputs['Sheen Tint'].default_value = (0.9, 0.68, 0.45, 1)
    p.inputs['Sheen Roughness'].default_value = 0.5
    rough = p.inputs['Roughness'].links[0].from_socket
    matte = n.new('ShaderNodeMapRange')
    matte.inputs['To Min'].default_value = 0.6
    matte.inputs['To Max'].default_value = 0.85
    link(rough, matte.inputs['Value'])
    tex = p.inputs['Base Color'].links[0].from_socket
    # The patches are the reddest part of the texture (hue ~0.04); the body is yellower (~0.09).
    hsv = n.new('ShaderNodeSeparateColor')
    hsv.mode = 'HSV'
    link(tex, hsv.inputs['Color'])
    patch = n.new('ShaderNodeMapRange')
    patch.inputs['From Min'].default_value = 0.076
    patch.inputs['From Max'].default_value = 0.062
    link(hsv.outputs['Red'], patch.inputs['Value'])
    # Black has no hue: the pupils and lash lines stay out of the patches.
    lit = n.new('ShaderNodeMapRange')
    lit.inputs['From Min'].default_value = 0.12
    lit.inputs['From Max'].default_value = 0.3
    link(hsv.outputs['Blue'], lit.inputs['Value'])
    only = n.new('ShaderNodeMath')
    only.operation = 'MULTIPLY'
    link(patch.outputs['Result'], only.inputs[0])
    link(lit.outputs['Result'], only.inputs[1])
    tan = n.new('ShaderNodeMix')
    tan.data_type = 'RGBA'
    tan.blend_type = 'MULTIPLY'
    tan.inputs['B'].default_value = (0.78, 0.56, 0.34, 1)
    link(tex, tan.inputs['A'])
    tan.inputs['Factor'].default_value = 1.0
    coat = n.new('ShaderNodeMix')
    coat.data_type = 'RGBA'
    coat.inputs['B'].default_value = (0.16, 0.055, 0.014, 1)
    link(only.outputs['Value'], coat.inputs['Factor'])
    link(tan.outputs['Result'], coat.inputs['A'])
    # The eyes: their whites are the only greyish part (saturation < 0.55 in linear; the body is > 0.8), the pupils
    # near black. They stay white and black, and glossy, while the coat goes matte.
    white = n.new('ShaderNodeMapRange')
    white.inputs['From Min'].default_value = 0.62
    white.inputs['From Max'].default_value = 0.5
    link(hsv.outputs['Green'], white.inputs['Value'])
    sclera = n.new('ShaderNodeMath')
    sclera.operation = 'MULTIPLY'
    link(white.outputs['Result'], sclera.inputs[0])
    link(lit.outputs['Result'], sclera.inputs[1])
    pupil = n.new('ShaderNodeMapRange')
    pupil.inputs['From Min'].default_value = 0.04
    pupil.inputs['From Max'].default_value = 0.01
    link(hsv.outputs['Blue'], pupil.inputs['Value'])
    eye = n.new('ShaderNodeMath')
    eye.operation = 'MAXIMUM'
    link(sclera.outputs['Value'], eye.inputs[0])
    link(pupil.outputs['Result'], eye.inputs[1])
    clean = n.new('ShaderNodeMix')
    clean.data_type = 'RGBA'
    clean.inputs['B'].default_value = (0.82, 0.8, 0.76, 1)
    link(sclera.outputs['Value'], clean.inputs['Factor'])
    link(coat.outputs['Result'], clean.inputs['A'])
    link(clean.outputs['Result'], p.inputs['Base Color'])
    gloss = n.new('ShaderNodeMix')
    gloss.inputs['B'].default_value = 0.08
    link(eye.outputs['Value'], gloss.inputs['Factor'])
    link(matte.outputs['Result'], gloss.inputs['A'])
    link(gloss.outputs['Result'], p.inputs['Roughness'])
    sheen = n.new('ShaderNodeMapRange')
    sheen.inputs['To Min'].default_value = 0.25
    sheen.inputs['To Max'].default_value = 0.0
    link(eye.outputs['Value'], sheen.inputs['Value'])
    link(sheen.outputs['Result'], p.inputs['Sheen Weight'])
    spec = n.new('ShaderNodeMapRange')
    spec.inputs['To Min'].default_value = 0.3
    spec.inputs['To Max'].default_value = 1.0
    link(eye.outputs['Value'], spec.inputs['Value'])
    link(spec.outputs['Result'], p.inputs['Specular IOR Level'])


for slot in giraffe.material_slots:
    if slot.material and slot.material.node_tree:
        natural(slot.material)
# Its own frame (centimetres, scaled by 0.01): facing -X, standing on z = 0, about 0.13 tall. Nose down, then turned towards the viewer's right.
giraffe.rotation_mode = 'XYZ'
giraffe.rotation_euler = (0, math.radians(-18), math.radians(140))
bpy.context.view_layer.update()


# The head and the top of the neck fill the frame; the body is left to the board in front of it.
top = giraffe.matrix_world @ max(giraffe.data.vertices, key=lambda v: v.co.z).co
target = top + Vector((0, 0, -0.045))
cam = scene.camera
cam.data.lens = 70
cam.data.clip_start = 0.001
cam.location = target + Vector((0.02, -0.2, 0.06))
cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()

# A warm key from the upper left, a cool rim from behind to part the head from a dark page, and a soft fill.
w = bpy.data.worlds.new('world')
w.use_nodes = True
w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.75, 0.72, 0.68, 1)
w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.35
scene.world = w


def light(name, loc, energy, color, size):
    data = bpy.data.lights.new(name, 'AREA')
    data.energy, data.color, data.size = energy, color, size
    o = bpy.data.objects.new(name, data)
    o.location = target + Vector(loc)
    o.rotation_euler = (target - o.location).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(o)


light('key', (-0.25, -0.3, 0.3), 9.0, (1.0, 0.9, 0.8), 0.25)
light('rim', (0.2, 0.25, 0.05), 5.0, (0.75, 0.85, 1.0), 0.2)
light('fill', (0.25, -0.25, -0.05), 2.0, (0.9, 0.92, 1.0), 0.35)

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
r.resolution_percentage = 100
r.film_transparent = True
r.image_settings.file_format = 'PNG'
r.image_settings.color_mode = 'RGBA'
r.filepath = OUT
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
bpy.ops.render.render(write_still=True)
print('RENDERED', OUT)
