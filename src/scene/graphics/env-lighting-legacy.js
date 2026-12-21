import { Debug } from '../../core/debug.js';
import {
    EnvLighting, createEnvLightingAtlas, createLightingSource, createSkyCubemapTexture, prefilterEnvLighting,
    reprojectLightingSource, reprojectSkyCubemap, skyCubemapSize
} from './env-lighting.js';

/**
 * @import { Texture } from '../../platform/graphics/texture.js'
 */

// The deprecated environment lighting API of engine V2, which featureLegacySky installs. Only the
// feature imports this module, so applications without the feature do not bundle it. The calls
// keep their V2 behaviour, and run the same steps as EnvLightingGenerator.

/**
 * @param {Texture} source - The cubemap, or the 2D texture in equirect format.
 * @param {number} [size] - The width and height of each face. Defaults to the size of a cubemap
 * source, or a quarter of the width of an equirect.
 * @returns {Texture} The RGBP skybox cubemap, without mipmaps.
 */
const generateSkyboxCubemap = (source, size) => {
    Debug.deprecated('EnvLighting.generateSkyboxCubemap is deprecated. Use EnvLightingGenerator.createSkyCubemap instead.');
    const result = createSkyCubemapTexture(source.device, size || skyCubemapSize(source), false);
    reprojectSkyCubemap(source, result);
    return result;
};

/**
 * @param {Texture} source - The cubemap, or the 2D texture in equirect format.
 * @param {{ target?: Texture, size?: number }} [options] - The target, or the size of a new one,
 * 128 by default.
 * @returns {Texture} The lighting source cubemap.
 */
const generateLightingSource = (source, options) => {
    Debug.deprecated('EnvLighting.generateLightingSource is deprecated. Use EnvLightingGenerator#lightingFromTexture instead, which keeps its own lighting source.');
    const result = options?.target || createLightingSource(source.device, options?.size || 128);
    reprojectLightingSource(source, result);
    return result;
};

/**
 * @param {Texture} source - The lighting source cubemap.
 * @param {{ target?: Texture, size?: number, numReflectionSamples?: number, numAmbientSamples?: number }} [options] - The
 * target, or the size of a new one, 512 by default, and the sample counts.
 * @returns {Texture} The atlas.
 */
const generateAtlas = (source, options) => {
    Debug.deprecated('EnvLighting.generateAtlas is deprecated. Use EnvLightingGenerator.createLighting instead, given the source.');
    const result = options?.target || createEnvLightingAtlas(source.device, options?.size || 512);
    prefilterEnvLighting(source, result, options);
    return result;
};

/**
 * Defines the deprecated calls of {@link EnvLighting}: generateSkyboxCubemap, generateLightingSource
 * and generateAtlas.
 * Defining them again replaces them with the same calls.
 *
 * @ignore
 */
const installLegacyEnvLighting = () => {
    EnvLighting.generateSkyboxCubemap = generateSkyboxCubemap;
    EnvLighting.generateLightingSource = generateLightingSource;
    EnvLighting.generateAtlas = generateAtlas;
};

export { installLegacyEnvLighting };
