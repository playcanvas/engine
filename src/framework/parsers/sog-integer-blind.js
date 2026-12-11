import { WASMMODULE_ZSTD } from '../constants.js';
import { WasmModule } from '../wasm-module.js';
import { Http } from '../../platform/net/http.js';
import { integerBlindFormat } from '../../scene/gsplat/gsplat-sog-blind.js';

/**
 * @import { ResourceHandler } from '../handlers/handler.js'
 */

// Loading of SOG v3 integer blind textures: `meta.blind` entries with a `format` (`r32u`, `rg32u`,
// `rgba32u`) are raw 32-bit texels, optionally zstd compressed, uploaded as integer textures the
// size of the SOG's other textures. zstd needs the application to register the decoder, as for SPZ
// v4 files: `WasmModule.setConfig(WASMMODULE_ZSTD, { glueUrl, wasmUrl })`.

/**
 * Whether a `meta.blind` entry is an integer texture (not a WebP image).
 *
 * @param {object} entry - The entry.
 * @returns {boolean} True for integer textures.
 */
const isIntegerBlind = entry => !!integerBlindFormat(entry);

/**
 * Fetch a file's bytes through the resource handler (its retries and the http cache apply).
 *
 * @param {ResourceHandler} handler - The gsplat resource handler.
 * @param {string} url - The url.
 * @returns {Promise<Uint8Array>} The bytes.
 */
const fetchIntegerBlind = (handler, url) => new Promise((resolve, reject) => {
    handler.fetch(url, Http.ResponseType.ARRAY_BUFFER, (err, data) => {
        if (err) {
            reject(err);
        } else {
            resolve(new Uint8Array(data));
        }
    });
});

/**
 * The registered zstd decoder.
 *
 * @returns {Promise<{ decompress: (src: Uint8Array, size: number) => Uint8Array }>} The decoder.
 */
const zstdDecoder = () => new Promise((resolve, reject) => {
    if (!WasmModule.getConfig(WASMMODULE_ZSTD)) {
        reject(new Error('SOG integer blind data is zstd compressed, but no ZSTD decoder module is registered. ' +
            'Use WasmModule.setConfig(WASMMODULE_ZSTD, { glueUrl, wasmUrl }) before loading it.'));
        return;
    }
    WasmModule.getInstance(WASMMODULE_ZSTD, resolve, (err) => {
        reject(new Error(`failed to load the ZSTD decoder module: ${err}`));
    });
});

/**
 * Decode an integer blind texture's file to its texel words.
 *
 * @param {object} entry - The `meta.blind` entry.
 * @param {Uint8Array} bytes - The file contents.
 * @param {number} width - Texture width (the SOG's other textures' width).
 * @param {number} height - Texture height.
 * @returns {Promise<Uint32Array>} The texels, `width * height * channels` words.
 */
const decodeIntegerBlind = async (entry, bytes, width, height) => {
    const { channels } = integerBlindFormat(entry);
    const size = width * height * channels * 4;
    const compression = entry.compression ?? 'none';
    let raw;
    if (compression === 'none') {
        raw = bytes;
    } else if (compression === 'zstd') {
        raw = (await zstdDecoder()).decompress(bytes, size);
    } else {
        throw new Error(`unsupported SOG blind data compression '${compression}' in ${entry.files[0]}`);
    }
    if (raw.byteLength !== size) {
        throw new Error(`SOG blind data ${entry.files[0]} holds ${raw.byteLength} bytes, expected ${size} (${width}x${height}x${channels} words)`);
    }
    // a Uint32Array view needs 4-byte alignment; copy when the bytes are not aligned
    return raw.byteOffset % 4 === 0 ?
        new Uint32Array(raw.buffer, raw.byteOffset, size / 4) :
        new Uint32Array(raw.slice().buffer);
};

export { decodeIntegerBlind, fetchIntegerBlind, isIntegerBlind };
