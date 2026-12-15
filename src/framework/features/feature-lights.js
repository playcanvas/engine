import { Feature } from '../../scene/features/feature.js';
import { featureClusteredLights } from './feature-clustered-lights.js';
import { featureDirectionalShadows } from './feature-directional-shadows.js';
import { featureLightsBasic } from './feature-lights-basic.js';
import { featureLocalShadows } from './feature-local-shadows.js';

/**
 * Every feature of directional, omni and spot lights of the {@link LightComponent}, with their
 * shadows: {@link featureLightsBasic}, {@link featureDirectionalShadows},
 * {@link featureLocalShadows} and {@link featureClusteredLights}. Add it to
 * {@link AppOptions#features} to use light components, or add only the features of the lights an
 * application uses, such as all but {@link featureClusteredLights} for non-clustered lighting.
 * Area lights, lights of rectangle, disk and sphere shapes, are not included, as their lookup
 * tables are large: add {@link featureAreaLights} too to use them. The lighting of the
 * environment, such as the skybox and the ambient light, needs no feature.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureLights];
 */
export const featureLights = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'lights-all',
    // #endif
    requires: [featureLightsBasic, featureDirectionalShadows, featureLocalShadows, featureClusteredLights]
});
