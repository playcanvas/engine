import { Debug, DebugHelper } from '../../core/debug.js';
import { random } from '../../core/math/random.js';
import { Vec3 } from '../../core/math/vec3.js';
import {
    FILTER_NEAREST,
    RENDERTARGET_ORIGIN_BOTTOM,
    TEXTUREPROJECTION_OCTAHEDRAL, TEXTUREPROJECTION_CUBE,
    SEMANTIC_POSITION,
    MIPMAPFILTER_NONE,
    PIXELFORMAT_RGBA32F
} from '../../platform/graphics/constants.js';
import { DebugGraphics } from '../../platform/graphics/debug-graphics.js';
import { DeviceCache } from '../../platform/graphics/device-cache.js';
import { RenderTarget } from '../../platform/graphics/render-target.js';
import { Texture } from '../../platform/graphics/texture.js';
import { ChunkUtils } from '../shader-lib/chunk-utils.js';
import { getProgramLibrary } from '../shader-lib/get-program-library.js';
import { ShaderUtils } from '../shader-lib/shader-utils.js';
import { BlendState } from '../../platform/graphics/blend-state.js';
import { drawQuadWithShader } from './quad-render-utils.js';

/**
 * @import { Vec4 } from '../../core/math/vec4.js'
 */

const getProjectionName = (projection) => {
    switch (projection) {
        case TEXTUREPROJECTION_CUBE:
            return 'Cubemap';
        case TEXTUREPROJECTION_OCTAHEDRAL:
            return 'Octahedral';
        default: // for anything else, assume equirect
            return 'Equirect';
    }
};

// width of the textures storing the samples, one sample per texel
const SAMPLES_TEX_WIDTH = 512;

// generate a vector on the hemisphere with constant distribution.
// function kept because it's useful for debugging
// vec3 hemisphereSampleUniform(vec2 uv) {
//     float phi = uv.y * 2.0 * PI;
//     float cosTheta = 1.0 - uv.x;
//     float sinTheta = sqrt(1.0 - cosTheta * cosTheta);
//     return vec3(cos(phi) * sinTheta, sin(phi) * sinTheta, cosTheta);
// }

// generate a vector on the hemisphere with phong reflection distribution
const hemisphereSamplePhong = (dstVec, x, y, specularPower) => {
    const phi = y * 2 * Math.PI;
    const cosTheta = Math.pow(1 - x, 1 / (specularPower + 1));
    const sinTheta = Math.sqrt(1 - cosTheta * cosTheta);
    dstVec.set(Math.cos(phi) * sinTheta, Math.sin(phi) * sinTheta, cosTheta).normalize();
};

// generate a vector on the hemisphere with lambert distribution
const hemisphereSampleLambert = (dstVec, x, y) => {
    const phi = y * 2 * Math.PI;
    const cosTheta = Math.sqrt(1 - x);
    const sinTheta = Math.sqrt(x);
    dstVec.set(Math.cos(phi) * sinTheta, Math.sin(phi) * sinTheta, cosTheta).normalize();
};

// generate a vector on the hemisphere with GGX distribution.
// a is linear roughness^2
const hemisphereSampleGGX = (dstVec, x, y, a) => {
    const phi = y * 2 * Math.PI;
    const cosTheta = Math.sqrt((1 - x) / (1 + (a * a - 1) * x));
    const sinTheta = Math.sqrt(1 - cosTheta * cosTheta);
    dstVec.set(Math.cos(phi) * sinTheta, Math.sin(phi) * sinTheta, cosTheta).normalize();
};

const D_GGX = (NoH, linearRoughness) => {
    const a = NoH * linearRoughness;
    const k = linearRoughness / (1.0 - NoH * NoH + a * a);
    return k * k * (1 / Math.PI);
};

// generate precomputed samples for phong reflections of the given power
const generatePhongSamples = (numSamples, specularPower) => {
    const H = new Vec3();
    const result = [];

    for (let i = 0; i < numSamples; ++i) {
        hemisphereSamplePhong(H, i / numSamples, random.radicalInverse(i), specularPower);
        result.push(H.x, H.y, H.z, 0);
    }

    return result;
};

// generate precomputed samples for lambert convolution
const generateLambertSamples = (numSamples, sourceTotalPixels) => {
    const pixelsPerSample = sourceTotalPixels / numSamples;

    const H = new Vec3();
    const result = [];

    for (let i = 0; i < numSamples; ++i) {
        hemisphereSampleLambert(H, i / numSamples, random.radicalInverse(i));
        const pdf = H.z / Math.PI;
        const mipLevel = 0.5 * Math.log2(pixelsPerSample / pdf);
        result.push(H.x, H.y, H.z, mipLevel);
    }

    return result;
};

// generate a table storing the number of samples required to get 'numSamples'
// valid samples for the given specularPower.
/* eslint-disable no-unused-vars */
const calculateRequiredSamplesGGX = () => {
    const countValidSamplesGGX = (numSamples, specularPower) => {
        const roughness = 1 - Math.log2(specularPower) / 11.0;
        const a = roughness * roughness;
        const H = new Vec3();
        const L = new Vec3();
        const N = new Vec3(0, 0, 1);

        let validSamples = 0;
        for (let i = 0; i < numSamples; ++i) {
            hemisphereSampleGGX(H, i / numSamples, random.radicalInverse(i), a);

            const NoH = H.z;                                    // since N is (0, 0, 1)
            L.set(H.x, H.y, H.z).mulScalar(2 * NoH).sub(N);

            validSamples += L.z > 0 ? 1 : 0;
        }

        return validSamples;
    };

    const numSamples = [1024, 128, 32, 16];
    const specularPowers = [512, 128, 32, 8, 2];

    const requiredTable = {};
    numSamples.forEach((numSamples) => {
        const table = { };
        specularPowers.forEach((specularPower) => {
            let requiredSamples = numSamples;
            while (countValidSamplesGGX(requiredSamples, specularPower) < numSamples) {
                requiredSamples++;
            }
            table[specularPower] = requiredSamples;
        });
        requiredTable[numSamples] = table;
    });

    return requiredTable;
};

// print to the console the required samples table for GGX reflection convolution
// console.log(calculateRequiredSamplesGGX());

// this is a table with pre-calculated number of samples required for GGX.
// the table is generated by calculateRequiredSamplesGGX()
// the table is organized by [numSamples][specularPower]
//
// we use a repeatable pseudo-random sequence of numbers when generating samples
// for use in prefiltering GGX reflections. however not all the random samples
// will be valid. this is because some resulting reflection vectors will be below
// the hemisphere. this is especially apparent when calculating vectors for the
// higher roughnesses. (since vectors are more wild, more of them are invalid).
// for example, specularPower 2 results in half the generated vectors being
// invalid. (meaning the GPU would spend half the time on vectors that don't
// contribute to the final result).
//
// calculating how many samples are required to generate 'n' valid samples is a
// slow operation, so this table stores the pre-calculated numbers of samples
// required for the sets of (numSamples, specularPowers) pairs we expect to
// encounter at runtime.
const requiredSamplesGGX = {
    '16': {
        '2': 26,
        '8': 20,
        '32': 17,
        '128': 16,
        '512': 16
    },
    '32': {
        '2': 53,
        '8': 40,
        '32': 34,
        '128': 32,
        '512': 32
    },
    '128': {
        '2': 214,
        '8': 163,
        '32': 139,
        '128': 130,
        '512': 128
    },
    '1024': {
        '2': 1722,
        '8': 1310,
        '32': 1114,
        '128': 1041,
        '512': 1025
    }
};

// get the number of random samples required to generate numSamples valid samples.
const getRequiredSamplesGGX = (numSamples, specularPower) => {
    const table = requiredSamplesGGX[numSamples];
    return (table && table[specularPower]) || numSamples;
};

// generate precomputed GGX samples. Fewer than numSamples are returned when requiredSamplesGGX has
// no entry for the parameters, as the invalid ones are left out
const generateGGXSamples = (numSamples, specularPower, sourceTotalPixels) => {
    const pixelsPerSample = sourceTotalPixels / numSamples;
    const roughness = 1 - Math.log2(specularPower) / 11.0;
    const a = roughness * roughness;
    const H = new Vec3();
    const L = new Vec3();
    const N = new Vec3(0, 0, 1);
    const result = [];

    const requiredSamples = getRequiredSamplesGGX(numSamples, specularPower);

    for (let i = 0; i < requiredSamples; ++i) {
        hemisphereSampleGGX(H, i / requiredSamples, random.radicalInverse(i), a);

        const NoH = H.z;                                    // since N is (0, 0, 1)
        L.set(H.x, H.y, H.z).mulScalar(2 * NoH).sub(N);

        if (L.z > 0) {
            const pdf = D_GGX(Math.min(1, NoH), a) / 4 + 0.001;
            const mipLevel = 0.5 * Math.log2(pixelsPerSample / pdf);
            result.push(L.x, L.y, L.z, mipLevel);
        }
    }

    return result;
};

// create a texture storing the samples. It is only read by texel, without filtering, which is
// supported for float textures on all devices
const createSamplesTex = (device, name, samples) => {
    const height = Math.ceil(samples.length / 4 / SAMPLES_TEX_WIDTH);
    const data = new Float32Array(SAMPLES_TEX_WIDTH * height * 4);
    data.set(samples);
    return new Texture(device, {
        name: name,
        width: SAMPLES_TEX_WIDTH,
        height: height,
        format: PIXELFORMAT_RGBA32F,
        mipmaps: false,
        minFilter: FILTER_NEAREST,
        magFilter: FILTER_NEAREST,
        levels: [data]
    });
};

// simple cache storing key->value
// missFunc is called if the key is not present
class SimpleCache {
    constructor(destroyContent = true) {
        this.destroyContent = destroyContent;
    }

    map = new Map();

    destroy() {
        if (this.destroyContent) {
            this.map.forEach((value, key) => {
                value.destroy();
            });
        }
    }

    get(key, missFunc) {
        if (!this.map.has(key)) {
            const result = missFunc();
            this.map.set(key, result);
            return result;
        }
        return this.map.get(key);
    }
}

// cache, used to store samples. we store these separately from textures since multiple
// devices can use the same set of samples.
const samplesCache = new SimpleCache(false);

// cache, storing samples stored in textures, those are per device
const deviceCache = new DeviceCache();

// returns the texture storing the samples, and their count
const getCachedSamples = (device, key, getSamplesFnc) => {
    const cache = deviceCache.get(device, () => {
        return new SimpleCache();
    });

    const samples = samplesCache.get(key, getSamplesFnc);
    return {
        texture: cache.get(key, () => createSamplesTex(device, key, samples)),
        count: samples.length / 4
    };
};

const getLambertSamples = (device, numSamples, sourceTotalPixels) => {
    const key = `lambert-samples-${numSamples}-${sourceTotalPixels}`;
    return getCachedSamples(device, key, () => {
        return generateLambertSamples(numSamples, sourceTotalPixels);
    });
};

const getPhongSamples = (device, numSamples, specularPower) => {
    const key = `phong-samples-${numSamples}-${specularPower}`;
    return getCachedSamples(device, key, () => {
        return generatePhongSamples(numSamples, specularPower);
    });
};

const getGGXSamples = (device, numSamples, specularPower, sourceTotalPixels) => {
    const key = `ggx-samples-${numSamples}-${specularPower}-${sourceTotalPixels}`;
    return getCachedSamples(device, key, () => {
        return generateGGXSamples(numSamples, specularPower, sourceTotalPixels);
    });
};

/**
 * This function reprojects textures between cubemap, equirectangular and octahedral formats. The
 * function can read and write textures with pixel data in RGBE, RGBM, linear and sRGB formats.
 * When specularPower is specified it will perform a phong-weighted convolution of the source (for
 * generating a gloss maps).
 *
 * @param {Texture} source - The source texture.
 * @param {Texture} target - The target texture.
 * @param {object} [options] - The options object.
 * @param {number} [options.specularPower] - Optional specular power. When specular power is
 * specified, the source is convolved by a phong-weighted kernel raised to the specified power.
 * Otherwise the function performs a standard resample.
 * @param {number} [options.numSamples] - Optional number of samples (default is 1024).
 * @param {number} [options.face] - Optional cubemap face to update (default is update all faces).
 * @param {string} [options.distribution] - Specify convolution distribution - 'none', 'lambert',
 * 'phong', 'ggx'. Default depends on specularPower.
 * @param {Vec4} [options.rect] - Optional viewport rectangle.
 * @param {number} [options.seamPixels] - Optional number of seam pixels to render
 * @returns {boolean} True if the reprojection was applied and false otherwise (e.g. if rect is empty)
 * @category Graphics
 */
function reprojectTexture(source, target, options = {}) {
    Debug.assert(source instanceof Texture && target instanceof Texture, 'source and target must be textures');

    // calculate inner width and height
    const seamPixels = options.seamPixels ?? 0;
    const innerWidth = (options.rect?.z ?? target.width) - seamPixels * 2;
    const innerHeight = (options.rect?.w ?? target.height) - seamPixels * 2;
    if (innerWidth < 1 || innerHeight < 1) {
        // early out if inner space is empty
        return false;
    }

    // table of distribution -> function name
    const funcNames = {
        'none': 'reproject',
        'lambert': 'prefilterSamplesUnweighted',
        'phong': 'prefilterSamplesUnweighted',
        'ggx': 'prefilterSamples'
    };

    // extract options
    const specularPower = options.hasOwnProperty('specularPower') ? options.specularPower : 1;
    const face = options.hasOwnProperty('face') ? options.face : null;
    const distribution = options.hasOwnProperty('distribution') ? options.distribution : (specularPower === 1) ? 'none' : 'phong';

    const processFunc = funcNames[distribution] || 'reproject';
    const prefilterSamples = processFunc.startsWith('prefilterSamples');
    const decodeFunc = ChunkUtils.decodeFunc(source.encoding);
    const encodeFunc = ChunkUtils.encodeFunc(target.encoding);
    const sourceFunc = `sample${getProjectionName(source.projection)}`;
    const targetFunc = `getDirection${getProjectionName(target.projection)}`;
    const numSamples = options.hasOwnProperty('numSamples') ? options.numSamples : 1024;

    // generate unique shader key. The number of samples is a uniform when filtering
    const shaderKey = `ReprojectShader:${processFunc}_${decodeFunc}_${encodeFunc}_${sourceFunc}_${targetFunc}${prefilterSamples ? '' : `_${numSamples}`}`;

    const device = source.device;

    let shader = getProgramLibrary(device).getCachedShader(shaderKey);
    if (!shader) {
        const defines = new Map();
        if (prefilterSamples) {
            defines.set('USE_SAMPLES_TEX', '');
            defines.set('{SAMPLES_TEX_WIDTH}', SAMPLES_TEX_WIDTH);
        }
        if (source.cubemap) defines.set('CUBEMAP_SOURCE', '');
        defines.set('{PROCESS_FUNC}', processFunc);
        defines.set('{DECODE_FUNC}', decodeFunc);
        defines.set('{ENCODE_FUNC}', encodeFunc);
        defines.set('{SOURCE_FUNC}', sourceFunc);
        defines.set('{TARGET_FUNC}', targetFunc);
        defines.set('{NUM_SAMPLES}', numSamples);
        defines.set('{NUM_SAMPLES_SQRT}', Math.round(Math.sqrt(numSamples)).toFixed(1));

        shader = ShaderUtils.createShader(device, {
            uniqueName: shaderKey,
            attributes: { vertex_position: SEMANTIC_POSITION },
            vertexChunk: 'reprojectVS',
            fragmentChunk: 'reprojectPS',
            fragmentDefines: defines
        });
    }

    DebugGraphics.pushGpuMarker(device, 'ReprojectTexture');

    // render state
    // TODO: set up other render state here to expected state
    device.setBlendState(BlendState.NOBLEND);

    const constantSource = device.scope.resolve(source.cubemap ? 'sourceCube' : 'sourceTex');
    Debug.assert(constantSource);
    constantSource.setValue(source);

    const constantParams = device.scope.resolve('params');

    const uvModParam = device.scope.resolve('uvMod');
    if (seamPixels > 0) {
        uvModParam.setValue([
            (innerWidth + seamPixels * 2) / innerWidth,
            (innerHeight + seamPixels * 2) / innerHeight,
            -seamPixels / innerWidth,
            -seamPixels / innerHeight
        ]);
    } else {
        uvModParam.setValue([1, 1, 0, 0]);
    }

    const params = [
        0,
        target.width * target.height * (target.cubemap ? 6 : 1),
        source.width * source.height * (source.cubemap ? 6 : 1)
    ];

    if (prefilterSamples) {
        // set or generate the pre-calculated samples data
        const sourceTotalPixels = source.width * source.height * (source.cubemap ? 6 : 1);
        const samples =
            (distribution === 'ggx') ? getGGXSamples(device, numSamples, specularPower, sourceTotalPixels) :
                ((distribution === 'lambert') ? getLambertSamples(device, numSamples, sourceTotalPixels) :
                    getPhongSamples(device, numSamples, specularPower));
        device.scope.resolve('samplesTex').setValue(samples.texture);
        device.scope.resolve('samplesCount').setValue(samples.count);
    }

    // the faces are rendered without generating the mipmaps, which are generated once after them,
    // as WebGL generates the mipmaps of all faces of a cubemap each time
    for (let f = 0; f < (target.cubemap ? 6 : 1); f++) {
        if (face === null || f === face) {
            const renderTarget = new RenderTarget({
                colorBuffer: target,
                face: f,
                mipLevel: 0,
                depth: false,
                origin: RENDERTARGET_ORIGIN_BOTTOM
            });
            DebugHelper.setName(renderTarget, {
                none: 'Reproject',
                phong: 'PrefilterPhong',
                ggx: 'PrefilterGGX',
                lambert: 'PrefilterLambert'
            }[distribution] ?? 'Reproject');
            params[0] = f;
            constantParams.setValue(params);

            drawQuadWithShader(device, renderTarget, shader, options?.rect, undefined, renderTarget.name);

            renderTarget.destroy();
        }
    }

    if (target.mipmaps && target.mipmapFilter !== MIPMAPFILTER_NONE) {
        target.generateMipmaps(target.cubemap && face !== null ? { face } : undefined);
    }

    DebugGraphics.popGpuMarker(device);

    return true;
}

export { reprojectTexture };
