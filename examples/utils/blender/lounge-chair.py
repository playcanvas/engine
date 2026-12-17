"""
Builds the lounge chair of the AR examples, `assets/models/lounge-chair.glb`: a tub chair whose
back and arms are one soft curve of olive boucle, with a loose seat cushion, on an oak plinth
with four tapered legs. It's 78 cm wide and 76 cm tall, stands at the origin and faces +Z, the
way the engine sees it.

Its materials are physically based, lit at runtime: baked colour, normals and occlusion, with
sheen on the wool. The wool's colour texture holds only the shading of its loops, and the colour
of the yarn is the material's base color factor, so an app can change the fabric's colour. A soft
contact shadow, baked under a white sky, comes with it as a transparent square, so it sits on any
floor, the real one in AR included.

Run from the examples folder:

    blender --background --factory-startup --python utils/blender/lounge-chair.py -- [--preview] [--fast]

--preview renders the views to check in `utils/blender/out` instead of baking, and --fast bakes
with few samples, to try changes quickly.
"""

import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import common  # noqa: E402

ARGS = common.args()
PREVIEW = '--preview' in ARGS
FAST = '--fast' in ARGS
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out')
os.makedirs(OUT, exist_ok=True)

# The front of the chair is -y in Blender, which is +Z in the engine
LEG_HEIGHT = 0.18
BASE_TOP = 0.21
WALL = 0.13          # thickness of the back and arms
HALF_WIDTH = 0.39    # outside of the arms
BACK_Y = 0.37        # outside of the back
FRONT_Y = -0.37      # front of the arms, before their rounded ends
CORNER = 0.32        # outer radius of the back corners
ARM_TOP = 0.6
BACK_TOP = 0.76
NOSE = 0.045         # radius of the rounded ends of the arms
CUSHION = 0.16       # thickness of the seat cushion
WOOL = '#717b5a'     # the colour of the yarn, which is a little darker between the loops

scene = common.reset_scene()
world = bpy.data.worlds.new('World')
if world.node_tree is None:
    world.use_nodes = True
scene.world = world
background = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')

# ----- Materials, procedural: the export bakes them into images -----

wool = common.principled('Wool (procedural)', WOOL, roughness=0.9, specular=0.3)
nodes, links = wool.node_tree.nodes, wool.node_tree.links
bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
bsdf.inputs['Sheen Weight'].default_value = 1.0
bsdf.inputs['Sheen Roughness'].default_value = 0.4
bsdf.inputs['Sheen Tint'].default_value = common.srgb('#cdd3bd')

coord = nodes.new('ShaderNodeTexCoord')

# the loops of a boucle yarn, about 6 mm across, as bumps
loops = nodes.new('ShaderNodeTexVoronoi')
loops.feature = 'SMOOTH_F1'
loops.inputs['Scale'].default_value = 170
loops.inputs['Randomness'].default_value = 0.9
links.new(coord.outputs['Object'], loops.inputs['Vector'])
fuzz = nodes.new('ShaderNodeTexNoise')
fuzz.inputs['Scale'].default_value = 500
fuzz.inputs['Detail'].default_value = 2
links.new(coord.outputs['Object'], fuzz.inputs['Vector'])
height = nodes.new('ShaderNodeMath')
height.operation = 'MULTIPLY_ADD'
height.inputs[1].default_value = 0.3
links.new(fuzz.outputs['Fac'], height.inputs[0])
links.new(loops.outputs['Distance'], height.inputs[2])
bump = nodes.new('ShaderNodeBump')
bump.invert = True
bump.inputs['Strength'].default_value = 0.5
bump.inputs['Distance'].default_value = 0.0015
links.new(height.outputs['Value'], bump.inputs['Height'])
links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])

# the colour is a little darker between the loops
shade = nodes.new('ShaderNodeMapRange')
shade.inputs['From Min'].default_value = 0.0
shade.inputs['From Max'].default_value = 0.6
shade.inputs['To Min'].default_value = 1.0
shade.inputs['To Max'].default_value = 0.755
links.new(loops.outputs['Distance'], shade.inputs['Value'])
tint = nodes.new('ShaderNodeMix')
tint.data_type = 'RGBA'
tint.blend_type = 'MULTIPLY'
tint.inputs['Factor'].default_value = 1.0
tint.inputs['A'].default_value = common.srgb(WOOL)
links.new(shade.outputs['Result'], tint.inputs['B'])
links.new(tint.outputs['Result'], bsdf.inputs['Base Color'])

oak = common.wood('Oak (procedural)', '#d4b68d', '#b98f63', grain='z', specular=0.5, roughness=0.45)
oak_flat = common.wood('Oak base (procedural)', '#d4b68d', '#b98f63', grain='x', specular=0.5, roughness=0.45)

# ----- Shell: the back and arms, a rounded section swept along a U -----


def centre_line(step=0.012):
    """Points along the middle of the wall, from the front of the left arm, around the back, to
    the front of the right arm, each with the direction of the wall there."""
    x = HALF_WIDTH - WALL / 2
    y = BACK_Y - WALL / 2
    r = CORNER - WALL / 2
    segments = [
        ('line', (-x, FRONT_Y), (-x, y - r)),
        ('arc', (-x + r, y - r), 180, 90),
        ('line', (-x + r, y), (x - r, y)),
        ('arc', (x - r, y - r), 90, 0),
        ('line', (x, y - r), (x, FRONT_Y))
    ]
    points = []
    for seg in segments:
        if seg[0] == 'line':
            a, b = Vector(seg[1]), Vector(seg[2])
            n = max(1, round((b - a).length / step))
            points += [a.lerp(b, i / n) for i in range(n)]
        else:
            c, a0, a1 = Vector(seg[1]), seg[2], seg[3]
            n = max(2, round(math.radians(abs(a1 - a0)) * r / step))
            for i in range(n):
                a = math.radians(a0 + (a1 - a0) * i / n)
                points.append(c + r * Vector((math.cos(a), math.sin(a))))
    points.append(Vector((x, FRONT_Y)))
    tangents = []
    for i in range(len(points)):
        a = points[max(i - 1, 0)]
        b = points[min(i + 1, len(points) - 1)]
        tangents.append((b - a).normalized())
    return points, tangents


def section(top, inset=0.0, segments=6):
    """The section of the wall, across its thickness (u, outwards) and up its height (v): a soft,
    round top and a small round at the foot. inset shrinks it at the sides and top, to round off
    the ends of the arms."""
    half = WALL / 2 - inset
    top -= inset
    rt = max(0.058 - inset, 0.006)
    rb = min(0.012, half - 0.001)
    corners = [(half - rb, BASE_TOP + rb, -90, rb), (half - rt, top - rt, 0, rt),
               (-half + rt, top - rt, 90, rt), (-half + rb, BASE_TOP + rb, 180, rb)]
    points = []
    for cu, cv, start, r in corners:
        for i in range(segments + 1):
            a = math.radians(start + 90 * i / segments)
            points.append((cu + r * math.cos(a), cv + r * math.sin(a)))
    return points


def smoothstep(e0, e1, x):
    t = min(max((x - e0) / (e1 - e0), 0.0), 1.0)
    return t * t * (3 - 2 * t)


def wall_ring(bm, p, t, inset=0.0, push=0.0):
    """The ring of vertices of the wall at a point of the centre line, moved along it by push."""
    normal = Vector((-t.y, t.x))      # outwards
    back = smoothstep(0.35, 1.0, (p.y - FRONT_Y) / (BACK_Y - WALL / 2 - FRONT_Y))
    top = ARM_TOP + (BACK_TOP - ARM_TOP) * back
    recline = 0.1 * back * back       # the back leans out as it rises
    q = p + t * push
    ring = []
    for u, v in section(top, inset):
        lean = recline * (v - BASE_TOP)
        # the sides of the wall bulge a little, like upholstery
        puff = 0.008 * math.sin(math.pi * min(max((v - BASE_TOP) / (top - BASE_TOP), 0), 1))
        offset = u + lean + math.copysign(puff, u)
        ring.append(bm.verts.new((q.x + normal.x * offset, q.y + normal.y * offset, v)))
    return ring


def shell_mesh():
    points, tangents = centre_line()
    bm = bmesh.new()
    rings = [wall_ring(bm, p, t) for p, t in zip(points, tangents)]

    # the ends of the arms round off, a quarter circle over the top and sides
    angles = [math.radians(90 * k / 5) for k in range(1, 6)]
    start = [wall_ring(bm, points[0], tangents[0], NOSE * (1 - math.cos(a)), -NOSE * math.sin(a)) for a in angles]
    end = [wall_ring(bm, points[-1], tangents[-1], NOSE * (1 - math.cos(a)), NOSE * math.sin(a)) for a in angles]
    rings = list(reversed(start)) + rings + end

    n = len(rings[0])
    for a, b in zip(rings, rings[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    # flat ends, filled across from side to side: the section is symmetric, so vertex i faces
    # vertex n - 1 - i
    for ring in (rings[0], rings[-1]):
        for i in range(n // 2 - 1):
            bm.faces.new((ring[i], ring[i + 1], ring[n - 2 - i], ring[n - 1 - i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return common.mesh_object('Shell', bm, wool, smooth=True)


# ----- Seat cushion: a soft box that fills the U -----


def cushion_mesh(cuts=20, radius=0.04):
    inner_x = HALF_WIDTH - WALL + 0.004
    back_y = BACK_Y - WALL + 0.004
    front_y = FRONT_Y - 0.012
    corner = CORNER - WALL
    half = Vector((inner_x, (back_y - front_y) / 2, CUSHION / 2))
    centre = Vector((0, (back_y + front_y) / 2, BASE_TOP + CUSHION / 2))
    inner = half - Vector((radius, radius, radius))

    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=2.0)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True)
    for v in bm.verts:
        # more vertices towards the edges, where the cushion rounds off
        s = Vector([math.sin(c * math.pi / 2) for c in v.co])
        p = Vector((s.x * half.x, s.y * half.y, s.z * half.z))
        core = Vector([max(-i, min(i, c)) for c, i in zip(p, inner)])
        d = p - core
        if d.length > 1e-6:
            p = core + d.normalized() * radius
        p += centre

        # the back corners follow the round inside of the shell
        cx = math.copysign(inner_x - corner, p.x)
        cy = back_y - corner
        if abs(p.x) > abs(cx) and p.y > cy:
            r = Vector((p.x - cx, p.y - cy))
            if r.length > corner:
                r = r.normalized() * corner
                p.x, p.y = cx + r.x, cy + r.y

        # a soft dome on top
        if p.z > centre.z:
            fx = max(1 - (p.x / inner_x) ** 2, 0)
            fy = max(1 - ((p.y - centre.y) / half.y) ** 2, 0)
            p.z += 0.018 * fx * fy * (p.z - centre.z) / half.z
        v.co = p
    obj = common.mesh_object('Cushion', bm, wool, smooth=True)
    common.subdivide(obj, 1)
    return obj


shell = shell_mesh()
cushion = cushion_mesh()

# ----- Plinth and legs, in oak -----

base = common.slab('Base', common.rounded_rect(0.7, 0.66, 0.2, segments=10), LEG_HEIGHT, BASE_TOP,
                   (0, 0.01, 0), oak_flat)
common.bevel(base, 0.006, segments=3)

legs = []
for x in (-0.27, 0.27):
    for y in (-0.24, 0.24):
        leg = common.lathe(f'Leg {x:+} {y:+}', [(0, 0), (0.016, 0), (0.017, 0.004), (0.022, LEG_HEIGHT),
                                                 (0, LEG_HEIGHT)], (0, 0, 0), oak, segments=24)
        # splayed out a little at the foot
        for v in leg.data.vertices:
            splay = (LEG_HEIGHT - v.co.z) * 0.12
            v.co.x += x + math.copysign(splay, x)
            v.co.y += y + math.copysign(splay, y)
        legs.append(leg)

for obj in [shell, cushion, base] + legs:
    common.apply_modifiers(obj)

scene.view_settings.look = 'AgX - Medium High Contrast'

# ----- Previews, in the light of the Studio -----

if PREVIEW:
    env = os.path.join(OUT, 'xr-studio-env.hdr')
    if os.path.exists(env):
        tex = world.node_tree.nodes.new('ShaderNodeTexEnvironment')
        tex.image = bpy.data.images.load(env)
        world.node_tree.links.new(tex.outputs['Color'], background.inputs['Color'])
    floor = common.quad('Floor', [(-3, -3, 0), (3, -3, 0), (3, 3, 0), (-3, 3, 0)],
                        common.matte('Floor', '#d9d4cc'))
    common.render_preview(os.path.join(OUT, 'lounge-chair-front.png'), (1.3, -1.9, 1.15), (0, 0, 0.4), lens=50)
    common.render_preview(os.path.join(OUT, 'lounge-chair-side.png'), (-2.1, 0.4, 0.75), (0, 0, 0.4), lens=50)
    common.render_preview(os.path.join(OUT, 'lounge-chair-close.png'), (0.35, -0.75, 0.75), (0.1, 0.05, 0.45),
                          lens=50)
    sys.exit(0)

# ----- Contact shadow: the sky the floor sees past the chair, baked under a white sky -----

background.inputs['Color'].default_value = (1, 1, 1, 1)
background.inputs['Strength'].default_value = 1.0

SHADOW = 0.8   # half the size of the shadow's square
shadow = common.quad('Shadow', [(-SHADOW, -SHADOW, 0.001), (SHADOW, -SHADOW, 0.001), (SHADOW, SHADOW, 0.001),
                                (-SHADOW, SHADOW, 0.001)], common.principled('Shadow bake', '#ffffff', specular=0))
uv = shadow.data.uv_layers.new(name='UVMap')
for loop, corner in zip(shadow.data.loops, [(0, 0), (1, 0), (1, 1), (0, 1)]):
    uv.data[loop.index].uv = corner

size = 512
sky = bpy.data.images.new('Shadow sky', size, size, alpha=False, float_buffer=True)
common.bake([shadow], sky, 'DIFFUSE', 32 if FAST else 512, {'DIRECT', 'INDIRECT'})
visible = common.denoise(sky)[..., :3].mean(axis=2)

# fade out to the edges of the square, so they never show
coords = (np.arange(size) + 0.5) / size * 2 - 1
gx, gy = np.meshgrid(coords, coords)
distance = (gx ** 4 + gy ** 4) ** 0.25 * SHADOW
fade = 1 - np.clip((distance - 0.5) / (0.78 - 0.5), 0, 1) ** 2
alpha = np.clip(1 - visible, 0, 1) ** 1.15 * fade

shadow_image = common.data_image('lounge-chair-shadow', size, alpha=True, colorspace='sRGB')
rgba = np.zeros((size, size, 4), np.float32)
rgba[..., 3] = alpha
shadow_image.pixels.foreach_set(rgba.ravel())
shadow_image.alpha_mode = 'STRAIGHT'
common.save_image(shadow_image, os.path.join(OUT, 'lounge-chair-shadow.png'))

# unlit black, as transparent as the floor sees the sky
mat, tree, out = common.node_material('Shadow')
mat.surface_render_method = 'BLENDED'
mat.use_backface_culling = True
tex = tree.nodes.new('ShaderNodeTexImage')
tex.image = shadow_image
mix = tree.nodes.new('ShaderNodeMixShader')
clear = tree.nodes.new('ShaderNodeBsdfTransparent')
tree.links.new(tex.outputs['Alpha'], mix.inputs[0])
tree.links.new(clear.outputs['BSDF'], mix.inputs[1])
tree.links.new(tex.outputs['Color'], mix.inputs[2])
tree.links.new(mix.outputs['Shader'], out.inputs['Surface'])
shadow.data.materials.clear()
shadow.data.materials.append(mat)

# ----- Textures: colour, normals and occlusion, baked from the procedural materials -----

upholstery = common.join([shell, cushion], 'Upholstery')
frame = common.join([base] + legs, 'Frame')

# triangles and quads only, which the exporter needs to calculate tangents
bm = bmesh.new()
bm.from_mesh(frame.data)
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
bm.to_mesh(frame.data)
bm.free()
common.lightmap_uvs([upholstery], margin=0.003, angle=40)
common.lightmap_uvs([frame], margin=0.004)

# occlusion within 30 cm: the folds and the contacts, not the room
world.light_settings.distance = 0.3


def bake_textures(name, obj, size, normals):
    color = common.data_image(f'{name}-color', size, colorspace='sRGB')
    common.bake([obj], color, 'DIFFUSE', 4 if FAST else 16, {'COLOR'})
    common.save_image(color, os.path.join(OUT, f'{name}-color.png'))

    normal = None
    if normals:
        normal = common.data_image(f'{name}-normal', size)
        common.bake([obj], normal, 'NORMAL', 4 if FAST else 16)
        common.save_image(normal, os.path.join(OUT, f'{name}-normal.png'))

    ao_size = size // 2
    ao = bpy.data.images.new(f'{name} ao', ao_size, ao_size, alpha=False, float_buffer=True)
    common.bake([obj], ao, 'AO', 32 if FAST else 256)
    occlusion = common.data_image(f'{name}-occlusion', ao_size)
    occlusion.pixels.foreach_set(np.clip(common.denoise(ao), 0, 1).ravel())
    common.save_image(occlusion, os.path.join(OUT, f'{name}-occlusion.png'))
    return color, normal, occlusion


def pbr(name, color, normal, occlusion, roughness, sheen=None, factor=None):
    """The exported material: the baked images, with constant roughness, and the colour image
    multiplied by a constant colour, which exports as the base color factor."""
    mat, tree, out = common.node_material(name)
    mat.use_backface_culling = True
    bsdf = tree.nodes.new('ShaderNodeBsdfPrincipled')
    tree.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    bsdf.inputs['Roughness'].default_value = roughness
    tex = tree.nodes.new('ShaderNodeTexImage')
    tex.image = color
    if factor:
        mul = tree.nodes.new('ShaderNodeMix')
        mul.data_type = 'RGBA'
        mul.blend_type = 'MULTIPLY'
        mul.inputs['Factor'].default_value = 1.0
        tree.links.new(tex.outputs['Color'], mul.inputs['A'])
        mul.inputs['B'].default_value = common.srgb(factor)
        tree.links.new(mul.outputs['Result'], bsdf.inputs['Base Color'])
    else:
        tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    if normal:
        tex = tree.nodes.new('ShaderNodeTexImage')
        tex.image = normal
        normal_map = tree.nodes.new('ShaderNodeNormalMap')
        tree.links.new(tex.outputs['Color'], normal_map.inputs['Color'])
        tree.links.new(normal_map.outputs['Normal'], bsdf.inputs['Normal'])
    tex = tree.nodes.new('ShaderNodeTexImage')
    tex.image = occlusion
    tree.links.new(tex.outputs['Color'], common.gltf_occlusion(tree))
    if sheen:
        bsdf.inputs['Sheen Weight'].default_value = 1.0
        bsdf.inputs['Sheen Tint'].default_value = common.srgb(sheen[0])
        bsdf.inputs['Sheen Roughness'].default_value = sheen[1]
    return mat


# the wool's colour texture holds only the shading of its loops: the yarn's colour is its factor
tint.inputs['A'].default_value = (1, 1, 1, 1)

materials = {
    upholstery: pbr('Wool', *bake_textures('lounge-chair-wool', upholstery, 2048, True), 0.9, ('#cdd3bd', 0.4),
                    factor=WOOL),
    frame: pbr('Oak', *bake_textures('lounge-chair-oak', frame, 1024, False), 0.45)
}
for obj, mat in materials.items():
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    for poly in obj.data.polygons:
        poly.material_index = 0

common.export_glb([upholstery, frame, shadow], os.path.join(HERE, '..', '..', 'assets', 'models', 'lounge-chair.glb'),
                  export_tangents=True)
