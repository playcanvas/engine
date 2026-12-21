import { featureLegacySky } from '../src/framework/features/feature-legacy-sky.js';
import { EnvLighting } from '../src/scene/graphics/env-lighting.js';

/**
 * Installs featureLegacySky for the tests of the current suite, and restores the deprecated calls
 * of EnvLighting after them, as the feature installs globally.
 */
export const useLegacySky = () => {
    let generateSkyboxCubemap;
    let generateLightingSource;
    let generateAtlas;

    before(function () {
        generateSkyboxCubemap = EnvLighting.generateSkyboxCubemap;
        generateLightingSource = EnvLighting.generateLightingSource;
        generateAtlas = EnvLighting.generateAtlas;
        featureLegacySky.install();
    });

    after(function () {
        EnvLighting.generateSkyboxCubemap = generateSkyboxCubemap;
        EnvLighting.generateLightingSource = generateLightingSource;
        EnvLighting.generateAtlas = generateAtlas;
    });
};
