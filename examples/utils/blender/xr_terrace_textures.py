"""
The tiling textures of the Terrace (see xr-terrace.py): its limestone paving and blocks, lime
render, terracotta, decking, timber, gravel, lawn, foliage and bark, and the shutters and doors of
the villa. Each is an albedo, with no light in it: the light comes from the Terrace's lightmaps.

TEXTURES maps each texture's name to its size in pixels and the size in metres of the patch of
surface one tile of it covers. Run on its own to make them all, and a sheet of each tiled 2 x 2,
to check the look and the seams:

    <blender python> utils/blender/xr_terrace_textures.py utils/blender/out/terrace
"""

import os
import sys
import zlib

import numpy as np

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
from tiling import (  # noqa: E402
    cells, color, generator, joint_distance, noise, palette, rows_of_pieces, save_albedo, smoothstep, tone
)

# The size of each texture in pixels, and of the patch of surface one tile covers, in metres. The
# shutters and doors cover one leaf each, stretched to fit.
TEXTURES = {
    'paving': (1024, 2.4),
    'ashlar': (1024, 2.4),
    'limestone': (512, 1.2),
    'render': (1024, 3.0),
    'terracotta': (512, 1.0),
    'rooftiles': (1024, 2.0),
    'decking': (1024, 2.4),
    'timber': (512, 1.0),
    'gravel': (512, 1.2),
    'lawn': (512, 2.0),
    'soil': (512, 1.0),
    'cypress': (512, 1.0),
    'olive': (512, 1.0),
    'lavender': (512, 1.0),
    'bougainvillea': (512, 1.0),
    'bark': (512, 1.0),
    'shutter': (512, None),
    'door': (512, None)
}


def grid(size):
    """u across and v up each pixel's centre, v at 0 at the bottom of the image, as in Blender's
    UVs, while the image's first row is its top."""
    t = (np.arange(size) + 0.5) / size
    return np.meshgrid(t, t[::-1])


def lerp(a, b, t):
    return a + (b - a) * t


def mix(a, b, t):
    """Mixes two colours, or colour images, by t, which is per pixel."""
    return a * (1 - t[..., None]) + b * t[..., None]


def shifted(field, index, seed):
    """Samples a field shifted by a random amount for each piece, so a pattern doesn't run on from
    one board or flag into the next."""
    size = field.shape[0]
    g = generator(seed)
    sx = g.integers(0, size, index.max() + 1)
    sy = g.integers(0, size, index.max() + 1)
    y, x = np.indices(field.shape)
    return field[(y + sy[index]) % size, (x + sx[index]) % size]


def stone_pieces(size, tile, heights, widths, colors, mortar, seed, joint=0.004, worn=0.025, pits=0.2):
    """Pieces of stone set in mortar: flags or blocks of the given heights and widths, in metres,
    each its own tone, mottled, a little darker towards its worn edges, with a few small pits."""
    index, across, up, width, height = rows_of_pieces(size, np.array(heights) / tile, np.array(widths) / tile, seed)
    base = tone(index, palette(colors), seed + 1)
    base *= (1 + (generator(seed + 2).random(index.max() + 1) - 0.5) * 0.08)[index][..., None]

    # mottling that differs from piece to piece
    coarse = shifted(noise(size, 2, 10, seed + 3), index, seed + 4)
    medium = shifted(noise(size, 12, 60, seed + 5), index, seed + 6)
    fine = noise(size, 100, 400, seed + 7, slope=0.4)
    shade = 1 + 0.035 * coarse + 0.022 * medium + 0.016 * fine

    # pits: small dark spots, in some cells only
    f1, _, ids = cells(size, int(tile * 60), seed + 8)
    pitted = generator(seed + 9).random(ids.max() + 1)[ids] < pits
    shade *= 1 - 0.18 * pitted * (1 - smoothstep(0.05, 0.12, f1))

    d = joint_distance(across, up, width, height) * tile
    shade *= 0.9 + 0.1 * smoothstep(joint, joint + worn, d)
    albedo = base * shade[..., None]
    in_stone = smoothstep(joint * 0.7, joint, d)
    mortar_shade = (1 + 0.05 * noise(size, 40, 200, seed + 10))[..., None]
    return mix(color(mortar) * mortar_shade, albedo, in_stone)


def paving(size):
    """Limestone flags, 0.4 to 0.9 m long in rows 0.4 to 0.6 m deep."""
    return stone_pieces(size, 2.4, [0.5, 0.4, 0.6, 0.4, 0.5], [0.4, 0.5, 0.6, 0.7, 0.8, 0.9],
                        ['#dccfb7', '#d4c5aa', '#e0d6c2', '#cfbfa2', '#e3d9c6', '#d7cab0'],
                        '#a39683', seed=10)


def ashlar(size):
    """Courses of warmer, rougher limestone blocks, 0.3 m high."""
    return stone_pieces(size, 2.4, [0.3] * 8, [0.45, 0.6, 0.75, 0.9],
                        ['#cfc0a4', '#cabb9e', '#d5c7ac', '#c7b799', '#d1c3a7'],
                        '#b0a28a', seed=20, joint=0.004, worn=0.03, pits=0.3)


def limestone(size):
    """Dressed limestone with no joints, for steps, copings and door surrounds."""
    shade = (1 + 0.03 * noise(size, 2, 10, 25) + 0.02 * noise(size, 12, 60, 26) +
             0.015 * noise(size, 100, 400, 27, slope=0.4))
    f1, _, ids = cells(size, 50, 28)
    pitted = generator(29).random(ids.max() + 1)[ids] < 0.25
    shade *= 1 - 0.15 * pitted * (1 - smoothstep(0.05, 0.12, f1))
    return np.broadcast_to(color('#dacdb4'), (size, size, 3)) * shade[..., None]


def render(size):
    """Lime render, a warm white, mottled and a little streaked by the trowel."""
    shade = (1 + 0.02 * noise(size, 1, 4, 30) + 0.015 * noise(size, 5, 24, 31) +
             0.018 * noise(size, 40, 300, 32, slope=0.3) + 0.01 * noise(size, 3, 40, 33, stretch=(5, 1)))
    warm = 0.5 + 0.5 * smoothstep(-3, 3, noise(size, 1, 6, 34))
    base = mix(color('#eee9df')[None, None], color('#ebe3d4')[None, None] * np.ones((size, size, 1)), warm)
    return base * shade[..., None]


def terracotta(size):
    """Fired clay, orange to red-brown, with darker flecks."""
    t = smoothstep(-3, 3, noise(size, 2, 10, 40))
    base = mix(np.broadcast_to(color('#b8683f'), (size, size, 3)), np.broadcast_to(color('#a85a35'), (size, size, 3)), t)
    shade = 1 + 0.03 * noise(size, 10, 60, 41) + 0.03 * noise(size, 80, 250, 42, slope=0.3)
    f1, _, ids = cells(size, 70, 43)
    flecks = (generator(44).random(ids.max() + 1)[ids] < 0.25) * (1 - smoothstep(0.06, 0.14, f1))
    return base * (shade * (1 - 0.25 * flecks))[..., None]


def rooftiles(size):
    """Terracotta barrel tiles, in columns 0.2 m apart and courses 0.4 m long: each a rounded ridge,
    darker in the channels between the columns and where the tile above overlaps it, some paler or
    darker than others. v runs up the roof."""
    columns, courses = 10, 5
    u, v = grid(size)
    cu = u * columns
    cv = v * courses
    column = np.floor(cu).astype(int) % columns
    course = np.floor(cv).astype(int) % courses
    ids = course * columns + column
    base = tone(ids, palette(['#b4603a', '#a9573a', '#bf6c43', '#9c5236', '#c27a50', '#8f4c34']), 45)
    across = cu % 1
    up = cv % 1
    ridge = np.sin(np.pi * across) ** 0.6
    overlap = 1 - 0.45 * smoothstep(0.82, 0.97, up) - 0.2 * (1 - smoothstep(0.0, 0.06, up))
    weathering = 1 + 0.06 * noise(size, 4, 40, 46) + 0.04 * noise(size, 60, 300, 47, slope=0.3)
    shade = (0.55 + 0.45 * ridge) * overlap * weathering
    # some tiles weathered dark
    dark = generator(48).random(ids.max() + 1)[ids] < 0.12
    shade *= np.where(dark, 0.75, 1.0)
    return base * shade[..., None]


def wood_grain(size, seed, stretch=30):
    """Streaks along x, fine and coarse, from -1 to 1 or so."""
    return 0.65 * noise(size, 20, 400, seed, slope=0.7, stretch=(stretch, 1)) + \
        0.35 * noise(size, 3, 30, seed + 1, stretch=(stretch / 3, 1))


def decking(size):
    """Hardwood boards 0.145 m wide with 5 mm gaps, running along x, butted end to end."""
    tile = 2.4
    boards = 16
    index, across, up, width, height = rows_of_pieces(size, np.full(boards, 1 / boards),
                                                      np.array([1.2, 1.6, 2.0, 2.4, 2.4]) / tile, seed=50)
    base = tone(index, palette(['#9a785b', '#a2805f', '#8f7056', '#ab8a69', '#957560', '#9d7c5d']), 51)
    grain = shifted(wood_grain(size, 52), index, 53)
    shade = 1 + 0.09 * grain + 0.03 * noise(size, 60, 300, 54, slope=0.3)
    # the board ends, where they butt, are a little darker
    ends = np.minimum(across, 1 - across) * width * tile
    shade *= 0.9 + 0.1 * smoothstep(0.0, 0.03, ends)
    # the gaps between boards, and at the butt joints
    gap = np.minimum(np.minimum(up, 1 - up) * height * tile, ends)
    in_board = smoothstep(0.002, 0.003, gap)
    albedo = base * shade[..., None]
    return mix(np.broadcast_to(color('#2b2019'), albedo.shape), albedo, in_board)


def timber(size):
    """Planed timber for the pergola and the table, its grain along x."""
    shade = 1 + 0.1 * wood_grain(size, 60, stretch=20) + 0.025 * noise(size, 2, 8, 61)
    return np.broadcast_to(color('#8c6c52'), (size, size, 3)) * shade[..., None]


def gravel(size):
    """Pale limestone gravel, 8 to 16 mm."""
    f1, f2, ids = cells(size, 80, 70, jitter=0.95)
    base = tone(ids, palette(['#d2c6ae', '#c2b59c', '#dbd2c0', '#aea18a', '#e4ddce', '#b9ab92']), 71)
    dome = 1 - 0.22 * (f1 / 0.7) ** 2
    between = smoothstep(0.02, 0.1, f2 - f1)
    shade = dome * (0.55 + 0.45 * between) * (1 + 0.04 * noise(size, 150, 450, 72, slope=0.2))
    return base * shade[..., None]


def lawn(size):
    """Mown grass, its greens a little uneven, with darker clumps."""
    t = smoothstep(-1.5, 1.5, noise(size, 2, 8, 80))
    base = mix(np.broadcast_to(color('#68803f'), (size, size, 3)), np.broadcast_to(color('#748a49'), (size, size, 3)), t)
    dry = smoothstep(0.9, 2.2, noise(size, 3, 12, 81))
    base = mix(base, np.broadcast_to(color('#8c8b5a'), base.shape), dry * 0.6)
    shade = 1 + 0.1 * noise(size, 80, 256, 82, slope=0.2) + 0.06 * noise(size, 15, 60, 83)
    return base * shade[..., None]


def soil(size):
    """Dark, crumbly soil, for the planters."""
    f1, _, ids = cells(size, 80, 90)
    crumbs = 1 - 0.3 * smoothstep(0.2, 0.6, f1)
    shade = crumbs * (1 + 0.08 * noise(size, 4, 30, 91))
    return np.broadcast_to(color('#5b4737'), (size, size, 3)) * shade[..., None]


def leaves(size, count, colors, seed, flowers=None):
    """Foliage seen from a little way off: small leaves in a few greens, darker between them, with
    flowers of (colors, share) among them."""
    f1, f2, ids = cells(size, count, seed, jitter=0.9)
    base = tone(ids, palette(colors), seed + 1)
    if flowers:
        # flowers in clusters, more of them where a coarse noise is high
        flower_colors, share = flowers
        cluster = noise(size, 2, 6, seed + 5)
        bloom = generator(seed + 2).random(ids.max() + 1)[ids] < share * np.clip(1 + 0.9 * cluster, 0, 2)
        base = np.where(bloom[..., None], tone(ids, palette(flower_colors), seed + 3), base)
    shade = (0.6 + 0.4 * smoothstep(0.0, 0.12, f2 - f1)) * (1 + 0.08 * noise(size, 2, 10, seed + 4))
    return base * shade[..., None]


def cypress(size):
    return leaves(size, 70, ['#2e4b2c', '#36573a', '#284329', '#3d6040', '#31502f'], 100)


def olive(size):
    return leaves(size, 55, ['#8c9b74', '#7c8c67', '#9cab86', '#6f805e', '#a3ae90'], 110)


def lavender(size):
    return leaves(size, 60, ['#93a184', '#849676', '#a0ad92'], 120,
                  flowers=(['#8b76ba', '#7a64aa', '#9c86c8'], 0.35))


def bougainvillea(size):
    return leaves(size, 45, ['#3d6a36', '#4a7a3e', '#33592f'], 130,
                  flowers=(['#c4286d', '#d93c80', '#ab1f5e', '#e25591'], 0.4))


def bark(size):
    """Olive bark: grey-brown, in fissures running up the trunk."""
    ridges = noise(size, 4, 60, 140, stretch=(1, 6))
    fissures = smoothstep(-1.4, -0.4, ridges)
    shade = (0.55 + 0.45 * fissures) * (1 + 0.06 * noise(size, 30, 200, 141))
    t = smoothstep(-1, 1, noise(size, 2, 8, 142))
    base = mix(np.broadcast_to(color('#77695a'), (size, size, 3)), np.broadcast_to(color('#5e5347'), (size, size, 3)), t)
    return base * shade[..., None]


def painted(size, hex_color, seed):
    """A painted surface, a little uneven, with the brush marks running up."""
    shade = 1 + 0.03 * noise(size, 2, 10, seed) + 0.02 * noise(size, 20, 200, seed + 1, stretch=(1, 8))
    return np.broadcast_to(color(hex_color), (size, size, 3)) * shade[..., None]


def shutter(size):
    """One leaf of a louvred shutter, sage green: a frame around 36 louvres, with a rail across the
    middle. v runs up the leaf."""
    u, v = grid(size)
    paint = painted(size, '#4d7559', 150)
    louvre = (v * 36) % 1
    # each louvre is lit on its upper face and in shadow under the one above
    slat = 0.72 + 0.28 * smoothstep(0.0, 0.7, louvre) - 0.25 * smoothstep(0.85, 1.0, louvre)
    frame = (u < 0.1) | (u > 0.9) | (v < 0.05) | (v > 0.95) | (np.abs(v - 0.5) < 0.03)
    edge = np.minimum.reduce([np.abs(u - 0.1), np.abs(u - 0.9), np.abs(v - 0.05), np.abs(v - 0.95),
                              np.abs(np.abs(v - 0.5) - 0.03)])
    shade = np.where(frame, 1.0, slat) * (0.85 + 0.15 * smoothstep(0.0, 0.01, edge))
    return paint * shade[..., None]


def door(size):
    """One leaf of a glazed door, painted off-white: a frame with a solid panel at the bottom and
    six panes above, the glass dark, a little lighter towards the top where it reflects the sky.
    v runs up the leaf."""
    u, v = grid(size)
    paint = painted(size, '#e9e3d6', 160)
    glass_v = (v - 0.32) / 0.62
    glass = mix(np.broadcast_to(color('#243039'), paint.shape), np.broadcast_to(color('#55697a'), paint.shape),
                np.clip(glass_v, 0, 1) ** 1.5)
    glass *= (1 + 0.08 * noise(size, 1, 4, 161))[..., None]
    columns = (u - 0.12) / 0.76
    rows = (v - 0.32) / 0.62
    in_glass = (columns > 0) & (columns < 1) & (rows > 0) & (rows < 1)
    muntin = (np.abs(columns - 0.5) < 0.025) | (np.abs((rows * 3) % 1 - 0.5) > 0.47)
    panes = in_glass & ~muntin
    panel = (u > 0.18) & (u < 0.82) & (v > 0.07) & (v < 0.25)
    panel_edge = np.minimum.reduce([np.abs(u - 0.18), np.abs(u - 0.82), np.abs(v - 0.07), np.abs(v - 0.25)])
    shade = np.where(panel, 0.93 + 0.07 * smoothstep(0, 0.02, panel_edge), 1.0)
    albedo = paint * shade[..., None]
    return np.where(panes[..., None], glass, albedo)


RECIPES = {
    'paving': paving, 'ashlar': ashlar, 'limestone': limestone, 'render': render, 'terracotta': terracotta,
    'rooftiles': rooftiles, 'decking': decking,
    'timber': timber, 'gravel': gravel, 'lawn': lawn, 'soil': soil, 'cypress': cypress, 'olive': olive,
    'lavender': lavender, 'bougainvillea': bougainvillea, 'bark': bark, 'shutter': shutter, 'door': door
}


def make_all(out_dir, names=None):
    """Makes the textures into out_dir as <name>.png, and returns their paths by name."""
    paths = {}
    for name in names or TEXTURES:
        size, _ = TEXTURES[name]
        path = os.path.join(out_dir, f'{name}.png')
        save_albedo(path, RECIPES[name](size), seed=zlib.crc32(name.encode()))
        paths[name] = path
    return paths


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), 'out', 'terrace')
    names = sys.argv[2:] or None
    for name in names or TEXTURES:
        size, _ = TEXTURES[name]
        albedo = RECIPES[name](size)
        save_albedo(os.path.join(out, f'{name}.png'), albedo, seed=1)
        # 2 x 2, at half size, to check the seams
        sheet = np.tile(albedo[::2, ::2], (2, 2, 1))
        save_albedo(os.path.join(out, 'sheets', f'{name}.png'), sheet, seed=2)
        print(name, 'mean albedo', np.round(albedo.mean(axis=(0, 1)), 3))
