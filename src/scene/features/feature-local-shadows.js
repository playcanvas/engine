import { DebugHelper } from '../../core/debug.js';
import { ShadowRendererLocal } from '../renderer/shadow-renderer-local.js';
import { localShadowChunksGLSL } from '../shader-lib/glsl/collections/local-shadow-chunks-glsl.js';
import { localShadowChunksWGSL } from '../shader-lib/wgsl/collections/local-shadow-chunks-wgsl.js';
import { FEATURE_LOCAL_SHADOWS } from './constants.js';
import { Feature } from './feature.js';
import { shadowsCoreWebgl, shadowsCoreWebgpu } from './feature-shadows-core.js';

// The engine code of the shadows of local (omni and spot) lights, installed once when a host installs the features of
// both devices.
const localShadowsCode = /* #__PURE__ */ new Feature({
    // creates the renderer of the shadows of local (omni and spot) lights on the renderer of
    // the host
    install: (host) => {
        const renderer = host.renderer;
        if (renderer?.shadowRenderer) {
            renderer._shadowRendererLocal = new ShadowRendererLocal(renderer, renderer.shadowRenderer);
        }
    }
});
DebugHelper.setName(localShadowsCode, FEATURE_LOCAL_SHADOWS);

/**
 * {@link featureLocalShadows} on a WebGL device, with the shader chunks of WebGL only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureLocalShadowsWebgl = /* #__PURE__ */ new Feature({
    chunks: localShadowChunksGLSL,
    // the shared shadow rendering of the same device, installed before the code that builds on it
    requires: [shadowsCoreWebgl, localShadowsCode]
});
DebugHelper.setName(featureLocalShadowsWebgl, 'localShadows-webgl');

/**
 * {@link featureLocalShadows} on a WebGPU device, with the shader chunks of WebGPU only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureLocalShadowsWebgpu = /* #__PURE__ */ new Feature({
    chunks: localShadowChunksWGSL,
    // the shared shadow rendering of the same device, installed before the code that builds on it
    requires: [shadowsCoreWebgpu, localShadowsCode]
});
DebugHelper.setName(featureLocalShadowsWebgpu, 'localShadows-webgpu');

/**
 * Shadows of local lights: the shadow rendering of omni and spot lights, in their shadow atlas
 * with clustered lighting. Add it to {@link AppOptions#features} for omni and spot lights casting
 * shadows.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureLocalShadows];
 */
export const featureLocalShadows = /* #__PURE__ */ new Feature({
    requires: [featureLocalShadowsWebgl, featureLocalShadowsWebgpu]
});
DebugHelper.setName(featureLocalShadows, 'localShadows-all');
