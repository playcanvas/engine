import { shaderChunks } from '#chunks/shader';
import { FEATURE_CORE_CHUNKS } from './constants.js';
import { Feature } from './feature.js';

/**
 * The core shader chunks: the chunks of the common, lit and standard shaders, and of the engine's
 * internal shaders. The languages come from the platform package condition the engine is bundled
 * with: GLSL under `playcanvas-webgl`, WGSL under `playcanvas-webgpu`, and both without one.
 * {@link AppBase#init} installs it.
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
