import { clusteredLightChunks } from '#chunks/clustered-light';
import { FEATURE_CLUSTERED_LIGHTS } from '../../scene/features/constants.js';
import { Feature } from '../../scene/features/feature.js';
import { LightTextureAtlas } from '../../scene/lighting/light-texture-atlas.js';
import { FramePassUpdateClustered } from '../../scene/renderer/frame-pass-update-clustered.js';
import { WorldClustersAllocator } from '../../scene/renderer/world-clusters-allocator.js';
import { lightsCore } from './feature-lights-core.js';

/**
 * Clustered lighting of omni and spot lights, including their cookies. When it is installed, omni
 * and spot lights are clustered, which renders many of them efficiently. Without it, they use
 * non-clustered lighting on WebGL, and are not rendered on WebGPU. Add it to
 * {@link AppOptions#features}, or add {@link featureLights}, which brings every light feature.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureLightsBasic, featureClusteredLights];
 */
export const featureClusteredLights = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_CLUSTERED_LIGHTS,
    // #endif
    chunks: clusteredLightChunks,
    // the lights, installed before the code that builds on them
    requires: [lightsCore],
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
