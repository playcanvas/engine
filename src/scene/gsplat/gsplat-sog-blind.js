import { Debug } from '../../core/debug.js';
import { PIXELFORMAT_R32U, PIXELFORMAT_RG32U, PIXELFORMAT_RGBA32U, PIXELFORMAT_RGBA8 } from '../../platform/graphics/constants.js';

import glslBlindField from '../shader-lib/glsl/chunks/gsplat/vert/formats/sogBlindField.js';
import wgslBlindField from '../shader-lib/wgsl/chunks/gsplat/vert/formats/sogBlindField.js';

// SOG v3 blind data: per-gaussian application data (`meta.blind`, one entry per texture), in one of
// two kinds of texture.
//
// **RGBA8 textures** (WebP, entries without `format`): each texture's fields are packed in order
// into its bytes (R, G, B, A), little-endian, in one of these encodings:
//
// - `u8` `u16` `u24` `u32`: unsigned integer.
// - `f16` `f32`: IEEE half / single float bits.
// - `unorm8` `unorm16`: a float quantized linearly from `range` ([min, max], default [0, 1]).
//
// **Integer textures** (entries with `format`: `r32u`, `rg32u` or `rgba32u`, and `compression`:
// `none` or `zstd`): raw 32-bit texels in the texel order of the other textures. Each field names
// its `channel` (R, G, B or A) and its width in `bits`; a channel's fields are packed in order from
// bit 0 and never cross a channel. Types:
//
// - `uint`: the unsigned integer.
// - `unorm`: a float quantized linearly from `range` to `bits` bits; with `curve: 'signedSqrt'` the
//   quantized value is sign(v)·√|v|, so the decoded value is s·|s|.
//
// Shaders read field `name` through a generated `getBlind_<name>()` (name sanitized to an
// identifier), returning `uint` / `u32` for integer types and `float` / `f32` otherwise; a
// `SOG_BLIND_<name>` define marks each field that exists. The layout (types, bits, offsets) is
// generated into the shader; each unorm field's `range` is a `vec2` uniform `blindRange_<name>`, so
// files that differ only in their ranges share a shader.

/**
 * @typedef {object} BlindField
 * @property {number} texture - Index of the field's texture in `meta.blind`.
 * @property {string} name - The field name.
 * @property {string} id - Shader identifier suffix derived from the name.
 * @property {string} type - The encoding (RGBA8) or type (`uint` / `unorm`, integer textures).
 * @property {boolean} integer - Whether the field is in an integer texture.
 * @property {number} offset - Index of the field's first byte in the texel (RGBA8, 0 = R), or its
 * first bit in its channel (integer textures).
 * @property {number} bytes - Number of bytes (RGBA8).
 * @property {number} channel - Channel index, 0 = R (integer textures).
 * @property {number} bits - Number of bits (integer textures).
 * @property {string} curve - `linear` or `signedSqrt` (integer unorm fields).
 * @property {number} min - Value of the smallest code (unorm types).
 * @property {number} max - Value of the largest code (unorm types).
 * @ignore
 */

const BLIND_TYPE_BYTES = { u8: 1, u16: 2, u24: 3, u32: 4, f16: 2, f32: 4, unorm8: 1, unorm16: 2 };

/** Integer blind texture formats: pixel format and channel count. */
const INTEGER_BLIND_FORMATS = {
    r32u: { format: PIXELFORMAT_R32U, channels: 1 },
    rg32u: { format: PIXELFORMAT_RG32U, channels: 2 },
    rgba32u: { format: PIXELFORMAT_RGBA32U, channels: 4 }
};

const CHANNELS = 'RGBA';
const CHANNEL_SWIZZLE = 'xyzw';

const DEFAULT_RANGE = [0, 1];

const isIntegerType = type => type === 'uint' || (type[0] === 'u' && !type.startsWith('unorm'));
const isUnormType = type => type.startsWith('unorm');

// Pre-compiled regex patterns for template replacement
const RE_ID = /\{id\}/g;
const RE_RETURN_TYPE = /\{returnType\}/g;
const RE_BITS = /\{bits\}/g;
const RE_DECODE = /\{decode\}/g;

/**
 * Shader identifier suffix for a blind field name: characters outside [A-Za-z0-9_] become '_',
 * runs of '_' collapse to one and leading / trailing '_' are dropped, as GLSL reserves '__' and
 * the suffix follows a '_'.
 *
 * @param {string} name - The field name.
 * @returns {string} The suffix.
 */
const blindFieldId = name => name.replace(/\W/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');

/**
 * The integer format of a blind texture entry, or undefined for an RGBA8 (WebP) texture.
 *
 * @param {object} entry - A `meta.blind` entry.
 * @returns {{ format: number, channels: number }|undefined} Pixel format and channel count.
 */
const integerBlindFormat = entry => (entry.format ? INTEGER_BLIND_FORMATS[entry.format] : undefined);

/**
 * The pixel format of each blind texture of a SOG meta, in `meta.blind` order.
 *
 * @param {object} meta - The SOG meta.json.
 * @returns {number[]} The pixel formats.
 */
const blindTextureFormats = meta => (meta.blind ?? []).map(entry => integerBlindFormat(entry)?.format ?? PIXELFORMAT_RGBA8);

/**
 * The fields of a SOG meta's blind textures, each with its texture index, offset and shader
 * identifier. Fields are packed in order (per texture for RGBA8 textures, per channel for integer
 * textures), so each starts where the previous one ended. The data is assumed valid, as the tools
 * writing it check it; debug builds report problems.
 *
 * @param {object} meta - The SOG meta.json.
 * @returns {BlindField[]} The fields.
 */
const parseBlindFields = (meta) => {
    const fields = [];
    (meta.blind ?? []).forEach((texture, t) => {
        const integer = integerBlindFormat(texture);
        Debug.assert(!texture.format || integer, `SOG blind texture ${t} has unknown format ${texture.format}`);
        if (integer) {
            const offsets = [0, 0, 0, 0];
            for (const f of texture.fields) {
                const channel = CHANNELS.indexOf(f.channel);
                const [min, max] = f.range ?? DEFAULT_RANGE;
                fields.push({
                    texture: t,
                    name: f.name,
                    id: blindFieldId(f.name),
                    type: f.type,
                    integer: true,
                    offset: offsets[channel] ?? 0,
                    bytes: 0,
                    channel,
                    bits: f.bits,
                    curve: f.curve ?? 'linear',
                    min,
                    max
                });
                if (channel >= 0) offsets[channel] += f.bits;
            }
        } else {
            let offset = 0;
            for (const f of texture.fields) {
                const bytes = BLIND_TYPE_BYTES[f.type];
                const [min, max] = f.range ?? DEFAULT_RANGE;
                fields.push({
                    texture: t,
                    name: f.name,
                    id: blindFieldId(f.name),
                    type: f.type,
                    integer: false,
                    offset,
                    bytes,
                    channel: 0,
                    bits: 0,
                    curve: 'linear',
                    min,
                    max
                });
                offset += bytes;
            }
        }
    });

    Debug.call(() => {
        const ids = new Set();
        const entries = meta.blind ?? [];
        for (const f of fields) {
            if (f.integer) {
                const channels = integerBlindFormat(entries[f.texture])?.channels ?? 0;
                Debug.assert(f.type === 'uint' || f.type === 'unorm', `SOG blind field ${f.name} has unknown type ${f.type}`);
                Debug.assert(f.channel >= 0 && f.channel < channels, `SOG blind field ${f.name} names a channel its texture does not have`);
                Debug.assert(f.bits >= 1 && f.bits <= 32, `SOG blind field ${f.name} has ${f.bits} bits (1 to 32)`);
                Debug.assert(f.offset + f.bits <= 32, `SOG blind field ${f.name} does not fit in its channel`);
                Debug.assert(f.curve === 'linear' || f.curve === 'signedSqrt', `SOG blind field ${f.name} has unknown curve ${f.curve}`);
            } else {
                Debug.assert(f.bytes, `SOG blind field ${f.name} has unknown type ${f.type}`);
                Debug.assert(f.offset + f.bytes <= 4, `SOG blind field ${f.name} does not fit in its texture`);
            }
            Debug.assert(f.id && !ids.has(f.id), `SOG blind field ${f.name} has an empty or repeated shader identifier '${f.id}'`);
            ids.add(f.id);
        }
    });

    return fields;
};

/**
 * The name of a unorm field's range uniform.
 *
 * @param {BlindField} field - The field.
 * @returns {string} The uniform name.
 */
const blindRangeUniform = field => `blindRange_${field.id}`;

/**
 * Whether a field is decoded through a range (and so has a range uniform).
 *
 * @param {BlindField} field - The field.
 * @returns {boolean} True for unorm fields.
 */
const hasRange = field => isUnormType(field.type);

/**
 * The range uniforms of the fields: one `[min, max]` per unorm field.
 *
 * @param {BlindField[]} fields - The fields, from {@link parseBlindFields}.
 * @returns {Array<[string, number[]]>} Uniform name and value pairs.
 */
const blindRangeParameters = fields => fields.filter(hasRange).map(f => [blindRangeUniform(f), [f.min, f.max]]);

// a float literal both GLSL and WGSL accept
const floatLiteral = (v) => {
    const s = String(v);
    return /[.e]/i.test(s) ? s : `${s}.0`;
};

/**
 * Shader code for the blind field accessors, appended to the SOG read code: the
 * `gsplatSogBlindVS` decoding helpers, the range uniforms, then one accessor per field from the
 * `sogBlindField` template. The textures are declared as streams `blind0`, `blind1`, ... whose
 * generated `loadBlind<i>()` returns the RGBA8 texel as normalized floats, or the integer texel as
 * unsigned integers.
 *
 * @param {BlindField[]} fields - The fields, from {@link parseBlindFields}.
 * @param {boolean} wgsl - Generate WGSL (else GLSL).
 * @returns {string} The accessor functions, empty when there are no fields.
 */
const blindAccessors = (fields, wgsl) => {
    if (!fields.length) {
        return '';
    }
    const template = wgsl ? wgslBlindField : glslBlindField;
    const uniforms = fields.filter(hasRange).map(f => (wgsl ? `uniform ${blindRangeUniform(f)}: vec2f;` : `uniform vec2 ${blindRangeUniform(f)};`));
    const accessors = fields.map((f) => {
        const integer = isIntegerType(f.type);
        const range = wgsl ? `uniform.${blindRangeUniform(f)}` : blindRangeUniform(f);

        // the field's code bits
        const bits = f.integer ?
            `sogBlindField32(loadBlind${f.texture}().${CHANNEL_SWIZZLE[f.channel]}, ${f.offset}u, ${f.bits}u)` :
            `sogBlindBits(loadBlind${f.texture}(), ${f.offset}u, ${f.bytes}u)`;

        // the decoded value
        let decode = 'bits';
        if (f.type === 'f16') {
            decode = 'sogBlindF16(bits)';
        } else if (f.type === 'f32') {
            decode = 'sogBlindF32(bits)';
        } else if (!integer) {
            const steps = f.integer ? 2 ** f.bits - 1 : (f.type === 'unorm8' ? 255 : 65535);
            decode = `sogBlindUnorm(bits, ${floatLiteral(steps)}, ${range})`;
            if (f.curve === 'signedSqrt') {
                decode = `sogBlindSignedSqrt(${decode})`;
            }
        }
        return template
        .replace(RE_ID, f.id)
        .replace(RE_RETURN_TYPE, integer ? (wgsl ? 'u32' : 'uint') : (wgsl ? 'f32' : 'float'))
        .replace(RE_BITS, bits)
        .replace(RE_DECODE, decode);
    });
    return `\n#include "gsplatSogBlindVS"\n${uniforms.join('\n')}\n${accessors.join('')}`;
};

export { blindAccessors, blindRangeParameters, blindTextureFormats, integerBlindFormat, parseBlindFields };
