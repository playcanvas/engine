import { directionalPcssChunksGLSL } from '../../scene/shader-lib/glsl/collections/directional-pcss-chunks-glsl.js';
import { directionalPcssChunksWGSL } from '../../scene/shader-lib/wgsl/collections/directional-pcss-chunks-wgsl.js';
import { FEATURE_DIRECTIONAL_PCSS } from '../../scene/features/constants.js';
import { Feature } from '../../scene/features/feature.js';
import { directionalShadowsCoreWebgl, directionalShadowsCoreWebgpu } from '../../scene/features/feature-directional-shadows-core.js';
import { lightsCoreWebgl, lightsCoreWebgpu } from './feature-lights-core.js';

// The device independent part of the PCSS shadows of directional lights, shared by the feature
// of each device, which carries the name the asserts ask for.
const directionalPcssCode = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_DIRECTIONAL_PCSS
    // #endif
});

/**
 * {@link featureDirectionalPcss} on a WebGL device, with the shader chunks of WebGL only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureDirectionalPcssWebgl = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'directionalPcss-webgl',
    // #endif
    chunks: directionalPcssChunksGLSL,
    requires: [lightsCoreWebgl, directionalShadowsCoreWebgl, directionalPcssCode]
});

/**
 * {@link featureDirectionalPcss} on a WebGPU device, with the shader chunks of WebGPU only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureDirectionalPcssWebgpu = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'directionalPcss-webgpu',
    // #endif
    chunks: directionalPcssChunksWGSL,
    requires: [lightsCoreWebgpu, directionalShadowsCoreWebgpu, directionalPcssCode]
});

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
    name: 'directionalPcss-all',
    // #endif
    requires: [featureDirectionalPcssWebgl, featureDirectionalPcssWebgpu]
});
