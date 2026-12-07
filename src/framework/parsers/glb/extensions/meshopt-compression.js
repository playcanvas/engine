import { isMeshoptConfigured, meshoptDecode } from '../../meshopt-decoder.js';

/**
 * @import { GlbResourceExtension } from '../../glb-resource-extension.js'
 */

// https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_meshopt_compression
// https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Vendor/EXT_meshopt_compression
// The two extensions share their JSON schema. KHR adds the v1 vertex bitstream and the COLOR
// filter, both of which the decoder handles, so the parser treats them the same.

/**
 * Returns the meshopt compression extension of a glTF buffer or buffer view.
 *
 * @param {object} gltfObject - The glTF buffer or buffer view.
 * @returns {object|undefined} The extension object, if present.
 */
const getMeshoptCompression = (gltfObject) => {
    const extensions = gltfObject.extensions;
    return extensions?.KHR_meshopt_compression ?? extensions?.EXT_meshopt_compression;
};

/**
 * Returns whether a buffer holding only uncompressed fallback data for meshopt compressed buffer
 * views is not downloaded, as a decoder is available to decode the compressed data instead.
 *
 * @param {object} gltfBuffer - The glTF buffer.
 * @returns {boolean} True if the buffer should resolve to no data.
 */
const skipMeshoptFallbackBuffer = (gltfBuffer) => {
    return getMeshoptCompression(gltfBuffer)?.fallback === true && gltfBuffer.hasOwnProperty('uri') &&
        isMeshoptConfigured();
};

/**
 * Decodes a buffer view compressed with meshopt.
 *
 * @param {object} gltfBufferView - The glTF buffer view.
 * @param {Promise<Uint8Array|null>[]} buffers - The loaded glTF buffers.
 * @returns {Promise<Uint8Array>|null} The decoded data, or null if the buffer view is not
 * compressed, or no decoder is available so its fallback data must be used.
 */
const decodeMeshoptBufferView = (gltfBufferView, buffers) => {
    const compression = getMeshoptCompression(gltfBufferView);
    if (!compression || !isMeshoptConfigured()) {
        return null;
    }

    const { byteOffset = 0, byteLength, byteStride, count, mode, filter = 'NONE' } = compression;

    return buffers[compression.buffer].then((buffer) => {
        const source = new Uint8Array(buffer.buffer, buffer.byteOffset + byteOffset, byteLength);
        return meshoptDecode(source, count, byteStride, mode, filter);
    });
};

/**
 * The glTF resource extension decoding buffer views compressed with `KHR_meshopt_compression` or
 * `EXT_meshopt_compression`, which featureGltfMeshopt registers.
 *
 * @type {GlbResourceExtension}
 * @ignore
 */
const meshoptCompression = {
    name: 'KHR_meshopt_compression',
    skipBuffer: skipMeshoptFallbackBuffer,
    decodeBufferView: decodeMeshoptBufferView
};

export { meshoptCompression };
