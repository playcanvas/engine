import { FEATURE_CLUSTERED_LIGHTS } from '../../scene/features/constants.js';
import { Feature } from '../../scene/features/feature.js';
import { LightTextureAtlas } from '../../scene/lighting/light-texture-atlas.js';
import { FramePassUpdateClustered } from '../../scene/renderer/frame-pass-update-clustered.js';
import { WorldClustersAllocator } from '../../scene/renderer/world-clusters-allocator.js';
import { clusteredLightChunksGLSL } from '../../scene/shader-lib/glsl/collections/clustered-light-chunks-glsl.js';
import { clusteredLightChunksWGSL } from '../../scene/shader-lib/wgsl/collections/clustered-light-chunks-wgsl.js';
import { lightsCoreWebgl, lightsCoreWebgpu } from './feature-lights-core.js';

// The engine code of clustered lighting, installed once when a host installs the features of both
// devices.
const clusteredLightsCode = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_CLUSTERED_LIGHTS,
    // #endif
    // creates the clustered lighting on the renderer of the host: the light clusters, the atlas of
    // the shadows and cookies of clustered lights, and the pass updating them each frame, and
    // enables clustered lighting on its scene
    install: (host) => {
        const renderer = host.renderer;
        if (!renderer) {
            return;
        }

        const device = host.graphicsDevice;
        renderer.worldClustersAllocator = new WorldClustersAllocator(device);
        renderer.lightTextureAtlas = new LightTextureAtlas(device);
        renderer._renderPassUpdateClustered = new FramePassUpdateClustered(device, renderer, renderer.lightTextureAtlas);
        renderer.scene._clusteredLightingEnabled = true;
    }
});

/**
 * {@link featureClusteredLights} on a WebGL device, with the shader chunks of WebGL only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureClusteredLightsWebgl = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'clusteredLights-webgl',
    // #endif
    chunks: clusteredLightChunksGLSL,
    requires: [lightsCoreWebgl, clusteredLightsCode]
});

/**
 * {@link featureClusteredLights} on a WebGPU device, with the shader chunks of WebGPU only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureClusteredLightsWebgpu = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'clusteredLights-webgpu',
    // #endif
    chunks: clusteredLightChunksWGSL,
    requires: [lightsCoreWebgpu, clusteredLightsCode]
});

/**
 * Clustered lighting of omni and spot lights, including their cookies, for both WebGL and WebGPU
 * devices. When it is installed, omni and spot lights are clustered, which renders many of them
 * efficiently. Without it, they use non-clustered lighting on WebGL, and are not rendered on
 * WebGPU. Add it to {@link AppOptions#features}, or add {@link featureLights}, which brings every
 * light feature.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureLightsBasic, featureClusteredLights];
 */
export const featureClusteredLights = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'clusteredLights-all',
    // #endif
    requires: [featureClusteredLightsWebgl, featureClusteredLightsWebgpu]
});
