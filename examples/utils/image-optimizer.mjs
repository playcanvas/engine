/**
 * Lossless PNG and JPEG optimization, used by `optimize-images.mjs` and by the generators in this
 * folder that write images, so what they write passes `npm run check:images`.
 *
 * An image is only replaced by a smaller one whose pixels decode to exactly the same bytes, which
 * is checked by decoding both, and which keeps what says how to show it or who made it:
 *
 * - PNG: sharp re-encodes the pixels in the fewest channels that hold them (gray when every pixel
 *   is, no alpha when every pixel is opaque), with and without row filters, and they are indexed
 *   when there are at most 256 colors. The text, EXIF, gamma, chromaticity, sRGB, physical size
 *   and time chunks are copied over as they are. A 16-bit or animated PNG, or one with a color
 *   profile, is left as it is.
 * - JPEG: jpegtran (libjpeg-turbo) rewrites only the entropy coding, with optimized Huffman tables,
 *   baseline or progressive, whichever is smaller. Every marker is kept.
 */
import { spawnSync } from 'node:child_process';
import zlib from 'node:zlib';

import sharp from 'sharp';

/**
 * @typedef {object} OptimizedImage
 * @property {Buffer} data - The smallest encoding found, or the input when none is smaller.
 * @property {string} [skipped] - Why the image was left as it is, when it was.
 */

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// the PNG color type that holds each number of channels: gray, gray and alpha, RGB, RGBA
const COLOR_TYPES = { 1: 0, 2: 4, 3: 2, 4: 6 };

// chunks that stay true when only the encoding of the pixels changes; the others describe the
// encoding itself (bKGD, sBIT and hIST depend on the color type and the palette), or are
// ImageMagick's own (orNT)
const KEPT_CHUNKS = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'gAMA', 'cHRM', 'sRGB', 'pHYs', 'tIME']);

/**
 * @param {Buffer} png - A PNG file.
 * @returns {{ type: string, bytes: Buffer }[]} Its chunks, each with its length, type and CRC.
 */
const pngChunks = (png) => {
    const chunks = [];
    for (let i = PNG_SIGNATURE.length; i + 12 <= png.length;) {
        const end = i + 12 + png.readUInt32BE(i);
        chunks.push({ type: png.toString('latin1', i + 4, i + 8), bytes: png.subarray(i, end) });
        i = end;
    }
    return chunks;
};

/**
 * @param {Buffer} png - A PNG file encoded from the source's pixels.
 * @param {Buffer[]} kept - Chunks of the source to put back, right after the header, where the PNG
 * specification allows each of them.
 * @returns {Buffer} The PNG with the source's chunks in place of any of its own of those types.
 */
const withChunks = (png, kept) => {
    const [header, ...rest] = pngChunks(png);
    return Buffer.concat([
        PNG_SIGNATURE,
        header.bytes,
        ...kept,
        ...rest.filter(({ type }) => !KEPT_CHUNKS.has(type)).map(({ bytes }) => bytes)
    ]);
};

/**
 * @param {Buffer} image - A PNG or JPEG file.
 * @returns {Promise<Buffer>} Its pixels as 8-bit RGBA, as stored, with no color management.
 */
const decode = async (image) => {
    const { data, info } = await sharp(image, { ignoreIcc: true })
    .toColourspace('srgb')
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
    if (info.channels !== 4) {
        throw new Error(`decoded ${info.channels} channels instead of 4`);
    }
    return data;
};

/**
 * @param {Buffer} rgba - 8-bit RGBA pixels.
 * @param {number} channels - 1 (gray), 2 (gray and alpha), 3 (RGB) or 4 (RGBA).
 * @returns {Buffer} The pixels with only those channels.
 */
const reduce = (rgba, channels) => {
    if (channels === 4) {
        return rgba;
    }
    const pick = channels === 1 ? [0] : channels === 2 ? [0, 3] : [0, 1, 2];
    const count = rgba.length / 4;
    const out = Buffer.alloc(count * channels);
    for (let i = 0; i < count; i++) {
        for (let c = 0; c < channels; c++) {
            out[i * channels + c] = rgba[i * 4 + pick[c]];
        }
    }
    return out;
};

/**
 * @param {Buffer} rgba - 8-bit RGBA pixels.
 * @returns {{ gray: boolean, opaque: boolean, colors: number[] | null }} Whether every pixel is
 * gray and opaque, and the colors, as little-endian RGBA words, when there are at most 256.
 */
const analyze = (rgba) => {
    let gray = true;
    let opaque = true;
    const colors = new Set();
    for (let p = 0; p < rgba.length; p += 4) {
        gray &&= rgba[p] === rgba[p + 1] && rgba[p] === rgba[p + 2];
        opaque &&= rgba[p + 3] === 255;
        if (colors.size <= 256) {
            colors.add(rgba.readUInt32LE(p));
        }
    }
    return { gray, opaque, colors: colors.size <= 256 ? [...colors] : null };
};

/**
 * @param {string} type - A chunk type.
 * @param {Buffer} data - Its data.
 * @returns {Buffer} The chunk, with its length and CRC.
 */
const pngChunk = (type, data) => {
    const chunk = Buffer.alloc(12 + data.length);
    chunk.writeUInt32BE(data.length, 0);
    chunk.write(type, 4, 'latin1');
    data.copy(chunk, 8);
    chunk.writeUInt32BE(zlib.crc32(chunk.subarray(4, 8 + data.length)), 8 + data.length);
    return chunk;
};

/**
 * Encodes pixels as an indexed PNG with exactly their colors. sharp's palette output can't be
 * used: libimagequant moves the colors of translucent pixels even when there are only a few.
 *
 * @param {Buffer} rgba - 8-bit RGBA pixels.
 * @param {number} width - The width in pixels.
 * @param {number} height - The height in pixels.
 * @param {number[]} colors - Every color of the pixels, as little-endian RGBA words.
 * @returns {Buffer} The PNG file.
 */
const encodeIndexed = (rgba, width, height, colors) => {
    // translucent colors first, so the transparency chunk ends at the last of them
    const palette = colors.slice().sort((a, b) => (a >>> 24) - (b >>> 24));
    const indices = new Map(palette.map((color, i) => [color, i]));
    const bits = palette.length <= 2 ? 1 : palette.length <= 4 ? 2 : palette.length <= 16 ? 4 : 8;

    // each row starts with its filter type, 0, which suits indexed pixels best
    const stride = 1 + Math.ceil(width * bits / 8);
    const rows = Buffer.alloc(stride * height);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const color = rgba.readUInt32LE((y * width + x) * 4);
            const index = /** @type {number} */ (indices.get(color));
            const bit = x * bits;
            rows[y * stride + 1 + (bit >> 3)] |= index << (8 - bits - (bit & 7));
        }
    }

    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header[8] = bits;
    header[9] = 3;
    const rgb = Buffer.from(palette.flatMap((color) => {
        return [color & 255, (color >>> 8) & 255, (color >>> 16) & 255];
    }));
    const alpha = Buffer.from(palette.map(color => color >>> 24).filter(a => a < 255));
    return Buffer.concat([
        PNG_SIGNATURE,
        pngChunk('IHDR', header),
        pngChunk('PLTE', rgb),
        ...(alpha.length ? [pngChunk('tRNS', alpha)] : []),
        pngChunk('IDAT', zlib.deflateSync(rows, { level: 9, memLevel: 9 })),
        pngChunk('IEND', Buffer.alloc(0))
    ]);
};

/**
 * @param {Buffer} input - An image file.
 * @param {Buffer} rgba - Its decoded pixels.
 * @param {Buffer[]} candidates - Other encodings of it.
 * @returns {Promise<Buffer>} The smallest of them whose pixels decode exactly as the input's, or
 * the input when none is smaller.
 */
const smallestExact = async (input, rgba, candidates) => {
    const exact = await Promise.all(candidates.map(async (candidate) => {
        return candidate.length < input.length && rgba.equals(await decode(candidate));
    }));
    return candidates.reduce((best, candidate, i) => {
        return exact[i] && candidate.length < best.length ? candidate : best;
    }, input);
};

/**
 * Losslessly optimizes a PNG.
 *
 * @param {Buffer} input - A PNG file.
 * @returns {Promise<OptimizedImage>} The smallest exact encoding.
 */
export const optimizePng = async (input) => {
    const chunks = pngChunks(input);
    const types = new Set(chunks.map(({ type }) => type));
    if (types.has('acTL')) {
        return { data: input, skipped: 'animated' };
    }
    if (types.has('iCCP')) {
        return { data: input, skipped: 'has a color profile' };
    }
    if (input[24] === 16) {
        return { data: input, skipped: '16-bit' };
    }

    const rgba = await decode(input);
    const { width, height } = await sharp(input).metadata();
    const { gray, opaque, colors } = analyze(rgba);
    const kept = chunks.filter(({ type }) => KEPT_CHUNKS.has(type)).map(({ bytes }) => bytes);

    const channels = /** @type {1 | 2 | 3 | 4} */ ((gray ? 1 : 3) + (opaque ? 0 : 1));
    const pixels = reduce(rgba, channels);
    /** @type {Buffer[]} */
    const encoded = await Promise.all([true, false].map(async (adaptiveFiltering) => {
        // sharp writes sRGB unless told otherwise, which would turn gray pixels back into RGB
        const png = await sharp(pixels, { raw: { width, height, channels } })
        .toColourspace(gray ? 'b-w' : 'srgb')
        .png({ compressionLevel: 9, adaptiveFiltering, palette: false })
        .toBuffer();
        if (png[25] !== COLOR_TYPES[channels]) {
            throw new Error(`wrote PNG color type ${png[25]} for ${channels} channels`);
        }
        return png;
    }));
    if (colors) {
        encoded.push(encodeIndexed(rgba, width, height, colors));
    }

    const candidates = encoded.map(png => withChunks(png, kept));
    return { data: await smallestExact(input, rgba, candidates) };
};

/**
 * Encodes pixels as the smallest exact PNG, for the generators that write images.
 *
 * @param {Buffer} rgba - 8-bit RGBA pixels, rows from the top.
 * @param {number} width - The width in pixels.
 * @param {number} height - The height in pixels.
 * @returns {Promise<Buffer>} The PNG file.
 */
export const encodePng = async (rgba, width, height) => {
    const png = await sharp(rgba, { raw: { width, height, channels: 4 } }).png().toBuffer();
    return (await optimizePng(png)).data;
};

/**
 * @returns {boolean} Whether jpegtran can be run.
 */
export const hasJpegtran = () => {
    return !spawnSync('jpegtran', ['-version']).error;
};

/**
 * Losslessly optimizes a JPEG with jpegtran, which must be installed.
 *
 * @param {Buffer} input - A JPEG file.
 * @returns {Promise<OptimizedImage>} The smallest exact encoding.
 */
export const optimizeJpeg = async (input) => {
    const candidates = ['-optimize', '-progressive'].map((mode) => {
        const { stdout, status, stderr } = spawnSync('jpegtran', ['-copy', 'all', mode], {
            input,
            maxBuffer: 1 << 30
        });
        if (status !== 0) {
            throw new Error(`jpegtran ${mode} failed: ${stderr}`);
        }
        return stdout;
    });
    return { data: await smallestExact(input, await decode(input), candidates) };
};
