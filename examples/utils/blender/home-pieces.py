"""
Builds the pieces that the AR hit test example places on the surfaces of a room, each a GLB of
its own in `assets/models/`:

- `wall-clock.glb`, for walls: a round wall clock, 32 cm across, with an oak rim, a warm white
  dial and black hands. Its centre is at the origin, its back against the wall at z 0, and it
  faces +Z with 12 o'clock at +Y, the way the engine sees it. Its hands are nodes of their own,
  which turn about Z to tell the time.
- `table-lamp.glb`, for tables: a ceramic table lamp, 47 cm tall, whose linen drum shade glows,
  as if the lamp were on.
- `potted-plant.glb`, for floors: a snake plant in a terracotta pot, 1.1 m tall.

The lamp and the plant stand at the origin and face +Z. Like the lounge chair's, their materials
are physically based, lit at runtime, with baked colour and occlusion, apart from the glowing
shade, which is unlit. Each piece comes with a soft contact shadow, baked under a white sky, as
a transparent square: on the wall around the clock, and on the floor or table under the others.

Run from the examples folder:

    blender --background --factory-startup --python utils/blender/home-pieces.py -- [--only=clock,lamp,plant] [--preview] [--fast]

--only builds some of the pieces, --preview renders views to check in `utils/blender/out`
instead of baking, and --fast bakes with few samples, to try changes quickly.
"""

import math
import os
import random
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import common  # noqa: E402

ARGS = common.args()
PREVIEW = '--preview' in ARGS
FAST = '--fast' in ARGS
ONLY = next((a.split('=', 1)[1].split(',') for a in ARGS if a.startswith('--only=')), ['clock', 'lamp', 'plant'])
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out')
MODELS = os.path.join(HERE, '..', '..', 'assets', 'models')
os.makedirs(OUT, exist_ok=True)

# ----- Helpers -----


def new_scene():
    """Starts a piece in an empty scene, with a world whose background the previews and the bakes
    set."""
    scene = common.reset_scene()
    world = bpy.data.worlds.new('World')
    if world.node_tree is None:
        world.use_nodes = True
    scene.world = world
    scene.view_settings.look = 'AgX - Medium High Contrast'
    background = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    return scene, world, background


def studio_light(world, background):
    """Lights the previews with the Studio's environment, when it has been rendered."""
    env = os.path.join(OUT, 'xr-studio-env.hdr')
    if os.path.exists(env):
        tex = world.node_tree.nodes.new('ShaderNodeTexEnvironment')
        tex.image = bpy.data.images.load(env)
        world.node_tree.links.new(tex.outputs['Color'], background.inputs['Color'])


def smooth(obj, angle=35):
    """Shades an object smooth, apart from its edges sharper than an angle in degrees."""
    obj.data.shade_smooth()
    obj.data.set_sharp_from_angle(angle=math.radians(angle))
    return obj


def weld(obj):
    """Merges the vertices of an object that lie at the same place, such as along the seam of a
    turned ring, and turns its faces outwards."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    return obj


def face_axis(obj, outward):
    """Turns the faces of a surface turned about the z axis away from the axis, or towards it."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.normal_update()
    flip = []
    for f in bm.faces:
        c = f.calc_center_median()
        if (f.normal.dot(Vector((c.x, c.y, 0))) > 0) != outward:
            flip.append(f)
    bmesh.ops.reverse_faces(bm, faces=flip)
    bm.to_mesh(obj.data)
    bm.free()
    return obj


def transform(objs, matrix):
    for obj in objs:
        obj.data.transform(matrix)
        obj.data.update()


def spline(points, samples):
    """Samples a smooth curve through points, such as the (radius, height) profile of a turned
    pot: a Catmull-Rom spline."""
    pts = [Vector(p) for p in points]
    pts = [pts[0] * 2 - pts[1]] + pts + [pts[-1] * 2 - pts[-2]]
    segments = len(points) - 1
    out = []
    for i in range(samples + 1):
        s = i / samples * segments
        k = min(int(s), segments - 1)
        f = s - k
        p0, p1, p2, p3 = pts[k:k + 4]
        p = 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f +
                   (3 * p1 - p0 - 3 * p2 + p3) * f * f * f)
        out.append((p.x, p.y))
    return out


def rounded_section(r0, r1, z0, z1, radii, segments=6):
    """The section of a turned ring, from radius r0 to r1 and height z0 to z1, counter-clockwise
    as (radius, height), with its corners rounded by radii: outer bottom, outer top, inner top and
    inner bottom."""
    ob, ot, it, ib = radii
    corners = [(r1 - ob, z0 + ob, -90, ob), (r1 - ot, z1 - ot, 0, ot), (r0 + it, z1 - it, 90, it),
               (r0 + ib, z0 + ib, 180, ib)]
    points = []
    for cr, cz, start, r in corners:
        for i in range(segments + 1):
            a = math.radians(start + 90 * i / segments)
            points.append((cr + r * math.cos(a), cz + r * math.sin(a)))
    return points


def circle(radius, centre=(0, 0), segments=24):
    cx, cy = centre
    return [(cx + radius * math.cos(2 * math.pi * i / segments), cy + radius * math.sin(2 * math.pi * i / segments))
            for i in range(segments)]


def ring(name, radius, height, thickness, material, segments=96):
    """A round ring lying flat, like the binding around the edge of a lamp shade."""
    section = [(radius + x, height + y) for x, y in circle(thickness, segments=12)]
    return weld(common.lathe(name, section + [section[0]], material=material, segments=segments))


def tube(name, path, radius, material=None, segments=10):
    """A round rod along a path of points, with flat ends."""
    path = [Vector(p) for p in path]
    bm = bmesh.new()
    rings = []
    side = None
    for i, p in enumerate(path):
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        # the rod's section turns as little as it can from one point to the next
        side = t.orthogonal() if side is None else side - t * side.dot(t)
        side.normalize()
        up = t.cross(side)
        rings.append([bm.verts.new(p + radius * (math.cos(a) * side + math.sin(a) * up))
                      for a in (2 * math.pi * k / segments for k in range(segments))])
    for a, b in zip(rings, rings[1:]):
        for k in range(segments):
            bm.faces.new((a[k], a[(k + 1) % segments], b[(k + 1) % segments], b[k]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return smooth(common.mesh_object(name, bm, material), 60)


def shadow_quad(corners):
    """The square that takes a piece's contact shadow, with its corners counter-clockwise seen from
    the front, mapped to the whole of its image."""
    shadow = common.quad('Shadow', corners, common.principled('Shadow bake', '#ffffff', specular=0))
    uv = shadow.data.uv_layers.new(name='UVMap')
    for loop, corner in zip(shadow.data.loops, [(0, 0), (1, 0), (1, 1), (0, 1)]):
        uv.data[loop.index].uv = corner
    return shadow


def bake_shadow(name, shadow, background, size=512):
    """Bakes how much of a white sky the square sees past the piece, and turns the square into an
    unlit black, as transparent as it sees the sky: a soft contact shadow, which grounds the piece
    on any surface, the real ones in AR included."""
    background.inputs['Color'].default_value = (1, 1, 1, 1)
    background.inputs['Strength'].default_value = 1.0
    sky = bpy.data.images.new(f'{name} sky', size, size, alpha=False, float_buffer=True)
    common.bake([shadow], sky, 'DIFFUSE', 32 if FAST else 512, {'DIRECT', 'INDIRECT'})
    visible = common.denoise(sky)[..., :3].mean(axis=2)
    bpy.data.images.remove(sky)

    # fade out to the edges of the square, so they never show
    coords = (np.arange(size) + 0.5) / size * 2 - 1
    gx, gy = np.meshgrid(coords, coords)
    distance = (gx ** 4 + gy ** 4) ** 0.25
    fade = 1 - np.clip((distance - 0.62) / (0.97 - 0.62), 0, 1) ** 2
    alpha = np.clip(1 - visible, 0, 1) ** 1.15 * fade

    image = common.data_image(f'{name}-shadow', size, alpha=True, colorspace='sRGB')
    rgba = np.zeros((size, size, 4), np.float32)
    rgba[..., 3] = alpha
    image.pixels.foreach_set(rgba.ravel())
    image.alpha_mode = 'STRAIGHT'
    common.save_image(image, os.path.join(OUT, f'{name}-shadow.png'))

    mat, tree, out = common.node_material('Shadow')
    mat.surface_render_method = 'BLENDED'
    mat.use_backface_culling = True
    tex = tree.nodes.new('ShaderNodeTexImage')
    tex.image = image
    mix = tree.nodes.new('ShaderNodeMixShader')
    clear = tree.nodes.new('ShaderNodeBsdfTransparent')
    tree.links.new(tex.outputs['Alpha'], mix.inputs[0])
    tree.links.new(clear.outputs['BSDF'], mix.inputs[1])
    tree.links.new(tex.outputs['Color'], mix.inputs[2])
    tree.links.new(mix.outputs['Shader'], out.inputs['Surface'])
    shadow.data.materials.clear()
    shadow.data.materials.append(mat)


def flat(name, color):
    """An unlit material of a single colour, for the small parts of a glowing piece: not worth a
    place in its baked image."""
    mat, tree, out = common.node_material(name)
    mat.use_backface_culling = True
    rgb = tree.nodes.new('ShaderNodeRGB')
    rgb.outputs['Color'].default_value = common.srgb(color)
    tree.links.new(rgb.outputs['Color'], out.inputs['Surface'])
    return mat


def bake_textures(name, obj, size, occlusion_distance):
    """Bakes the colour of an object's procedural materials, and the occlusion of its folds and
    contacts within a distance, into images on its own UV layout."""
    bpy.context.scene.world.light_settings.distance = occlusion_distance
    color = common.data_image(f'{name}-color', size, colorspace='sRGB')
    common.bake([obj], color, 'DIFFUSE', 4 if FAST else 16, {'COLOR'})
    common.save_image(color, os.path.join(OUT, f'{name}-color.png'))

    ao_size = size // 2
    ao = bpy.data.images.new(f'{name} ao', ao_size, ao_size, alpha=False, float_buffer=True)
    common.bake([obj], ao, 'AO', 32 if FAST else 256)
    occlusion = common.data_image(f'{name}-occlusion', ao_size)
    occlusion.pixels.foreach_set(np.clip(common.denoise(ao), 0, 1).ravel())
    bpy.data.images.remove(ao)
    common.save_image(occlusion, os.path.join(OUT, f'{name}-occlusion.png'))
    return color, occlusion


def pbr(name, color, occlusion, roughness, metallic=0.0):
    """An exported material: baked colour and occlusion, with constant roughness."""
    mat, tree, out = common.node_material(name)
    mat.use_backface_culling = True
    bsdf = tree.nodes.new('ShaderNodeBsdfPrincipled')
    tree.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    tex = tree.nodes.new('ShaderNodeTexImage')
    tex.image = color
    tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    tex = tree.nodes.new('ShaderNodeTexImage')
    tex.image = occlusion
    tree.links.new(tex.outputs['Color'], common.gltf_occlusion(tree))
    return mat


def finish(obj, name, size, occlusion_distance, roughness):
    """Bakes an object's textures and gives each of its material slots its exported material, which
    share the baked images: one roughness for each slot, as named in a dictionary."""
    color, occlusion = bake_textures(name, obj, size, occlusion_distance)
    for slot in obj.material_slots:
        label = slot.material.name.replace(' (procedural)', '')
        slot.material = pbr(label, color, occlusion, roughness[label])


def mix_color(tree, factor, a, b):
    """Mixes two colours, each a socket or an sRGB hex string, by a factor socket."""
    mix = tree.nodes.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    tree.links.new(factor, mix.inputs['Factor'])
    for socket, value in ((mix.inputs['A'], a), (mix.inputs['B'], b)):
        if isinstance(value, str):
            socket.default_value = common.srgb(value)
        else:
            tree.links.new(value, socket)
    return mix.outputs['Result']


def math_node(tree, operation, a, b=None, c=None):
    """A math node on sockets or numbers."""
    node = tree.nodes.new('ShaderNodeMath')
    node.operation = operation
    for i, value in enumerate((a, b, c)):
        if value is None:
            continue
        if isinstance(value, (int, float)):
            node.inputs[i].default_value = value
        else:
            tree.links.new(value, node.inputs[i])
    return node.outputs['Value']


def map_range(tree, value, from_min, from_max, to_min=0.0, to_max=1.0, smoothstep=True):
    node = tree.nodes.new('ShaderNodeMapRange')
    if smoothstep:
        node.interpolation_type = 'SMOOTHSTEP'
    tree.links.new(value, node.inputs['Value'])
    node.inputs['From Min'].default_value = from_min
    node.inputs['From Max'].default_value = from_max
    node.inputs['To Min'].default_value = to_min
    node.inputs['To Max'].default_value = to_max
    return node.outputs['Result']


def noise_texture(tree, vector, scale, detail=2.0, roughness=0.5, distortion=0.0):
    node = tree.nodes.new('ShaderNodeTexNoise')
    tree.links.new(vector, node.inputs['Vector'])
    node.inputs['Scale'].default_value = scale
    node.inputs['Detail'].default_value = detail
    node.inputs['Roughness'].default_value = roughness
    node.inputs['Distortion'].default_value = distortion
    return node.outputs['Fac']


def object_coords(tree):
    return tree.nodes.new('ShaderNodeTexCoord').outputs['Object']


def axis(tree, vector, name):
    split = tree.nodes.new('ShaderNodeSeparateXYZ')
    tree.links.new(vector, split.inputs['Vector'])
    return split.outputs[name]


def preview_set(objs_z=0.0, wall=False):
    """The floor, and a wall behind, that the previews stand the piece on."""
    common.quad('Floor', [(-3, -3, objs_z), (3, -3, objs_z), (3, 3, objs_z), (-3, 3, objs_z)],
                common.matte('Floor', '#d9d4cc'))
    if wall:
        common.quad('Wall', [(-3, 0, objs_z), (3, 0, objs_z), (3, 0, objs_z + 4), (-3, 0, objs_z + 4)],
                    common.matte('Wall', '#e6e1d9'))


# ----- The wall clock -----

CLOCK_RIM_IN = 0.139     # inside of the rim, which the dial sits in
CLOCK_RIM_OUT = 0.16
CLOCK_DEPTH = 0.045      # how far the rim stands out from the wall
CLOCK_DIAL = 0.029       # how far the dial is from the wall


def baton(tip, tail, tip_width, tail_width, segments=8):
    """The outline of a clock hand pointing up, along +y: a tapered bar with round ends, from
    tail below the centre to tip above it."""
    points = []
    for i in range(segments + 1):
        a = math.pi * i / segments
        points.append((tip_width / 2 * math.cos(a), tip + tip_width / 2 * math.sin(a)))
    for i in range(segments + 1):
        a = math.pi + math.pi * i / segments
        points.append((tail_width / 2 * math.cos(a), -tail + tail_width / 2 * math.sin(a)))
    return points


def build_clock():
    scene, world, background = new_scene()

    oak = common.wood('Oak (procedural)', '#d3b58e', '#b68c60', grain='x', specular=0.5, roughness=0.45)
    paper = common.matte('Dial (procedural)', '#eeeae2', variation=0.02, scale=5, detail=(300, 0.015))
    ink = common.principled('Ink (procedural)', '#242424', roughness=0.4, specular=0.5)
    hand_black = common.principled('Hand', '#1f1f1f', roughness=0.35, specular=0.5)
    signal = common.principled('Second hand', '#e2522a', roughness=0.35, specular=0.5)

    # Built facing +z, the wall at z 0 and 12 o'clock at +y, then turned into Blender's axes, the
    # face towards -y

    # the rim: a ring of oak, its section rounded off most at the front
    section = rounded_section(CLOCK_RIM_IN, CLOCK_RIM_OUT, 0.003, CLOCK_DEPTH, (0.002, 0.014, 0.005, 0.002))
    rim = weld(common.lathe('Rim', section + [section[0]], material=oak, segments=128))
    smooth(rim, 40)

    dial = common.lathe('Dial', [(0, CLOCK_DIAL)] + [(r, CLOCK_DIAL) for r in (0.03, 0.07, 0.105, 0.125,
                                                                                 CLOCK_RIM_IN + 0.0005)],
                        material=paper, segments=128)
    common.face_towards(dial, (0, 0, 10))

    # hour marks: a bar at each hour, longer and wider at the quarters, standing a little proud of
    # the dial
    marks = []
    for i in range(12):
        major = i % 3 == 0
        length, width = (0.026, 0.0046) if major else (0.017, 0.0026)
        mark = common.box(f'Mark {i}', (width, length, 0.0014), (0, 0, CLOCK_DIAL + 0.0004), ink)
        common.bevel(mark, 0.0003, segments=2)
        common.apply_modifiers(mark)
        mark.data.transform(Matrix.Rotation(-math.radians(30 * i), 4, 'Z') @
                            Matrix.Translation((0, 0.1335 - length / 2, 0)))
        marks.append(mark)

    # the cap over the middle of the hands
    cap = common.lathe('Cap', [(0, 0.0346), (0.004, 0.0344), (0.0056, 0.0338), (0.0062, 0.0328),
                               (0.0062, CLOCK_DIAL - 0.0003)], material=ink, segments=32)

    # the hands, at 12 o'clock, each turning about the middle of the dial
    hour = common.slab('HourHand', baton(0.082, 0.016, 0.0056, 0.0086), 0.0300, 0.0312, material=hand_black)
    minute = common.slab('MinuteHand', baton(0.12, 0.02, 0.0040, 0.0066), 0.0316, 0.0326, material=hand_black)
    second_parts = [
        common.slab('Second line', baton(0.128, 0.034, 0.0013, 0.0016, 4), 0.0330, 0.0336, material=signal),
        common.slab('Second weight', circle(0.0045, (0, -0.024)), 0.0330, 0.0336, material=signal),
        common.slab('Second hub', circle(0.0036), 0.0330, 0.0336, material=signal)
    ]
    second = common.join(second_parts, 'SecondHand')
    hands = [hour, minute, second]
    for hand in hands:
        common.bevel(hand, 0.00025, segments=1, angle=60)
        common.apply_modifiers(hand)

    shadow = shadow_quad([(-0.24, -0.24, 0.001), (0.24, -0.24, 0.001), (0.24, 0.24, 0.001), (-0.24, 0.24, 0.001)])

    face = [rim, dial, cap] + marks
    transform(face + hands + [shadow], Matrix.Rotation(math.radians(90), 4, 'X'))

    if PREVIEW:
        studio_light(world, background)
        # ten past ten, as clocks are shown
        for hand, turns in ((hour, (10 + 8 / 60) / 12), (minute, 8 / 60), (second, 36 / 60)):
            hand.rotation_euler = (0, 2 * math.pi * turns, 0)
        preview_set(-1.4, wall=True)
        shadow.hide_render = True
        common.render_preview(os.path.join(OUT, 'wall-clock-front.png'), (0.3, -0.95, 0.12), (0, 0, 0), lens=50)
        common.render_preview(os.path.join(OUT, 'wall-clock-side.png'), (0.75, -0.45, -0.1), (0, 0, 0), lens=50)
        common.render_preview(os.path.join(OUT, 'wall-clock-close.png'), (0.08, -0.32, 0.05), (0.02, 0, 0.03),
                              lens=50)
        return

    # the hands turn, so they leave no shadow or occlusion on the dial
    for hand in hands:
        hand.hide_render = True
    bake_shadow('wall-clock', shadow, background)

    clock = common.join(face, 'Clock')
    common.lightmap_uvs([clock], margin=0.003, angle=50)
    finish(clock, 'wall-clock', 1024, 0.04, {'Oak': 0.45, 'Dial': 0.8, 'Ink': 0.35})

    for hand in hands:
        hand.hide_render = False
    common.export_glb([clock] + hands + [shadow], os.path.join(MODELS, 'wall-clock.glb'))


# ----- The table lamp -----

LAMP_GLOW = 0.372   # the height of the bulb


def glaze_material():
    """A speckled celadon glaze, paler where it thins over the lip, on a foot of bare stoneware."""
    mat = common.principled('Glaze (procedural)', '#9db3a1', roughness=0.2, specular=0.5)
    tree = mat.node_tree
    bsdf = tree.nodes['Principled BSDF']
    coord = object_coords(tree)
    z = axis(tree, coord, 'Z')

    # a little darker and lighter in broad patches, as glaze pools and thins
    pooling = map_range(tree, noise_texture(tree, coord, 9, detail=3), 0.3, 0.7, 0.9, 1.08, smoothstep=False)
    tint = tree.nodes.new('ShaderNodeMix')
    tint.data_type = 'RGBA'
    tint.blend_type = 'MULTIPLY'
    tint.inputs['Factor'].default_value = 1.0
    tint.inputs['A'].default_value = common.srgb('#9db3a1')
    tree.links.new(pooling, tint.inputs['B'])
    color = tint.outputs['Result']

    # iron speckles
    specks = map_range(tree, noise_texture(tree, coord, 650, detail=0), 0.74, 0.765)
    color = mix_color(tree, specks, color, '#665747')
    # the glaze thins over the lip at the top
    lip = map_range(tree, z, 0.236, 0.252)
    color = mix_color(tree, math_node(tree, 'MULTIPLY', lip, 0.55), color, '#d7dfd3')
    # bare stoneware under the glaze line at the foot
    foot = map_range(tree, z, 0.0105, 0.0085)
    color = mix_color(tree, foot, color, '#cfb898')
    tree.links.new(color, bsdf.inputs['Base Color'])
    return mat


def linen_glow(name, strength):
    """Linen lit from inside: brightest level with the bulb, with the weave of the cloth, and the
    seam down the back a little darker, where the cloth is doubled."""
    mat, tree, out = common.node_material(name)
    emit = tree.nodes.new('ShaderNodeEmission')
    emit.inputs['Color'].default_value = common.srgb('#ffd29a')
    tree.links.new(emit.outputs['Emission'], out.inputs['Surface'])
    coord = object_coords(tree)
    x = axis(tree, coord, 'X')
    y = axis(tree, coord, 'Y')
    z = axis(tree, coord, 'Z')

    level = math_node(tree, 'DIVIDE', math_node(tree, 'SUBTRACT', z, LAMP_GLOW), 0.085)
    falloff = math_node(tree, 'EXPONENT', math_node(tree, 'MULTIPLY', math_node(tree, 'POWER', level, 2.0), -1.0))
    brightness = math_node(tree, 'MULTIPLY_ADD', falloff, 0.55, 0.6)

    weave = map_range(tree, noise_texture(tree, coord, 700, detail=1), 0.3, 0.7, 0.9, 1.1, smoothstep=False)
    brightness = math_node(tree, 'MULTIPLY', brightness, weave)
    slubs = map_range(tree, noise_texture(tree, coord, 60, detail=2), 0.3, 0.7, 0.95, 1.05, smoothstep=False)
    brightness = math_node(tree, 'MULTIPLY', brightness, slubs)

    seam = math_node(tree, 'MULTIPLY', math_node(tree, 'LESS_THAN', math_node(tree, 'ABSOLUTE', x), 0.005),
                     math_node(tree, 'GREATER_THAN', y, 0.0))
    brightness = math_node(tree, 'MULTIPLY', brightness, math_node(tree, 'MULTIPLY_ADD', seam, -0.22, 1.0))
    tree.links.new(math_node(tree, 'MULTIPLY', brightness, strength), emit.inputs['Strength'])
    return mat


def build_lamp():
    scene, world, background = new_scene()

    glaze = glaze_material()
    brass = common.principled('Brass', '#d8b47c', roughness=0.28, specular=0.5, metallic=1.0)
    outside = linen_glow('Linen outside (procedural)', 1.15)
    inside = linen_glow('Linen inside (procedural)', 1.9)
    binding = common.emissive('Binding (procedural)', '#86705a', 0.45)
    bulb_glow = common.emissive('Bulb (procedural)', '#fff2dc', 9.0)

    # the base: a gourd of glazed stoneware on a turned foot
    body = spline([(0.054, 0.0105), (0.064, 0.022), (0.081, 0.046), (0.094, 0.08), (0.0975, 0.11), (0.0925, 0.142),
                   (0.077, 0.174), (0.053, 0.203), (0.034, 0.225), (0.0245, 0.241)], 60)
    profile = ([(0, 0.0015), (0.049, 0.0015), (0.052, 0), (0.0555, 0.0012), (0.0565, 0.0055), (0.0555, 0.0095)] +
               body + [(0.023, 0.249), (0.0265, 0.2525), (0.0272, 0.256), (0.0255, 0.259), (0.02, 0.2605),
                       (0.009, 0.2605), (0, 0.259)])
    base = smooth(common.lathe('Base', profile, material=glaze, segments=96), 35)

    # the brass: a stem and socket, the harp around the bulb, the spider that holds the shade, and
    # the finial on top
    parts = [smooth(common.lathe('Stem', [(0, 0.252), (0.0055, 0.252), (0.0055, 0.3), (0.0165, 0.3),
                                          (0.0172, 0.3025), (0.0172, 0.342), (0.0158, 0.3452), (0.009, 0.3462),
                                          (0, 0.3462)], material=brass, segments=32), 35)]
    half_harp = spline([(0.018, 0.3035), (0.036, 0.308), (0.045, 0.322), (0.0455, 0.39), (0.04, 0.416),
                        (0.024, 0.433), (0.0, 0.4405)], 24)
    harp = [(-x, 0, z) for x, z in half_harp] + [(x, 0, z) for x, z in reversed(half_harp[:-1])]
    parts.append(tube('Harp', harp, 0.0017, brass))
    for k in range(3):
        a = math.radians(90 + 120 * k)
        direction = Vector((math.cos(a), math.sin(a), 0))
        parts.append(tube(f'Spoke {k}', [Vector((0, 0, 0.4415)) + direction * 0.008,
                                         Vector((0, 0, 0.4655)) + direction * 0.1445], 0.0013, brass, 8))
    parts.append(smooth(common.lathe('Finial', [(0, 0.4395), (0.0095, 0.4395), (0.0098, 0.443), (0.006, 0.445),
                                                (0.0085, 0.4485), (0.0108, 0.4535), (0.0095, 0.4585),
                                                (0.0055, 0.4612), (0, 0.4618)], material=brass, segments=32), 35))
    fitting = common.join(parts, 'Brass')

    # the shade: a drum of linen a little narrower at the top, lit from inside, its edges bound
    bottom, top = (0.165, 0.272), (0.145, 0.4655)
    outer = face_axis(common.lathe('Shade outside', [bottom, top], material=outside, segments=128), True)
    inner = face_axis(common.lathe('Shade inside', [(bottom[0] - 0.0018, bottom[1]), (top[0] - 0.0018, top[1])],
                                   material=inside, segments=128), False)
    rims = [ring('Binding bottom', bottom[0] - 0.0009, bottom[1], 0.003, binding),
            ring('Binding top', top[0] - 0.0009, top[1], 0.003, binding)]
    globe = [(0.0115, 0.3455), (0.0118, 0.349)] + [
        (0.031 * math.cos(math.radians(a)), 0.375 + 0.031 * math.sin(math.radians(a))) for a in range(-50, 90, 8)]
    bulb = common.lathe('Bulb', [(0, 0.3455)] + globe + [(0, 0.406)], material=bulb_glow, segments=32)
    glowing = [outer, inner, bulb] + rims

    shadow = shadow_quad([(-0.17, -0.17, 0.001), (0.17, -0.17, 0.001), (0.17, 0.17, 0.001), (-0.17, 0.17, 0.001)])

    if PREVIEW:
        studio_light(world, background)
        preview_set()
        shadow.hide_render = True
        common.render_preview(os.path.join(OUT, 'table-lamp-front.png'), (0.55, -1.25, 0.55), (0, 0, 0.24), lens=50)
        common.render_preview(os.path.join(OUT, 'table-lamp-above.png'), (0.3, -0.55, 0.95), (0, 0, 0.3), lens=50)
        common.render_preview(os.path.join(OUT, 'table-lamp-base.png'), (0.25, -0.5, 0.2), (0, 0, 0.13), lens=50)
        return

    # the lamp is on, so its light fills in under the shade: only the base shades the table
    for obj in glowing:
        obj.hide_render = True
    bake_shadow('table-lamp', shadow, background)
    for obj in glowing:
        obj.hide_render = False

    common.lightmap_uvs([base], margin=0.004, angle=50)
    finish(base, 'table-lamp-base', 1024, 0.05, {'Glaze': 0.18})

    # the glowing parts are unlit: the linen with its light baked into an image, and its binding and
    # the bulb in the colours the bake gives them
    linen = common.join([outer, inner], 'Linen')
    common.lightmap_uvs([linen], margin=0.004, angle=50)
    image = common.bake_emission(os.path.join(OUT, 'table-lamp-shade.png'), [linen], 1024)
    linen.data.materials.clear()
    linen.data.materials.append(common.unlit('Shade', image))
    binding_obj = common.join(rims, 'Binding')
    for obj, color in ((binding_obj, '#53402e'), (bulb, '#fffffc')):
        obj.data.materials.clear()
        obj.data.materials.append(flat(obj.name, color))
    shade = common.join([linen, binding_obj, bulb], 'Shade')

    common.export_glb([base, fitting, shade, shadow], os.path.join(MODELS, 'table-lamp.glb'))


# ----- The potted plant -----

POT_TOP = 0.305
SOIL = 0.27         # height of the soil in the pot


def terracotta_material():
    """Unglazed terracotta, with rings from the wheel and a dusty bloom of salts in places."""
    mat = common.matte('Terracotta (procedural)', '#a86650', variation=0.05, scale=3, detail=(500, 0.05))
    tree = mat.node_tree
    bsdf = tree.nodes['Principled BSDF']
    coord = object_coords(tree)
    base = bsdf.inputs['Base Color'].links[0].from_socket

    rings = tree.nodes.new('ShaderNodeTexWave')
    rings.wave_type = 'BANDS'
    rings.bands_direction = 'Z'
    rings.inputs['Scale'].default_value = 22
    rings.inputs['Distortion'].default_value = 4
    rings.inputs['Detail'].default_value = 2
    tree.links.new(coord, rings.inputs['Vector'])
    throwing = map_range(tree, rings.outputs['Fac'], 0, 1, 0.985, 1.015, smoothstep=False)
    tint = tree.nodes.new('ShaderNodeMix')
    tint.data_type = 'RGBA'
    tint.blend_type = 'MULTIPLY'
    tint.inputs['Factor'].default_value = 1.0
    tree.links.new(base, tint.inputs['A'])
    tree.links.new(throwing, tint.inputs['B'])

    bloom = map_range(tree, noise_texture(tree, coord, 6, detail=4, roughness=0.6), 0.6, 0.76, 0.0, 0.35)
    color = mix_color(tree, bloom, tint.outputs['Result'], '#cdb8a6')
    tree.links.new(color, bsdf.inputs['Base Color'])
    return mat


def soil_material():
    """Dark potting soil with white grains of perlite."""
    mat = common.matte('Soil (procedural)', '#3a2a1f', variation=0.12, scale=40, detail=(400, 0.15))
    tree = mat.node_tree
    bsdf = tree.nodes['Principled BSDF']
    coord = object_coords(tree)
    base = bsdf.inputs['Base Color'].links[0].from_socket
    voronoi = tree.nodes.new('ShaderNodeTexVoronoi')
    voronoi.inputs['Scale'].default_value = 90
    tree.links.new(coord, voronoi.inputs['Vector'])
    grains = map_range(tree, voronoi.outputs['Distance'], 0.16, 0.1)
    sparse = map_range(tree, noise_texture(tree, coord, 25, detail=1), 0.58, 0.62)
    color = mix_color(tree, math_node(tree, 'MULTIPLY', grains, sparse), base, '#e9e5dc')
    tree.links.new(color, bsdf.inputs['Base Color'])
    return mat


def leaf_material():
    """The leaves of a snake plant: dark green, crossed by wavy bands of grey-green, with golden
    edges, paler where they come out of the soil. The leaves carry, in their 'Leaf' attribute,
    where each point is across the leaf, along it and which leaf it's on."""
    mat = common.principled('Leaf (procedural)', '#2a432b', roughness=0.45, specular=0.5)
    tree = mat.node_tree
    bsdf = tree.nodes['Principled BSDF']
    attr = tree.nodes.new('ShaderNodeAttribute')
    attr.attribute_type = 'GEOMETRY'
    attr.attribute_name = 'Leaf'
    across = axis(tree, attr.outputs['Vector'], 'X')
    along = axis(tree, attr.outputs['Vector'], 'Y')
    which = axis(tree, attr.outputs['Vector'], 'Z')

    place = tree.nodes.new('ShaderNodeCombineXYZ')
    tree.links.new(math_node(tree, 'MULTIPLY', across, 0.35), place.inputs['X'])
    tree.links.new(along, place.inputs['Y'])
    tree.links.new(math_node(tree, 'MULTIPLY', which, 40.0), place.inputs['Z'])
    bands = tree.nodes.new('ShaderNodeTexWave')
    bands.wave_type = 'BANDS'
    bands.bands_direction = 'Y'
    bands.inputs['Scale'].default_value = 8.5
    bands.inputs['Distortion'].default_value = 9
    bands.inputs['Detail'].default_value = 4
    bands.inputs['Detail Scale'].default_value = 2.2
    tree.links.new(place.outputs['Vector'], bands.inputs['Vector'])
    ramp = tree.nodes.new('ShaderNodeValToRGB')
    elements = ramp.color_ramp.elements
    elements[0].position, elements[0].color = 0.4, common.srgb('#263f28')
    elements[1].position, elements[1].color = 0.72, common.srgb('#61805a')
    tree.links.new(bands.outputs['Fac'], ramp.inputs['Fac'])
    color = ramp.outputs['Color']

    # each leaf a little lighter or darker, bluer or yellower
    shade = map_range(tree, which, 0, 1, 0.85, 1.12, smoothstep=False)
    tint = tree.nodes.new('ShaderNodeMix')
    tint.data_type = 'RGBA'
    tint.blend_type = 'MULTIPLY'
    tint.inputs['Factor'].default_value = 1.0
    tree.links.new(color, tint.inputs['A'])
    tree.links.new(shade, tint.inputs['B'])
    color = tint.outputs['Result']

    # golden edges, wavering a little
    edge = math_node(tree, 'ABSOLUTE', math_node(tree, 'SUBTRACT', across, 0.5))
    place2 = tree.nodes.new('ShaderNodeCombineXYZ')
    tree.links.new(math_node(tree, 'MULTIPLY', along, 12.0), place2.inputs['X'])
    tree.links.new(math_node(tree, 'MULTIPLY', which, 40.0), place2.inputs['Y'])
    waver = map_range(tree, noise_texture(tree, place2.outputs['Vector'], 3, detail=2), 0.3, 0.7, -0.02, 0.02,
                      smoothstep=False)
    margin = map_range(tree, math_node(tree, 'ADD', edge, waver), 0.405, 0.425)
    color = mix_color(tree, margin, color, '#d6c25a')

    # pale where the leaf comes out of the soil
    pale = map_range(tree, along, 0.07, 0.03)
    color = mix_color(tree, pale, color, '#c4c8a8')
    tree.links.new(color, bsdf.inputs['Base Color'])
    return mat


def leaf(bm, layer, base, lean_to, lean, bend, height, width, facing, twist, which, stations=40, across=12):
    """Adds a leaf to a bmesh: a long blade rising from base, leaning towards an angle by lean
    degrees at its foot and by lean + bend at its tip. Its section is a shallow V, deeper at the
    foot, thickest along the middle and sharp at the edges, and the leaf turns by facing about its
    length, and by twist more towards the tip."""
    theta = math.radians(lean_to)
    rings = []
    p = Vector(base)
    step = height / stations
    for j in range(stations):
        t = j / stations
        phi = math.radians(lean + bend * t * t)
        d = Vector((math.sin(phi) * math.cos(theta), math.sin(phi) * math.sin(theta), math.cos(phi)))
        psi = math.radians(facing + twist * t)
        side = Vector((math.cos(psi), math.sin(psi), 0))
        side = (side - d * side.dot(d)).normalized()
        front = d.cross(side)

        # narrow and channelled at the foot, widest a third of the way up, and as wide most of the
        # way to the tip, which comes to a point
        w = width * (0.42 + 0.58 * min(t / 0.33, 1) ** 0.7)
        if t > 0.62:
            w *= 1 - ((t - 0.62) / 0.38) ** 2.2
        fold = math.radians(52 - 40 * min(t / 0.35, 1) + 10 * max(t - 0.7, 0) / 0.3)
        thickness = 0.004 * (1 - 0.75 * t)

        front_row, back_row = [], []
        for k in range(across + 1):
            u = math.sin(math.pi / 2 * (2 * k / across - 1))
            x = u * w / 2
            lift = abs(u) * w / 2 * math.tan(fold)
            bulge = thickness / 2 * math.sqrt(max(1 - u * u, 0))
            front_row.append(p + side * x + front * (lift + bulge))
            back_row.append(p + side * x + front * (lift - bulge))
            if k in (0, across):
                back_row[-1] = None
        verts = [bm.verts.new(c) for c in front_row]
        verts += [bm.verts.new(c) for c in reversed(back_row[1:-1])]
        for k, v in enumerate(verts):
            u = 2 * k / across - 1 if k <= across else 1 - 2 * (k - across) / across
            v[layer] = ((math.sin(math.pi / 2 * u) + 1) / 2, t, which, 1)
        rings.append(verts)
        p = p + d * step

    tip = bm.verts.new(p)
    tip[layer] = (0.5, 1, which, 1)
    n = len(rings[0])
    for a, b in zip(rings, rings[1:]):
        for k in range(n):
            bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
    for k in range(n):
        bm.faces.new((rings[-1][k], rings[-1][(k + 1) % n], tip))
    bm.faces.new(list(reversed(rings[0])))


def leaves_mesh(material):
    rng = random.Random(7)
    bm = bmesh.new()
    layer = bm.verts.layers.float_color.new('Leaf')
    # three clumps, as a snake plant grows from its rhizomes, each with leaves of different heights
    clumps = [(0.04, 20), (0.045, 140), (0.035, 255)]
    for cr, ca in clumps:
        cx, cy = cr * math.cos(math.radians(ca)), cr * math.sin(math.radians(ca))
        for k in range(5):
            jitter = Vector((rng.uniform(-0.017, 0.017), rng.uniform(-0.017, 0.017), 0))
            base = Vector((cx, cy, SOIL - 0.03)) + jitter
            out = math.degrees(math.atan2(base.y, base.x))
            tall = 1 - k / 5
            leaf(bm, layer, base,
                 lean_to=out + rng.uniform(-30, 30),
                 lean=2 + 9 * (1 - tall) + rng.uniform(0, 4),
                 bend=4 + 12 * (1 - tall) + rng.uniform(0, 6),
                 height=0.44 + 0.38 * tall + rng.uniform(-0.04, 0.04),
                 width=0.062 + rng.uniform(0, 0.026),
                 facing=out + 90 + rng.uniform(-30, 30),
                 twist=rng.uniform(-35, 35),
                 which=rng.random())
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = common.mesh_object('Leaves', bm, material)
    return smooth(obj, 50)


def build_plant():
    scene, world, background = new_scene()

    terracotta = terracotta_material()
    soil_mat = soil_material()
    leaves_mat = leaf_material()

    # a terracotta pot, tapering to its foot, with a thick rim band
    profile = [(0, 0.004), (0.106, 0.004), (0.11, 0), (0.118, 0), (0.1215, 0.003), (0.1232, 0.011),
               (0.1455, 0.258), (0.1475, 0.2615), (0.1535, 0.264), (0.1552, 0.2685), (0.1552, 0.3005),
               (0.1535, POT_TOP - 0.0003), (0.149, POT_TOP), (0.1415, POT_TOP), (0.1385, 0.3025),
               (0.1372, 0.295), (0.1355, SOIL - 0.006), (0, SOIL - 0.006)]
    pot = smooth(common.lathe('Pot', profile, material=terracotta, segments=96), 35)

    # the soil, a little heaped up in the middle and lumpy
    soil = common.lathe('Soil', [(0, SOIL)] + [(r, SOIL) for r in (0.02, 0.045, 0.07, 0.095, 0.115, 0.13, 0.1372)],
                        material=soil_mat, segments=96)
    common.subdivide(soil, 1)
    common.apply_modifiers(soil)
    for v in soil.data.vertices:
        r = math.hypot(v.co.x, v.co.y)
        v.co.z += 0.006 * (1 - (r / 0.137) ** 2) + 0.003 * noise.noise(Vector((v.co.x * 40, v.co.y * 40, 0)))
    common.face_towards(soil, (0, 0, 10))
    smooth(soil, 80)

    leaves = leaves_mesh(leaves_mat)

    shadow = shadow_quad([(-0.45, -0.45, 0.001), (0.45, -0.45, 0.001), (0.45, 0.45, 0.001), (-0.45, 0.45, 0.001)])

    if PREVIEW:
        studio_light(world, background)
        preview_set()
        shadow.hide_render = True
        common.render_preview(os.path.join(OUT, 'potted-plant-front.png'), (0.9, -2.2, 1.0), (0, 0, 0.55), lens=50)
        common.render_preview(os.path.join(OUT, 'potted-plant-above.png'), (0.4, -0.9, 1.6), (0, 0, 0.5), lens=50)
        common.render_preview(os.path.join(OUT, 'potted-plant-close.png'), (0.3, -0.75, 0.75), (0, 0, 0.55),
                              lens=50)
        return

    bake_shadow('potted-plant', shadow, background)

    planter = common.join([pot, soil], 'Pot')
    common.lightmap_uvs([planter], margin=0.004, angle=50)
    common.lightmap_uvs([leaves], margin=0.002, angle=50)
    finish(planter, 'potted-plant-pot', 1024, 0.06, {'Terracotta': 0.92, 'Soil': 1.0})
    finish(leaves, 'potted-plant-leaves', 2048, 0.1, {'Leaf': 0.45})
    leaves.data.color_attributes.remove(leaves.data.color_attributes['Leaf'])

    common.export_glb([planter, leaves, shadow], os.path.join(MODELS, 'potted-plant.glb'))


BUILDERS = {'clock': build_clock, 'lamp': build_lamp, 'plant': build_plant}
for piece in ONLY:
    BUILDERS[piece]()
