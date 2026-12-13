"""
Builds the Studio of the XR examples, `assets/models/xr-studio.glb`: a 10 x 10 m pavilion lit by
the sun through a frosted window wall and a skylight, with a standing-height table on a rug, an oak
slat wall with a bench, a niche for panels, a sideboard, shelves of books and a print.

Its lighting is baked with Cycles into four images, and every surface is unlit, so the Studio
costs four draw calls and no lighting at all. Stand at the origin facing -Z (the window wall) and
the table is in front of you, at 1.05 m.

Run from the examples folder:

    blender --background --factory-startup --python utils/blender/xr-studio.py -- [--preview] [--fast] [--panorama]

--preview renders the views to check in `utils/blender/out` instead of baking, --fast bakes
with few samples, to try changes quickly, and --panorama renders only the environment. The bake
renders it too, into `utils/blender/out/xr-studio-env.hdr`; turn it into the environment atlas
that lights what moves in the Studio, and the product pieces in AR, with:

    node utils/generate-env-atlas.mjs utils/blender/out/xr-studio-env.hdr assets/cubemaps/xr-studio-env-atlas.png
"""

import math
import os
import random
import sys

import bpy

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import common  # noqa: E402

ARGS = common.args()
PREVIEW = '--preview' in ARGS
FAST = '--fast' in ARGS
PANORAMA = '--panorama' in ARGS
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out')
os.makedirs(OUT, exist_ok=True)

# The room spans -5 to 5 m on x and y, with the window wall at +y, which is -Z in the engine
W = 5.0
H = 3.6

# The glazing of the window wall, and its aluminium mullions
GLAZING_TOP = 3.25
MULLION_PITCH = 1.25

# The skylight, over the table
SKY_X = (-2.0, 2.0)
SKY_Y = (-0.2, 2.4)
SKY_DEPTH = 0.45

# The niche in the right wall, where panels go
NICHE_Y = (-3.0, 3.0)
NICHE_Z = (0.75, 2.85)
NICHE_DEPTH = 0.12

# The slat wall on the left
SLATS_Y = (-3.0, 3.0)

TABLE_Y = 1.1
TABLE_HEIGHT = 1.05

scene = common.reset_scene()

# ----- Materials -----

plaster = common.matte('Plaster', '#e9e3da', variation=0.02, scale=2)
ceiling = common.matte('Ceiling', '#efebe5', variation=0.01, scale=2)
microcement = common.matte('Microcement', '#c9c1b6', variation=0.05, scale=0.9, detail=(12, 0.025))
felt = common.matte('Felt', '#38393b', variation=0.03, scale=30)
aluminium = common.matte('Aluminium', '#aeb2b6')
rug = common.matte('Rug', '#d3c7b4', variation=0.025, scale=3, detail=(90, 0.06))
oak_x = common.wood('Oak X', '#d6bc96', '#bf9b72', grain='x')
oak_y = common.wood('Oak Y', '#d6bc96', '#bf9b72', grain='y')
oak_z = common.wood('Oak Z', '#d6bc96', '#bf9b72', grain='z')
sage = common.matte('Sage', '#97a894', variation=0.02, scale=8)
sand = common.matte('Sand', '#d4c0a2', variation=0.02, scale=8)
charcoal = common.matte('Charcoal', '#474644', variation=0.02, scale=8)
BOOK_COLORS = ['#97a894', '#d4c0a2', '#474644', '#e6dfd3', '#b9806a', '#7d8b99', '#c9b48f']
books_materials = [common.matte(f'Book {i}', c, variation=0.03, scale=20) for i, c in enumerate(BOOK_COLORS)]

# Daylight: the sky seen through the glass of the window wall and the skylight, brighter towards
# the top, and a low sun shining in through both. A warm light runs along the niche.
daylight = common.emissive('Daylight', '#eef3fa', 1.3, gradient=('z', 0.85, 1.1))
skylight = common.emissive('Skylight', '#f2f5f9', 1.5)
cove = common.emissive('Cove', '#ffd2a0', 10.0)
common.sun('Sun', (-0.42, -0.78, -0.47), 6.0, color='#ffe7cf', angle=2.5)

# ----- Shell -----

shell = []
glass = []
floor_items = [common.quad('Floor', [(-W, -W, 0), (W, -W, 0), (W, W, 0), (-W, W, 0)], microcement)]

# the ceiling, around the opening of the skylight
x0, x1 = SKY_X
y0, y1 = SKY_Y
for name, (a, b, c, d) in {
    'Ceiling front': ((-W, y1), (-W, W), (W, W), (W, y1)),
    'Ceiling back': ((-W, -W), (-W, y0), (W, y0), (W, -W)),
    'Ceiling left': ((-W, y0), (-W, y1), (x0, y1), (x0, y0)),
    'Ceiling right': ((x1, y0), (x1, y1), (W, y1), (W, y0))
}.items():
    shell.append(common.quad(name, [(*a, H), (*b, H), (*c, H), (*d, H)], ceiling))

# the well of the skylight, and its frosted diffuser
top = H + SKY_DEPTH
shell.append(common.quad('Skylight back', [(x0, y0, H), (x1, y0, H), (x1, y0, top), (x0, y0, top)], ceiling))
shell.append(common.quad('Skylight front', [(x1, y1, H), (x0, y1, H), (x0, y1, top), (x1, y1, top)], ceiling))
shell.append(common.quad('Skylight left', [(x0, y1, H), (x0, y0, H), (x0, y0, top), (x0, y1, top)], ceiling))
shell.append(common.quad('Skylight right', [(x1, y0, H), (x1, y1, H), (x1, y1, top), (x1, y0, top)], ceiling))
glass.append(common.let_light_through(common.quad(
    'Skylight glass', [(x0, y0, top), (x0, y1, top), (x1, y1, top), (x1, y0, top)], skylight)))

# back wall, behind where you stand
shell.append(common.quad('Back wall', [(-W, -W, 0), (W, -W, 0), (W, -W, H), (-W, -W, H)], plaster))

# left wall: plaster either side of the dark felt behind the slats
s0, s1 = SLATS_Y
shell.append(common.quad('Left wall back', [(-W, s0, 0), (-W, -W, 0), (-W, -W, H), (-W, s0, H)], plaster))
shell.append(common.quad('Left wall felt', [(-W, s1, 0), (-W, s0, 0), (-W, s0, H), (-W, s1, H)], felt))
shell.append(common.quad('Left wall front', [(-W, W, 0), (-W, s1, 0), (-W, s1, H), (-W, W, H)], plaster))

# right wall, around the niche
n0, n1 = NICHE_Y
z0, z1 = NICHE_Z
back = W + NICHE_DEPTH
shell.append(common.quad('Right wall back', [(W, -W, 0), (W, n0, 0), (W, n0, H), (W, -W, H)], plaster))
shell.append(common.quad('Right wall front', [(W, n1, 0), (W, W, 0), (W, W, H), (W, n1, H)], plaster))
shell.append(common.quad('Right wall below', [(W, n0, 0), (W, n1, 0), (W, n1, z0), (W, n0, z0)], plaster))
shell.append(common.quad('Right wall above', [(W, n0, z1), (W, n1, z1), (W, n1, H), (W, n0, H)], plaster))
shell.append(common.quad('Niche back', [(back, n0, z0), (back, n1, z0), (back, n1, z1), (back, n0, z1)], plaster))
shell.append(common.quad('Niche bottom', [(W, n0, z0), (back, n0, z0), (back, n1, z0), (W, n1, z0)], plaster))
shell.append(common.quad('Niche top', [(W, n1, z1), (back, n1, z1), (back, n0, z1), (W, n0, z1)], plaster))
shell.append(common.quad('Niche left', [(W, n0, z1), (back, n0, z1), (back, n0, z0), (W, n0, z0)], plaster))
shell.append(common.quad('Niche right', [(W, n1, z0), (back, n1, z0), (back, n1, z1), (W, n1, z1)], plaster))

# the cove light along the top of the niche, washing down its back
glass.append(common.box('Cove light', (0.02, n1 - n0 - 0.1, 0.025), (back - 0.03, 0, z1 - 0.03), cove))

# window wall: the header above the glazing, the frosted glass and the mullions
shell.append(common.quad('Window header', [(W, W, GLAZING_TOP), (-W, W, GLAZING_TOP), (-W, W, H), (W, W, H)],
                         plaster))
glass.append(common.let_light_through(common.quad(
    'Window glass', [(W, W, 0), (-W, W, 0), (-W, W, GLAZING_TOP), (W, W, GLAZING_TOP)], daylight)))

frames = []
count = round(2 * W / MULLION_PITCH)
for i in range(count + 1):
    x = -W + i * MULLION_PITCH
    x = min(max(x, -W + 0.025), W - 0.025)
    # between the sill and the head, so no faces overlap
    frames.append(common.box(f'Mullion {i}', (0.05, 0.1, GLAZING_TOP - 0.1), (x, W - 0.05, GLAZING_TOP / 2),
                             aluminium, radius=0.004))
frames.append(common.box('Window head', (2 * W, 0.1, 0.05), (0, W - 0.05, GLAZING_TOP - 0.025), aluminium,
                         radius=0.004))
frames.append(common.box('Window sill', (2 * W, 0.1, 0.05), (0, W - 0.05, 0.025), aluminium, radius=0.004))

# ----- Slat wall and bench -----

slats = []
pitch = 0.07
n = round((s1 - s0) / pitch)
for i in range(n):
    y = s0 + pitch / 2 + i * pitch
    slats.append(common.box(f'Slat {i}', (0.03, 0.04, H), (-W + 0.015, y, H / 2), oak_z, radius=0.003, segments=1))

furniture = []
furniture.append(common.box('Bench top', (0.42, 2.4, 0.05), (-W + 0.33, 0, 0.425), oak_y, radius=0.008))
for y in (-0.95, 0.95):
    furniture.append(common.box(f'Bench leg {y:+}', (0.38, 0.05, 0.40), (-W + 0.33, y, 0.2), oak_z, radius=0.006))

# ----- Table -----

top_z = TABLE_HEIGHT - 0.02
furniture.append(common.box('Table top', (1.8, 0.8, 0.04), (0, TABLE_Y, top_z), oak_x, radius=0.012, segments=4))

# The legs meet the rails under the top, and the stretcher meets the legs, without running into
# them: the hidden part of a piece would bake black and darken the edge of the visible part.
rail_z = TABLE_HEIGHT - 0.06
table_frame = []
for x in (-0.75, 0.75):
    for dy in (-0.3, 0.3):
        table_frame.append(common.box(f'Table leg {x:+} {dy:+}', (0.04, 0.04, rail_z - 0.02),
                                      (x, TABLE_Y + dy, (rail_z - 0.02) / 2), aluminium, radius=0.004))
    table_frame.append(common.box(f'Table rail {x:+}', (0.04, 0.64, 0.04), (x, TABLE_Y, rail_z), aluminium,
                                  radius=0.004))
table_frame.append(common.box('Table stretcher', (1.46, 0.04, 0.04), (0, TABLE_Y + 0.3, 0.22), aluminium,
                              radius=0.004))
furniture += table_frame

# ----- Sideboard and ceramics, against the back wall -----

board_y = -W + 0.25
furniture.append(common.box('Sideboard', (2.4, 0.46, 0.6), (0, board_y, 0.4), oak_x, radius=0.01))
furniture.append(common.box('Sideboard plinth', (2.3, 0.4, 0.1), (0, board_y + 0.01, 0.05), charcoal, radius=0.004))
for x in (-0.4, 0.4):
    # the gaps between the doors
    furniture.append(common.box(f'Sideboard gap {x:+}', (0.006, 0.01, 0.56), (x, board_y + 0.228, 0.4), charcoal))

vase = common.lathe('Vase', [(0, 0), (0.07, 0), (0.1, 0.06), (0.11, 0.16), (0.085, 0.3), (0.05, 0.38),
                             (0.045, 0.42), (0.04, 0.42), (0.035, 0.38), (0, 0.36)], (-0.75, board_y, 0.7), sage)
bowl = common.lathe('Bowl', [(0, 0), (0.06, 0), (0.13, 0.04), (0.16, 0.11), (0.155, 0.115), (0.12, 0.06),
                             (0, 0.04)], (0.2, board_y + 0.02, 0.7), sand)
sphere = common.lathe('Sphere', [(0, 0), *[(0.09 * math.sin(math.pi * i / 16), 0.09 - 0.09 * math.cos(math.pi * i / 16))
                                          for i in range(1, 16)], (0, 0.18)], (0.65, board_y - 0.03, 0.7), charcoal)
for obj in (vase, bowl, sphere):
    common.subdivide(obj, 1)
furniture += [vase, bowl, sphere]

# ----- Rug, where you stand -----

rug_obj = common.slab('Rug', common.rounded_rect(3.2, 2.4, 0.25), 0, 0.012, (0, 0.8, 0), rug)
common.bevel(rug_obj, 0.005, segments=2)

# ----- Artwork over the sideboard: a sun over a hill -----

art = common.box('Artwork', (1.5, 0.04, 1.05), (0, -W + 0.02, 1.8), sand, radius=0.003, segments=1)
tree = art.data.materials[0].copy()
tree.name = 'Artwork'
art.data.materials[0] = tree
nodes, links = tree.node_tree.nodes, tree.node_tree.links
bsdf = nodes['Principled BSDF']
coord = nodes.new('ShaderNodeTexCoord')


def disc(center, radius):
    """A mask, 1 inside a circle on the canvas (x, z in metres) and 0 outside."""
    dist = nodes.new('ShaderNodeVectorMath')
    dist.operation = 'DISTANCE'
    dist.inputs[1].default_value = (center[0], -W, center[1])
    links.new(coord.outputs['Object'], dist.inputs[0])
    inside = nodes.new('ShaderNodeMath')
    inside.operation = 'LESS_THAN'
    inside.inputs[1].default_value = radius
    links.new(dist.outputs['Value'], inside.inputs[0])
    return inside.outputs['Value']


layer = bsdf.inputs['Base Color'].links[0].from_socket
for mask, hex_color in ((disc((-0.18, 1.92), 0.3), '#bd8a6f'), (disc((0.5, 0.95), 0.72), '#97a894')):
    mix = nodes.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    links.new(mask, mix.inputs['Factor'])
    links.new(layer, mix.inputs['A'])
    mix.inputs['B'].default_value = common.srgb(hex_color)
    layer = mix.outputs['Result']
links.new(layer, bsdf.inputs['Base Color'])
furniture.append(art)

# ----- Shelves with books, on the back wall -----

rng = random.Random(7)
shelf_x = 3.4
shelf_y = -W + 0.175
furniture.append(common.box('Shelf side left', (0.03, 0.35, 2.1), (shelf_x - 0.9, shelf_y, 1.05), oak_z, radius=0.004))
furniture.append(common.box('Shelf side right', (0.03, 0.35, 2.1), (shelf_x + 0.9, shelf_y, 1.05), oak_z, radius=0.004))
for i, z in enumerate((0.08, 0.5, 0.92, 1.34, 1.76, 2.085)):
    furniture.append(common.box(f'Shelf {i}', (1.77, 0.33, 0.03), (shelf_x, shelf_y, z), oak_x, radius=0.004))

    # books on most shelves, leaning a little on some, with space for an object on others
    if i in (0, 5):
        continue
    x = shelf_x - 0.85 + rng.uniform(0, 0.2)
    end = shelf_x + 0.85 - (0.45 if i % 2 else 0.05)
    while x < end - 0.05:
        width = rng.uniform(0.022, 0.05)
        height = rng.uniform(0.2, 0.3)
        depth = rng.uniform(0.15, 0.21)
        material = rng.choice(books_materials)
        furniture.append(common.box(f'Book {len(furniture)}', (width, depth, height),
                                    (x + width / 2, shelf_y + 0.06 - (0.21 - depth) / 2, z + 0.015 + height / 2),
                                    material, radius=0.003, segments=1))
        x += width + rng.uniform(0.0, 0.004)
        if rng.random() < 0.12:
            x += rng.uniform(0.08, 0.16)
    if i % 2:
        furniture.append(common.lathe(f'Jar {i}', [(0, 0), (0.05, 0), (0.06, 0.03), (0.06, 0.12), (0.04, 0.16),
                                                    (0.035, 0.17), (0, 0.17)],
                                      (shelf_x + 0.62, shelf_y, z + 0.015), rng.choice([sage, sand, charcoal])))

for obj in shell + glass + frames + slats + furniture + floor_items + [rug_obj]:
    common.apply_modifiers(obj)

# the underside of the rug lies on the floor
common.remove_faces(rug_obj, (0, 0, -1))

# the surfaces of the room and its windows face inwards, towards where you stand
for obj in shell + floor_items + [o for o in glass if len(o.data.polygons) == 1]:
    common.face_towards(obj, (0, 0, 1.6))

# faces against other surfaces: the tops of the table's legs and rails, the ends of its stretcher,
# and the backs and ends of the slats and mullions
for obj in table_frame:
    if 'stretcher' in obj.name:
        common.remove_faces(obj, (1, 0, 0), (-1, 0, 0))
    else:
        common.remove_faces(obj, (0, 0, 1))
for obj in slats:
    common.remove_faces(obj, (-1, 0, 0), (0, 0, 1), (0, 0, -1))
for obj in frames:
    common.remove_faces(obj, (0, 1, 0))

scene.cycles.max_bounces = 8
try:
    scene.view_settings.look = 'AgX - Medium High Contrast'
except TypeError:
    print('looks:', [i.identifier for i in scene.view_settings.bl_rna.properties['look'].enum_items])

# ----- Previews -----

if PREVIEW:
    common.render_preview(os.path.join(OUT, 'xr-studio-desktop.png'), (2.8, -2.6, 1.65), (0, TABLE_Y, 0.9))
    common.render_preview(os.path.join(OUT, 'xr-studio-standing.png'), (0, 0, 1.6), (0, 5, 1.3), lens=18)
    common.render_preview(os.path.join(OUT, 'xr-studio-back.png'), (1.5, 3.5, 1.6), (-1, -5, 1.0), lens=18)
    sys.exit(0)

# ----- Bake -----

# The environment seen from the open floor behind where you stand, for the environment atlas
common.render_panorama(os.path.join(OUT, 'xr-studio-env.hdr'), (0, -0.6, 1.3), samples=64 if FAST else 512)
if PANORAMA:
    sys.exit(0)

samples = 32 if FAST else 256

# Each image is baked from one mesh, which is much faster than baking hundreds of objects into it
atlases = {
    'xr-studio-floor': (floor_items, 2048),
    'xr-studio-walls': (shell, 2048),
    'xr-studio-furniture': (furniture + frames + slats + [rug_obj], 2048)
}
parts = []
for name, (objs, size) in atlases.items():
    obj = common.join(objs, name)
    # 60° rather than 50° keeps the rounded corners of the boxes, which face 55° away from each of
    # their sides, in the islands of those sides: on their own, they baked to a texel or two and
    # looked jagged. The furniture is still 1500 islands, so the gaps are 2 texels rather than 8.
    common.lightmap_uvs([obj], margin=0.001, angle=60)
    image = common.bake_lightmap(name, [obj], size, samples, OUT)
    parts.append((obj, image))
lights = common.join(glass, 'xr-studio-lights')
common.lightmap_uvs([lights])
parts.append((lights, common.bake_emission('xr-studio-lights', [lights], 256, OUT)))

# one unlit material for each mesh, so the Studio is four draw calls
for obj, image in parts:
    obj.data.materials.clear()
    obj.data.materials.append(common.unlit(obj.name, image))
    obj.data.polygons.foreach_set('material_index', [0] * len(obj.data.polygons))
parts = [obj for obj, _ in parts]

# unlit, so the meshes need no normals
common.export_glb(parts, os.path.join(HERE, '..', '..', 'assets', 'models', 'xr-studio.glb'), export_normals=False)
