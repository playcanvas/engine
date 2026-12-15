import { Feature } from '../../scene/features/feature.js';
import { lightsCore } from './feature-lights-core.js';

/**
 * Directional, omni and spot lights of the {@link LightComponent}, without shadows, area shapes
 * or clustering: the {@link LightComponentSystem}, and the shader chunks of lights. Omni and spot
 * lights use non-clustered lighting, on WebGL only, unless {@link featureClusteredLights} is added
 * too. Add it to {@link AppOptions#features} for lights that cast no shadows, or add
 * {@link featureLights}, which brings every light feature.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureLightsBasic];
 */
export const featureLightsBasic = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'lightsBasic-all',
    // #endif
    requires: [lightsCore]
});
