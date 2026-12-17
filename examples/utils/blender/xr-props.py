"""
Builds the props of the XR examples, `assets/models/xr-props.glb`: things to pick up and throw.

- Ball: a 7 cm rubber ball, orange, with a cream seam that curls around it like the seam of a
  tennis ball, so you can see it spin.
- Block: a 7 cm block of orange lacquered wood, its edges rounded.
- Tray: an aluminium tray that holds three balls in a row.

Orange marks what you can grab or press in the XR examples. Their materials are physically based
and lit at runtime, as they move, so nothing is baked: the seam of the ball is painted into its
colour from the curve of the seam. Each prop is centred on its origin, except the tray, whose
origin is the middle of its base.

Run from the examples folder:

    blender --background --factory-startup --python utils/blender/xr-props.py -- [--preview]

--preview renders the props to check in `utils/blender/out` instead of exporting them.
"""

import math
import os
import sys

import bmesh
import bpy
import numpy as np

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import common  # noqa: E402

ARGS = common.args()
PREVIEW = '--preview' in ARGS
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out')
os.makedirs(OUT, exist_ok=True)

ORANGE = '#ff6600'
CREAM = '#f3eee4'

BALL_RADIUS = 0.035
BLOCK_SIZE = 0.07

# The tray: its outside, the thickness of its walls and of its base
TRAY_SIZE = (0.3, 0.11, 0.018)
TRAY_WALL = 0.006
TRAY_BASE = 0.005

scene = common.reset_scene()

# ----- Ball -----

# The sphere is a grid of longitude and latitude, so its texture is a map of the world: across is
# all the way around, and up is from the south pole to the north
SEGMENTS = 48
RINGS = 24


def ball_mesh():
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')

    def point(i, j):
        theta = -math.pi / 2 + math.pi * j / RINGS
        phi = 2 * math.pi * i / SEGMENTS
        return (BALL_RADIUS * math.cos(theta) * math.cos(phi), BALL_RADIUS * math.cos(theta) * math.sin(phi),
                BALL_RADIUS * math.sin(theta))

    south = bm.verts.new((0, 0, -BALL_RADIUS))
    north = bm.verts.new((0, 0, BALL_RADIUS))
    rings = [[bm.verts.new(point(i, j)) for i in range(SEGMENTS)] for j in range(1, RINGS)]

    def face(verts, uvs):
        f = bm.faces.new(verts)
        for loop, coords in zip(f.loops, uvs):
            loop[uv].uv = coords

    for i in range(SEGMENTS):
        i1 = (i + 1) % SEGMENTS
        u0 = i / SEGMENTS
        u1 = (i + 1) / SEGMENTS
        um = (i + 0.5) / SEGMENTS
        # the triangles around each pole, then the quads between the rings
        face([south, rings[0][i1], rings[0][i]], [(um, 0), (u1, 1 / RINGS), (u0, 1 / RINGS)])
        top = rings[-1]
        face([north, top[i], top[i1]], [(um, 1), (u0, (RINGS - 1) / RINGS), (u1, (RINGS - 1) / RINGS)])
        for j in range(RINGS - 2):
            v0 = (j + 1) / RINGS
            v1 = (j + 2) / RINGS
            face([rings[j][i], rings[j][i1], rings[j + 1][i1], rings[j + 1][i]], [(u0, v0), (u1, v0), (u1, v1), (u0, v1)])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def seam_points(count=4096, a=0.7):
    """Points along the seam: a closed curve that swings from one side of the ball to the other
    and back, twice. Its points lie on the unit sphere as long as a + b is 1."""
    b = 1 - a
    t = np.linspace(0, 2 * math.pi, count, endpoint=False)
    return np.stack([a * np.cos(t) + b * np.cos(3 * t),
                     a * np.sin(t) - b * np.sin(3 * t),
                     2 * math.sqrt(a * b) * np.sin(2 * t)], axis=1)


def ball_texture(width=1024, height=512, seam_width=0.003):
    """Paints the colour of the ball: orange, with a cream seam of the given width in metres, its
    edges smoothed over a texel."""
    u = (np.arange(width) + 0.5) / width
    v = (np.arange(height) + 0.5) / height
    phi = 2 * math.pi * u[None, :]
    theta = -math.pi / 2 + math.pi * v[:, None]
    directions = np.stack([np.cos(theta) * np.cos(phi), np.cos(theta) * np.sin(phi),
                           np.sin(theta) * np.ones_like(phi)], axis=-1).reshape(-1, 3)

    # the angle from each texel to the nearest point of the seam, a row of texels at a time
    seam = seam_points()
    angle = np.empty(len(directions))
    for start in range(0, len(directions), 2048):
        dots = directions[start:start + 2048] @ seam.T
        angle[start:start + 2048] = np.arccos(np.clip(dots.max(axis=1), -1, 1))
    angle = angle.reshape(height, width)

    half = seam_width / 2 / BALL_RADIUS
    texel = math.pi / height
    mask = np.clip((half + 0.5 * texel - angle) / texel, 0, 1)
    mask = mask * mask * (3 - 2 * mask)

    def rgb(hex_color):
        return np.array([int(hex_color[k:k + 2], 16) / 255 for k in (1, 3, 5)])

    # the image holds sRGB values, so the colours mix as they are painted
    colors = rgb(ORANGE)[None, None, :] * (1 - mask[..., None]) + rgb(CREAM)[None, None, :] * mask[..., None]
    pixels = np.concatenate([colors, np.ones((height, width, 1))], axis=-1)

    image = bpy.data.images.new('ball-color', width, height, alpha=False, float_buffer=False)
    image.colorspace_settings.name = 'sRGB'
    image.pixels.foreach_set(pixels.astype(np.float32).ravel())
    common.save_image(image, os.path.join(OUT, 'ball-color.png'))
    return image


ball_material, tree, out = common.node_material('Ball')
bsdf = tree.nodes.new('ShaderNodeBsdfPrincipled')
bsdf.inputs['Roughness'].default_value = 0.62
tex = tree.nodes.new('ShaderNodeTexImage')
tex.image = ball_texture()
tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
tree.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])

ball = common.mesh_object('Ball', ball_mesh(), ball_material, smooth=True)

# ----- Block -----

lacquer = common.principled('Block', ORANGE, roughness=0.34, specular=0.5)
block = common.box('Block', (BLOCK_SIZE,) * 3, (0, 0, 0), lacquer, radius=0.006, segments=4)

# ----- Tray -----

aluminium = common.principled('Tray', '#cfd0d2', roughness=0.32, metallic=1.0)


def tray_mesh():
    """A rounded box whose top is pushed down into a pocket, leaving a wall all round."""
    w, d, h = TRAY_SIZE
    bm = bmesh.new()
    outline = common.rounded_rect(w, d, 0.016, segments=6)
    bottom = [bm.verts.new((x, y, 0)) for x, y in outline]
    top = [bm.verts.new((x, y, h)) for x, y in outline]
    bm.faces.new(list(reversed(bottom)))
    n = len(outline)
    for i in range(n):
        bm.faces.new([bottom[i], bottom[(i + 1) % n], top[(i + 1) % n], top[i]])
    lid = bm.faces.new(top)

    # the rim, and the pocket inside it: the inset needs the normals of the faces
    bm.normal_update()
    bmesh.ops.inset_region(bm, faces=[lid], thickness=TRAY_WALL, use_even_offset=True)
    pocket = bmesh.ops.extrude_face_region(bm, geom=[lid])
    floor = [e for e in pocket['geom'] if isinstance(e, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, vec=(0, 0, -(h - TRAY_BASE)), verts=floor)
    bmesh.ops.delete(bm, geom=[lid], context='FACES')
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


tray = common.mesh_object('Tray', tray_mesh(), aluminium)
common.bevel(tray, 0.0018, segments=3, angle=50)

props = [ball, block, tray]

if PREVIEW:
    # the props on a pale floor under a soft sky, a ball in the tray
    world = bpy.data.worlds.new('Sky')
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = common.srgb('#dfe6ee')
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.0
    common.sun('Sun', (-0.4, 0.6, -0.7), 3.0, angle=3.0)
    common.quad('Floor', [(-2, -2, 0), (2, -2, 0), (2, 2, 0), (-2, 2, 0)], common.principled('Floor', '#c9c3b8'))

    tray.location = (0, 0.12, 0)
    ball.location = (0, 0.12, TRAY_BASE + BALL_RADIUS)
    ball.rotation_euler = (0.4, 0.3, 0.2)
    for name, x, y, z in (('Ball 2', -0.09, 0.12, TRAY_BASE + BALL_RADIUS), ('Ball 3', 0.16, -0.02, BALL_RADIUS)):
        copy = ball.copy()
        copy.name = name
        copy.location = (x, y, z)
        copy.rotation_euler = (1.2, -0.5, 0.9)
        scene.collection.objects.link(copy)
    block.location = (0.02, -0.06, BLOCK_SIZE / 2)
    block.rotation_euler = (0, 0, 0.3)
    second = block.copy()
    second.location = (0.02, -0.06, BLOCK_SIZE * 1.5 + 0.001)
    second.rotation_euler = (0, 0, 0.05)
    scene.collection.objects.link(second)

    common.render_preview(os.path.join(OUT, 'xr-props.png'), (0.45, -0.55, 0.38), (0.02, 0.02, 0.04), lens=50)
    common.render_preview(os.path.join(OUT, 'xr-props-close.png'), (0.2, -0.24, 0.14), (0.12, -0.02, 0.035),
                          lens=60)
else:
    common.export_glb(props, os.path.join(HERE, '..', '..', 'assets', 'models', 'xr-props.glb'))
