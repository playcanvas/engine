import { DebugHelper } from '../../core/debug.js';
import { FEATURE_DIRECTIONAL_VSM } from '../../scene/features/constants.js';
import { Feature } from '../../scene/features/feature.js';
import { directionalShadowsCoreWebgl, directionalShadowsCoreWebgpu } from '../../scene/features/feature-directional-shadows-core.js';
import { vsmCoreWebgl, vsmCoreWebgpu } from '../../scene/features/feature-vsm-core.js';
import { lightsCoreWebgl, lightsCoreWebgpu } from './feature-lights-core.js';

// The device independent part of the VSM shadows of directional lights, shared by the feature of
// each device, which carries the name the asserts ask for.
const directionalVsmCode = /* #__PURE__ */ new Feature({});
DebugHelper.setName(directionalVsmCode, FEATURE_DIRECTIONAL_VSM);

/**
 * {@link featureDirectionalVsm} on a WebGL device, with the shader chunks of WebGL only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureDirectionalVsmWebgl = /* #__PURE__ */ new Feature({
    requires: [lightsCoreWebgl, directionalShadowsCoreWebgl, vsmCoreWebgl, directionalVsmCode]
});
DebugHelper.setName(featureDirectionalVsmWebgl, 'directionalVsm-webgl');

/**
 * {@link featureDirectionalVsm} on a WebGPU device, with the shader chunks of WebGPU only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureDirectionalVsmWebgpu = /* #__PURE__ */ new Feature({
    requires: [lightsCoreWebgpu, directionalShadowsCoreWebgpu, vsmCoreWebgpu, directionalVsmCode]
});
DebugHelper.setName(featureDirectionalVsmWebgpu, 'directionalVsm-webgpu');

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
    requires: [featureDirectionalVsmWebgl, featureDirectionalVsmWebgpu]
});
DebugHelper.setName(featureDirectionalVsm, 'directionalVsm-all');
