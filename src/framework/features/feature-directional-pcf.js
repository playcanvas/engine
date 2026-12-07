import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { directionalShadowsCoreWebgl, directionalShadowsCoreWebgpu } from '../../scene/features/feature-directional-shadows-core.js';
import { lightsCoreWebgl, lightsCoreWebgpu } from './feature-lights-core.js';

/**
 * {@link featureDirectionalPcf} on a WebGL device, with the shader chunks of WebGL only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureDirectionalPcfWebgl = /* #__PURE__ */ new Feature({
    requires: [lightsCoreWebgl, directionalShadowsCoreWebgl]
});
DebugHelper.setName(featureDirectionalPcfWebgl, 'directionalPcf-webgl');

/**
 * {@link featureDirectionalPcf} on a WebGPU device, with the shader chunks of WebGPU only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureDirectionalPcfWebgpu = /* #__PURE__ */ new Feature({
    requires: [lightsCoreWebgpu, directionalShadowsCoreWebgpu]
});
DebugHelper.setName(featureDirectionalPcfWebgpu, 'directionalPcf-webgpu');

/**
 * PCF shadows of directional lights: the shadow rendering of directional lights with cascades, and
 * the PCF filtering of their shadows, the `SHADOW_PCF1_*`, `SHADOW_PCF3_*` and `SHADOW_PCF5_*`
 * shadow types. Add it to {@link AppOptions#features} for directional lights casting PCF shadows,
 * or add {@link featureDirectionalShadows}, which brings all directional shadow types.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureDirectionalPcf];
 */
export const featureDirectionalPcf = /* #__PURE__ */ new Feature({
    requires: [featureDirectionalPcfWebgl, featureDirectionalPcfWebgpu]
});
DebugHelper.setName(featureDirectionalPcf, 'directionalPcf-all');
