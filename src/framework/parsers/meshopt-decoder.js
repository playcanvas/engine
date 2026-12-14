import { Debug } from '../../core/debug.js';
import { WASMMODULE_MESHOPT } from '../constants.js';
import { WasmModule } from '../wasm-module.js';

/**
 * The decoders that have been given their workers.
 *
 * @type {WeakSet<object>}
 */
const decodersWithWorkers = new WeakSet();

/**
 * Returns whether the decoder is configured with {@link WasmModule}, using
 * {@link WASMMODULE_MESHOPT}.
 *
 * @returns {boolean} True if compressed data can be decoded.
 * @ignore
 */
const isMeshoptConfigured = () => {
    const config = WasmModule.getConfig(WASMMODULE_MESHOPT);
    return !!(config?.decoder || config?.url);
};

/**
 * Returns the decoder once it has loaded, loading it on the first call. After a failed load, the
 * next call loads it again, for example after a failed download.
 *
 * @returns {Promise<object>} The decoder.
 */
const getDecoder = () => new Promise((resolve, reject) => {
    WasmModule.getInstance(WASMMODULE_MESHOPT, resolve, (err) => {
        reject(new Error(`Failed to load the meshopt decoder: ${err}`));
    });
}).then((decoder) => {
    if (!decoder?.supported) {
        throw new Error('The meshopt decoder is not supported on this platform');
    }

    // the workers are set once for each decoder
    if (!decodersWithWorkers.has(decoder)) {
        decodersWithWorkers.add(decoder);
        const numWorkers = WasmModule.getConfig(WASMMODULE_MESHOPT)?.numWorkers ?? 0;
        if (numWorkers > 0) {
            decoder.useWorkers?.(numWorkers);
        }
    }
    return decoder;
});

/**
 * Decodes a buffer view compressed with `EXT_meshopt_compression` or `KHR_meshopt_compression`.
 *
 * @param {Uint8Array} source - The compressed data.
 * @param {number} count - The number of elements.
 * @param {number} stride - The size of each element in bytes.
 * @param {string} mode - The compression mode: 'ATTRIBUTES', 'TRIANGLES' or 'INDICES'.
 * @param {string} filter - The filter applied after decompression, such as 'OCTAHEDRAL'.
 * @returns {Promise<Uint8Array>} The decoded data.
 * @ignore
 */
const meshoptDecode = (source, count, stride, mode, filter) => {
    return getDecoder().then((decoder) => {
        if (decoder.decodeGltfBufferAsync) {
            return decoder.decodeGltfBufferAsync(count, stride, source, mode, filter);
        }

        // decoders before meshoptimizer 0.18 only decode synchronously
        const target = new Uint8Array(count * stride);
        decoder.decodeGltfBuffer(target, count, stride, source, mode, filter);
        return target;
    });
};

/**
 * Configures the meshopt decoder with {@link WasmModule}.
 *
 * @param {object} [config] - The meshopt decoder configuration, as {@link WasmModule.setConfig}
 * takes it.
 * @deprecated Use WasmModule.setConfig(WASMMODULE_MESHOPT, config) instead.
 * @ignore
 */
const meshoptInitialize = (config) => {
    Debug.deprecated('meshoptInitialize is deprecated. Configure the meshopt decoder with WasmModule.setConfig(WASMMODULE_MESHOPT, config), which takes the same url, decoder and numWorkers options.');
    WasmModule.setConfig(WASMMODULE_MESHOPT, config ?? null);
};

export {
    meshoptInitialize,
    isMeshoptConfigured,
    meshoptDecode
};
