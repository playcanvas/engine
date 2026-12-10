import { ShadowRendererDirectional } from '../renderer/shadow-renderer-directional.js';
import { directionalShadowChunksGLSL } from '../shader-lib/glsl/collections/directional-shadow-chunks-glsl.js';
import { directionalShadowChunksWGSL } from '../shader-lib/wgsl/collections/directional-shadow-chunks-wgsl.js';
import { FEATURE_DIRECTIONAL_SHADOWS } from './constants.js';
import { Feature } from './feature.js';
import { shadowsCoreWebgl, shadowsCoreWebgpu } from './feature-shadows-core.js';

// The engine code of the shadows of directional lights, installed once when a host installs the
// features of both devices.
const directionalShadowsCode = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_DIRECTIONAL_SHADOWS,
    // #endif
    // creates the renderer of the shadows of directional lights on the renderer of the host
    install: (host) => {
        const renderer = host.renderer;
        if (renderer?.shadowRenderer) {
            renderer._shadowRendererDirectional = new ShadowRendererDirectional(renderer, renderer.shadowRenderer);
        }
    }
});

/**
 * The shadow rendering of directional lights on a WebGL device, with its cascades and PCF
 * filtering, shared by the features of the directional shadow types.
 *
 * @type {Feature}
 * @ignore
 */
export const directionalShadowsCoreWebgl = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'directionalShadowsCore-webgl',
    // #endif
    chunks: directionalShadowChunksGLSL,
    // the shared shadow rendering of the same device, installed before the code that builds on it
    requires: [shadowsCoreWebgl, directionalShadowsCode]
});

/**
 * The shadow rendering of directional lights on a WebGPU device, with its cascades and PCF
 * filtering, shared by the features of the directional shadow types.
 *
 * @type {Feature}
 * @ignore
 */
export const directionalShadowsCoreWebgpu = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'directionalShadowsCore-webgpu',
    // #endif
    chunks: directionalShadowChunksWGSL,
    // the shared shadow rendering of the same device, installed before the code that builds on it
    requires: [shadowsCoreWebgpu, directionalShadowsCode]
});
