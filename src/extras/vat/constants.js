import {
    SEMANTIC_ATTR11, SEMANTIC_ATTR12, SEMANTIC_ATTR14, SEMANTIC_ATTR8
} from '../../platform/graphics/constants.js';

/**
 * The version of the VAT format this module reads and writes. It is stored as the second uint32 of
 * the container header, immediately after the magic number, and is also repeated in the json chunk
 * so the header is not needed to identify a document. Bump it whenever the layout of the texture, the
 * binary chunk or the json changes in a way an older reader would misinterpret.
 *
 * @type {number}
 * @ignore
 */
export const VAT_VERSION = 1;

/**
 * The magic number at the start of a VAT container - 'PVAT' as a little endian uint32.
 *
 * @type {number}
 * @ignore
 */
export const VAT_MAGIC = 0x54415650;

/**
 * The largest texture dimension the format uses. Every WebGL 2 and WebGPU device supports textures
 * of at least this size, so the generated data loads anywhere without having to know the limits of
 * the machine it was authored on.
 *
 * @type {number}
 * @ignore
 */
export const VAT_TEXTURE_LIMIT = 4096;

/**
 * Returns the texture size the given number of vertices and frames are laid out in. Frames of a
 * vertex are stored consecutively and the run simply wraps at the end of a row, so neither the
 * vertex count nor the frame count is limited by a texture dimension on its own - only their
 * product is, by the number of texels a {@link VAT_TEXTURE_LIMIT} sized texture holds.
 *
 * @param {number} vertexCount - The number of vertices.
 * @param {number} frameCount - The number of frames stored per vertex.
 * @returns {{ width: number, height: number }} The texture size, with a power of two width.
 * @ignore
 */
export function vatTextureSize(vertexCount, frameCount) {
    const texels = vertexCount * frameCount;
    let width = 1;
    while (width < texels && width < VAT_TEXTURE_LIMIT) {
        width *= 2;
    }
    return { width, height: Math.ceil(texels / width) };
}

/**
 * The vertex attributes the per instance data of a {@link VatRenderer} is supplied in, keyed by
 * the name the VAT shader chunks declare them with. The three rows of the affine world transform
 * use the slots of the engine's own instancing (its fourth row is always (0, 0, 0, 1) and is not
 * stored), and `ATTR13` is skipped as it shares its location with `TANGENT`. The frame is a float,
 * or a vec4 (frameA, frameB, weight, unused) when the renderer blends animations.
 *
 * @type {Readonly<Record<string, string>>}
 * @ignore
 */
export const vatInstanceAttributes = Object.freeze({
    vatRow0: SEMANTIC_ATTR11,
    vatRow1: SEMANTIC_ATTR12,
    vatRow2: SEMANTIC_ATTR14,
    vatFrame: SEMANTIC_ATTR8
});

/**
 * The define the VAT shader chunks blend two animations under.
 *
 * @type {string}
 * @ignore
 */
export const VAT_BLEND_DEFINE = 'VAT_BLEND';
