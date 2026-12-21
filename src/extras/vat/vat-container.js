import { Vec3 } from '../../core/math/vec3.js';
import { BoundingBox } from '../../core/shape/bounding-box.js';
import { VAT_MAGIC, VAT_VERSION } from './constants.js';

/**
 * The animation stored in a VAT container.
 *
 * @typedef {object} VatAnimation
 * @property {string} name - The name of the animation.
 * @property {number} frameStart - The index of the first frame of the animation inside the VAT
 * texture.
 * @property {number} frameCount - The number of unique frames of the animation. Note that
 * `frameCount + 1` frames are stored in the texture, as the first frame is duplicated after the
 * last one to allow the final frame to be interpolated towards the start of the loop.
 * @property {number} duration - The duration of the animation in seconds.
 */

/** The type of the json chunk - 'JSON' as a little endian uint32. */
const CHUNK_JSON = 0x4e4f534a;

/** The type of the binary chunk - 'BIN\0' as a little endian uint32. */
const CHUNK_BIN = 0x004e4942;

/**
 * Pads a byte array to a multiple of four bytes, as required by the container chunks.
 *
 * @param {Uint8Array} bytes - The bytes to pad.
 * @param {number} fill - The byte value to pad with.
 * @returns {Uint8Array} The padded bytes, or the original array when already aligned.
 */
const pad4 = (bytes, fill) => {
    const padding = (4 - (bytes.byteLength & 3)) & 3;
    if (padding === 0) {
        return bytes;
    }
    const padded = new Uint8Array(bytes.byteLength + padding);
    padded.set(bytes);
    padded.fill(fill, bytes.byteLength);
    return padded;
};

/**
 * Decodes a unit vector from its octahedral representation, the inverse of the encoding used by the
 * baker. This matches the `vatOctDecode` function of the shader chunks.
 *
 * @param {number} x - The first component, in the -1..1 range.
 * @param {number} y - The second component, in the -1..1 range.
 * @param {Vec3} result - The vector to write the decoded normal to.
 * @returns {Vec3} The decoded normal.
 * @ignore
 */
const octDecode = (x, y, result) => {
    const z = 1 - Math.abs(x) - Math.abs(y);
    const t = Math.max(-z, 0);
    result.set(x + (x >= 0 ? -t : t), y + (y >= 0 ? -t : t), z);
    return result.normalize();
};

/**
 * The CPU side contents of a VAT container. The vertex animation texture holds one texel per
 * vertex per sampled frame: the position quantized to 16 bits per axis over {@link bounds} in xyz,
 * and the octahedrally encoded normal packed into the two bytes of w.
 *
 * @ignore
 */
class VatData {
    /**
     * The rate at which the source animations were sampled, in frames per second.
     *
     * @type {number}
     */
    fps = 30;

    /**
     * The number of vertices of the character.
     *
     * @type {number}
     */
    vertexCount = 0;

    /**
     * The total number of frames stored per vertex, across all animations.
     *
     * @type {number}
     */
    frameCount = 0;

    /**
     * The width of the VAT texture, always a power of two. The frames of a vertex are stored
     * consecutively and wrap at the end of a row, so this is unrelated to the frame count.
     *
     * @type {number}
     */
    width = 0;

    /**
     * The height of the VAT texture.
     *
     * @type {number}
     */
    height = 0;

    /**
     * The animations stored in the VAT texture.
     *
     * @type {VatAnimation[]}
     */
    animations = [];

    /**
     * The local space bounds of the character, covering all frames of all animations. Positions are
     * quantized over this volume, so it doubles as the dequantization range.
     *
     * @type {BoundingBox}
     */
    bounds = new BoundingBox();

    /**
     * The texture data - four 16bit unsigned integers per texel.
     *
     * @type {Uint16Array|null}
     */
    vat = null;

    /**
     * The triangle indices of the character mesh.
     *
     * @type {Uint16Array|Uint32Array|null}
     */
    indices = null;

    /**
     * The texture coordinates of the character mesh, two floats per vertex.
     *
     * @type {Float32Array|null}
     */
    uvs = null;

    /**
     * The optional embedded albedo (base color) image, or null.
     *
     * @type {{ mimeType: string, data: Uint8Array }|null}
     */
    albedo = null;
}

/**
 * Reads the chunks of a VAT container.
 *
 * @param {ArrayBuffer} buffer - The container.
 * @returns {{ json: object, bin: Uint8Array }} The json document and the raw binary chunk.
 */
const readContainer = (buffer) => {

    const view = new DataView(buffer);
    if (buffer.byteLength < 20 || view.getUint32(0, true) !== VAT_MAGIC) {
        throw new Error('Not a VAT container - the magic number does not match.');
    }

    const version = view.getUint32(4, true);
    if (version !== VAT_VERSION) {
        throw new Error(`VAT container version ${version} is not supported, expected ${VAT_VERSION}.`);
    }

    const length = Math.min(view.getUint32(8, true), buffer.byteLength);
    let json = null;
    let bin = null;

    for (let offset = 12; offset + 8 <= length;) {
        const chunkLength = view.getUint32(offset, true);
        const chunkType = view.getUint32(offset + 4, true);
        const data = new Uint8Array(buffer, offset + 8, chunkLength);
        if (chunkType === CHUNK_JSON) {
            json = JSON.parse(new TextDecoder().decode(data));
        } else if (chunkType === CHUNK_BIN) {
            bin = data;
        }
        offset += 8 + chunkLength;
    }

    if (!json || !bin) {
        throw new Error('The VAT container is missing its json or binary chunk.');
    }

    return { json, bin };
};

/**
 * Writes a VAT container.
 *
 * @param {object} json - The json document.
 * @param {Uint8Array} bin - The binary chunk.
 * @returns {ArrayBuffer} The container.
 * @ignore
 */
const writeVatContainer = (json, bin) => {

    const jsonChunk = pad4(new TextEncoder().encode(JSON.stringify(json)), 0x20);
    const binChunk = pad4(bin, 0);

    const byteLength = 12 + 8 + jsonChunk.byteLength + 8 + binChunk.byteLength;
    const buffer = new ArrayBuffer(byteLength);
    const bytes = new Uint8Array(buffer);
    const view = new DataView(buffer);

    view.setUint32(0, VAT_MAGIC, true);
    view.setUint32(4, VAT_VERSION, true);
    view.setUint32(8, byteLength, true);

    view.setUint32(12, jsonChunk.byteLength, true);
    view.setUint32(16, CHUNK_JSON, true);
    bytes.set(jsonChunk, 20);

    const binHeader = 20 + jsonChunk.byteLength;
    view.setUint32(binHeader, binChunk.byteLength, true);
    view.setUint32(binHeader + 4, CHUNK_BIN, true);
    bytes.set(binChunk, binHeader + 8);

    return buffer;
};

/**
 * Parses a VAT container written by {@link VatBaker}.
 *
 * The container is stored uncompressed, as compressing it is the job of the transport - serve it
 * with `Content-Encoding: br` (or gzip) and the browser decompresses it while it downloads.
 *
 * @param {ArrayBuffer} buffer - The container.
 * @returns {VatData} The parsed data.
 * @ignore
 */
const readVatContainer = (buffer) => {

    const { json, bin: blob } = readContainer(buffer);

    if (blob.byteLength < json.binary.byteLength) {
        throw new Error(`The VAT binary chunk is ${blob.byteLength} bytes, expected ${json.binary.byteLength}.`);
    }

    const view = (accessor, Type) => {
        return new Type(blob.buffer, blob.byteOffset + accessor.byteOffset, accessor.byteLength / Type.BYTES_PER_ELEMENT);
    };

    const data = new VatData();
    data.fps = json.fps;
    data.vertexCount = json.vertexCount;
    data.frameCount = json.frameCount;
    data.width = json.texture.width;
    data.height = json.texture.height;
    data.animations = json.animations.map(animation => ({ ...animation }));
    data.bounds.setMinMax(new Vec3(json.bounds.min), new Vec3(json.bounds.max));
    data.vat = view(json.vat, Uint16Array);
    data.indices = view(json.indices, json.indices.type === 'uint32' ? Uint32Array : Uint16Array);
    data.uvs = view(json.uvs, Float32Array);

    if (json.albedo) {
        data.albedo = {
            mimeType: json.albedo.mimeType,
            data: view(json.albedo, Uint8Array)
        };
    }

    return data;
};

export { VatData, octDecode, readVatContainer, writeVatContainer };
