import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { lightsCoreWebgl, lightsCoreWebgpu } from './feature-lights-core.js';

/**
 * {@link featureLightsBasic} on a WebGL device, with the shader chunks of WebGL only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureLightsBasicWebgl = /* #__PURE__ */ new Feature({
    requires: [lightsCoreWebgl]
});
DebugHelper.setName(featureLightsBasicWebgl, 'lightsBasic-webgl');

/**
 * {@link featureLightsBasic} on a WebGPU device, with the shader chunks of WebGPU only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureLightsBasicWebgpu = /* #__PURE__ */ new Feature({
    requires: [lightsCoreWebgpu]
});
DebugHelper.setName(featureLightsBasicWebgpu, 'lightsBasic-webgpu');

/**
 * Directional, omni and spot lights of the {@link LightComponent}, without shadows, area shapes
 * or clustering: the {@link LightComponentSystem}, and the shader chunks of lights for both WebGL
 * and WebGPU devices. Omni and spot lights use non-clustered lighting, on WebGL only, unless
 * {@link featureClusteredLights} is added too. Add it to {@link AppOptions#features} for lights
 * that cast no shadows, or add {@link featureLights}, which brings every light feature.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureLightsBasic];
 */
export const featureLightsBasic = /* #__PURE__ */ new Feature({
    requires: [featureLightsBasicWebgl, featureLightsBasicWebgpu]
});
DebugHelper.setName(featureLightsBasic, 'lightsBasic-all');
