import { shaderChunks } from '#chunks/shader';
import { shaderChunks as shaderChunksGlsl } from '../shader-lib/glsl/collections/shader-chunks-glsl.js';
import { shaderChunks as shaderChunksWgsl } from '../shader-lib/wgsl/collections/shader-chunks-wgsl.js';
import { FEATURE_CORE_CHUNKS, FEATURE_CORE_CHUNKS_WEBGL, FEATURE_CORE_CHUNKS_WEBGPU } from './constants.js';
import { Feature } from './feature.js';

/**
 * The core shader chunks: the chunks of the common, lit and standard shaders, and of the engine's
 * internal shaders. The languages come from the platform package condition the engine is bundled
 * with: GLSL under `playcanvas-webgl`, WGSL under `playcanvas-webgpu`, and both without one. The
 * {@link AppOptions} of the root entry point install it.
 *
 * @type {Feature}
 * @ignore
 */
export const featureCoreChunks = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_CORE_CHUNKS,
    // #endif
    chunks: shaderChunks
});

/**
 * The core shader chunks on a WebGL device, in GLSL only, whatever the package condition. The
 * AppOptions of the 'playcanvas/webgl' entry point install it.
 *
 * @type {Feature}
 * @ignore
 */
export const featureCoreChunksWebgl = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_CORE_CHUNKS_WEBGL,
    // #endif
    chunks: shaderChunksGlsl
});

/**
 * The core shader chunks on a WebGPU device, in WGSL only, whatever the package condition. The
 * AppOptions of the 'playcanvas/webgpu' entry point install it.
 *
 * @type {Feature}
 * @ignore
 */
export const featureCoreChunksWebgpu = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_CORE_CHUNKS_WEBGPU,
    // #endif
    chunks: shaderChunksWgsl
});
