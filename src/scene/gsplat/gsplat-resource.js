import { Debug } from '../../core/debug.js';
import { FloatPacking } from '../../core/math/float-packing.js';
import { Quat } from '../../core/math/quat.js';
import { Vec3 } from '../../core/math/vec3.js';
import {
    PIXELFORMAT_RGBA16F, PIXELFORMAT_R32U, PIXELFORMAT_RGBA32U
} from '../../platform/graphics/constants.js';
import { GSplatResourceBase } from './gsplat-resource-base.js';
import { GSplatFormat } from './gsplat-format.js';

/**
 * @import { GSplatData } from './gsplat-data.js'
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 */

const getSHData = (gsplatData, numCoeffs) => {
    const result = [];
    for (let i = 0; i < numCoeffs; ++i) {
        result.push(gsplatData.getProp(`f_rest_${i}`));
    }
    return result;
};

// maximum number of spherical beta lobes evaluated per splat, each stored in its own stream
const SB_MAX_LOBES = 4;

// sharpness of the softplus applied to the lobe colors, matching the trainers
const SB_SOFTPLUS_BETA = 10 * Math.LN2;

// largest finite half float value
const HALF_MAX = 65504;

const sbSoftplus = (x) => {
    const bx = SB_SOFTPLUS_BETA * x;
    // softplus(x) approaches x for large inputs, and exp() would overflow
    return bx > 20 ? x : Math.log1p(Math.exp(bx)) / SB_SOFTPLUS_BETA;
};

/**
 * A Gaussian splat resource that stores uncompressed splat data. Created when loading uncompressed
 * PLY files and glTF files with the `KHR_gaussian_splatting` extension, and for compressed PLY or
 * SOG files whose asset data sets `decompress` to true.
 *
 * @category Graphics
 */
class GSplatResource extends GSplatResourceBase {
    /**
     * @type {0 | 1 | 2 | 3 | 4}
     * @ignore
     */
    shBands;

    /**
     * Number of spherical beta lobes evaluated per splat.
     *
     * @type {number}
     */
    sbLobes;

    /**
     * @param {GraphicsDevice} device - The graphics device.
     * @param {GSplatData} gsplatData - The splat data.
     * @param {object} [options] - Passed to {@link GSplatResourceBase} constructor.
     * @ignore
     */
    constructor(device, gsplatData, options = {}) {
        super(device, gsplatData, options);

        const numSplats = gsplatData.numSplats;

        // Initialize SH bands
        this.shBands = gsplatData.shBands;

        // Define all streams upfront
        const streams = [
            { name: 'splatColor', format: PIXELFORMAT_RGBA16F },
            { name: 'transformA', format: PIXELFORMAT_RGBA32U },
            { name: 'transformB', format: PIXELFORMAT_RGBA16F }
        ];

        // Add SH streams based on shBands
        if (this.shBands > 0) {
            streams.push({ name: 'splatSH_1to3', format: PIXELFORMAT_RGBA32U });
            if (this.shBands > 1) {
                streams.push({ name: 'splatSH_4to7', format: PIXELFORMAT_RGBA32U });
                if (this.shBands > 2) {
                    streams.push({ name: 'splatSH_8to11', format: PIXELFORMAT_RGBA32U });
                    streams.push({ name: 'splatSH_12to15', format: PIXELFORMAT_RGBA32U });
                    if (this.shBands > 3) {
                        streams.push({ name: 'splatSH_16to19', format: PIXELFORMAT_RGBA32U });
                        streams.push({ name: 'splatSH_20to23', format: PIXELFORMAT_RGBA32U });
                        streams.push({ name: 'splatSH_24', format: PIXELFORMAT_R32U });
                    }
                } else {
                    streams.push({ name: 'splatSH_8to11', format: PIXELFORMAT_R32U });
                }
            }
        }

        // Add a stream per spherical beta lobe
        this.sbLobes = Math.min(gsplatData.sbLobes, SB_MAX_LOBES);
        Debug.call(() => {
            if (gsplatData.sbLobes > SB_MAX_LOBES) {
                Debug.warnOnce(`GSplatResource: the splat data has ${gsplatData.sbLobes} spherical beta lobes, only the first ${SB_MAX_LOBES} are rendered.`);
            }
        });
        for (let i = 0; i < this.sbLobes; i++) {
            streams.push({ name: `splatSB_${i}`, format: PIXELFORMAT_RGBA32U });
        }

        // Create format with streams and shader chunk include
        this._format = new GSplatFormat(device, streams, {
            readGLSL: '#include "gsplatUncompressedVS"',
            readWGSL: '#include "gsplatUncompressedVS"'
        });

        // Let streams create textures from format
        this.streams.init(this.format, numSplats);

        // Populate texture data
        this.updateColorData(gsplatData);
        this.updateTransformData(gsplatData);

        if (this.shBands > 0) {
            this.updateSHData(gsplatData);
        }

        if (this.sbLobes > 0) {
            this.updateSBData(gsplatData);
        }
    }

    configureMaterialDefines(defines) {
        defines.set('SH_BANDS', this.shBands);
        if (this.sbLobes > 0) {
            defines.set('SB_LOBES', this.sbLobes);
        }
    }

    get extras() {
        return this.gsplatData.extras;
    }

    /**
     * Updates pixel data of splatColor texture based on the supplied color components and opacity.
     * Assumes that the texture is using an RGBA format where RGB are color components influenced
     * by SH spherical harmonics and A is opacity after a sigmoid transformation, or the optional
     * `opacity_linear` property when present: the true (linear) opacity, above 1 for merged
     * (decimated) gaussians, which always wins over `opacity`.
     *
     * @param {GSplatData} gsplatData - The source data
     * @ignore
     */
    updateColorData(gsplatData) {
        const texture = this.streams.getTexture('splatColor');
        if (!texture) {
            return;
        }
        const float2Half = FloatPacking.float2Half;
        const data = texture.lock();

        const cr = gsplatData.getProp('f_dc_0');
        const cg = gsplatData.getProp('f_dc_1');
        const cb = gsplatData.getProp('f_dc_2');
        const ca = gsplatData.getProp('opacity');
        const linear = gsplatData.getProp('opacity_linear');
        const activated = gsplatData.activated;

        const SH_C0 = 0.28209479177387814;

        const numSplats = this.numSplats;
        for (let i = 0; i < numSplats; ++i) {
            data[i * 4 + 0] = float2Half(cr[i] * SH_C0 + 0.5);
            data[i * 4 + 1] = float2Half(cg[i] * SH_C0 + 0.5);
            data[i * 4 + 2] = float2Half(cb[i] * SH_C0 + 0.5);
        }

        // alpha: the source is the same for every splat, so choose it once
        if (linear) {
            // opacity_linear always wins, drawn up to 1.5625, the top of the SOG v3 opacity byte (see gsplatHelpersVS)
            for (let i = 0; i < numSplats; ++i) {
                data[i * 4 + 3] = float2Half(Math.min(linear[i], 1.5625));
            }
        } else if (activated) {
            for (let i = 0; i < numSplats; ++i) {
                data[i * 4 + 3] = float2Half(ca[i]);
            }
        } else {
            for (let i = 0; i < numSplats; ++i) {
                data[i * 4 + 3] = float2Half(1 / (1 + Math.exp(-ca[i])));
            }
        }

        texture.unlock();
    }

    /**
     * @param {GSplatData} gsplatData - The source data
     * @ignore
     */
    updateTransformData(gsplatData) {

        const float2Half = FloatPacking.float2Half;

        const transformA = this.streams.getTexture('transformA');
        const transformB = this.streams.getTexture('transformB');
        if (!transformA) {
            return;
        }

        const dataA = transformA.lock();
        const dataAFloat32 = new Float32Array(dataA.buffer);
        const dataB = transformB.lock();

        const p = new Vec3();
        const r = new Quat();
        const s = new Vec3();
        const iter = gsplatData.createIter(p, r, s);

        for (let i = 0; i < this.numSplats; i++) {
            iter.read(i);

            r.normalize();
            if (r.w < 0) {
                r.mulScalar(-1);
            }

            dataAFloat32[i * 4 + 0] = p.x;
            dataAFloat32[i * 4 + 1] = p.y;
            dataAFloat32[i * 4 + 2] = p.z;
            dataA[i * 4 + 3] = float2Half(r.x) | (float2Half(r.y) << 16);

            dataB[i * 4 + 0] = float2Half(s.x);
            dataB[i * 4 + 1] = float2Half(s.y);
            dataB[i * 4 + 2] = float2Half(s.z);
            dataB[i * 4 + 3] = float2Half(r.z);
        }

        transformA.unlock();
        transformB.unlock();
    }

    /**
     * @param {GSplatData} gsplatData - The source data
     * @ignore
     */
    updateSHData(gsplatData) {
        const sh1to3Texture = this.streams.getTexture('splatSH_1to3');
        const sh4to7Texture = this.streams.getTexture('splatSH_4to7');
        const sh8to11Texture = this.streams.getTexture('splatSH_8to11');
        const sh12to15Texture = this.streams.getTexture('splatSH_12to15');
        const sh16to19Texture = this.streams.getTexture('splatSH_16to19');
        const sh20to23Texture = this.streams.getTexture('splatSH_20to23');
        const sh24Texture = this.streams.getTexture('splatSH_24');

        const sh1to3Data = sh1to3Texture.lock();
        const sh4to7Data = sh4to7Texture?.lock();
        const sh8to11Data = sh8to11Texture?.lock();
        const sh12to15Data = sh12to15Texture?.lock();
        const sh16to19Data = sh16to19Texture?.lock();
        const sh20to23Data = sh20to23Texture?.lock();
        const sh24Data = sh24Texture?.lock();

        const numCoeffs = {
            1: 3,
            2: 8,
            3: 15,
            4: 24
        }[this.shBands];

        const src = getSHData(gsplatData, numCoeffs * 3);

        const t11 = (1 << 11) - 1;
        const t10 = (1 << 10) - 1;

        const float32 = new Float32Array(1);
        const uint32 = new Uint32Array(float32.buffer);

        // coefficients
        const c = new Array(numCoeffs * 3).fill(0);

        for (let i = 0; i < gsplatData.numSplats; ++i) {
            // extract coefficients
            for (let j = 0; j < numCoeffs; ++j) {
                c[j * 3] = src[j][i];
                c[j * 3 + 1] = src[j + numCoeffs][i];
                c[j * 3 + 2] = src[j + numCoeffs * 2][i];
            }

            // calc maximum value
            let max = c[0];
            for (let j = 1; j < numCoeffs * 3; ++j) {
                max = Math.max(max, Math.abs(c[j]));
            }

            if (max === 0) {
                continue;
            }

            // normalize
            for (let j = 0; j < numCoeffs; ++j) {
                c[j * 3 + 0] = Math.max(0, Math.min(t11, Math.floor((c[j * 3 + 0] / max * 0.5 + 0.5) * t11 + 0.5)));
                c[j * 3 + 1] = Math.max(0, Math.min(t10, Math.floor((c[j * 3 + 1] / max * 0.5 + 0.5) * t10 + 0.5)));
                c[j * 3 + 2] = Math.max(0, Math.min(t11, Math.floor((c[j * 3 + 2] / max * 0.5 + 0.5) * t11 + 0.5)));
            }

            // pack
            float32[0] = max;

            sh1to3Data[i * 4 + 0] = uint32[0];
            sh1to3Data[i * 4 + 1] = c[0] << 21 | c[1] << 11 | c[2];
            sh1to3Data[i * 4 + 2] = c[3] << 21 | c[4] << 11 | c[5];
            sh1to3Data[i * 4 + 3] = c[6] << 21 | c[7] << 11 | c[8];

            if (this.shBands > 1) {
                sh4to7Data[i * 4 + 0] = c[9] << 21 | c[10] << 11 | c[11];
                sh4to7Data[i * 4 + 1] = c[12] << 21 | c[13] << 11 | c[14];
                sh4to7Data[i * 4 + 2] = c[15] << 21 | c[16] << 11 | c[17];
                sh4to7Data[i * 4 + 3] = c[18] << 21 | c[19] << 11 | c[20];

                if (this.shBands > 2) {
                    sh8to11Data[i * 4 + 0] = c[21] << 21 | c[22] << 11 | c[23];
                    sh8to11Data[i * 4 + 1] = c[24] << 21 | c[25] << 11 | c[26];
                    sh8to11Data[i * 4 + 2] = c[27] << 21 | c[28] << 11 | c[29];
                    sh8to11Data[i * 4 + 3] = c[30] << 21 | c[31] << 11 | c[32];

                    sh12to15Data[i * 4 + 0] = c[33] << 21 | c[34] << 11 | c[35];
                    sh12to15Data[i * 4 + 1] = c[36] << 21 | c[37] << 11 | c[38];
                    sh12to15Data[i * 4 + 2] = c[39] << 21 | c[40] << 11 | c[41];
                    sh12to15Data[i * 4 + 3] = c[42] << 21 | c[43] << 11 | c[44];

                    if (this.shBands > 3) {
                        sh16to19Data[i * 4 + 0] = c[45] << 21 | c[46] << 11 | c[47];
                        sh16to19Data[i * 4 + 1] = c[48] << 21 | c[49] << 11 | c[50];
                        sh16to19Data[i * 4 + 2] = c[51] << 21 | c[52] << 11 | c[53];
                        sh16to19Data[i * 4 + 3] = c[54] << 21 | c[55] << 11 | c[56];

                        sh20to23Data[i * 4 + 0] = c[57] << 21 | c[58] << 11 | c[59];
                        sh20to23Data[i * 4 + 1] = c[60] << 21 | c[61] << 11 | c[62];
                        sh20to23Data[i * 4 + 2] = c[63] << 21 | c[64] << 11 | c[65];
                        sh20to23Data[i * 4 + 3] = c[66] << 21 | c[67] << 11 | c[68];

                        sh24Data[i] = c[69] << 21 | c[70] << 11 | c[71];
                    }
                } else {
                    sh8to11Data[i] = c[21] << 21 | c[22] << 11 | c[23];
                }
            }
        }

        sh1to3Texture.unlock();
        sh4to7Texture?.unlock();
        sh8to11Texture?.unlock();
        sh12to15Texture?.unlock();
        sh16to19Texture?.unlock();
        sh20to23Texture?.unlock();
        sh24Texture?.unlock();
    }

    /**
     * Stores the spherical beta lobes in the form the shader evaluates, leaving it a single pow
     * per lobe: the lobe axis from its spherical angles, the sharpness 4 * exp(beta), and the
     * color passed through a softplus. Each lobe is packed as half floats into one texel of its
     * own stream: (axis.x, axis.y), (axis.z, sharpness), (red, green), (blue, unused).
     *
     * @param {GSplatData} gsplatData - The source data
     */
    updateSBData(gsplatData) {
        const float2Half = FloatPacking.float2Half;

        // the properties are channel-major, sb_params_{channel * lobes + lobe}, with the channels
        // red, green, blue, theta, phi and beta
        const numLobes = gsplatData.sbLobes;

        for (let l = 0; l < this.sbLobes; l++) {
            const [r, g, b, theta, phi, beta] = [0, 1, 2, 3, 4, 5].map(c => gsplatData.getProp(`sb_params_${c * numLobes + l}`));

            const texture = this.streams.getTexture(`splatSB_${l}`);
            const data = texture.lock();

            for (let i = 0; i < this.numSplats; i++) {
                const sinTheta = Math.sin(theta[i]);
                const x = sinTheta * Math.cos(phi[i]);
                const y = sinTheta * Math.sin(phi[i]);
                const z = Math.cos(theta[i]);
                const sharpness = Math.min(4 * Math.exp(beta[i]), HALF_MAX);

                data[i * 4 + 0] = float2Half(x) | (float2Half(y) << 16);
                data[i * 4 + 1] = float2Half(z) | (float2Half(sharpness) << 16);
                data[i * 4 + 2] = float2Half(sbSoftplus(r[i])) | (float2Half(sbSoftplus(g[i])) << 16);
                data[i * 4 + 3] = float2Half(sbSoftplus(b[i]));
            }

            texture.unlock();
        }
    }
}

export { GSplatResource };
