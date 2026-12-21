import { backgroundCore } from '../../scene/features/feature-background-core.js';
import { Feature } from '../../scene/features/feature.js';
import { installLegacyEnvLighting } from '../../scene/graphics/env-lighting-legacy.js';
import { FEATURE_LEGACY_SKY } from './constants.js';

/**
 * The deprecated sky and environment API of engine V2, for applications not moved to the current
 * API yet: the `EnvLighting.generateSkyboxCubemap`, `EnvLighting.generateLightingSource` and
 * `EnvLighting.generateAtlas` calls, which {@link EnvLightingGenerator} replaces. Add it to {@link AppOptions#features} while an
 * application moves to the current API. {@link featureLegacy} brings it, with the other deprecated
 * APIs. {@link featureAll} does not. Debug builds report each use of a deprecated call. It draws
 * the sky as engine V2 did, as {@link featureBackground} does.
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
    // defines the deprecated calls of EnvLighting. They are global, and installing them again
    // replaces them with the same.
    install: () => {
        installLegacyEnvLighting();
    }
});
