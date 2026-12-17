"""
Helpers shared by the scripts in this folder, which build example assets in Blender.

The scripts run Blender in the background, so every asset can be rebuilt and reviewed from its
script alone, without a .blend file:

    blender --background --factory-startup --python utils/blender/<script>.py -- [options]

Run them from the examples folder. They need Blender 5.3 or later, whose glTF exporter compresses
meshes with meshopt.
"""

import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector


def args():
    """Returns the arguments given to the script, after the `--` of the Blender command line."""
    return sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def srgb(hex_color, alpha=1.0):
    """Converts an sRGB colour such as '#d8d4ce' to the linear RGBA that Blender's inputs take."""
    value = int(hex_color.lstrip('#'), 16)

    def linear(channel):
        c = channel / 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    return (linear((value >> 16) & 255), linear((value >> 8) & 255), linear(value & 255), alpha)


def reset_scene():
    """Starts from an empty scene rendered with Cycles, on the GPU when there is one."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'

    prefs = bpy.context.preferences.addons['cycles'].preferences
    for device_type in ('OPTIX', 'CUDA', 'HIP', 'METAL', 'ONEAPI'):
        try:
            prefs.compute_device_type = device_type
        except TypeError:
            continue
        prefs.get_devices()
        gpus = [d for d in prefs.devices if d.type != 'CPU']
        if gpus:
            for d in prefs.devices:
                d.use = True
            scene.cycles.device = 'GPU'
            break

    scene.unit_settings.system = 'METRIC'
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'None'
    return scene


def sun(name, direction, strength, color='#ffffff', angle=2.0):
    """A sun lamp shining along a direction, with soft shadows the wider its angle in degrees."""
    data = bpy.data.lights.new(name, 'SUN')
    data.energy = strength
    data.color = srgb(color)[:3]
    data.angle = math.radians(angle)
    obj = link(bpy.data.objects.new(name, data))
    obj.rotation_euler = Vector(direction).to_track_quat('-Z', 'Y').to_euler()
    return obj


def let_light_through(obj):
    """Makes an object cast no shadow, so a sun shines through it, as through a window."""
    obj.visible_shadow = False
    return obj


def link(obj):
    bpy.context.scene.collection.objects.link(obj)
    return obj


def mesh_object(name, bm, material=None, smooth=False):
    """Creates an object from a bmesh, which it frees."""
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        mesh.shade_smooth()
    obj = link(bpy.data.objects.new(name, mesh))
    if material:
        obj.data.materials.append(material)
    return obj


def bevel(obj, width, segments=3, angle=40, harden=True):
    """Rounds the edges of an object, so they catch the light."""
    mod = obj.modifiers.new('Bevel', 'BEVEL')
    mod.width = width
    mod.segments = segments
    mod.limit_method = 'ANGLE'
    mod.angle_limit = math.radians(angle)
    mod.miter_outer = 'MITER_ARC'
    mod.harden_normals = harden
    obj.data.shade_smooth()
    return mod


def subdivide(obj, levels=2):
    mod = obj.modifiers.new('Subdivision', 'SUBSURF')
    mod.levels = levels
    mod.render_levels = levels
    obj.data.shade_smooth()
    return mod


def box(name, size, location, material=None, radius=0.0, segments=3):
    """Creates a box of the given size (x, y, z) centred on location, with rounded edges."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(location), verts=bm.verts)
    obj = mesh_object(name, bm, material)
    if radius > 0:
        bevel(obj, radius, segments)
    return obj


def quad(name, corners, material=None):
    """Creates a single face from four corners, in counter-clockwise order seen from its front."""
    bm = bmesh.new()
    verts = [bm.verts.new(c) for c in corners]
    bm.faces.new(verts)
    return mesh_object(name, bm, material)


def rounded_rect(width, depth, radius, segments=8):
    """Returns the outline of a rectangle with rounded corners, counter-clockwise, as (x, y)."""
    points = []
    corners = [
        (width / 2 - radius, depth / 2 - radius, 0),
        (-width / 2 + radius, depth / 2 - radius, 90),
        (-width / 2 + radius, -depth / 2 + radius, 180),
        (width / 2 - radius, -depth / 2 + radius, 270)
    ]
    for cx, cy, start in corners:
        for i in range(segments + 1):
            a = math.radians(start + 90 * i / segments)
            points.append((cx + radius * math.cos(a), cy + radius * math.sin(a)))
    return points


def slab(name, outline, z0, z1, location=(0, 0, 0), material=None):
    """Extrudes a closed outline of (x, y) points between two heights, with both caps."""
    bm = bmesh.new()
    bottom = [bm.verts.new((x, y, z0)) for x, y in outline]
    top = [bm.verts.new((x, y, z1)) for x, y in outline]
    bm.faces.new(list(reversed(bottom)))
    bm.faces.new(top)
    n = len(outline)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((bottom[i], bottom[j], top[j], top[i]))
    bmesh.ops.translate(bm, vec=Vector(location), verts=bm.verts)
    return mesh_object(name, bm, material)


def lathe(name, profile, location=(0, 0, 0), material=None, segments=48):
    """Turns a profile of (radius, height) points around the z axis, like a potter's wheel. A
    point with a radius of zero closes the shape there."""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        if r <= 0:
            rings.append([bm.verts.new((0, 0, z))])
            continue
        ring = []
        for i in range(segments):
            a = 2 * math.pi * i / segments
            ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), z)))
        rings.append(ring)
    for lower, upper in zip(rings, rings[1:]):
        for i in range(segments):
            j = (i + 1) % segments
            if len(lower) == 1:
                bm.faces.new((lower[0], upper[i], upper[j]))
            elif len(upper) == 1:
                bm.faces.new((lower[i], lower[j], upper[0]))
            else:
                bm.faces.new((lower[i], lower[j], upper[j], upper[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.translate(bm, vec=Vector(location), verts=bm.verts)
    return mesh_object(name, bm, material, smooth=True)


def remove_faces(obj, *normals, threshold=0.99):
    """Removes the faces of an object that face any of the given directions, such as the back of a
    slat against a wall: nobody sees them, and they would take up room in the lightmap."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    directions = [Vector(n) for n in normals]
    faces = [f for f in bm.faces if any(f.normal.dot(d) > threshold for d in directions)]
    bmesh.ops.delete(bm, geom=faces, context='FACES')
    bm.to_mesh(obj.data)
    bm.free()


def split_off(obj, materials, name):
    """Moves the faces of an object that have any of the given materials to a new object, which
    takes the given name. The faces left keep their UVs, so images baked for them still fit."""
    part = link(obj.copy())
    part.data = obj.data.copy()
    part.name = part.data.name = name
    for target, keep in ((part, True), (obj, False)):
        indices = {i for i, slot in enumerate(target.material_slots) if slot.material in materials}
        bm = bmesh.new()
        bm.from_mesh(target.data)
        faces = [f for f in bm.faces if (f.material_index in indices) != keep]
        bmesh.ops.delete(bm, geom=faces, context='FACES')
        bm.to_mesh(target.data)
        bm.free()
    return part


def face_towards(obj, point):
    """Turns the faces of an object to face a point, such as the walls of a room towards its
    middle. Baking lights only the side a face faces."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    target = Vector(point)
    flip = [f for f in bm.faces if f.normal.dot(target - f.calc_center_median()) < 0]
    bmesh.ops.reverse_faces(bm, faces=flip)
    bm.to_mesh(obj.data)
    bm.free()


def apply_modifiers(obj):
    """Replaces the mesh of an object with its evaluated mesh, modifiers applied."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(depsgraph), preserve_all_data_layers=True,
                                           depsgraph=depsgraph)
    old = obj.data
    obj.modifiers.clear()
    obj.data = mesh
    mesh.name = obj.name
    bpy.data.meshes.remove(old)


def select(objs, active=None):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objs:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = active or objs[0]


# ----- Materials -----

def node_material(name):
    mat = bpy.data.materials.new(name)
    tree = mat.node_tree if mat.node_tree else None
    if tree is None:
        mat.use_nodes = True
        tree = mat.node_tree
    tree.nodes.clear()
    out = tree.nodes.new('ShaderNodeOutputMaterial')
    return mat, tree, out


def principled(name, color, roughness=0.8, specular=0.5, metallic=0.0, emission=None, strength=0.0):
    """A Principled BSDF material. Colours are sRGB hex strings or linear RGBA tuples."""
    mat, tree, out = node_material(name)
    bsdf = tree.nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.inputs['Base Color'].default_value = srgb(color) if isinstance(color, str) else color
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Specular IOR Level'].default_value = specular
    if emission:
        bsdf.inputs['Emission Color'].default_value = srgb(emission) if isinstance(emission, str) else emission
        bsdf.inputs['Emission Strength'].default_value = strength
    tree.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    return mat


def matte(name, color, variation=0.0, scale=4.0, detail=None, specular=0.0):
    """A diffuse material for baking, with no specular, so the bake holds no view-dependent light.
    The colour varies by a soft noise, darker and lighter by the variation, and optionally by a
    finer noise of (scale, amount) on top, like plaster or concrete."""
    mat = principled(name, color, roughness=1.0, specular=specular)
    if variation <= 0 and not detail:
        return mat
    tree = mat.node_tree
    bsdf = tree.nodes['Principled BSDF']
    base = srgb(color) if isinstance(color, str) else color

    coord = tree.nodes.new('ShaderNodeTexCoord')
    noise = tree.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = scale
    noise.inputs['Detail'].default_value = 4
    tree.links.new(coord.outputs['Object'], noise.inputs['Vector'])

    # maps the noise from around 0.5 to a brightness of 1 - variation to 1 + variation
    shade = tree.nodes.new('ShaderNodeMapRange')
    shade.inputs['From Min'].default_value = 0.3
    shade.inputs['From Max'].default_value = 0.7
    shade.inputs['To Min'].default_value = 1 - variation
    shade.inputs['To Max'].default_value = 1 + variation
    tree.links.new(noise.outputs['Fac'], shade.inputs['Value'])
    factor = shade.outputs['Result']

    if detail:
        fine = tree.nodes.new('ShaderNodeTexNoise')
        fine.inputs['Scale'].default_value = detail[0]
        fine.inputs['Detail'].default_value = 2
        tree.links.new(coord.outputs['Object'], fine.inputs['Vector'])
        fine_shade = tree.nodes.new('ShaderNodeMapRange')
        fine_shade.inputs['From Min'].default_value = 0.3
        fine_shade.inputs['From Max'].default_value = 0.7
        fine_shade.inputs['To Min'].default_value = 1 - detail[1]
        fine_shade.inputs['To Max'].default_value = 1 + detail[1]
        tree.links.new(fine.outputs['Fac'], fine_shade.inputs['Value'])
        both = tree.nodes.new('ShaderNodeMath')
        both.operation = 'MULTIPLY'
        tree.links.new(factor, both.inputs[0])
        tree.links.new(fine_shade.outputs['Result'], both.inputs[1])
        factor = both.outputs['Value']

    tint = tree.nodes.new('ShaderNodeMix')
    tint.data_type = 'RGBA'
    tint.blend_type = 'MULTIPLY'
    tint.inputs['Factor'].default_value = 1.0
    tint.inputs['A'].default_value = base
    tree.links.new(factor, tint.inputs['B'])
    tree.links.new(tint.outputs['Result'], bsdf.inputs['Base Color'])
    return mat


def wood(name, light, dark, grain='x', specular=0.0, roughness=1.0):
    """A wood material whose grain runs along the given axis of the object: fine, irregular streaks
    between a light and a dark colour, over a soft figure."""
    mat = principled(name, light, roughness=roughness, specular=specular)
    tree = mat.node_tree
    bsdf = tree.nodes['Principled BSDF']

    coord = tree.nodes.new('ShaderNodeTexCoord')
    mapping = tree.nodes.new('ShaderNodeMapping')
    mapping.inputs['Scale'].default_value = {'x': (0.03, 1, 1), 'y': (1, 0.03, 1), 'z': (1, 1, 0.03)}[grain]
    tree.links.new(coord.outputs['Object'], mapping.inputs['Vector'])

    # streaks: a noise squashed along the grain
    streaks = tree.nodes.new('ShaderNodeTexNoise')
    streaks.inputs['Scale'].default_value = 60
    streaks.inputs['Detail'].default_value = 8
    streaks.inputs['Roughness'].default_value = 0.6
    streaks.inputs['Distortion'].default_value = 0.4
    tree.links.new(mapping.outputs['Vector'], streaks.inputs['Vector'])

    # figure: broad, soft changes of tone along the board
    figure = tree.nodes.new('ShaderNodeTexNoise')
    figure.inputs['Scale'].default_value = 8
    figure.inputs['Detail'].default_value = 2
    tree.links.new(mapping.outputs['Vector'], figure.inputs['Vector'])

    blend = tree.nodes.new('ShaderNodeMix')
    blend.data_type = 'FLOAT'
    blend.inputs['Factor'].default_value = 0.5
    tree.links.new(streaks.outputs['Fac'], blend.inputs['A'])
    tree.links.new(figure.outputs['Fac'], blend.inputs['B'])

    ramp = tree.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position = 0.38
    ramp.color_ramp.elements[0].color = srgb(light)
    ramp.color_ramp.elements[1].position = 0.68
    ramp.color_ramp.elements[1].color = srgb(dark)
    tree.links.new(blend.outputs['Result'], ramp.inputs['Fac'])
    tree.links.new(ramp.outputs['Color'], bsdf.inputs['Base Color'])
    return mat


def emissive(name, color, strength, gradient=None):
    """A light-emitting surface, such as a window glowing with daylight. A gradient of (axis, low,
    high) varies the strength along an axis of the object's bounding box, from low to high times
    the strength."""
    mat, tree, out = node_material(name)
    emit = tree.nodes.new('ShaderNodeEmission')
    emit.inputs['Color'].default_value = srgb(color) if isinstance(color, str) else color
    emit.inputs['Strength'].default_value = strength
    if gradient:
        axis, low, high = gradient
        coord = tree.nodes.new('ShaderNodeTexCoord')
        split = tree.nodes.new('ShaderNodeSeparateXYZ')
        tree.links.new(coord.outputs['Generated'], split.inputs['Vector'])
        ramp = tree.nodes.new('ShaderNodeMapRange')
        ramp.inputs['To Min'].default_value = low * strength
        ramp.inputs['To Max'].default_value = high * strength
        tree.links.new(split.outputs[axis.upper()], ramp.inputs['Value'])
        tree.links.new(ramp.outputs['Result'], emit.inputs['Strength'])
    tree.links.new(emit.outputs['Emission'], out.inputs['Surface'])
    return mat


def unlit(name, image):
    """The material of a baked surface: its image, shown as it is. Blender's glTF exporter writes
    a colour wired straight into the output as KHR_materials_unlit."""
    mat, tree, out = node_material(name)
    mat.use_backface_culling = True
    tex = tree.nodes.new('ShaderNodeTexImage')
    tex.image = image
    tree.links.new(tex.outputs['Color'], out.inputs['Surface'])
    return mat


# ----- Lightmap UVs and baking -----

def lightmap_uvs(objs, margin=0.004, angle=50):
    """Unwraps the objects together into one UV layout, at the same texel density everywhere. A
    smaller angle splits curved surfaces into more islands, each stretched less."""
    select(objs)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=0.0, area_weight=0.0,
                             correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, margin_method='FRACTION', margin=margin, shape_method='CONCAVE')
    bpy.ops.object.mode_set(mode='OBJECT')


def bake(objs, image, bake_type, samples, pass_filter=None, margin=16):
    """Bakes a pass of the objects into an image: their lighting, their colour or their emission."""
    for obj in objs:
        for slot in obj.material_slots:
            nodes = slot.material.node_tree.nodes
            node = nodes.get('Bake target') or nodes.new('ShaderNodeTexImage')
            node.name = 'Bake target'
            node.image = image
            for n in nodes:
                n.select = False
            node.select = True
            nodes.active = node

    scene = bpy.context.scene
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = False
    scene.render.bake.margin = margin
    scene.render.bake.margin_type = 'EXTEND'
    select(objs)
    bpy.ops.object.bake(type=bake_type, pass_filter=pass_filter or set(), use_clear=True, margin=margin,
                        margin_type='EXTEND')


def pixels(image):
    """Returns the pixels of an image as a float array of shape (height, width, 4)."""
    import numpy as np
    data = np.empty(image.size[0] * image.size[1] * 4, np.float32)
    image.pixels.foreach_get(data)
    return data.reshape(image.size[1], image.size[0], 4)


def denoise(image):
    """Denoises an image with Open Image Denoise, in the compositor of a scene of its own, and
    returns the result as pixels."""
    main = bpy.context.window.scene if bpy.context.window else bpy.context.scene
    scene = bpy.data.scenes.new('Denoise')
    tree = bpy.data.node_groups.new('Denoise', 'CompositorNodeTree')
    scene.compositing_node_group = tree
    src = tree.nodes.new('CompositorNodeImage')
    src.image = image
    node = tree.nodes.new('CompositorNodeDenoise')
    node.inputs['HDR'].default_value = True
    out = tree.nodes.new('NodeGroupOutput')
    tree.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    tree.links.new(src.outputs['Image'], node.inputs['Image'])
    tree.links.new(node.outputs['Image'], out.inputs[0])

    # the compositor runs when the scene renders, which needs a camera
    camera = bpy.data.objects.new('Denoise camera', bpy.data.cameras.new('Denoise camera'))
    scene.collection.objects.link(camera)
    scene.camera = camera
    scene.render.resolution_x, scene.render.resolution_y = image.size
    scene.render.resolution_percentage = 100
    scene.render.use_compositing = True
    scene.view_settings.view_transform = 'Standard'
    scene.render.image_settings.file_format = 'OPEN_EXR'
    path = os.path.join(bpy.app.tempdir, f'{image.name}-denoised.exr')
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True, scene=scene.name)

    result = bpy.data.images.load(path, check_existing=False)
    data = pixels(result)
    bpy.data.images.remove(result)
    bpy.data.scenes.remove(scene)
    bpy.data.node_groups.remove(tree)
    if bpy.context.window:
        bpy.context.window.scene = main
    return data


def image_from_pixels(name, data):
    """Creates a float image, in linear colour, from an array of pixels."""
    h, w = data.shape[:2]
    image = bpy.data.images.new(name, w, h, alpha=False, float_buffer=True)
    image.pixels.foreach_set(data.ravel())
    return image


def bake_lightmap(path, objs, size, samples, emission=False):
    """Bakes the light falling on the objects, denoises it, and multiplies it by their colour,
    baked apart so it stays sharp. With emission, it adds the light the objects give off, such as
    a glowing lamp shade. Saves it to a PNG or WebP file, as the path's extension says, and returns
    it as it looks through the view transform."""
    name = os.path.splitext(os.path.basename(path))[0]
    light = bpy.data.images.new(f'{name} light', size, size, alpha=False, float_buffer=True)
    bake(objs, light, 'DIFFUSE', samples, {'DIRECT', 'INDIRECT'})
    color = bpy.data.images.new(f'{name} color', size, size, alpha=False, float_buffer=True)
    bake(objs, color, 'DIFFUSE', 16, {'COLOR'})

    lit = denoise(light) * pixels(color)
    if emission:
        emit = bpy.data.images.new(f'{name} emission', size, size, alpha=False, float_buffer=True)
        bake(objs, emit, 'EMIT', 16)
        lit += pixels(emit)
        bpy.data.images.remove(emit)
    lit[..., 3] = 1
    # a float image of 2048 pixels square is 64 MB: the bakes are let go once they're used
    bpy.data.images.remove(light)
    bpy.data.images.remove(color)
    result = image_from_pixels(name, lit)
    saved = save_display_image(result, path)
    bpy.data.images.remove(result)
    return saved


def bake_emission(path, objs, size):
    """Bakes the light the objects emit, saves it to a PNG or WebP file, as the path's extension
    says, and returns it as it looks through the view transform."""
    name = os.path.splitext(os.path.basename(path))[0]
    emit = bpy.data.images.new(f'{name} emission', size, size, alpha=False, float_buffer=True)
    bake(objs, emit, 'EMIT', 16)
    saved = save_display_image(emit, path)
    bpy.data.images.remove(emit)
    return saved


def save_display_image(image, path):
    """Saves a baked image the way it looks in the render: through the scene's view transform,
    then 8 bits sRGB, as a PNG or, if the path ends in .webp, a WebP of the quality the glTF
    exporter gives the images of a GLB.

    The image must be saved from its float pixels like this: an image loaded from a file and saved
    with Image.save to another format is only a copy of the file."""
    scene = bpy.context.scene
    settings = scene.render.image_settings
    settings.file_format = 'WEBP' if path.endswith('.webp') else 'PNG'
    settings.color_mode = 'RGB'
    settings.color_depth = '8'
    settings.quality = 90
    image.save_render(path, scene=scene)
    saved = bpy.data.images.load(path, check_existing=False)
    saved.name = os.path.splitext(os.path.basename(path))[0]
    return saved


def data_image(name, size, alpha=False, colorspace='Non-Color'):
    """Creates an 8-bit image for a texture: Non-Color for data such as normals and occlusion,
    sRGB for colour."""
    image = bpy.data.images.new(name, size, size, alpha=alpha, float_buffer=False)
    image.colorspace_settings.name = colorspace
    return image


def save_image(image, path):
    """Saves an image as a PNG, its pixels as they are, and points it at the file."""
    image.filepath_raw = path
    image.file_format = 'PNG'
    image.save()


def gltf_occlusion(tree):
    """Returns the Occlusion input of a 'glTF Material Output' group node in a material, which
    Blender's glTF exporter writes as the occlusion texture."""
    group = bpy.data.node_groups.get('glTF Material Output')
    if group is None:
        group = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
        group.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
        group.nodes.new('NodeGroupInput')
    node = tree.nodes.new('ShaderNodeGroup')
    node.node_tree = group
    return node.inputs['Occlusion']


def join(objs, name):
    """Joins objects into one, which takes the given name."""
    select(objs)
    if len(objs) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    obj.data.name = name
    return obj


def export_glb(objs, path, **options):
    """Exports the objects as a binary glTF, with WebP images and meshes compressed with meshopt,
    which the engine decodes after a call to meshoptInitialize."""
    select(objs)
    settings = dict(
        filepath=path,
        export_format='GLB',
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials='EXPORT',
        export_image_format='WEBP',
        export_image_quality=90,
        export_cameras=False,
        export_lights=False,
        export_animations=False,
        export_meshopt_compression_enable=True,
        export_meshopt_extension='EXT_meshopt_compression'
    )
    settings.update(options)
    bpy.ops.export_scene.gltf(**settings)


def render_preview(path, camera_location, target, lens=24, samples=128, size=(960, 720)):
    """Renders the scene from a viewpoint, denoised, to check the look before baking."""
    scene = bpy.context.scene
    cam_data = bpy.data.cameras.new('Preview')
    cam_data.lens = lens
    cam = link(bpy.data.objects.new('Preview', cam_data))
    cam.location = camera_location
    direction = Vector(target) - Vector(camera_location)
    cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_depth = '8'
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam)


def render_panorama(path, location, samples=256, size=(1024, 512)):
    """Renders the scene all around a point, as an equirectangular HDR image."""
    scene = bpy.context.scene
    cam_data = bpy.data.cameras.new('Panorama')
    cam_data.type = 'PANO'
    cam_data.panorama_type = 'EQUIRECTANGULAR'
    # it sees all the way to the horizon, where a landscape can be kilometers away
    cam_data.clip_end = 100000
    cam = link(bpy.data.objects.new('Panorama', cam_data))
    cam.location = location
    # looking along -y, which is the engine's +z: the engine maps the middle of an
    # equirectangular image to +z
    cam.rotation_euler = (math.radians(90), 0, math.radians(180))
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    settings = scene.render.image_settings
    settings.file_format = 'HDR'
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam)
