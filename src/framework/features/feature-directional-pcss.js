import { directionalPcssChunks } from '#chunks/directional-pcss';
import { FEATURE_DIRECTIONAL_PCSS } from '../../scene/features/constants.js';
import { Feature } from '../../scene/features/feature.js';
import { directionalShadowsCore } from '../../scene/features/feature-directional-shadows-core.js';
import { lightsCore } from './feature-lights-core.js';

/**
 * PCSS shadows of directional lights: soft shadows whose penumbra widens with the distance from
 * the occluder, the `SHADOW_PCSS_32F` shadow type of directional lights. It brings the shadow
 * rendering of directional lights. Add it to {@link AppOptions#features} for directional lights
 * casting PCSS shadows, or add {@link featureDirectionalShadows}, which brings all directional
 * shadow types.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureDirectionalPcss];
 */
export const featureDirectionalPcss = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_DIRECTIONAL_PCSS,
    // #endif
    chunks: directionalPcssChunks,
    requires: [lightsCore, directionalShadowsCore]
});
