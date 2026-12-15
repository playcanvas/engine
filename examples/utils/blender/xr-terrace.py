"""
Builds the Terrace of the vr-locomotion example, `assets/models/xr-terrace.glb`: the terraced garden
of a villa on a Mediterranean hillside, made to walk, climb, step down and teleport around. A paved
courtyard in front of the villa steps up to a timber deck under a pergola, with a ramp beside it,
and stairs lead down to a lower garden of lawn and gravel, an olive tree and cypresses, which looks
out to sea.

Its surfaces show tiling textures (see xr_terrace_textures.py), lit by a lightmap baked with
Cycles on a second set of UVs: the light alone, which the example multiplies by the textures, so
the Terrace costs a draw call for each texture and no lighting. The sky, the sea and the hills
around are rendered into a panorama for the skybox. Empties named `collider-*` are its physics:
the example gives each a static box collider, its half extents the empty's scale.

Stand at the origin facing -Z, which is north and +y here: the deck is ahead, the ramp and the
stairs down are on the right, and the villa is behind.

Run from the examples folder:

    blender --background --factory-startup --python utils/blender/xr-terrace.py -- [--preview] [--fast] [--sky]

--preview renders views to check in `utils/blender/out/terrace` instead of baking, --fast bakes
with few samples, to try changes quickly, and --sky renders only the panoramas. The bake writes
`assets/textures/xr-terrace-lightmap.webp` and `assets/hdri/xr-terrace-sky.webp`, and renders the
environment of the courtyard into `utils/blender/out/terrace/xr-terrace-env.hdr`. Turn that into
the environment atlas that lights what moves on the Terrace, such as the controllers, with:

    node utils/generate-env-atlas.mjs utils/blender/out/terrace/xr-terrace-env.hdr assets/cubemaps/xr-terrace-env-atlas.png

The lightmap and the sky are RGBM and RGBP images, compressed by cwebp, which must be on the path.
"""

import math
import os
import random
import subprocess
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import common  # noqa: E402
import tiling  # noqa: E402
import xr_terrace_textures as textures  # noqa: E402

ARGS = common.args()
PREVIEW = '--preview' in ARGS
FAST = '--fast' in ARGS
SKY = '--sky' in ARGS
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out', 'terrace')
ASSETS = os.path.normpath(os.path.join(HERE, '..', '..', 'assets'))
os.makedirs(OUT, exist_ok=True)

# The sun, late in the afternoon: its azimuth clockwise from north (+y) and its elevation, in
# degrees, and its strength, which lights the ground in full sun about three times as much as the
# sky does, so the ground in full sun is lit to about 1.35
SUN_AZIMUTH = 250
SUN_ELEVATION = 38
SUN_STRENGTH = 5.1
SKY_STRENGTH = 0.09
# The bakes light the Terrace with a sun lamp. The panoramas show the sky's own sun disc instead,
# which lights what they see in place of the lamp, so it is scaled to give as much light: at full
# strength it gives about 2.9 times as much (measured by summing its light in the panorama)
SUN_DISC = 0.35

# The levels of the courtyard, the deck and the lower garden
COURT = 0.0
DECK = 0.45
GARDEN = -1.5

# The inside faces of the garden walls, which are 0.3 m thick and 2.2 m high above the ground
# inside them, and the facade of the villa
X0, X1 = -7.0, 7.0
WALL = 0.3
WALL_HEIGHT = 2.2
FACADE_Y = -4.0

# Where the courtyard ends, and the deck, the ramp and the stairs begin; the north face of the
# upper terrace, over the lower garden; and the inside face of the low wall at the north end
STEP_Y = 3.0
TERRACE_Y = 8.5
NORTH_Y = 14.5

# The deck, the steps up to it, and the ramp beside it, 1 in 8, with a landing at the top
DECK_X = (X0, 3.0)
DECK_STEPS_X = (-4.5, -1.5)
RAMP_X = (3.0, 4.6)
RAMP_TOP_Y = 6.6

# The wall between the ramp and the stairs, and the stairs: ten steps of 15 cm down, 40 cm deep
STAIR_WALL_X = (4.6, 4.8)
STAIRS_X = (4.8, X1)
STEP_RISE = 0.15
STEP_DEPTH = 0.4
STEP_COUNT = 10

# The coping along the top of the north face of the upper terrace, and the balustrade on it
COPING_Y = (8.2, 8.58)
BALUSTRADE_Y = 8.45
BALUSTRADE_HEIGHT = 1.0

# The pergola over the west end of the deck
PERGOLA_POSTS_X = (-6.8, -4.0, -1.2)
PERGOLA_POSTS_Y = (3.7, 8.3)
PERGOLA_X = (-6.95, -1.05)

# The villa: its three glazed doors, each 1.2 m wide and 2.5 m high, set 0.4 m into the facade
VILLA_HEIGHT = 3.5
DOORS_X = (-4.0, 0.0, 4.0)
DOOR_WIDTH = 1.2
DOOR_HEIGHT = 2.5
DOOR_DEPTH = 0.4
ROOF_PITCH = math.radians(22)
EAVE_Y = FACADE_Y + 0.4
RIDGE_Y = -6.8

# The lookout in the lower garden, too high to step onto, and the olive tree and cypresses
LOOKOUT_X = (2.2, 3.8)
LOOKOUT_Y = (11.2, 12.8)
LOOKOUT_HEIGHT = 0.6
OLIVE = (-3.5, 11.5)
CYPRESSES_X = (-6.0, -3.5, -1.0, 1.5, 4.0)
CYPRESSES_Y = 13.9

scene = common.reset_scene()
scene.view_settings.view_transform = 'Khronos PBR Neutral'
scene.view_settings.look = 'None'
rng = random.Random(3)

# ----- Materials -----

texture_paths = textures.make_all(os.path.join(OUT, 'textures'))


def textured(name):
    """A diffuse material showing one of the textures, by the first UVs."""
    mat = common.principled(name, '#ffffff', roughness=1.0, specular=0.0)
    mat.use_backface_culling = True
    tree = mat.node_tree
    uv = tree.nodes.new('ShaderNodeUVMap')
    uv.uv_map = 'UVMap'
    tex = tree.nodes.new('ShaderNodeTexImage')
    tex.image = bpy.data.images.load(texture_paths[name])
    tree.links.new(uv.outputs['UV'], tex.inputs['Vector'])
    tree.links.new(tex.outputs['Color'], tree.nodes['Principled BSDF'].inputs['Base Color'])
    return mat


M = {name: textured(name) for name in textures.TEXTURES}
M['steel'] = common.principled('steel', '#2d4536', roughness=1.0, specular=0.0)
M['steel'].use_backface_culling = True


def tile_of(obj):
    return textures.TEXTURES.get(obj.data.materials[0].name, (0, 1.0))[1] or 1.0


# ----- Parts, and how each is mapped and trimmed -----

PARTS = []


def part(obj, uv='world', along='x', lm=1.0, hidden=(), hidden_where=None, strip=None, **uv_args):
    """Adds an object to the Terrace. uv says how its texture is mapped: 'world' by where its faces
    are, 'cylinder' around a vertical axis, 'fit' stretched over each face, or 'slope' down a roof;
    along is the direction of a texture's grain. lm scales how many lightmap texels it gets, for
    what is seen from afar. hidden lists the directions of faces nobody sees, and hidden_where
    tests a face's centre and normal for the same, to remove them, so they take no lightmap. strip,
    the (x, y) of a vertical axis, unwraps the part's lightmap UVs as one strip around it, rather
    than in an island for each side, as for a bar or a cypress."""
    PARTS.append((obj, dict(uv=uv, along=along, lm=lm, hidden=hidden, hidden_where=hidden_where,
                            strip=strip, uv_args=uv_args)))
    return obj


def block(name, x, y, z, material, radius=0.0, segments=2):
    """A box spanning the (min, max) ranges given on x, y and z."""
    size = (x[1] - x[0], y[1] - y[0], z[1] - z[0])
    centre = ((x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2)
    return common.box(name, size, centre, material, radius=radius, segments=segments)


def prism_x(name, outline, x, material):
    """Extrudes an outline of (y, z) points across x, between the (min, max) given."""
    bm = bmesh.new()
    left = [bm.verts.new((x[0], y, z)) for y, z in outline]
    right = [bm.verts.new((x[1], y, z)) for y, z in outline]
    bm.faces.new(left)
    bm.faces.new(right)
    n = len(outline)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((left[i], left[j], right[j], right[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return common.mesh_object(name, bm, material)


def floor(name, x, y, z, material):
    """A horizontal rectangle, facing up."""
    return common.quad(name, [(x[0], y[0], z), (x[1], y[0], z), (x[1], y[1], z), (x[0], y[1], z)], material)


def face(name, corners, material, facing):
    """A polygon, turned to face the given direction."""
    bm = bmesh.new()
    f = bm.faces.new([bm.verts.new(c) for c in corners])
    f.normal_update()
    if f.normal.dot(Vector(facing)) < 0:
        f.normal_flip()
    return common.mesh_object(name, bm, material)


def blob(name, centre, radii, material, seed, roughness=0.18, subdivisions=3):
    """A lumpy ellipsoid, for foliage."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdivisions, radius=1.0)
    g = random.Random(seed)
    waves = [(Vector((g.uniform(-1, 1), g.uniform(-1, 1), g.uniform(-1, 1))).normalized(), g.uniform(2, 5),
              g.uniform(0, 6.3)) for _ in range(6)]
    for v in bm.verts:
        d = v.co.normalized()
        bump = sum(math.sin(d.dot(axis) * freq + phase) for axis, freq, phase in waves) / len(waves)
        v.co = Vector((d.x * radii[0], d.y * radii[1], d.z * radii[2])) * (1 + roughness * bump)
    bmesh.ops.translate(bm, vec=Vector(centre), verts=bm.verts)
    return common.mesh_object(name, bm, material, smooth=True)


def limb(name, start, end, r0, r1, material, sides=8):
    """A tapering cylinder from start to end, for a trunk or a branch."""
    start, end = Vector(start), Vector(end)
    axis = (end - start).normalized()
    side = axis.orthogonal().normalized()
    other = axis.cross(side)
    bm = bmesh.new()
    rings = []
    for t, r in ((0, r0), (1, r1)):
        centre = start.lerp(end, t)
        rings.append([bm.verts.new(centre + (side * math.cos(a) + other * math.sin(a)) * r)
                      for a in (2 * math.pi * i / sides for i in range(sides))])
    for i in range(sides):
        j = (i + 1) % sides
        bm.faces.new((rings[0][i], rings[0][j], rings[1][j], rings[1][i]))
    bm.faces.new(rings[1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return common.mesh_object(name, bm, material, smooth=True)


# ----- The courtyard -----

part(floor('Courtyard', (X0, X1), (FACADE_Y, STEP_Y), COURT, M['paving']))

# the bench against the west wall: a rendered base under a limestone seat
part(block('Bench base', (X0, X0 + 0.42), (-1.0, 1.0), (COURT, 0.39), M['render'], radius=0.01),
     hidden=((0, 0, -1), (-1, 0, 0)))
part(block('Bench seat', (X0, X0 + 0.47), (-1.03, 1.03), (0.39, 0.45), M['limestone'], radius=0.012),
     hidden=((0, 0, -1), (-1, 0, 0)))

# planters of lavender either side, rendered, with terracotta rims
for side in (-1, 1):
    x = (side * 4.9, side * 6.1) if side > 0 else (side * 6.1, side * 4.9)
    y = (-2.1, -0.9)
    part(block(f'Planter {side}', x, y, (COURT, 0.45), M['render'], radius=0.01), hidden=((0, 0, -1),))
    cx, cy = (x[0] + x[1]) / 2, (y[0] + y[1]) / 2
    for i, (dx, dy, w, d) in enumerate(((0, 0.56, 1.26, 0.14), (0, -0.56, 1.26, 0.14),
                                        (0.56, 0, 0.14, 0.98), (-0.56, 0, 0.14, 0.98))):
        part(block(f'Planter rim {side} {i}', (cx + dx - w / 2, cx + dx + w / 2), (cy + dy - d / 2, cy + dy + d / 2),
                   (0.45, 0.5), M['terracotta'], radius=0.008), hidden=((0, 0, -1),))
    part(floor(f'Planter soil {side}', (cx - 0.49, cx + 0.49), (cy - 0.49, cy + 0.49), 0.46, M['soil']))
    for i, (dx, dy) in enumerate(((-0.25, -0.25), (0.25, -0.22), (-0.22, 0.25), (0.24, 0.26))):
        part(blob(f'Lavender {side} {i}', (cx + dx, cy + dy, 0.48), (0.3, 0.3, 0.26), M['lavender'], seed=side * 10 + i),
             hidden_where=lambda c, n: c.z < 0.47)

# ----- The villa -----

openings = [(x - DOOR_WIDTH / 2, x + DOOR_WIDTH / 2) for x in DOORS_X]
edges = [X0 - WALL] + [v for o in openings for v in o] + [X1 + WALL]
back = FACADE_Y - 0.6
for i in range(0, len(edges), 2):
    part(block(f'Facade pier {i // 2}', (edges[i], edges[i + 1]), (back, FACADE_Y), (COURT, VILLA_HEIGHT), M['render']),
         hidden=((0, -1, 0), (0, 0, -1), (0, 0, 1)), hidden_where=lambda c, n: abs(c.x) > X1 + WALL - 0.01)
for i, (x0, x1) in enumerate(openings):
    part(block(f'Lintel {i}', (x0, x1), (back, FACADE_Y), (DOOR_HEIGHT, VILLA_HEIGHT), M['render']),
         hidden=((0, -1, 0), (0, 0, 1), (1, 0, 0), (-1, 0, 0)))
    # the door's two leaves, set into the opening, and its threshold
    for j in range(2):
        lx = (x0 + j * DOOR_WIDTH / 2, x0 + (j + 1) * DOOR_WIDTH / 2)
        part(face(f'Door {i} {j}', [(lx[1], FACADE_Y - DOOR_DEPTH, COURT), (lx[1], FACADE_Y - DOOR_DEPTH, DOOR_HEIGHT),
                                    (lx[0], FACADE_Y - DOOR_DEPTH, DOOR_HEIGHT), (lx[0], FACADE_Y - DOOR_DEPTH, COURT)],
                  M['door'], (0, 1, 0)), uv='fit')
    part(floor(f'Threshold {i}', (x0, x1), (FACADE_Y - DOOR_DEPTH, FACADE_Y), COURT + 0.001, M['limestone']))
    # a limestone surround, and green shutters folded back against the facade
    part(block(f'Surround {i} left', (x0 - 0.16, x0), (FACADE_Y, FACADE_Y + 0.05), (COURT, DOOR_HEIGHT + 0.16),
               M['limestone'], radius=0.008), hidden=((0, -1, 0), (0, 0, -1)))
    part(block(f'Surround {i} right', (x1, x1 + 0.16), (FACADE_Y, FACADE_Y + 0.05), (COURT, DOOR_HEIGHT + 0.16),
               M['limestone'], radius=0.008), hidden=((0, -1, 0), (0, 0, -1)))
    part(block(f'Surround {i} top', (x0, x1), (FACADE_Y, FACADE_Y + 0.05), (DOOR_HEIGHT, DOOR_HEIGHT + 0.16),
               M['limestone'], radius=0.008), hidden=((0, -1, 0),))
    for j, sx in enumerate((x0 - 0.18 - DOOR_WIDTH / 2, x1 + 0.18)):
        part(block(f'Shutter {i} {j}', (sx, sx + DOOR_WIDTH / 2), (FACADE_Y, FACADE_Y + 0.035),
                             (0.04, DOOR_HEIGHT + 0.04), M['shutter']), uv='fit', hidden=((0, -1, 0), (0, 0, -1)))

# the roof: terracotta tiles from the eave up to the ridge, over a timber soffit, and a chimney
rise = (EAVE_Y - RIDGE_Y) * math.tan(ROOF_PITCH)
eave_z = VILLA_HEIGHT + 0.12
roof_x = (X0 - WALL - 0.25, X1 + WALL + 0.25)
part(face('Roof', [(roof_x[0], EAVE_Y, eave_z), (roof_x[1], EAVE_Y, eave_z), (roof_x[1], RIDGE_Y, eave_z + rise),
                   (roof_x[0], RIDGE_Y, eave_z + rise)], M['rooftiles'], (0, 0, 1)), uv='slope', lm=0.6)
part(face('Fascia', [(roof_x[0], EAVE_Y, eave_z - 0.16), (roof_x[1], EAVE_Y, eave_z - 0.16), (roof_x[1], EAVE_Y, eave_z),
                     (roof_x[0], EAVE_Y, eave_z)], M['timber'], (0, 1, 0)))
part(face('Soffit', [(roof_x[0], FACADE_Y, eave_z - 0.16), (roof_x[1], FACADE_Y, eave_z - 0.16),
                     (roof_x[1], EAVE_Y, eave_z - 0.16), (roof_x[0], EAVE_Y, eave_z - 0.16)], M['timber'], (0, 0, -1)))
part(block('Ridge', (roof_x[0], roof_x[1]), (RIDGE_Y - 0.12, RIDGE_Y + 0.12), (eave_z + rise - 0.05, eave_z + rise + 0.1),
           M['terracotta'], radius=0.04), lm=0.5, hidden=((0, 0, -1),))
part(block('Chimney', (3.0, 3.7), (-6.2, -5.5), (eave_z + 0.6, eave_z + rise + 1.1), M['render']), lm=0.5,
     hidden=((0, 0, -1),))
part(block('Chimney cap', (2.92, 3.78), (-6.28, -5.42), (eave_z + rise + 1.1, eave_z + rise + 1.2), M['terracotta'],
           radius=0.02), lm=0.5)

# pots of clipped box either side of the middle door
for side in (-1, 1):
    x = side * 1.15
    part(common.lathe(f'Pot {side}', [(0, 0), (0.17, 0), (0.2, 0.06), (0.25, 0.46), (0.28, 0.5), (0.28, 0.55),
                                       (0.24, 0.55), (0.24, 0.52), (0, 0.52)], (x, -3.55, COURT), M['terracotta'],
                      segments=24), uv='cylinder', centre=(x, -3.55), radius=0.25,
         hidden_where=lambda c, n: n.z < -0.9)
    part(blob(f'Box ball {side}', (x, -3.55, 0.86), (0.33, 0.33, 0.33), M['cypress'], seed=40 + side, roughness=0.08))

# a bougainvillea over the east end of the facade
for i, (x, z, r) in enumerate(((5.75, 3.05, 0.62), (6.35, 2.75, 0.55), (6.85, 3.2, 0.45), (5.15, 3.3, 0.42),
                               (6.6, 2.15, 0.4), (5.6, 2.45, 0.36), (7.0, 2.6, 0.34), (4.95, 2.9, 0.28))):
    part(blob(f'Bougainvillea {i}', (x, FACADE_Y + 0.12, z), (r * 1.25, 0.22, r * 0.8), M['bougainvillea'],
              seed=60 + i, roughness=0.3), lm=0.7, hidden_where=lambda c, n: c.y < FACADE_Y + 0.02)
part(limb('Bougainvillea stem', (6.3, FACADE_Y + 0.15, COURT), (6.2, FACADE_Y + 0.15, 1.5), 0.05, 0.035, M['bark']))

# ----- The garden walls, stepping down with the garden -----

for side in (-1, 1):
    inner = X0 if side < 0 else X1
    x = (inner - WALL, inner) if side < 0 else (inner, inner + WALL)
    outward = (side, 0, 0)
    if side < 0:
        part(block('West wall', x, (FACADE_Y, TERRACE_Y), (COURT, WALL_HEIGHT), M['render']),
             hidden=(outward, (0, 0, -1), (0, -1, 0)))
    else:
        part(block('East wall', x, (FACADE_Y, STEP_Y), (COURT, WALL_HEIGHT), M['render']),
             hidden=(outward, (0, 0, -1), (0, -1, 0), (0, 1, 0)))
        part(block('East wall by the stairs', x, (STEP_Y, TERRACE_Y), (GARDEN, WALL_HEIGHT), M['render']),
             hidden=(outward, (0, 0, -1), (0, -1, 0)))
    part(block(f'Wall coping {side}', (x[0] - 0.05, x[1] + 0.05), (FACADE_Y, TERRACE_Y + 0.05),
               (WALL_HEIGHT, WALL_HEIGHT + 0.05), M['terracotta'], radius=0.01),
         hidden=(outward, (0, 0, -1), (0, -1, 0)))
    part(block(f'Lower wall {side}', x, (TERRACE_Y, NORTH_Y + WALL), (GARDEN, GARDEN + WALL_HEIGHT), M['render']),
         hidden=(outward, (0, 0, -1), (0, 1, 0), (0, -1, 0)))
    part(block(f'Lower wall coping {side}', (x[0] - 0.05, x[1] + 0.05), (TERRACE_Y, NORTH_Y + WALL + 0.05),
               (GARDEN + WALL_HEIGHT, GARDEN + WALL_HEIGHT + 0.05), M['terracotta'], radius=0.01),
         hidden=(outward, (0, 0, -1), (0, 1, 0)))

# ----- The deck, its steps and the pergola -----

part(floor('Deck', DECK_X, (STEP_Y, COPING_Y[0]), DECK, M['decking']))
part(face('Deck fascia', [(DECK_X[0], STEP_Y, COURT), (DECK_X[1], STEP_Y, COURT), (DECK_X[1], STEP_Y, DECK),
                          (DECK_X[0], STEP_Y, DECK)], M['timber'], (0, -1, 0)))
part(face('Deck side', [(DECK_X[1], STEP_Y, COURT), (DECK_X[1], RAMP_TOP_Y, DECK), (DECK_X[1], STEP_Y, DECK)],
          M['timber'], (1, 0, 0)))
for i in range(2):
    top = COURT + STEP_RISE * (i + 1)
    part(block(f'Deck step {i}', DECK_STEPS_X, (STEP_Y - STEP_DEPTH * (2 - i), STEP_Y - STEP_DEPTH * (1 - i)),
               (COURT, top), M['decking'],
               radius=0.006), hidden=((0, 0, -1), (0, 1, 0)))

for px in PERGOLA_POSTS_X:
    for py in PERGOLA_POSTS_Y:
        part(block(f'Post {px} {py}', (px - 0.075, px + 0.075), (py - 0.075, py + 0.075), (DECK, 3.05), M['timber'],
                   radius=0.008), along='z', hidden=((0, 0, -1),))
for py in PERGOLA_POSTS_Y:
    part(block(f'Beam {py}', PERGOLA_X, (py - 0.06, py + 0.06), (3.05, 3.25), M['timber'], radius=0.008))
rafters = 15
for i in range(rafters):
    rx = PERGOLA_X[0] + 0.05 + (PERGOLA_X[1] - PERGOLA_X[0] - 0.1) * i / (rafters - 1)
    part(block(f'Rafter {i}', (rx - 0.03, rx + 0.03), (PERGOLA_POSTS_Y[0] - 0.35, PERGOLA_POSTS_Y[1] + 0.25),
               (3.25, 3.4), M['timber'], radius=0.006), along='y')

# the table and its benches, under the pergola
table_x, table_y = (-5.2, -2.8), (5.55, 6.45)
part(block('Table top', table_x, table_y, (DECK + 0.7, DECK + 0.75), M['timber'], radius=0.01))
for lx in (table_x[0] + 0.15, table_x[1] - 0.15):
    for ly in (table_y[0] + 0.12, table_y[1] - 0.12):
        part(block(f'Table leg {lx} {ly}', (lx - 0.035, lx + 0.035), (ly - 0.035, ly + 0.035), (DECK, DECK + 0.7),
                   M['timber'], radius=0.005), along='z', hidden=((0, 0, -1), (0, 0, 1)))
for i, by in enumerate((table_y[0] - 0.45, table_y[1] + 0.15)):
    bench_y = (by, by + 0.3)
    part(block(f'Table bench {i}', (table_x[0] + 0.2, table_x[1] - 0.2), bench_y, (DECK + 0.41, DECK + 0.45),
               M['timber'], radius=0.008))
    for lx in (table_x[0] + 0.35, table_x[1] - 0.35):
        part(block(f'Table bench {i} leg {lx}', (lx - 0.03, lx + 0.03), (bench_y[0] + 0.03, bench_y[1] - 0.03),
                   (DECK, DECK + 0.41), M['timber']), along='z', hidden=((0, 0, -1), (0, 0, 1)))

# ----- The ramp, the wall beside it and the stairs down -----

part(face('Ramp', [(RAMP_X[0], STEP_Y, COURT), (RAMP_X[1], STEP_Y, COURT), (RAMP_X[1], RAMP_TOP_Y, DECK),
                   (RAMP_X[0], RAMP_TOP_Y, DECK)], M['paving'], (0, 0, 1)))
part(floor('Ramp landing', RAMP_X, (RAMP_TOP_Y, COPING_Y[0]), DECK, M['paving']))

stairs_bottom_y = STEP_Y + STEP_DEPTH * (STEP_COUNT - 1)
part(prism_x('Stair wall', [(STEP_Y, COURT - STEP_RISE), (stairs_bottom_y, GARDEN), (TERRACE_Y, GARDEN),
                            (TERRACE_Y, DECK + BALUSTRADE_HEIGHT), (STEP_Y, DECK + BALUSTRADE_HEIGHT)],
             STAIR_WALL_X, M['render']), hidden=((0, 0, -1),))
part(block('Stair wall coping', (STAIR_WALL_X[0] - 0.05, STAIR_WALL_X[1] + 0.05), (STEP_Y - 0.05, TERRACE_Y + 0.05),
           (DECK + BALUSTRADE_HEIGHT, DECK + BALUSTRADE_HEIGHT + 0.05), M['terracotta'], radius=0.01),
     hidden=((0, 0, -1),))

# the top riser, the edge of the courtyard, then the stairs as one block below the steps
part(face('Top riser', [(STAIRS_X[0], STEP_Y, COURT), (STAIRS_X[1], STEP_Y, COURT), (STAIRS_X[1], STEP_Y, COURT - STEP_RISE),
                        (STAIRS_X[0], STEP_Y, COURT - STEP_RISE)], M['limestone'], (0, 1, 0)))
outline = [(STEP_Y, COURT - STEP_RISE)]
for k in range(1, STEP_COUNT):
    y = STEP_Y + STEP_DEPTH * k
    outline += [(y, COURT - STEP_RISE * k), (y, COURT - STEP_RISE * (k + 1))]
outline += [(TERRACE_Y, GARDEN), (TERRACE_Y, GARDEN - 0.2), (STEP_Y, GARDEN - 0.2)]
stairs = prism_x('Stairs', outline, STAIRS_X, M['limestone'])
common.bevel(stairs, 0.012, segments=2, angle=60)
part(stairs, hidden=((1, 0, 0), (-1, 0, 0), (0, 0, -1)),
     hidden_where=lambda c, n: (n.y < -0.9 and c.z < COURT - STEP_RISE + 0.01) or (n.y > 0.9 and c.y > TERRACE_Y - 0.01))

# a steel handrail down the stair wall, on brackets
rail_x = STAIR_WALL_X[1] + 0.06
rail_start = Vector((rail_x, STEP_Y + 0.2, COURT + 0.9))
rail_end = Vector((rail_x, stairs_bottom_y + 0.1, GARDEN + 0.9))
part(limb('Handrail', rail_start, rail_end, 0.022, 0.022, M['steel'], sides=8))
for t in (0.1, 0.5, 0.9):
    p = rail_start.lerp(rail_end, t)
    part(block(f'Handrail bracket {t}', (STAIR_WALL_X[1], rail_x), (p.y - 0.012, p.y + 0.012), (p.z - 0.07, p.z),
               M['steel']), hidden=((-1, 0, 0),))

# ----- The north face of the upper terrace, and its balustrade -----

part(block('Retaining wall', (X0, STAIR_WALL_X[0]), (COPING_Y[0], TERRACE_Y), (GARDEN, DECK - 0.07), M['ashlar']),
     hidden=((0, -1, 0), (0, 0, 1), (0, 0, -1), (1, 0, 0), (-1, 0, 0)))
part(block('Terrace coping', (X0, STAIR_WALL_X[0]), COPING_Y, (DECK - 0.07, DECK), M['limestone'], radius=0.01),
     hidden=((0, -1, 0), (1, 0, 0), (-1, 0, 0)))

rail_top = DECK + BALUSTRADE_HEIGHT
part(block('Balustrade rail', (X0, STAIR_WALL_X[0]), (BALUSTRADE_Y - 0.03, BALUSTRADE_Y + 0.03),
           (rail_top - 0.04, rail_top), M['steel'], radius=0.006), hidden=((1, 0, 0), (-1, 0, 0)))
part(block('Balustrade bottom rail', (X0, STAIR_WALL_X[0]), (BALUSTRADE_Y - 0.02, BALUSTRADE_Y + 0.02),
           (DECK + 0.08, DECK + 0.11), M['steel']), hidden=((1, 0, 0), (-1, 0, 0)))
count = int((STAIR_WALL_X[0] - X0) / 0.12)
for i in range(1, count):
    bx = X0 + (STAIR_WALL_X[0] - X0) * i / count
    r = 0.022 if i % 12 == 0 else 0.009
    part(limb(f'Baluster {i}', (bx, BALUSTRADE_Y, DECK), (bx, BALUSTRADE_Y, rail_top - 0.04), r, r, M['steel'], sides=6),
         hidden=((0, 0, 1),), strip=(bx, BALUSTRADE_Y))

# ----- The lower garden -----

gravel_y = TERRACE_Y + 1.2
part(floor('Gravel walk', (X0, X1), (TERRACE_Y, gravel_y), GARDEN, M['gravel']))
bed_x, bed_y = (LOOKOUT_X[0] - 0.6, LOOKOUT_X[1] + 0.6), (LOOKOUT_Y[0] - 0.6, LOOKOUT_Y[1] + 0.6)
path_x = (2.6, 3.4)
part(floor('Gravel by the lookout', bed_x, bed_y, GARDEN, M['gravel']))
part(floor('Gravel path', path_x, (gravel_y, bed_y[0]), GARDEN, M['gravel']))
for i, (x, y) in enumerate((((X0, bed_x[0]), (gravel_y, NORTH_Y)), ((bed_x[1], X1), (gravel_y, NORTH_Y)),
                            (bed_x, (bed_y[1], NORTH_Y)), ((bed_x[0], path_x[0]), (gravel_y, bed_y[0])),
                            ((path_x[1], bed_x[1]), (gravel_y, bed_y[0])))):
    part(floor(f'Lawn {i}', x, y, GARDEN, M['lawn']), lm=0.8)

part(block('Lookout', LOOKOUT_X, LOOKOUT_Y, (GARDEN, GARDEN + LOOKOUT_HEIGHT), M['limestone'], radius=0.02),
     hidden=((0, 0, -1),))

part(block('North wall', (X0, X1), (NORTH_Y, NORTH_Y + WALL), (GARDEN, GARDEN + 0.85), M['render']),
     hidden=((0, 1, 0), (0, 0, -1), (1, 0, 0), (-1, 0, 0)))
part(block('North wall coping', (X0, X1), (NORTH_Y - 0.05, NORTH_Y + WALL + 0.05), (GARDEN + 0.85, GARDEN + 0.9),
           M['terracotta'], radius=0.01), hidden=((1, 0, 0), (-1, 0, 0), (0, 0, -1)))

# the olive tree: a gnarled trunk that forks, under a broad, silvery canopy
ox, oy = OLIVE
part(limb('Olive trunk', (ox, oy, GARDEN - 0.05), (ox + 0.15, oy + 0.1, GARDEN + 1.1), 0.24, 0.17, M['bark']), lm=0.7)
for i, (end, r) in enumerate((((ox + 0.7, oy + 0.4, GARDEN + 2.4), 0.11), ((ox - 0.6, oy - 0.3, GARDEN + 2.3), 0.1),
                              ((ox + 0.1, oy - 0.6, GARDEN + 2.6), 0.09))):
    part(limb(f'Olive branch {i}', (ox + 0.15, oy + 0.1, GARDEN + 1.0), end, 0.15, r, M['bark']), lm=0.7)
for i, (dx, dy, dz, r) in enumerate(((0.0, 0.0, 3.0, 1.5), (1.1, 0.5, 2.6, 1.1), (-1.1, -0.3, 2.6, 1.15),
                                     (0.3, -1.0, 2.8, 1.0), (-0.4, 0.9, 2.9, 1.0), (0.8, -0.6, 3.3, 0.9))):
    part(blob(f'Olive canopy {i}', (ox + dx, oy + dy, GARDEN + dz), (r, r, r * 0.62), M['olive'], seed=80 + i), lm=0.6)

# the cypresses along the north wall, tall and narrow, each a little different
for i, cx in enumerate(CYPRESSES_X):
    h = rng.uniform(6.0, 7.0)
    r = rng.uniform(0.42, 0.5)
    profile = [(0, 0), (r * 0.6, 0), (r * 0.85, 0.35), (r, 1.4), (r * 0.96, 2.6), (r * 0.8, h * 0.58),
               (r * 0.55, h * 0.75), (r * 0.25, h * 0.9), (0, h)]
    tree = common.lathe(f'Cypress {i}', profile, (cx, CYPRESSES_Y, GARDEN), M['cypress'], segments=16)
    bm = bmesh.new()
    bm.from_mesh(tree.data)
    g = random.Random(100 + i)
    phases = [g.uniform(0, 6.3) for _ in range(4)]
    for v in bm.verts:
        d = Vector((v.co.x - cx, v.co.y - CYPRESSES_Y, 0))
        if d.length < 1e-6:
            continue
        a = math.atan2(d.y, d.x)
        z = v.co.z - GARDEN
        bump = 0.09 * math.sin(3 * a + z * 2.1 + phases[0]) + 0.06 * math.sin(5 * a - z * 3.3 + phases[1])
        v.co.x = cx + d.x * (1 + bump)
        v.co.y = CYPRESSES_Y + d.y * (1 + bump)
    bm.to_mesh(tree.data)
    bm.free()
    part(tree, uv='cylinder', centre=(cx, CYPRESSES_Y), radius=r, lm=0.5, hidden_where=lambda c, n: n.z < -0.9,
         strip=(cx, CYPRESSES_Y))

# ----- The landscape around, seen in the sky panorama, and lighting the Terrace from below the horizon -----

SEA_LEVEL = -90.0


def landscape_height(x, y):
    """The hillside the villa stands on, falling to the sea to the north, with a headland to the
    east and mountains far to the west."""
    falling = np.clip((y - 16) / 240, 0, 1)
    z = -1.6 - 110 * falling ** 1.25 - 6 * np.clip((y - 16) / 4, 0, 1)
    z += 0.035 * np.clip(-y - 10, 0, None) + 30 * np.clip(-y / 1500, 0, 1)
    headland = 170 * np.exp(-((x - 1300) / 650) ** 2) * np.exp(-((y - 900) / 900) ** 2)
    mountains = 520 * np.exp(-((x + 3600) / 1400) ** 2) * np.exp(-((y - 2600) / 1800) ** 2)
    ridge = 220 * np.exp(-((x + 1500) / 700) ** 2) * np.clip(1 - y / 1200, 0, 1) * np.clip((y + 600) / 600, 0, 1)
    hills = 18 * np.sin(x / 210 + 1.3) * np.sin(y / 260 + 0.4) + 9 * np.sin(x / 83 - y / 97)
    # the land around the villa stays as it is, and the landforms rise from 100 m away
    far = np.clip((np.hypot(x, y) - 100) / 300, 0, 1)
    landforms = (headland + mountains + ridge) * far
    # the hills die away on the open sea floor, where their tops would break the surface as flat
    # islands
    hills = hills * np.clip((z + landforms - (SEA_LEVEL - 22)) / 17, 0, 1)
    z = z + landforms + hills * far
    # under the Terrace, below its lowest floor, where its walls hide it
    under = (np.abs(x) < X1 + 3) & (y > FACADE_Y - 12) & (y < NORTH_Y + 1)
    return np.where(under, np.minimum(z, GARDEN - 0.3), z)


def landscape():
    """A wide grid, denser near the villa, whose heights come from landscape_height."""
    t = np.linspace(-1, 1, 241)
    xs = 6000 * np.sinh(t * 3.5) / np.sinh(3.5)
    ys = np.concatenate([-3000 * np.sinh(np.linspace(1, 0, 60, endpoint=False) * 3.5) / np.sinh(3.5),
                         8000 * np.sinh(np.linspace(0, 1, 200) * 4) / np.sinh(4)])
    gx, gy = np.meshgrid(xs, ys)
    gz = landscape_height(gx, gy)
    bm = bmesh.new()
    verts = [[bm.verts.new((gx[j, i], gy[j, i], gz[j, i])) for i in range(len(xs))] for j in range(len(ys))]
    for j in range(len(ys) - 1):
        for i in range(len(xs) - 1):
            bm.faces.new((verts[j][i], verts[j][i + 1], verts[j + 1][i + 1], verts[j + 1][i]))
    return common.mesh_object('Landscape', bm, smooth=True)


def hazy(mat, color, distance):
    """Fades a material into the haze of the horizon with distance."""
    tree = mat.node_tree
    out = tree.nodes['Material Output']
    surface = out.inputs['Surface'].links[0].from_socket
    camera = tree.nodes.new('ShaderNodeCameraData')
    fade = tree.nodes.new('ShaderNodeMath')
    fade.operation = 'MULTIPLY'
    fade.inputs[1].default_value = -1 / distance
    tree.links.new(camera.outputs['View Distance'], fade.inputs[0])
    exp = tree.nodes.new('ShaderNodeMath')
    exp.operation = 'EXPONENT'
    tree.links.new(fade.outputs['Value'], exp.inputs[0])
    haze = tree.nodes.new('ShaderNodeEmission')
    haze.inputs['Color'].default_value = color
    mix = tree.nodes.new('ShaderNodeMixShader')
    tree.links.new(exp.outputs['Value'], mix.inputs['Fac'])
    tree.links.new(haze.outputs['Emission'], mix.inputs[1])
    tree.links.new(surface, mix.inputs[2])
    tree.links.new(mix.outputs['Shader'], out.inputs['Surface'])


HAZE = (0.58, 0.63, 0.68, 1.0)
land_mat = common.matte('Landscape', '#8a8a5c', variation=0.25, scale=0.004, detail=(0.05, 0.2))
hazy(land_mat, HAZE, 3500)
land = landscape()
land.data.materials.append(land_mat)
sea_mat = common.principled('Sea', '#0f3b55', roughness=0.12, specular=0.5)
hazy(sea_mat, HAZE, 9000)
sea = floor('Sea', (-40000, 40000), (-40000, 40000), SEA_LEVEL, sea_mat)
distant = [land, sea]

# ----- Light -----

az, el = math.radians(SUN_AZIMUTH), math.radians(SUN_ELEVATION)
towards_sun = Vector((math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)))
sun = common.sun('Sun', -towards_sun, SUN_STRENGTH, '#fff1de', angle=0.6)

world = bpy.data.worlds.new('Sky')
scene.world = world
tree = world.node_tree
for node in list(tree.nodes):
    if node.type != 'OUTPUT_WORLD':
        tree.nodes.remove(node)
sky = tree.nodes.new('ShaderNodeTexSky')
sky.sky_type = 'MULTIPLE_SCATTERING'
sky.sun_disc = False
sky.sun_intensity = SUN_DISC
sky.sun_elevation = el
sky.sun_rotation = az
saturation = tree.nodes.new('ShaderNodeHueSaturation')
saturation.inputs['Saturation'].default_value = 0.75
background = tree.nodes.new('ShaderNodeBackground')
background.inputs['Strength'].default_value = SKY_STRENGTH
tree.links.new(sky.outputs['Color'], saturation.inputs['Color'])
tree.links.new(saturation.outputs['Color'], background.inputs['Color'])
tree.links.new(background.outputs['Background'], [n for n in tree.nodes if n.type == 'OUTPUT_WORLD'][0].inputs['Surface'])
scene.cycles.max_bounces = 6

# ----- Mapping, trimming and lightmap texel density -----


def world_uvs(obj, tile, along):
    """Maps a texture by where each face is in the world, seen from the side it faces: a repeat
    every tile metres. along is the direction of the texture's u on horizontal faces, or 'z' for
    timber standing upright."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    layer = bm.loops.layers.uv.get('UVMap') or bm.loops.layers.uv.new('UVMap')
    for f in bm.faces:
        n = f.normal
        axis = max(range(3), key=lambda i: abs(n[i]))
        for loop in f.loops:
            p = loop.vert.co
            if axis == 2:
                u, v = (p.y, -p.x) if along == 'y' else (p.x, p.y)
            else:
                h = (p.y if n.x > 0 else -p.y) if axis == 0 else (-p.x if n.y > 0 else p.x)
                u, v = (p.z, -h) if along == 'z' else (h, p.z)
            loop[layer].uv = (u / tile, v / tile)
    bm.to_mesh(obj.data)
    bm.free()


def cylinder_uvs(obj, tile, centre, radius):
    """Maps a texture around a vertical axis, as on a trunk or a pot."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    layer = bm.loops.layers.uv.get('UVMap') or bm.loops.layers.uv.new('UVMap')
    around = 2 * math.pi * radius / tile
    for f in bm.faces:
        us = [(math.atan2(l.vert.co.y - centre[1], l.vert.co.x - centre[0]) / (2 * math.pi)) % 1 for l in f.loops]
        if max(us) - min(us) > 0.5:
            us = [u + 1 if u < 0.5 else u for u in us]
        for loop, u in zip(f.loops, us):
            loop[layer].uv = (u * around, loop.vert.co.z / tile)
    bm.to_mesh(obj.data)
    bm.free()


def fit_uvs(obj):
    """Stretches a texture over each face facing north or south, as a door or a shutter, and gives
    the edges of the leaf the colour of its frame."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    layer = bm.loops.layers.uv.get('UVMap') or bm.loops.layers.uv.new('UVMap')
    for f in bm.faces:
        if abs(f.normal.y) < 0.9:
            for loop in f.loops:
                loop[layer].uv = (0.03, 0.5)
            continue
        xs = [l.vert.co.x for l in f.loops]
        zs = [l.vert.co.z for l in f.loops]
        for loop in f.loops:
            u = (loop.vert.co.x - min(xs)) / (max(xs) - min(xs))
            loop[layer].uv = (1 - u if f.normal.y > 0 else u, (loop.vert.co.z - min(zs)) / (max(zs) - min(zs)))
    bm.to_mesh(obj.data)
    bm.free()


def slope_uvs(obj, tile):
    """Maps a texture down a roof that rises to the south: u along the eave, v up the slope."""
    down = Vector((0, math.cos(ROOF_PITCH), -math.sin(ROOF_PITCH)))
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    layer = bm.loops.layers.uv.get('UVMap') or bm.loops.layers.uv.new('UVMap')
    for f in bm.faces:
        for loop in f.loops:
            p = loop.vert.co
            loop[layer].uv = (p.x / tile, -(p - Vector((0, EAVE_Y, eave_z))).dot(down) / tile)
    bm.to_mesh(obj.data)
    bm.free()


def strip_uvs(obj, axis):
    """Unwraps an object's lightmap UVs as one strip around a vertical axis: u the distance around
    it, at the object's widest, and v the height."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    layer = bm.loops.layers.uv['Lightmap']
    radius = max(math.hypot(v.co.x - axis[0], v.co.y - axis[1]) for v in bm.verts)
    for f in bm.faces:
        us = [(math.atan2(l.vert.co.y - axis[1], l.vert.co.x - axis[0]) / (2 * math.pi)) % 1 for l in f.loops]
        if max(us) - min(us) > 0.5:
            us = [u + 1 if u < 0.5 else u for u in us]
        for loop, u in zip(f.loops, us):
            loop[layer].uv = (u * 2 * math.pi * radius, loop.vert.co.z)
    bm.to_mesh(obj.data)
    bm.free()


def remove_faces_where(obj, test):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    faces = [f for f in bm.faces if test(f.calc_center_median(), f.normal)]
    bmesh.ops.delete(bm, geom=faces, context='FACES')
    bm.to_mesh(obj.data)
    bm.free()


terrace = []
for obj, spec in PARTS:
    common.apply_modifiers(obj)
    if spec['hidden']:
        common.remove_faces(obj, *spec['hidden'])
    if spec['hidden_where']:
        remove_faces_where(obj, spec['hidden_where'])
    tile = tile_of(obj)
    if spec['uv'] == 'world':
        world_uvs(obj, tile, spec['along'])
    elif spec['uv'] == 'cylinder':
        cylinder_uvs(obj, tile, **spec['uv_args'])
    elif spec['uv'] == 'fit':
        fit_uvs(obj)
    elif spec['uv'] == 'slope':
        slope_uvs(obj, tile)
    obj.data.uv_layers.new(name='Lightmap')
    if spec['strip']:
        strip_uvs(obj, spec['strip'])
    density = obj.data.attributes.new('lightmap_density', 'FLOAT', 'FACE')
    density.data.foreach_set('value', [spec['lm']] * len(obj.data.polygons))
    unwrapped = obj.data.attributes.new('lightmap_unwrapped', 'BOOLEAN', 'FACE')
    unwrapped.data.foreach_set('value', [bool(spec['strip'])] * len(obj.data.polygons))
    terrace.append(obj)

print('TRIANGLES', sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in terrace))

# ----- Previews -----

if PREVIEW:
    views = {
        'start': ((0, 0, 1.6), (0, 10, 1.0), 18),
        'deck': ((-0.5, 7.4, 2.05), (2, 16, -0.6), 18),
        'pergola': ((2.5, 2.2, 1.6), (-4.5, 7, 0.9), 18),
        'villa': ((0.5, 6.5, 2.05), (0, -4, 1.8), 18),
        'garden': ((0.3, 13.2, 0.1), (3, 5, 0.8), 18),
        'stairs': ((5.9, 9.8, 0.1), (5.9, 2, 0.1), 18),
        'overview': ((14, 22, 14), (0, 4, -0.5), 24)
    }
    names = [a for a in ARGS if a in views] or list(views)
    for name in names:
        location, target, lens = views[name]
        common.render_preview(os.path.join(OUT, f'preview-{name}.png'), location, target, lens=lens,
                              samples=32 if FAST else 96)
    sys.exit(0)

# ----- Colliders: boxes as (min, max) on x, y and z, and the ramp, a box tilted up its slope -----

COLLIDERS = {
    'courtyard': ((X0, X1), (FACADE_Y, STEP_Y), (COURT - 0.5, COURT)),
    'deck': (DECK_X, (STEP_Y, TERRACE_Y), (GARDEN, DECK)),
    'ramp-landing': (RAMP_X, (RAMP_TOP_Y, TERRACE_Y), (GARDEN, DECK)),
    'stair-foot': (STAIRS_X, (stairs_bottom_y, TERRACE_Y), (GARDEN - 0.5, GARDEN)),
    'garden': ((X0, X1), (TERRACE_Y, NORTH_Y), (GARDEN - 0.5, GARDEN)),
    # the villa reaches above its roof, so a teleport can't land on it
    'villa': ((X0 - WALL, X1 + WALL), (FACADE_Y - 1.0, FACADE_Y), (COURT, 6.0)),
    'west-wall': ((X0 - WALL, X0), (FACADE_Y, TERRACE_Y), (GARDEN, WALL_HEIGHT + 0.05)),
    'east-wall': ((X1, X1 + WALL), (FACADE_Y, TERRACE_Y), (GARDEN, WALL_HEIGHT + 0.05)),
    'west-lower-wall': ((X0 - WALL, X0), (TERRACE_Y, NORTH_Y + WALL), (GARDEN, GARDEN + WALL_HEIGHT + 0.05)),
    'east-lower-wall': ((X1, X1 + WALL), (TERRACE_Y, NORTH_Y + WALL), (GARDEN, GARDEN + WALL_HEIGHT + 0.05)),
    'north-wall': ((X0, X1), (NORTH_Y, NORTH_Y + WALL), (GARDEN, GARDEN + 0.9)),
    'stair-wall': (STAIR_WALL_X, (STEP_Y, TERRACE_Y), (GARDEN, DECK + BALUSTRADE_HEIGHT + 0.05)),
    'balustrade': ((X0, STAIR_WALL_X[0]), (BALUSTRADE_Y - 0.05, TERRACE_Y), (DECK, DECK + BALUSTRADE_HEIGHT)),
    'bench': ((X0, X0 + 0.47), (-1.03, 1.03), (COURT, 0.45)),
    'west-planter': ((-6.1, -4.9), (-2.1, -0.9), (COURT, 0.5)),
    'east-planter': ((4.9, 6.1), (-2.1, -0.9), (COURT, 0.5)),
    'west-pot': ((-1.43, -0.87), (-3.83, -3.27), (COURT, 1.15)),
    'east-pot': ((0.87, 1.43), (-3.83, -3.27), (COURT, 1.15)),
    'table': (table_x, table_y, (DECK, DECK + 0.75)),
    'south-table-bench': ((table_x[0] + 0.2, table_x[1] - 0.2), (table_y[0] - 0.45, table_y[0] - 0.15), (DECK, DECK + 0.45)),
    'north-table-bench': ((table_x[0] + 0.2, table_x[1] - 0.2), (table_y[1] + 0.15, table_y[1] + 0.45), (DECK, DECK + 0.45)),
    'lookout': (LOOKOUT_X, LOOKOUT_Y, (GARDEN, GARDEN + LOOKOUT_HEIGHT)),
    'olive': ((OLIVE[0] - 0.3, OLIVE[0] + 0.45), (OLIVE[1] - 0.3, OLIVE[1] + 0.4), (GARDEN, GARDEN + 1.6))
}
for i in range(2):
    COLLIDERS[f'deck-step-{i}'] = (DECK_STEPS_X, (STEP_Y - STEP_DEPTH * (2 - i), STEP_Y), (COURT - 0.1, COURT + STEP_RISE * (i + 1)))
# each tread's box reaches back under the treads above it, which stand higher, so that only its own
# tread is on top
for k in range(1, STEP_COUNT):
    COLLIDERS[f'stair-{k}'] = (STAIRS_X, (STEP_Y, STEP_Y + STEP_DEPTH * k), (GARDEN - 0.5, COURT - STEP_RISE * k))
for px in PERGOLA_POSTS_X:
    for py in PERGOLA_POSTS_Y:
        COLLIDERS[f'post-{len(COLLIDERS)}'] = ((px - 0.075, px + 0.075), (py - 0.075, py + 0.075), (DECK, 3.05))
for i, cx in enumerate(CYPRESSES_X):
    COLLIDERS[f'cypress-{i}'] = ((cx - 0.45, cx + 0.45), (CYPRESSES_Y - 0.45, CYPRESSES_Y + 0.45), (GARDEN, GARDEN + 6.0))


def collider(name, location, half_extents, rotation=(0, 0, 0)):
    """An empty, a cube the size of the box, which the example turns into a static collider."""
    empty = common.link(bpy.data.objects.new(f'collider-{name}', None))
    empty.empty_display_type = 'CUBE'
    empty.empty_display_size = 1.0
    empty.location = location
    empty.rotation_euler = rotation
    empty.scale = half_extents
    return empty


def colliders():
    empties = []
    for name, (x, y, z) in COLLIDERS.items():
        empties.append(collider(name, ((x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2),
                                ((x[1] - x[0]) / 2, (y[1] - y[0]) / 2, (z[1] - z[0]) / 2)))
    # the ramp, 0.4 m thick under its slope
    slope = math.atan2(DECK - COURT, RAMP_TOP_Y - STEP_Y)
    length = math.hypot(DECK - COURT, RAMP_TOP_Y - STEP_Y)
    normal = Vector((0, -math.sin(slope), math.cos(slope)))
    middle = Vector(((RAMP_X[0] + RAMP_X[1]) / 2, (STEP_Y + RAMP_TOP_Y) / 2, (COURT + DECK) / 2)) - normal * 0.2
    empties.append(collider('ramp', middle, ((RAMP_X[1] - RAMP_X[0]) / 2, length / 2, 0.2), (slope, 0, 0)))
    return empties


# ----- Panoramas -----


def save_webp(name, rgba, quality, folder):
    """Saves 8-bit RGBA pixels, first row at the bottom as Blender keeps them, as a WebP whose alpha
    is lossless, with cwebp, and returns its path."""
    png = os.path.join(OUT, f'{name}.png')
    tiling.write_png(png, np.flipud(rgba))
    path = os.path.join(ASSETS, folder, f'{name}.webp')
    subprocess.run(['cwebp', '-quiet', '-q', str(quality), '-m', '6', '-sharp_yuv', '-alpha_q', '100', '-exact', png,
                    '-o', path], check=True)
    print('SAVED', path, os.path.getsize(path))
    return path


def panorama(name, location, samples, size, show_terrace, sun_disc):
    """Renders the view all around a point, as an equirectangular HDR image, and returns its pixels."""
    for obj in terrace:
        obj.hide_render = not show_terrace
    # the sun disc lights the view in place of the lamp
    sky.sun_disc = sun_disc
    sun.hide_render = sun_disc
    path = os.path.join(OUT, f'{name}.hdr')
    common.render_panorama(path, location, samples=samples, size=size)
    sky.sun_disc = False
    sun.hide_render = False
    for obj in terrace:
        obj.hide_render = False
    image = bpy.data.images.load(path, check_existing=False)
    data = common.pixels(image)[..., :3].astype(np.float64)
    bpy.data.images.remove(image)
    return data


if '--pack-test' not in ARGS:
    # the sky, the sea and the hills, for the skybox, seen from over the deck
    sky_pixels = panorama('xr-terrace-sky', (0, 4, 1.8), 16 if FAST else 128, (4096, 2048), False, True)
    save_webp('xr-terrace-sky', tiling.encode_rgbp(sky_pixels), 90, 'hdri')
    # the courtyard all around, for the environment atlas
    panorama('xr-terrace-env', (0, 1, 1.6), 32 if FAST else 256, (1024, 512), True, True)
if SKY:
    sys.exit(0)

# ----- Bake -----

obj = common.join(terrace, 'xr-terrace')
mesh = obj.data
assert [layer.name for layer in mesh.uv_layers] == ['UVMap', 'Lightmap']
mesh.uv_layers.active = mesh.uv_layers['Lightmap']

# the faces not unwrapped yet, unwrapped flat side by flat side
unwrapped = np.zeros(len(mesh.polygons), bool)
mesh.attributes['lightmap_unwrapped'].data.foreach_get('value', unwrapped)
mesh.attributes.remove(mesh.attributes['lightmap_unwrapped'])
mesh.polygons.foreach_set('select', ~unwrapped)
common.select([obj])
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, area_weight=0.0, correct_aspect=True,
                         scale_to_bounds=False)
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.average_islands_scale()
bpy.ops.object.mode_set(mode='OBJECT')

# fewer texels for what is seen from afar: each face's island scaled by its density, about the
# origin, which leaves its islands whole, as no island spans two parts
density = np.empty(len(mesh.polygons), np.float32)
mesh.attributes['lightmap_density'].data.foreach_get('value', density)
loop_faces = np.repeat(np.arange(len(mesh.polygons)), [p.loop_total for p in mesh.polygons])
uvs = np.empty(len(mesh.loops) * 2, np.float32)
mesh.uv_layers['Lightmap'].data.foreach_get('uv', uvs)
uvs = uvs.reshape(-1, 2) * density[loop_faces][:, None]
mesh.uv_layers['Lightmap'].data.foreach_set('uv', uvs.ravel())
mesh.attributes.remove(mesh.attributes['lightmap_density'])

bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True, rotate_method='AXIS_ALIGNED', margin_method='FRACTION', margin=0.0015,
                        shape_method='CONCAVE')
bpy.ops.object.mode_set(mode='OBJECT')
# how much of the lightmap the islands cover
uvs = np.empty(len(mesh.loops) * 2, np.float32)
mesh.uv_layers['Lightmap'].data.foreach_get('uv', uvs)
uvs = uvs.reshape(-1, 2)
covered = 0.0
for p in mesh.polygons:
    x, y = uvs[p.loop_start:p.loop_start + p.loop_total].T
    covered += abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) / 2
print('COVERED', round(covered, 3))
if '--pack-test' in ARGS:
    from bpy_extras import bmesh_utils
    bm = bmesh.new()
    bm.from_mesh(mesh)
    islands = bmesh_utils.bmesh_linked_uv_islands(bm, bm.loops.layers.uv['Lightmap'])
    sizes = sorted(len(i) for i in islands)
    print('ISLANDS', len(islands), 'single-face', sum(1 for n in sizes if n == 1), 'median faces', sizes[len(sizes) // 2])
    bm.free()
    for shape in ('CONCAVE',):
        for rotate in ('AXIS_ALIGNED',):
            for margin in (0.0015,):
                bpy.ops.object.mode_set(mode='EDIT')
                bpy.ops.mesh.select_all(action='SELECT')
                bpy.ops.uv.pack_islands(rotate=True, rotate_method=rotate, margin_method='FRACTION', margin=margin,
                                        shape_method=shape)
                bpy.ops.object.mode_set(mode='OBJECT')
                mesh.uv_layers['Lightmap'].data.foreach_get('uv', uvs.ravel())
                area = 0.0
                for p in mesh.polygons:
                    x, y = uvs[p.loop_start:p.loop_start + p.loop_total].T
                    area += abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) / 2
                print('PACK', shape, rotate, margin, round(area, 3))
    sys.exit(0)

size = 2048
light = bpy.data.images.new('xr-terrace light', size, size, alpha=False, float_buffer=True)
common.bake([obj], light, 'DIFFUSE', 32 if FAST else 512, {'DIRECT', 'INDIRECT'}, margin=6)
lit = common.denoise(light)[..., :3].astype(np.float64)
print('LIGHT', np.percentile(lit.max(axis=-1), [50, 99, 99.9]), lit.max())
save_webp('xr-terrace-lightmap', tiling.encode_rgbm_range(lit, 4.0), 90, 'textures')

# ----- Export -----

# the materials as the engine gets them: a texture on the first UVs, with no extensions
for mat in obj.data.materials:
    nodes = mat.node_tree.nodes
    if 'Bake target' in nodes:
        nodes.remove(nodes['Bake target'])
    nodes['Principled BSDF'].inputs['Specular IOR Level'].default_value = 0.5
mesh.uv_layers.active = mesh.uv_layers['UVMap']

for o in distant:
    o.hide_set(True)
common.export_glb([obj] + colliders(), os.path.join(ASSETS, 'models', 'xr-terrace.glb'), export_normals=False)
print('SAVED', os.path.join(ASSETS, 'models', 'xr-terrace.glb'), os.path.getsize(os.path.join(ASSETS, 'models', 'xr-terrace.glb')))
