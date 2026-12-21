import { Debug } from '../../core/debug.js';
import { Quat } from '../../core/math/quat.js';
import { Vec3 } from '../../core/math/vec3.js';
import { Vec4 } from '../../core/math/vec4.js';
import { GSplatData } from './gsplat-data.js';
import { RenderTarget } from '../../platform/graphics/render-target.js';
import { Texture } from '../../platform/graphics/texture.js';
import {
    ADDRESS_CLAMP_TO_EDGE,
    FILTER_NEAREST,
    PIXELFORMAT_RGBA32F,
    PIXELFORMAT_RGBA32U,
    SEMANTIC_POSITION
} from '../../platform/graphics/constants.js';
import { QuadRender } from '../../scene/graphics/quad-render.js';
import { RenderPassShaderQuad } from '../../scene/graphics/render-pass-shader-quad.js';
import { ShaderUtils } from '../shader-lib/shader-utils.js';

/**
 * A holder's handle on its source textures, which may be shared with other holders. Issued by the
 * texture cache of the framework-level SOG parsers.
 *
 * @typedef {object} GSplatTextureHandle
 * @property {() => void} release - Releases the textures; each is destroyed once nothing holds it.
 * Calling it again does nothing.
 * @property {() => void} releaseSource - Drops the CPU-side source of the textures this holder
 * was the first to hold; the first holder of a texture decides for all that share it.
 * @ignore
 */

const SH_C0 = 0.28209479177387814;

const readImageDataAsync = (texture) => {

    if (texture.device.isNull) {
        return new Promise((resolve) => {
            resolve(new Uint8Array(texture.width * texture.height * 4));
        });
    }

    return texture.read({ immediate: true });
};

// SH coefficients per color channel for a band count (4 bands: SOG v3)
const shCoeffs = shBands => ({ 1: 3, 2: 8, 3: 15, 4: 24 })[shBands] ?? 0;

/**
 * Decodes the SOG v3 opacity byte to true opacity, (b / 204)^2 = (1.25 * b / 255)^2: the square root
 * gives fine steps at the low opacities translucent layers are built from, byte 204 is exactly 1,
 * and bytes above it hold the over-unity range up to 1.5625.
 *
 * @param {number} b - The byte, 0..255.
 * @returns {number} True opacity, 0..1.5625.
 * @ignore
 */
const decodeSogOpacity = (b) => {
    const s = b / 204;
    return s * s;
};

const resolve = (scope, values) => {
    for (const key in values) {
        scope.resolve(key).setValue(values[key]);
    }
};

class GSplatSogIterator {
    constructor(data, p, r, s, c, sh) {

        const lerp = (a, b, t) => a * (1 - t) + b * t;

        // extract means for centers
        const { meta, shBands } = data;
        const { means, scales, sh0, shN } = meta;
        const v3 = meta.version === 3;
        // v2 and v3 dequantize through codebooks, v1 through min/max ranges
        const codebooks = meta.version >= 2;
        // the pixels of the textures, read back from the GPU by decompress
        const pixels = data._pixels;
        const means_l_data = p && pixels.means_l;
        const means_u_data = p && pixels.means_u;
        const quats_data = r && pixels.quats;
        const scales_data = s && pixels.scales;
        const sh0_data = c && pixels.sh0;
        const sh_labels_data = sh && pixels.sh_labels;
        const sh_centroids_data = sh && pixels.sh_centroids;

        const norm = Math.SQRT2;

        const coeffs = shCoeffs(shBands);
        // per-channel stride of the caller's sh array: 15, or 24 for a 4th band
        const shStride = shBands > 3 ? 24 : 15;

        this.read = (i) => {
            if (p) {
                const nx = lerp(means.mins[0], means.maxs[0], ((means_u_data[i * 4 + 0] << 8) + means_l_data[i * 4 + 0]) / 65535);
                const ny = lerp(means.mins[1], means.maxs[1], ((means_u_data[i * 4 + 1] << 8) + means_l_data[i * 4 + 1]) / 65535);
                const nz = lerp(means.mins[2], means.maxs[2], ((means_u_data[i * 4 + 2] << 8) + means_l_data[i * 4 + 2]) / 65535);

                p.x = Math.sign(nx) * (Math.exp(Math.abs(nx)) - 1);
                p.y = Math.sign(ny) * (Math.exp(Math.abs(ny)) - 1);
                p.z = Math.sign(nz) * (Math.exp(Math.abs(nz)) - 1);
            }

            if (r && v3) {
                // v3: 24-bit exponential map in the quats rgb channels:
                // p = (b - 128) / 127, q = (cos t, sin t * p / |p|), t = |p| * pi / 2
                const px = (quats_data[i * 4 + 0] - 128) / 127;
                const py = (quats_data[i * 4 + 1] - 128) / 127;
                const pz = (quats_data[i * 4 + 2] - 128) / 127;
                const len = Math.sqrt(px * px + py * py + pz * pz);
                const t = len * Math.PI * 0.5;
                const k = len > 1e-12 ? Math.sin(t) / len : Math.PI * 0.5;
                r.set(px * k, py * k, pz * k, Math.cos(t));
            } else if (r) {
                const a = (quats_data[i * 4 + 0] / 255 - 0.5) * norm;
                const b = (quats_data[i * 4 + 1] / 255 - 0.5) * norm;
                const c = (quats_data[i * 4 + 2] / 255 - 0.5) * norm;
                const d = Math.sqrt(Math.max(0, 1 - (a * a + b * b + c * c)));
                const mode = quats_data[i * 4 + 3] - 252;

                switch (mode) {
                    case 0: r.set(a, b, c, d); break;
                    case 1: r.set(d, b, c, a); break;
                    case 2: r.set(b, d, c, a); break;
                    case 3: r.set(b, c, d, a); break;
                }
            }

            if (s) {
                if (codebooks) {
                    const sx = scales.codebook[scales_data[i * 4 + 0]];
                    const sy = scales.codebook[scales_data[i * 4 + 1]];
                    const sz = scales.codebook[scales_data[i * 4 + 2]];
                    s.set(sx, sy, sz);
                } else {
                    const sx = lerp(scales.mins[0], scales.maxs[0], scales_data[i * 4 + 0] / 255);
                    const sy = lerp(scales.mins[1], scales.maxs[1], scales_data[i * 4 + 1] / 255);
                    const sz = lerp(scales.mins[2], scales.maxs[2], scales_data[i * 4 + 2] / 255);
                    s.set(sx, sy, sz);
                }
            }

            if (c) {
                if (codebooks) {
                    const r = sh0.codebook[sh0_data[i * 4 + 0]];
                    const g = sh0.codebook[sh0_data[i * 4 + 1]];
                    const b = sh0.codebook[sh0_data[i * 4 + 2]];
                    // v3 stores the true opacity, which may exceed 1
                    const a = v3 ? decodeSogOpacity(sh0_data[i * 4 + 3]) : sh0_data[i * 4 + 3] / 255;
                    c.set(
                        0.5 + r * SH_C0,
                        0.5 + g * SH_C0,
                        0.5 + b * SH_C0,
                        a
                    );
                } else {
                    const r = lerp(sh0.mins[0], sh0.maxs[0], sh0_data[i * 4 + 0] / 255);
                    const g = lerp(sh0.mins[1], sh0.maxs[1], sh0_data[i * 4 + 1] / 255);
                    const b = lerp(sh0.mins[2], sh0.maxs[2], sh0_data[i * 4 + 2] / 255);
                    const a = lerp(sh0.mins[3], sh0.maxs[3], sh0_data[i * 4 + 3] / 255);

                    c.set(
                        0.5 + r * SH_C0,
                        0.5 + g * SH_C0,
                        0.5 + b * SH_C0,
                        1.0 / (1.0 + Math.exp(-a))
                    );
                }
            }

            if (sh) {
                // palette index: 16-bit, 24-bit in v3
                const n = sh_labels_data[i * 4 + 0] + (sh_labels_data[i * 4 + 1] << 8) +
                    (v3 ? sh_labels_data[i * 4 + 2] << 16 : 0);
                const u = (n % 64) * coeffs;
                const v = Math.floor(n / 64);

                if (codebooks) {
                    for (let j = 0; j < 3; ++j) {
                        for (let k = 0; k < coeffs; ++k) {
                            sh[j * shStride + k] = shN.codebook[sh_centroids_data[((u + k) * 4 + j) + (v * data.sh_centroids.width * 4)]];
                        }
                    }
                } else {
                    for (let j = 0; j < 3; ++j) {
                        for (let k = 0; k < coeffs; ++k) {
                            sh[j * shStride + k] = lerp(shN.mins, shN.maxs, sh_centroids_data[((u + k) * 4 + j) + (v * data.sh_centroids.width * 4)] / 255);
                        }
                    }
                }
            }
        };
    }
}

class GSplatSogData {
    meta;

    numSplats;

    means_l;

    means_u;

    quats;

    scales;

    sh0;

    sh_centroids;

    sh_labels;

    /**
     * V3 per-gaussian blind data textures, one per `meta.blind` entry: RGBA8 (from WebP), or an
     * integer format (R32U / RG32U / RGBA32U) for entries with a `format`.
     *
     * @type {Texture[]}
     */
    blind = [];

    /**
     * Textures this data owns and destroys even when its other textures come from a shared
     * texture cache (see {@link GSplatSogData#textureHandle}): the integer blind textures, which
     * the parser creates from raw data.
     *
     * @type {Texture[]}
     */
    ownedTextures = [];

    /**
     * Handle on the source textures, set by the parser when it takes them from a shared texture
     * cache. When set, {@link GSplatSogData#destroy} releases the handle instead of destroying the
     * textures, and the cache destroys each texture once nothing holds it, so several SOG files
     * can share one texture (for example one SH palette). When null, this data owns its source
     * textures and destroys them.
     *
     * @type {GSplatTextureHandle|null}
     */
    textureHandle = null;

    /**
     * V2/V3 codebook LUT (256x1 RGBA32F): .r = scales, .g = sh0, .b = shN, .a unused.
     * Built from meta codebooks in prepareCodebook(). Null for V1 assets.
     *
     * @type {Texture|null}
     */
    codebookTexture = null;

    /**
     * URL of the asset, used for debugging texture names.
     */
    url = '';

    /**
     * Cached centers array (x, y, z per splat), length = numSplats * 3.
     *
     * @type {Float32Array | null}
     * @private
     */
    _centers = null;

    /**
     * The pixels of the textures, read back from the GPU while {@link decompress} runs, as
     * typed arrays by texture name.
     *
     * @type {Object<string, Uint8Array|Uint32Array>|null}
     * @private
     */
    _pixels = null;

    /**
     * Recovery waits that must also finish if this data is destroyed before the device recovers.
     *
     * @type {Set<() => void> | null}
     * @private
     */
    _pendingRestoreWaits = null;

    // Marked when resource is destroyed, to abort any in-flight async preparation
    destroyed = false;

    /**
     * Number of spherical harmonics bands.
     */
    shBands = 0;

    _destroyGpuResources() {
        if (this.textureHandle) {
            // shared textures: the cache destroys them once their last holder releases them.
            // Releasing the handle again does nothing, so destroy() stays safe to repeat.
            this.textureHandle.release();
        } else {
            this.means_l?.destroy();
            this.means_u?.destroy();
            this.quats?.destroy();
            this.scales?.destroy();
            this.sh0?.destroy();
            this.sh_centroids?.destroy();
            this.sh_labels?.destroy();
            this.blind.forEach((t) => {
                if (!this.ownedTextures.includes(t)) t.destroy();
            });
        }
        this.ownedTextures.forEach(t => t.destroy());
        this.ownedTextures.length = 0;
        this.codebookTexture?.destroy();
        this.codebookTexture = null;
    }

    // calculate the number of bands given the centroids texture width
    static calcBands(centroidsWidth) {
        // sh palette has 64 sh entries per row: 192 = 1 band (64*3), 512 = 2 bands (64*8),
        // 960 = 3 bands (64*15), 1536 = 4 bands (64*24, SOG v3)
        const shBandsWidths = { 192: 1, 512: 2, 960: 3, 1536: 4 };
        return shBandsWidths[centroidsWidth] ?? 0;
    }

    destroy() {
        this.destroyed = true;
        this._pendingRestoreWaits?.forEach(finish => finish());
        this._destroyGpuResources();
    }

    createIter(p, r, s, c, sh) {
        return new GSplatSogIterator(this, p, r, s, c, sh);
    }

    calcAabb(result) {
        const { mins, maxs } = this.meta.means;

        const map = v => Math.sign(v) * (Math.exp(Math.abs(v)) - 1);

        result.center.set(
            (map(mins[0]) + map(maxs[0])) * 0.5,
            (map(mins[1]) + map(maxs[1])) * 0.5,
            (map(mins[2]) + map(maxs[2])) * 0.5
        );

        result.halfExtents.set(
            (map(maxs[0]) - map(mins[0])) * 0.5,
            (map(maxs[1]) - map(mins[1])) * 0.5,
            (map(maxs[2]) - map(mins[2])) * 0.5
        );
    }

    getCenters() {
        // centers can be only copied once to avoid making copies.
        Debug.assert(this._centers);
        const centers = /** @type {Float32Array} */ this._centers;
        this._centers = null;
        return centers;
    }

    // use bound center for focal point
    calcFocalPoint(result, pred) {
        const { mins, maxs } = this.meta.means;

        const map = v => Math.sign(v) * (Math.exp(Math.abs(v)) - 1);

        result.set(
            (map(mins[0]) + map(maxs[0])) * 0.5,
            (map(mins[1]) + map(maxs[1])) * 0.5,
            (map(mins[2]) + map(maxs[2])) * 0.5
        );
    }

    get isSog() {
        return true;
    }

    async decompress() {
        const members = [
            'x', 'y', 'z',
            'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity',
            'scale_0', 'scale_1', 'scale_2',
            'rot_0', 'rot_1', 'rot_2', 'rot_3'
        ];

        // ensure V2 codebooks are patched before the CPU iterator indexes them; the GPU flow
        // does this via prepareCodebook(), but decompress runs without that path.
        this._patchCodebooks();

        const { shBands, meta } = this;
        // f_rest columns: 45 (3 bands, lower bands zero-padded) or 72 with a 4th band
        const restCount = shBands > 3 ? 72 : 45;

        // copy back gpu texture data so cpu iterator has access to it (v3 blind data is only read
        // on the GPU, through the generated getBlind_<name>() accessors)
        const { means_l, means_u, quats, scales, sh0, sh_labels, sh_centroids } = this;
        const pixels = this._pixels = {
            means_l: await readImageDataAsync(means_l),
            means_u: await readImageDataAsync(means_u),
            quats: await readImageDataAsync(quats),
            scales: await readImageDataAsync(scales),
            sh0: await readImageDataAsync(sh0)
        };

        // allocate spherical harmonics data
        if (shBands > 0) {
            pixels.sh_labels = await readImageDataAsync(sh_labels);
            pixels.sh_centroids = await readImageDataAsync(sh_centroids);

            const shMembers = [];
            for (let i = 0; i < restCount; ++i) {
                shMembers.push(`f_rest_${i}`);
            }
            members.splice(members.indexOf('f_dc_0') + 1, 0, ...shMembers);
        }

        // v3 opacity above 1 (merged gaussians) round-trips as the PLY opacity_linear column
        const hasLinear = meta.version === 3 && (meta.opacity?.max ?? 1) > 1;
        if (hasLinear) {
            members.push('opacity_linear');
        }

        // allocate uncompressed data
        const data = {};
        members.forEach((name) => {
            data[name] = new Float32Array(this.numSplats);
        });

        const p = new Vec3();
        const r = new Quat();
        const s = new Vec3();
        const c = new Vec4();
        const sh = shBands > 0 ? new Float32Array(restCount) : null;

        const iter = this.createIter(p, r, s, c, sh);

        for (let i = 0; i < this.numSplats; ++i) {
            iter.read(i);

            data.x[i] = p.x;
            data.y[i] = p.y;
            data.z[i] = p.z;

            data.rot_1[i] = r.x;
            data.rot_2[i] = r.y;
            data.rot_3[i] = r.z;
            data.rot_0[i] = r.w;

            data.scale_0[i] = s.x;
            data.scale_1[i] = s.y;
            data.scale_2[i] = s.z;

            data.f_dc_0[i] = (c.x - 0.5) / SH_C0;
            data.f_dc_1[i] = (c.y - 0.5) / SH_C0;
            data.f_dc_2[i] = (c.z - 0.5) / SH_C0;
            // convert opacity to log sigmoid taking into account infinities at 0 and 1
            data.opacity[i] = (c.w <= 0) ? -40 : (c.w >= 1) ? 40 : -Math.log(1 / c.w - 1);
            if (hasLinear) {
                data.opacity_linear[i] = c.w;
            }

            if (sh) {
                for (let c = 0; c < restCount; ++c) {
                    data[`f_rest_${c}`][i] = sh[c];
                }
            }
        }

        const properties = members.map((name) => {
            return {
                name: name,
                type: 'float',
                byteSize: 4,
                storage: data[name]
            };
        });

        // the pixels are only needed to decompress
        this._pixels = null;

        const result = new GSplatData([{
            name: 'vertex',
            count: this.numSplats,
            properties
        }]);
        result.extras = meta.extras;
        return result;
    }

    async generateCenters() {
        const { device, width, height } = this.means_l;
        const { scope } = device;

        // create a temporary texture to render centers into
        const centersTexture = new Texture(device, {
            name: 'sogCentersTexture',
            width,
            height,
            format: PIXELFORMAT_RGBA32U,
            mipmaps: false
        });

        const shader = ShaderUtils.createShader(device, {
            uniqueName: 'GsplatSogCentersShader',
            attributes: { vertex_position: SEMANTIC_POSITION },
            vertexChunk: 'fullscreenQuadVS',
            fragmentChunk: 'gsplatSogCentersPS',
            fragmentOutputTypes: ['uvec4']
        });

        const renderTarget = new RenderTarget({
            colorBuffer: centersTexture,
            depth: false,
            mipLevel: 0
        });

        resolve(scope, {
            means_l: this.means_l,
            means_u: this.means_u,
            numSplats: this.numSplats,
            means_mins: this.meta.means.mins,
            means_maxs: this.meta.means.maxs
        });

        const quad = new QuadRender(shader);
        const renderPass = new RenderPassShaderQuad(device);
        renderPass.quadRender = quad;
        renderPass.name = 'SogGenerateCenters';
        renderPass.init(renderTarget);
        renderPass.render();
        quad.destroy();

        renderTarget.destroy();

        try {
            const u32 = await readImageDataAsync(centersTexture);
            if (this.destroyed || device._destroyed) {
                return;
            }

            const asFloat = new Float32Array(u32.buffer);
            const result = new Float32Array(this.numSplats * 3);
            for (let i = 0; i < this.numSplats; i++) {
                const base = i * 4;
                result[i * 3 + 0] = asFloat[base + 0];
                result[i * 3 + 1] = asFloat[base + 1];
                result[i * 3 + 2] = asFloat[base + 2];
            }
            this._centers = result;
        } finally {
            centersTexture.destroy();
        }
    }

    /**
     * Creates the V2/V3 codebook LUT texture. Packs the 256-entry scalar codebooks into a
     * single 256x1 RGBA32F texture:
     * - .r = scales codebook
     * - .g = sh0 codebook
     * - .b = shN codebook
     * - .a = 0 (unused)
     *
     * @private
     */
    _createCodebookTexture() {
        Debug.assert(!this.codebookTexture, 'GSplatSogData: codebookTexture already exists - _createCodebookTexture() should only be called once per data instance.');

        const device = this.means_l.device;
        const { scales, sh0, shN } = this.meta;

        // scales and sh0 codebooks are mandatory for V2/V3; shN only present when SH > 0
        const scalesCb = scales.codebook;
        const sh0Cb = sh0.codebook;
        const shNCb = shN?.codebook;

        const data = new Float32Array(256 * 4);
        for (let i = 0; i < 256; i++) data[i * 4]     = scalesCb[i];
        for (let i = 0; i < 256; i++) data[i * 4 + 1] = sh0Cb[i];
        if (shNCb) {
            for (let i = 0; i < 256; i++) data[i * 4 + 2] = shNCb[i];
        }
        // .a unused (stays 0 from Float32Array init; .b also 0 when no SH)

        const urlSuffix = this.url ? `_${this.url}` : '';
        this.codebookTexture = new Texture(device, {
            name: `sogCodebook${urlSuffix}`,
            width: 256,
            height: 1,
            format: PIXELFORMAT_RGBA32F,
            mipmaps: false,
            minFilter: FILTER_NEAREST,
            magFilter: FILTER_NEAREST,
            addressU: ADDRESS_CLAMP_TO_EDGE,
            addressV: ADDRESS_CLAMP_TO_EDGE,
            levels: [data]
        });
    }

    /**
     * Patches any null-leading codebook entries in place. A null `codebook[0]` was a bug in
     * older SOG creation tools (since fixed); this workaround keeps already-published assets
     * in the wild renderable by synthesizing a plausible value so downstream sampling never
     * produces NaN. Required for both GPU rendering and CPU decompression flows.
     *
     * @private
     */
    _patchCodebooks() {
        ['scales', 'sh0', 'shN'].forEach((name) => {
            const codebook = this.meta[name]?.codebook;
            if (codebook?.[0] === null) {
                codebook[0] = codebook[1] + (codebook[1] - codebook[255]) / 255;
            }
        });
    }

    /**
     * Synchronous codebook preparation. Patches any null-leading codebook entries and, for V2
     * assets, builds the codebook LUT texture. Must be called before {@link prepareGpuData}.
     */
    prepareCodebook() {
        const device = this.means_l?.device;
        if (this.destroyed || !device || device._destroyed) return;

        this._patchCodebooks();

        // V2/V3: build the codebook LUT texture
        if (this.meta.version >= 2) {
            this._createCodebookTexture();
        }
    }

    async prepareGpuData() {
        const device = this.means_l?.device;
        if (this.destroyed || !device || device._destroyed) return;

        // Texture downloads can finish while rendering is paused for device recovery.
        if (device.isContextLost()) {
            await new Promise((resolve) => {
                const waits = this._pendingRestoreWaits ??= new Set();
                const finish = () => {
                    device.off('devicerestored', finish);
                    device.off('destroy', finish);
                    waits.delete(finish);
                    if (waits.size === 0) {
                        this._pendingRestoreWaits = null;
                    }
                    resolve();
                };
                waits.add(finish);
                device.once('devicerestored', finish);
                device.once('destroy', finish);
            });
            return this.prepareGpuData();
        }

        // A readback may fail (WebGL) or return invalid data (WebGPU) when its device is lost.
        // Remember the event even if recovery finishes before the readback settles.
        let lost = false;
        const onLost = device.once('devicelost', () => {
            lost = true;
        });
        try {
            await this.generateCenters();
            if (!lost) return;
        } catch (error) {
            if (!lost && !this.destroyed && !device._destroyed && !device.isContextLost()) throw error;
        } finally {
            onLost.off();
        }
        this._centers = null;
        return this.prepareGpuData();
    }
}

export { GSplatSogData };
