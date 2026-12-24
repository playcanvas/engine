import { backgroundCore } from '../../scene/features/feature-background-core.js';
import { Feature } from '../../scene/features/feature.js';
import { Debug } from '../../core/debug.js';
import { installLegacyEnvLighting } from '../../scene/graphics/env-lighting-legacy.js';
import { skyReplacement } from '../../scene/scene-legacy-hints.js';
import { installLegacySky } from '../../scene/scene-legacy.js';
import { FEATURE_LEGACY_SKY } from './constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 * @import { CubemapHandler } from '../handlers/cubemap.js'
 */

/**
 * The deprecated sky and environment API of engine V2, for applications not moved to the current
 * API yet:
 *
 * - The `envAtlas`, `skybox`, `skyboxIntensity`, `skyboxLuminance`, `skyboxMip`, `skyboxRotation`,
 * `skyboxHighlightMultiplier` and `sky` properties of {@link Scene}, and its `setSkybox` method.
 * {@link Scene#environment} and {@link Scene#background} replace them. They set both, and the last
 * one set is used.
 * - The `ambientLight` and `ambientLuminance` properties of {@link Scene}. A {@link ConstantSky} as
 * the sky of {@link Scene#environment} replaces them, and is what they set.
 * - The `setSkybox` method of {@link AppBase}, which an {@link ImageSky} made of the resources of the
 * cubemap asset replaces. It needs {@link featureCubemapAssets}.
 * - The `EnvLighting.generateSkyboxCubemap`, `EnvLighting.generateLightingSource` and
 * `EnvLighting.generateAtlas` calls, which {@link EnvLightingGenerator} replaces.
 *
 * The `ambientLight` differs from engine V2 in a few cases:
 *
 * - Shiny materials also reflect the color.
 * - It lights the scene only without a skybox. With one, particles are lit by the skybox instead,
 * and materials with `useSkybox` set to false or with their own `cubeMap` or `sphereMap` get no
 * ambient light, nor does a scene with a `skybox` and no `envAtlas`.
 * - Materials with `useSkybox` set to false get no ambient light without a skybox either.
 * - It shares its brightness with the skybox: `skyboxIntensity` applies to it as well, and the last
 * one set of `ambientLuminance` and `skyboxLuminance` is used.
 *
 * To light a material by a color regardless of the scene, set its {@link StandardMaterial#environment}
 * to an {@link Environment} with a {@link ConstantSky}.
 *
 * Add it to {@link AppOptions#features} while an application moves to the current API.
 * {@link featureLegacy} brings it, with the other deprecated APIs. {@link featureAll} does not.
 * Debug builds report each use of a deprecated property or call. It draws the sky as engine V2 did,
 * as {@link featureBackground} does.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureAll, featureLegacySky];
 */
export const featureLegacySky = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_LEGACY_SKY,
    // #endif
    requires: [backgroundCore],
    install: (host) => {
        const app = /** @type {AppBase} */ (host);

        // the deprecated calls of EnvLighting are global, and installing them again replaces them
        // with the same
        installLegacyEnvLighting();

        installLegacySky(app.scene);

        app.setSkybox = (asset) => {
            Debug.deprecated(`AppBase#setSkybox is deprecated. ${skyReplacement('setSkyboxAsset')}`);
            const cubemapHandler = /** @type {CubemapHandler|undefined} */ (app.loader.getHandler('cubemap'));
            Debug.assert(cubemapHandler, 'AppBase#setSkybox needs featureCubemapAssets, listed in AppOptions#features.');
            cubemapHandler?.skyboxFollower?.follow(asset);
        };
    }
});
