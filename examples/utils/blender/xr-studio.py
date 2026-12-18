"""
Builds the Studio of the XR examples, `assets/models/xr-studio.glb`: a 10 x 10 m pavilion lit by
the sun through a frosted window wall and a skylight, with a standing-height table on a rug, an oak
slat wall with a bench, a niche for panels, a sideboard, shelves of books and a print.

Its lighting is baked with Cycles into four images, and every surface is unlit, so the Studio
costs four draw calls and no lighting at all. Stand at the origin facing -Z (the window wall) and
the table is in front of you, at 1.05 m.

It is baked in three lightings, on the same UVs, so any of them can be shown on the same meshes:
day, which the GLB holds, and dusk and night, whose images go to `assets/textures/xr-studio/`.
At dusk, a low sun rakes across the floor to the slat wall and the floor lamp is on; at night,
lamps light the room: downlights over the table, the slat wall, the print and the window wall, and
the floor lamp.

Run from the examples folder:

    blender --background --factory-startup --python utils/blender/xr-studio.py -- [--preview] [--fast] [--panorama] [--lighting=day|dusk|night] [--lit]

--preview renders the views to check in `utils/blender/out` instead of baking, --fast bakes
with few samples, to try changes quickly, and --panorama renders only the environment. Those two
show the lighting that --lighting names, day if none. The bake renders the environment in each
lighting too, into `utils/blender/out/xr-studio-env.hdr`, `xr-studio-dusk-env.hdr` and
`xr-studio-night-env.hdr`; turn them into the environment atlases that light what moves in the
Studio, and the product pieces in AR, with:

    node utils/generate-env-atlas.mjs utils/blender/out/xr-studio-env.hdr assets/cubemaps/xr-studio-env-atlas.png
    node utils/generate-env-atlas.mjs utils/blender/out/xr-studio-dusk-env.hdr assets/cubemaps/xr-studio-dusk-env-atlas.png
    node utils/generate-env-atlas.mjs utils/blender/out/xr-studio-night-env.hdr assets/cubemaps/xr-studio-night-env-atlas.png

--lit builds the Studio for lighting in real time instead, `assets/models/xr-studio-lit.glb`: the
same meshes on the same UVs, so the images of each lighting fit them too, with their normals and
materials that take light, for an example whose lights are the engine's. Their colour and the
occlusion of their corners and contacts are baked, but no light. The glass, the cove and the
lenses and shade of the lamps glow as they do at night, in a mesh of their own.
"""

import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import common  # noqa: E402

ARGS = common.args()
PREVIEW = '--preview' in ARGS
FAST = '--fast' in ARGS
PANORAMA = '--panorama' in ARGS
LIT = '--lit' in ARGS
LIGHTING = next((a.split('=', 1)[1] for a in ARGS if a.startswith('--lighting=')), 'day')
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out')
os.makedirs(OUT, exist_ok=True)
LIGHTINGS_OUT = os.path.join(HERE, '..', '..', 'assets', 'textures', 'xr-studio')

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
trim = common.matte('Trim', '#f1eee9')

# The lamps glow at dusk and at night, so their lenses and shade give off light as well as take
# it: each lighting sets how much (see LIGHTINGS)
WARM = '#ffcf9e'
lens = common.principled('Lens', '#f7f4ef', roughness=1.0, specular=0.0, emission=WARM)
shade = common.principled('Shade', '#ece3d3', roughness=1.0, specular=0.0, emission=WARM)

# The sky seen through the glass of the window wall and the skylight, brighter towards the top of
# the window wall, and the sun shining in through both. A warm light runs along the niche. Each
# lighting sets their colours and strengths.
GRADIENTS = {'Daylight': (0.85, 1.1)}
daylight = common.emissive('Daylight', '#eef3fa', 1.3, gradient=('z', *GRADIENTS['Daylight']))
skylight = common.emissive('Skylight', '#f2f5f9', 1.5)
cove = common.emissive('Cove', '#ffd2a0', 10.0)
sun = common.sun('Sun', (-0.42, -0.78, -0.47), 6.0, color='#ffe7cf', angle=2.5)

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

# ----- Lamps, for the evening -----

# Downlights on the ceiling around the skylight, each a warm spot: four on the table, four grazing
# the slat wall, one on the print and two by the window wall. They stay out of the way of what the
# examples put in the room.
spots = []
# the pucks and lenses, baked with the walls, but kept apart from them: the walls are turned to face
# the middle of the room, which would turn the far side of a puck inwards
fittings = []


def downlight(name, x, y, target, power, size, blend=0.6):
    """A downlight on the ceiling at (x, y), a shallow white puck with a frosted lens underneath,
    with a spot shining from it towards a target, of a power in watts and a cone of size degrees."""
    puck = common.lathe(f'{name} trim', [(0, 0), (0.055, 0), (0.055, -0.01), (0, -0.01)], (x, y, H), trim,
                        segments=24)
    # its top is against the ceiling
    common.remove_faces(puck, (0, 0, 1))
    disc = common.lathe(f'{name} lens', [(0.035, -0.0105), (0, -0.0105)], (x, y, H), lens, segments=24)
    common.face_towards(disc, (x, y, 0))
    fittings.extend([puck, disc])

    data = bpy.data.lights.new(name, 'SPOT')
    data.color = common.srgb(WARM)[:3]
    data.spot_size = math.radians(size)
    data.spot_blend = blend
    # its light comes from a ball just under the lens
    data.shadow_soft_size = 0.02
    light = common.link(bpy.data.objects.new(name, data))
    light.location = (x, y, H - 0.035)
    light.rotation_euler = (Vector(target) - Vector(light.location)).to_track_quat('-Z', 'Y').to_euler()
    spots.append((light, power))


# crossed over the table, so its top is lit evenly
for x, y in ((-2.4, -0.7), (2.4, -0.7), (-2.4, 2.9), (2.4, 2.9)):
    downlight(f'Table spot {x:+} {y:+}', x, y, (0.45 * math.copysign(1, x), TABLE_Y, TABLE_HEIGHT), 150, 26)
for y in (-2.25, -0.75, 0.75, 2.25):
    downlight(f'Slat spot {y:+}', -4.72, y, (-W, y, 0.0), 70, 50, blend=0.8)
downlight('Print spot', 0, -3.3, (0, -W, 1.8), 60, 28)
for x in (-3.0, 3.0):
    downlight(f'Window spot {x:+}', x, 4.0, (x, 4.2, 0), 70, 60, blend=0.8)


def tube(name, inner, outer, z0, z1, location, material, segments=48):
    """A thin-walled tube, open at both ends, such as a lamp shade: its outside, its inside and the
    rims between them."""
    bm = bmesh.new()
    rings = []
    for r, z in ((outer, z0), (outer, z1), (inner, z1), (inner, z0)):
        rings.append([bm.verts.new((r * math.cos(2 * math.pi * i / segments),
                                    r * math.sin(2 * math.pi * i / segments), z)) for i in range(segments)])
    for k in range(4):
        a, b = rings[k], rings[(k + 1) % 4]
        for i in range(segments):
            j = (i + 1) % segments
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.translate(bm, vec=Vector(location), verts=bm.verts)
    return common.mesh_object(name, bm, material, smooth=True)


# A floor lamp between the sideboard and the shelves: a round base, a thin stem and a linen drum,
# with a bulb in it whose light leaves through the top and bottom of the drum
LAMP_X, LAMP_Y = 1.85, -W + 0.4
furniture.append(common.lathe('Lamp base', [(0, 0), (0.14, 0), (0.14, 0.016), (0.125, 0.024), (0, 0.024)],
                              (LAMP_X, LAMP_Y, 0), charcoal))
furniture.append(common.lathe('Lamp stem', [(0, 0.024), (0.011, 0.024), (0.011, 1.36), (0, 1.36)],
                              (LAMP_X, LAMP_Y, 0), charcoal, segments=16))
furniture.append(tube('Lamp shade', 0.186, 0.19, 1.28, 1.58, (LAMP_X, LAMP_Y, 0), shade))
bulb_data = bpy.data.lights.new('Lamp bulb', 'POINT')
bulb_data.color = common.srgb(WARM)[:3]
bulb_data.shadow_soft_size = 0.04
bulb = common.link(bpy.data.objects.new('Lamp bulb', bulb_data))
bulb.location = (LAMP_X, LAMP_Y, 1.43)

for obj in shell + fittings + glass + frames + slats + furniture + floor_items + [rug_obj]:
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

# ----- Lightings -----

# The sun (the direction it shines in, its strength, colour and angle in degrees) or none, the sky
# in the window wall and the skylight (colour, strength), and how bright the lamps are, from off
# (0) to full (1): the downlights, and the floor lamp
LIGHTINGS = {
    # a bright sky, and the sun high through the window wall and the skylight
    'day': dict(sun=((-0.42, -0.78, -0.47), 6.0, '#ffe7cf', 2.5), window=('#eef3fa', 1.3),
                skylight=('#f2f5f9', 1.5), downlights=0.0, lamp=0.0),
    # the sun low and orange, raking across the floor to the slat wall, a fading sky, and the floor
    # lamp on
    'dusk': dict(sun=((-0.6, -0.78, -0.17), 4.0, '#ff8c4a', 3.0), window=('#a99ac4', 0.45),
                 skylight=('#7f8fd0', 0.6), downlights=0.0, lamp=1.0),
    # a dark blue sky, and the room lit by its lamps
    'night': dict(sun=None, window=('#40609c', 0.15), skylight=('#40609c', 0.1), downlights=1.0, lamp=1.0)
}

# how strongly a lens and the shade glow with their lamp on, and the bulb's power in watts
LENS_GLOW = 30.0
SHADE_GLOW = 3.0
BULB_POWER = 50.0


def set_glow(mat, color, strength):
    """Sets the colour and strength of the light a material gives off: an emissive one, keeping the
    gradient of its strength, or a Principled one."""
    nodes = mat.node_tree.nodes
    bsdf = nodes.get('Principled BSDF')
    if bsdf:
        bsdf.inputs['Emission Color'].default_value = common.srgb(color)
        bsdf.inputs['Emission Strength'].default_value = strength
        return
    emit = next(n for n in nodes if n.type == 'EMISSION')
    emit.inputs['Color'].default_value = common.srgb(color)
    ramp = next((n for n in nodes if n.type == 'MAP_RANGE'), None)
    if ramp:
        low, high = GRADIENTS[mat.name]
        ramp.inputs['To Min'].default_value = low * strength
        ramp.inputs['To Max'].default_value = high * strength
    else:
        emit.inputs['Strength'].default_value = strength


def light_for(name):
    """Sets up the sun, the sky and the lamps for a lighting."""
    lighting = LIGHTINGS[name]
    if lighting['sun']:
        direction, strength, color, angle = lighting['sun']
        sun.rotation_euler = Vector(direction).to_track_quat('-Z', 'Y').to_euler()
        sun.data.energy = strength
        sun.data.color = common.srgb(color)[:3]
        sun.data.angle = math.radians(angle)
    sun.hide_render = not lighting['sun']
    set_glow(daylight, *lighting['window'])
    set_glow(skylight, *lighting['skylight'])

    on = lighting['downlights']
    for light, power in spots:
        light.data.energy = power * on
        light.hide_render = on <= 0
    set_glow(lens, WARM, LENS_GLOW * on)

    on = lighting['lamp']
    bulb.data.energy = BULB_POWER * on
    bulb.hide_render = on <= 0
    set_glow(shade, WARM, SHADE_GLOW * on)


def stem(lighting):
    """The start of the names of the files of a lighting: xr-studio by day, xr-studio-dusk at dusk."""
    return 'xr-studio' if lighting == 'day' else f'xr-studio-{lighting}'


# ----- Previews -----

if PREVIEW:
    light_for(LIGHTING)
    for view, location, target, lens_mm in (
        ('desktop', (2.8, -2.6, 1.65), (0, TABLE_Y, 0.9), 24),
        ('standing', (0, 0, 1.6), (0, 5, 1.3), 18),
        ('back', (1.5, 3.5, 1.6), (-1, -5, 1.0), 18)
    ):
        common.render_preview(os.path.join(OUT, f'{stem(LIGHTING)}-{view}.png'), location, target,
                              lens=lens_mm)
    sys.exit(0)

# ----- Bake -----

# The environment seen from the open floor behind where you stand, for the environment atlas
PANORAMA_AT = (0, -0.6, 1.3)
if PANORAMA:
    light_for(LIGHTING)
    common.render_panorama(os.path.join(OUT, f'{stem(LIGHTING)}-env.hdr'), PANORAMA_AT,
                           samples=64 if FAST else 512)
    sys.exit(0)

samples = 32 if FAST else 256

# Each image is baked from one mesh, which is much faster than baking hundreds of objects into it.
# The walls and the furniture take the glow of the lamps' lenses and shade as well as the light.
atlases = {
    'xr-studio-floor': (floor_items, 2048, False),
    'xr-studio-walls': (shell + fittings, 2048, True),
    'xr-studio-furniture': (furniture + frames + slats + [rug_obj], 2048, True)
}
meshes = []
for name, (objs, size, emission) in atlases.items():
    obj = common.join(objs, name)
    # 60° rather than 50° keeps the rounded corners of the boxes, which face 55° away from each of
    # their sides, in the islands of those sides: on their own, they baked to a texel or two and
    # looked jagged. The furniture is still 1500 islands, so the gaps are 2 texels rather than 8.
    common.lightmap_uvs([obj], margin=0.001, angle=60)
    meshes.append((obj, size, emission))
lights = common.join(glass, 'xr-studio-lights')
common.lightmap_uvs([lights])

# ----- Lit in real time -----


def surface(name):
    """How a surface takes light when lit in real time, by the name of its material: its kind, its
    roughness and its metalness. The oiled oak and the microcement floor have a sheen, the
    aluminium is powder coated, satin rather than bare metal, and everything else is matte."""
    if name.startswith('Oak'):
        return 'oak', 0.5, 0.0
    if name == 'Microcement':
        return 'microcement', 0.55, 0.0
    if name == 'Aluminium':
        return 'aluminium', 0.45, 0.0
    return 'matte', 0.9, 0.0


def pbr(name, color, occlusion, roughness, metallic):
    """An exported material that takes light: a baked colour and occlusion, with a constant
    roughness and metalness."""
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


def lit_materials(obj, color, occlusion):
    """Gives a mesh one material for each kind of surface on it, sharing its baked colour and
    occlusion, so it draws in as few calls as it has kinds of surface."""
    kinds = {}
    slot_kind = []
    for slot in obj.material_slots:
        kind, roughness, metallic = surface(slot.material.name)
        if kind not in kinds:
            kinds[kind] = (len(kinds), pbr(f'{obj.name}-{kind}', color, occlusion, roughness, metallic))
        slot_kind.append(kinds[kind][0])
    faces = [0] * len(obj.data.polygons)
    obj.data.polygons.foreach_get('material_index', faces)
    obj.data.materials.clear()
    for _, mat in sorted(kinds.values(), key=lambda kind: kind[0]):
        obj.data.materials.append(mat)
    obj.data.polygons.foreach_set('material_index', [slot_kind[i] for i in faces])


if LIT:
    import numpy as np

    # how far the occlusion of a corner or a contact reaches, such as under the sideboard: the
    # Studio is lit by its own glass and lamps, so it has no world until now
    if scene.world is None:
        scene.world = bpy.data.worlds.new('World')
    scene.world.light_settings.distance = 0.5

    # the lenses of the downlights and the shade of the floor lamp glow, lit in real time or not,
    # so they join the glass and the cove, which glow too
    lights = common.join([lights] + [common.split_off(obj, [lens, shade], f'{obj.name} glow')
                                     for obj, _, _ in meshes], 'xr-studio-lights')
    common.lightmap_uvs([lights])

    for obj, size, _ in meshes:
        color = common.data_image(f'{obj.name}-color', size, colorspace='sRGB')
        common.bake([obj], color, 'DIFFUSE', 4 if FAST else 16, {'COLOR'})
        common.save_image(color, os.path.join(OUT, f'{obj.name}-lit-color.png'))

        ao_size = size // 2
        ao = bpy.data.images.new(f'{obj.name} ao', ao_size, ao_size, alpha=False, float_buffer=True)
        common.bake([obj], ao, 'AO', 32 if FAST else 256)
        occlusion = common.data_image(f'{obj.name}-occlusion', ao_size)
        occlusion.pixels.foreach_set(np.clip(common.denoise(ao), 0, 1).ravel())
        bpy.data.images.remove(ao)
        common.save_image(occlusion, os.path.join(OUT, f'{obj.name}-lit-occlusion.png'))

        lit_materials(obj, color, occlusion)

    # the glass, the cove, the lenses and the shade glow as they do at night
    light_for('night')
    glow = common.bake_emission(os.path.join(OUT, 'xr-studio-lit-lights.png'), [lights], 256)
    lights.data.materials.clear()
    lights.data.materials.append(common.unlit(lights.name, glow))
    lights.data.polygons.foreach_set('material_index', [0] * len(lights.data.polygons))

    common.export_glb([obj for obj, _, _ in meshes] + [lights],
                      os.path.join(HERE, '..', '..', 'assets', 'models', 'xr-studio-lit.glb'))
    sys.exit(0)

# Every lighting is baked onto the same UVs. Day goes into the GLB, and the others into WebP
# images of the same quality, for an example to swap in: dusk-floor.webp and so on.
os.makedirs(LIGHTINGS_OUT, exist_ok=True)


def image_path(obj, lighting):
    """Where the image of a mesh in a lighting goes."""
    if lighting == 'day':
        return os.path.join(OUT, f'{obj.name}.png')
    return os.path.join(LIGHTINGS_OUT, f'{lighting}-{obj.name.replace("xr-studio-", "")}.webp')


parts = []
for lighting in LIGHTINGS:
    light_for(lighting)
    common.render_panorama(os.path.join(OUT, f'{stem(lighting)}-env.hdr'), PANORAMA_AT,
                           samples=64 if FAST else 512)
    images = [(obj, common.bake_lightmap(image_path(obj, lighting), [obj], size, samples, emission))
              for obj, size, emission in meshes]
    images.append((lights, common.bake_emission(image_path(lights, lighting), [lights], 256)))
    if lighting == 'day':
        parts = images

# one unlit material for each mesh, so the Studio is four draw calls
for obj, image in parts:
    obj.data.materials.clear()
    obj.data.materials.append(common.unlit(obj.name, image))
    obj.data.polygons.foreach_set('material_index', [0] * len(obj.data.polygons))
parts = [obj for obj, _ in parts]

# unlit, so the meshes need no normals
common.export_glb(parts, os.path.join(HERE, '..', '..', 'assets', 'models', 'xr-studio.glb'), export_normals=False)
