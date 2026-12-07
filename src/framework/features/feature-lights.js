import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { featureAreaLightsWebgl, featureAreaLightsWebgpu } from './feature-area-lights.js';
import { featureClusteredLightsWebgl, featureClusteredLightsWebgpu } from './feature-clustered-lights.js';
import { featureDirectionalShadowsWebgl, featureDirectionalShadowsWebgpu } from './feature-directional-shadows.js';
import { featureLightsBasicWebgl, featureLightsBasicWebgpu } from './feature-lights-basic.js';
import { featureLocalShadowsWebgl, featureLocalShadowsWebgpu } from './feature-local-shadows.js';

/**
 * {@link featureLights} on a WebGL device, with the shader chunks of WebGL only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureLightsWebgl = /* #__PURE__ */ new Feature({
    requires: [
        featureLightsBasicWebgl, featureDirectionalShadowsWebgl, featureLocalShadowsWebgl, featureAreaLightsWebgl,
        featureClusteredLightsWebgl
    ]
});
DebugHelper.setName(featureLightsWebgl, 'lights-webgl');

/**
 * {@link featureLights} on a WebGPU device, with the shader chunks of WebGPU only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureLightsWebgpu = /* #__PURE__ */ new Feature({
    requires: [
        featureLightsBasicWebgpu, featureDirectionalShadowsWebgpu, featureLocalShadowsWebgpu, featureAreaLightsWebgpu,
        featureClusteredLightsWebgpu
    ]
});
DebugHelper.setName(featureLightsWebgpu, 'lights-webgpu');

/**
 * Every feature of directional, omni and spot lights of the {@link LightComponent}:
 * {@link featureLightsBasic}, {@link featureDirectionalShadows}, {@link featureLocalShadows},
 * {@link featureAreaLights} and {@link featureClusteredLights}. Add it to
 * {@link AppOptions#features} to use light components, or add only the features of the lights an
 * application uses, such as all but {@link featureClusteredLights} for non-clustered lighting. The
 * lighting of the environment, such as the skybox and the ambient light, needs no feature.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureLights];
 */
export const featureLights = /* #__PURE__ */ new Feature({
    requires: [featureLightsWebgl, featureLightsWebgpu]
});
DebugHelper.setName(featureLights, 'lights-all');
