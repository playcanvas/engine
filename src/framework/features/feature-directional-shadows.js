import { Feature } from '../../scene/features/feature.js';
import { featureDirectionalPcfWebgl, featureDirectionalPcfWebgpu } from './feature-directional-pcf.js';
import { featureDirectionalPcssWebgl, featureDirectionalPcssWebgpu } from './feature-directional-pcss.js';
import { featureDirectionalVsmWebgl, featureDirectionalVsmWebgpu } from './feature-directional-vsm.js';

/**
 * {@link featureDirectionalShadows} on a WebGL device, with the shader chunks of WebGL only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureDirectionalShadowsWebgl = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'directionalShadows-webgl',
    // #endif
    requires: [featureDirectionalPcfWebgl, featureDirectionalPcssWebgl, featureDirectionalVsmWebgl]
});

/**
 * {@link featureDirectionalShadows} on a WebGPU device, with the shader chunks of WebGPU only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureDirectionalShadowsWebgpu = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'directionalShadows-webgpu',
    // #endif
    requires: [featureDirectionalPcfWebgpu, featureDirectionalPcssWebgpu, featureDirectionalVsmWebgpu]
});

/**
 * Shadows of directional lights: the shadow rendering of directional lights, with all their shadow
 * types. It brings the feature of each type: {@link featureDirectionalPcf},
 * {@link featureDirectionalPcss} and {@link featureDirectionalVsm}. Add it to {@link AppOptions#features} for directional lights
 * casting shadows, or list the features of only the shadow types an application uses.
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
    requires: [featureDirectionalShadowsWebgl, featureDirectionalShadowsWebgpu]
});
