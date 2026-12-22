import { createApp } from './app.mjs';
import { featureAll } from '../src/framework/features/feature-all.js';
import { featureLegacySky } from '../src/framework/features/feature-legacy-sky.js';
import { installLegacyEnvLighting } from '../src/scene/graphics/env-lighting-legacy.js';
import { EnvLighting } from '../src/scene/graphics/env-lighting.js';

/**
 * @import { AppBase } from '../src/framework/app-base.js'
 */

/**
 * Installs the deprecated calls of EnvLighting for the tests of the current suite, and restores
 * them after it. A suite creating applications with featureLegacySky needs this, as the feature
 * installs the calls globally. The rest of the feature installs on its application only.
 */
export const useLegacySky = () => {
    let generateSkyboxCubemap;
    let generateLightingSource;
    let generateAtlas;

    before(function () {
        generateSkyboxCubemap = EnvLighting.generateSkyboxCubemap;
        generateLightingSource = EnvLighting.generateLightingSource;
        generateAtlas = EnvLighting.generateAtlas;
        installLegacyEnvLighting();
    });

    after(function () {
        EnvLighting.generateSkyboxCubemap = generateSkyboxCubemap;
        EnvLighting.generateLightingSource = generateLightingSource;
        EnvLighting.generateAtlas = generateAtlas;
    });
};

/**
 * Creates an application with every feature and featureLegacySky, in a suite calling
 * {@link useLegacySky}.
 *
 * @returns {AppBase} The application.
 */
export const createLegacySkyApp = () => createApp({ appOptions: { features: [featureAll, featureLegacySky] } });
