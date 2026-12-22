import { Debug } from '../../core/debug.js';
import { Vec4 } from '../../core/math/vec4.js';
import { Texture } from '../../platform/graphics/texture.js';
import { reprojectTexture } from './reproject-texture.js';
import {
    TEXTURETYPE_DEFAULT, TEXTURETYPE_RGBP as RGBA8_TYPE,
    TEXTUREPROJECTION_EQUIRECT,
    ADDRESS_CLAMP_TO_EDGE,
    PIXELFORMAT_RGBA8, PIXELFORMAT_RGBA16F, PIXELFORMAT_RGBA32F
} from '../../platform/graphics/constants.js';
import { DebugGraphics } from '../../platform/graphics/debug-graphics.js';

/**
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 */

// calculate the number of mipmap levels given texture dimensions
const calcLevels = (width, height = 0) => {
    return 1 + Math.floor(Math.log2(Math.max(width, height)));
};

const supportsFloat16 = (device) => {
    return device.textureHalfFloatRenderable;
};

const supportsFloat32 = (device) => {
    return device.textureFloatRenderable;
};

// lighting source should be stored HDR
const lightingSourcePixelFormat = (device) => {
    return supportsFloat16(device) ? PIXELFORMAT_RGBA16F :
        supportsFloat32(device) ? PIXELFORMAT_RGBA32F :
            PIXELFORMAT_RGBA8;
};

// runtime lighting can be RGBM
const lightingPixelFormat = (device) => {
    return PIXELFORMAT_RGBA8;
};

/**
 * The default width and height of each face of a sky cubemap made from a source: the size of a
 * cubemap source, and a quarter of the width of an equirect, about as sharp at the horizon.
 *
 * @param {Texture} source - The cubemap, or the 2D texture in equirect format.
 * @returns {number} The size.
 * @ignore
 */
const skyCubemapSize = (source) => {
    return source.cubemap ? source.width : Math.max(1, Math.floor(source.width / 4));
};

/**
 * Creates the cubemap a sky is drawn from. It is RGBP, or half float with mipmaps when asked for
 * and the device can render it. RGBP values cannot be averaged, so an RGBP cubemap has no
 * mipmaps; those of a half float cubemap are generated as it is rendered.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @param {number} size - The width and height of each face.
 * @param {boolean} halfFloat - Whether to use half float where the device can render it.
 * @returns {Texture} The cubemap.
 * @ignore
 */
const createSkyCubemapTexture = (device, size, halfFloat) => {
    const hdr = halfFloat && supportsFloat16(device);
    return new Texture(device, {
        name: 'skyCubemap',
        cubemap: true,
        width: size,
        height: size,
        format: hdr ? PIXELFORMAT_RGBA16F : PIXELFORMAT_RGBA8,
        type: hdr ? TEXTURETYPE_DEFAULT : RGBA8_TYPE,
        addressU: ADDRESS_CLAMP_TO_EDGE,
        addressV: ADDRESS_CLAMP_TO_EDGE,
        mipmaps: hdr
    });
};

/**
 * Reprojects a cubemap or an equirect texture into a sky cubemap. Each texel averages samples
 * over its footprint, so a source without mipmaps, such as a loaded .hdr, is filtered.
 *
 * @param {Texture} source - The cubemap, or the 2D texture in equirect format.
 * @param {Texture} target - The sky cubemap, see {@link createSkyCubemapTexture}.
 * @ignore
 */
const reprojectSkyCubemap = (source, target) => {
    const device = source.device;
    DebugGraphics.pushGpuMarker(device, 'genSkyCubemap');

    reprojectTexture(source, target, {
        numSamples: 1024
    });

    DebugGraphics.popGpuMarker(device);
};

/**
 * Creates the cubemap a source is reprojected into before it is prefiltered, stored as HDR where
 * the device can render it, with mipmaps, and otherwise as RGBP, without them.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @param {number} size - The width and height of each face.
 * @returns {Texture} The lighting source cubemap.
 * @ignore
 */
const createLightingSource = (device, size) => {
    const format = lightingSourcePixelFormat(device);
    return new Texture(device, {
        name: 'lighting-source',
        cubemap: true,
        width: size,
        height: size,
        format: format,
        type: format === PIXELFORMAT_RGBA8 ? RGBA8_TYPE : TEXTURETYPE_DEFAULT,
        addressU: ADDRESS_CLAMP_TO_EDGE,
        addressV: ADDRESS_CLAMP_TO_EDGE,

        // RGBP values cannot be averaged, mipmaps of them would darken the prefiltered lighting
        mipmaps: format !== PIXELFORMAT_RGBA8
    });
};

/**
 * Reprojects a cubemap or an equirect texture into a lighting source cubemap.
 *
 * @param {Texture} source - The cubemap, or the 2D texture in equirect format.
 * @param {Texture} target - The lighting source cubemap, see {@link createLightingSource}.
 * @ignore
 */
const reprojectLightingSource = (source, target) => {
    const device = source.device;
    DebugGraphics.pushGpuMarker(device, 'genLightingSource');

    // a source without mipmaps is filtered while it is reprojected
    reprojectTexture(source, target, {
        numSamples: source.mipmaps ? 1 : 1024
    });

    DebugGraphics.popGpuMarker(device);
};

/**
 * Creates a texture for environment lighting: a square 2D texture holding the atlas of prefiltered
 * reflections and ambient light, in the pixel format of runtime environment lighting.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @param {number} size - The width and height of the texture.
 * @returns {Texture} The texture.
 * @ignore
 */
const createEnvLightingAtlas = (device, size) => {
    const format = lightingPixelFormat(device);
    return new Texture(device, {
        name: 'envAtlas',
        width: size,
        height: size,
        format: format,
        type: format === PIXELFORMAT_RGBA8 ? RGBA8_TYPE : TEXTURETYPE_DEFAULT,
        projection: TEXTUREPROJECTION_EQUIRECT,
        addressU: ADDRESS_CLAMP_TO_EDGE,
        addressV: ADDRESS_CLAMP_TO_EDGE,
        mipmaps: false
    });
};

/**
 * Prefilters a lighting source cubemap into an environment lighting atlas: the reflections at
 * each roughness level, and the ambient light.
 *
 * @param {Texture} source - The lighting source cubemap, see {@link reprojectLightingSource}.
 * @param {Texture} target - The atlas, see {@link createEnvLightingAtlas}.
 * @param {object} [options] - The prefilter options.
 * @param {number} [options.numReflectionSamples] - The number of samples of the rough
 * reflections. Defaults to 1024.
 * @param {number} [options.numAmbientSamples] - The number of samples of the ambient light.
 * Defaults to 2048.
 * @param {string} [options.distribution] - The distribution of the rough reflections. Defaults to
 * 'ggx'.
 * @ignore
 */
const prefilterEnvLighting = (source, target, options) => {
    const device = source.device;

    DebugGraphics.pushGpuMarker(device, 'genAtlas');
    DebugGraphics.pushGpuMarker(device, 'mipmaps');

    const s = target.width / 512;

    // generate mipmaps
    const rect = new Vec4(0, 0, 512 * s, 256 * s);
    const levels = calcLevels(256) - calcLevels(4);
    for (let i = 0; i < levels; ++i) {
        reprojectTexture(source, target, {
            numSamples: 1,
            rect: rect,
            seamPixels: s
        });

        rect.x += rect.w;
        rect.y += rect.w;
        rect.z = Math.max(1, Math.floor(rect.z * 0.5));
        rect.w = Math.max(1, Math.floor(rect.w * 0.5));
    }

    DebugGraphics.popGpuMarker(device);
    DebugGraphics.pushGpuMarker(device, 'reflections');

    // generate blurry reflections
    rect.set(0, 256 * s, 256 * s, 128 * s);
    for (let i = 1; i < 7; ++i) {
        reprojectTexture(source, target, {
            numSamples: options?.numReflectionSamples || 1024,
            distribution: options?.distribution || 'ggx',
            specularPower: Math.max(1, 2048 >> (i * 2)),
            rect: rect,
            seamPixels: s
        });
        rect.y += rect.w;
        rect.z = Math.max(1, Math.floor(rect.z * 0.5));
        rect.w = Math.max(1, Math.floor(rect.w * 0.5));
    }

    DebugGraphics.popGpuMarker(device);
    DebugGraphics.pushGpuMarker(device, 'ambient');

    // generate ambient
    rect.set(128 * s, (256 + 128) * s, 64 * s, 32 * s);
    reprojectTexture(source, target, {
        numSamples: options?.numAmbientSamples || 2048,
        distribution: 'lambert',
        rect: rect,
        seamPixels: s
    });

    DebugGraphics.popGpuMarker(device);
    DebugGraphics.popGpuMarker(device);
};

/**
 * Helper functions to support prefiltering lighting data.
 *
 * @ignore
 */
class EnvLighting {
    /**
     * Generate a skybox cubemap in the correct pixel format from the source texture. Only defined
     * with featureLegacySky.
     *
     * @type {(source: Texture, size?: number) => Texture}
     * @deprecated Use {@link EnvLightingGenerator.createSkyCubemap}.
     */
    static generateSkyboxCubemap;

    /**
     * Create a texture in the format needed to precalculate lighting data. Only defined with
     * featureLegacySky.
     *
     * @type {(source: Texture, options?: { target?: Texture, size?: number }) => Texture}
     * @deprecated Use {@link EnvLightingGenerator#lightingFromTexture}, which keeps its own lighting
     * source.
     */
    static generateLightingSource;

    /**
     * Generate the environment lighting atlas containing prefiltered reflections and ambient. Only
     * defined with featureLegacySky.
     *
     * @type {(source: Texture, options?: { target?: Texture, size?: number, numReflectionSamples?: number, numAmbientSamples?: number }) => Texture}
     * @deprecated Use {@link EnvLightingGenerator.createLighting}, given a source, or
     * {@link EnvLightingGenerator#lightingFromTexture} with a target it creates.
     */
    static generateAtlas;
}

// #if _DEBUG
// The deprecated calls are only defined by featureLegacySky. Without it, debug builds define these
// stubs, which point at EnvLightingGenerator and at the feature. The feature replaces them.
EnvLighting.generateSkyboxCubemap = () => {
    Debug.errorOnce('EnvLighting.generateSkyboxCubemap is deprecated and removed. Use EnvLightingGenerator.createSkyCubemap instead. Or add featureLegacySky to AppOptions#features to keep using it.');
    return null;
};
EnvLighting.generateLightingSource = () => {
    Debug.errorOnce('EnvLighting.generateLightingSource is deprecated and removed. Use EnvLightingGenerator#lightingFromTexture instead, which keeps its own lighting source. Or add featureLegacySky to AppOptions#features to keep using it.');
    return null;
};
EnvLighting.generateAtlas = () => {
    Debug.errorOnce('EnvLighting.generateAtlas is deprecated and removed. Use EnvLightingGenerator.createLighting instead, given the source. Or add featureLegacySky to AppOptions#features to keep using it.');
    return null;
};
// #endif

export {
    EnvLighting,
    createEnvLightingAtlas,
    createLightingSource,
    createSkyCubemapTexture,
    prefilterEnvLighting,
    reprojectLightingSource,
    reprojectSkyCubemap,
    skyCubemapSize
};
