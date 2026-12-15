import { FEATURE_DIRECTIONAL_VSM } from '../../scene/features/constants.js';
import { Feature } from '../../scene/features/feature.js';
import { directionalShadowsCore } from '../../scene/features/feature-directional-shadows-core.js';
import { vsmCore } from '../../scene/features/feature-vsm-core.js';
import { lightsCore } from './feature-lights-core.js';

/**
 * VSM shadows of directional lights: shadows with soft, blurred edges, the `SHADOW_VSM_16F` and
 * `SHADOW_VSM_32F` shadow types of directional lights. It brings the shadow rendering of
 * directional lights. Add it to {@link AppOptions#features} for directional lights casting VSM
 * shadows, or add {@link featureDirectionalShadows}, which brings all directional shadow types.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureDirectionalVsm];
 */
export const featureDirectionalVsm = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_DIRECTIONAL_VSM,
    // #endif
    requires: [lightsCore, directionalShadowsCore, vsmCore]
});
