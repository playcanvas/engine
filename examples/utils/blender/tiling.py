"""
Seamless textures for example assets, made with numpy, so every pattern repeats exactly at the
edges of the image and a texture tiles across a surface without seams. Noise is made of whole
numbers of waves across the tile, and cells, flags, blocks and boards are counted in whole numbers
across it.

Colours are worked in linear light, as albedo, and saved as sRGB. Needs only numpy, so it also
runs outside Blender.
"""

import os
import struct
import zlib

import numpy as np


def srgb_to_linear(c):
    c = np.asarray(c, dtype=np.float64)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def linear_to_srgb(c):
    c = np.clip(np.asarray(c, dtype=np.float64), 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)


def color(hex_color):
    """The linear RGB of an sRGB colour such as '#d8d4ce'."""
    value = int(hex_color.lstrip('#'), 16)
    return srgb_to_linear(np.array([(value >> 16) & 255, (value >> 8) & 255, value & 255]) / 255)


def palette(hex_colors):
    return np.array([color(c) for c in hex_colors])


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def generator(seed):
    return np.random.default_rng(seed)


def noise(size, low, high, seed, slope=1.0, stretch=(1.0, 1.0)):
    """Smooth noise with features from `low` to `high` waves across the tile, the larger ones the
    stronger the higher the slope, with a mean of 0 and a deviation of 1. A stretch of (sx, sy)
    makes the features that many times longer along x or along y, as for wood grain."""
    white = generator(seed).standard_normal((size, size))
    spectrum = np.fft.rfft2(white)
    fy = np.fft.fftfreq(size, 1 / size)[:, None] * stretch[1]
    fx = np.fft.rfftfreq(size, 1 / size)[None, :] * stretch[0]
    f = np.hypot(fx, fy)
    band = smoothstep(low * 0.5, low, f) * (1 - smoothstep(high, high * 2, f))
    out = np.fft.irfft2(spectrum * band * np.power(np.maximum(f, 1e-6), -slope), s=(size, size))
    return (out - out.mean()) / (out.std() + 1e-12)


def cells(size, count, seed, jitter=0.85, aspect=1.0):
    """Cells around points on a jittered grid, count across and count * aspect up, wrapping at the
    edges. Returns the distance to the nearest point and to the second nearest, in cell widths, and
    the index of the nearest point's cell."""
    rows = round(count * aspect)
    g = generator(seed)
    jx = 0.5 + (g.random((rows, count)) - 0.5) * jitter
    jy = 0.5 + (g.random((rows, count)) - 0.5) * jitter
    px = ((np.arange(size) + 0.5) * count / size)[None, :]
    py = ((np.arange(size) + 0.5) * rows / size)[:, None]
    cx = np.floor(px).astype(int)
    cy = np.floor(py).astype(int)
    f1 = np.full((size, size), np.inf)
    f2 = np.full((size, size), np.inf)
    ids = np.zeros((size, size), dtype=np.int64)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            nx = cx + dx
            ny = cy + dy
            wx = nx % count
            wy = ny % rows
            # in cell widths, rows being 1 / aspect as tall
            d = np.hypot(px - (nx + jx[wy, wx]), (py - (ny + jy[wy, wx])) / aspect)
            closer = d < f1
            f2 = np.where(closer, f1, np.minimum(f2, d))
            ids = np.where(closer, wy * count + wx, ids)
            f1 = np.where(closer, d, f1)
    return f1, f2, ids


def rows_of_pieces(size, heights, widths, seed, shift=True):
    """Rows of rectangular pieces, such as flags or blocks, across a tile of 1 x 1. Each row is as
    tall as its entry in heights, which add up to 1, and is cut into pieces whose widths are drawn
    from widths, the last one of a row fitted to fill it, and shifted along by a random amount.
    Returns each pixel's piece index, its position within its piece from 0 to 1 across and up, and
    the width and height of its piece."""
    g = generator(seed)
    y = (np.arange(size) + 0.5) / size
    tops = np.cumsum(heights)
    row_of = np.searchsorted(tops, y, side='right')
    x = (np.arange(size) + 0.5) / size

    index = np.zeros((size, size), dtype=np.int64)
    across = np.zeros((size, size))
    up = np.zeros((size, size))
    width = np.zeros((size, size))
    height = np.zeros((size, size))
    first = 0
    for r, h in enumerate(heights):
        joints = [0.0]
        while True:
            w = g.choice(widths)
            if joints[-1] + w > 1 - min(widths) * 0.6:
                break
            joints.append(joints[-1] + w)
        joints.append(1.0)
        joints = np.array(joints)
        offset = g.random() if shift else 0.0
        xs = (x + offset) % 1.0
        k = np.clip(np.searchsorted(joints, xs, side='right') - 1, 0, len(joints) - 2)
        left = joints[k]
        right = joints[k + 1]
        mask = row_of == r
        bottom = tops[r] - h
        index[mask, :] = (first + k)[None, :]
        across[mask, :] = ((xs - left) / (right - left))[None, :]
        up[mask, :] = ((y[mask] - bottom) / h)[:, None]
        width[mask, :] = (right - left)[None, :]
        height[mask, :] = h
        first += len(joints) - 1
    return index, across, up, width, height


def joint_distance(across, up, width, height):
    """How far each pixel is from the edge of its piece, in tile widths."""
    return np.minimum(np.minimum(across, 1 - across) * width, np.minimum(up, 1 - up) * height)


def tone(ids, choices, seed):
    """A colour for each piece, picked from choices."""
    g = generator(seed)
    table = choices[g.integers(0, len(choices), ids.max() + 1)]
    return table[ids]


def jitter_tone(ids, amount, seed):
    """A brightness for each piece, varying by amount around 1."""
    g = generator(seed)
    return (1 + (g.random(ids.max() + 1) - 0.5) * 2 * amount)[ids]


# ----- Saving -----

def _filtered_rows(data):
    """Filters each row of an image for PNG, with whichever filter leaves the smallest residuals."""
    h, w, c = data.shape
    raw = data.reshape(h, w * c).astype(np.int16)
    left = np.zeros_like(raw)
    left[:, c:] = raw[:, :-c]
    above = np.zeros_like(raw)
    above[1:] = raw[:-1]
    corner = np.zeros_like(raw)
    corner[1:, c:] = raw[:-1, :-c]
    p = left + above - corner
    pa, pb, pc = np.abs(p - left), np.abs(p - above), np.abs(p - corner)
    paeth = np.where((pa <= pb) & (pa <= pc), left, np.where(pb <= pc, above, corner))
    candidates = [
        raw,
        raw - left,
        raw - above,
        raw - (left + above) // 2,
        raw - paeth
    ]
    residuals = [(cand % 256).astype(np.uint8) for cand in candidates]
    scores = np.stack([np.abs(r.astype(np.int8).astype(np.int32)).sum(axis=1) for r in residuals])
    best = scores.argmin(axis=0)
    out = bytearray()
    for y in range(h):
        out.append(int(best[y]))
        out += residuals[best[y]][y].tobytes()
    return bytes(out)


def write_png(path, data):
    """Writes an 8-bit RGB or RGBA image, given as an array of shape (height, width, 3 or 4) with
    its first row at the top."""
    data = np.ascontiguousarray(data, dtype=np.uint8)
    h, w, c = data.shape

    def chunk(tag, payload):
        return struct.pack('>I', len(payload)) + tag + payload + struct.pack('>I', zlib.crc32(tag + payload) & 0xffffffff)

    header = struct.pack('>IIBBBBB', w, h, 8, {3: 2, 4: 6}[c], 0, 0, 0)
    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', header) +
                chunk(b'IDAT', zlib.compress(_filtered_rows(data), 9)) + chunk(b'IEND', b''))


def save_albedo(path, linear_rgb, seed=0):
    """Saves an albedo, in linear RGB, as an sRGB PNG, dithered so smooth gradients don't band."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    value = linear_to_srgb(linear_rgb) * 255
    value += generator(seed).random(value.shape) - 0.5
    write_png(path, np.clip(np.round(value), 0, 255))


def encode_rgbm(linear_rgb):
    """Encodes linear light as RGBM, the way the engine decodes it: (8 * a * rgb) squared."""
    c = np.sqrt(np.maximum(linear_rgb, 0))
    m = np.clip(c.max(axis=-1, keepdims=True) / 8, 1 / 255, 1)
    m = np.ceil(m * 255) / 255
    rgb = np.clip(c / (8 * m), 0, 1)
    return np.round(np.concatenate([rgb, m], axis=-1) * 255).astype(np.uint8)


def encode_rgbm_range(linear_rgb, top=4.0):
    """Encodes linear light from 0 to top as RGBM with the same multiplier everywhere, in alpha:
    plain gamma 2 in RGB, which compresses as well as any colour image, where RGBM with a
    multiplier for each texel puts the detail in alpha, which WebP keeps lossless."""
    m = np.ceil(np.sqrt(top) / 8 * 255) / 255
    rgb = np.clip(np.sqrt(np.maximum(linear_rgb, 0)) / (8 * m), 0, 1)
    alpha = np.full(rgb.shape[:-1] + (1,), m)
    return np.round(np.concatenate([rgb, alpha], axis=-1) * 255).astype(np.uint8)


def encode_rgbp(linear_rgb):
    """Encodes linear light as RGBP, the way the engine decodes it: (rgb * (8 - 7 * a)) squared."""
    c = np.sqrt(np.maximum(linear_rgb, 0))
    scale = np.clip(c.max(axis=-1, keepdims=True), 1, 8)
    a = np.floor((8 - scale) / 7 * 255) / 255
    rgb = np.clip(c / (8 - 7 * a), 0, 1)
    return np.round(np.concatenate([rgb, a], axis=-1) * 255).astype(np.uint8)


def decode_rgbm(rgba):
    rgba = rgba.astype(np.float64) / 255
    return (8 * rgba[..., 3:4] * rgba[..., :3]) ** 2
