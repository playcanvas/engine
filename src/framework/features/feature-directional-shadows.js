import { Feature } from '../../scene/features/feature.js';
import { featureDirectionalPcf } from './feature-directional-pcf.js';
import { featureDirectionalPcss } from './feature-directional-pcss.js';
import { featureDirectionalVsm } from './feature-directional-vsm.js';

/**
 * Shadows of directional lights: the shadow rendering of directional lights, with all their shadow
 * types. It brings the feature of each type: {@link featureDirectionalPcf},
 * {@link featureDirectionalPcss} and {@link featureDirectionalVsm}. Add it to
 * {@link AppOptions#features} for directional lights casting shadows, or list the features of
 * only the shadow types an application uses.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureDirectionalShadows];
 */
export const featureDirectionalShadows = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'directionalShadows-all',
    // #endif
    requires: [featureDirectionalPcf, featureDirectionalPcss, featureDirectionalVsm]
});
