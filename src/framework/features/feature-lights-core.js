import { DebugHelper } from '../../core/debug.js';
import { FEATURE_LIGHTS } from '../../scene/features/constants.js';
import { Feature } from '../../scene/features/feature.js';
import { lightChunksGLSL } from '../../scene/shader-lib/glsl/collections/light-chunks-glsl.js';
import { lightChunksWGSL } from '../../scene/shader-lib/wgsl/collections/light-chunks-wgsl.js';
import { LightComponentSystem } from '../components/light/system.js';

// The device independent part of lights, shared by the features of both devices, so that the
// component system is added once however many of them an application installs.
const lightsCode = /* #__PURE__ */ new Feature({
    componentSystems: [LightComponentSystem],

    // lets lit shaders of the scene evaluate clustered lights, which need the shader chunks of
    // lights
    install: (host) => {
        const scene = host.renderer?.scene;
        if (scene) {
            scene._lightsEnabled = true;
        }
    }
});
DebugHelper.setName(lightsCode, FEATURE_LIGHTS);

/**
 * The lights shared by every light feature on a WebGL device: the {@link LightComponentSystem},
 * and the shader chunks of lights for WebGL.
 *
 * @type {Feature}
 * @ignore
 */
export const lightsCoreWebgl = /* #__PURE__ */ new Feature({
    chunks: lightChunksGLSL,
    requires: [lightsCode]
});
DebugHelper.setName(lightsCoreWebgl, 'lightsCore-webgl');

/**
 * The lights shared by every light feature on a WebGPU device: the {@link LightComponentSystem},
 * and the shader chunks of lights for WebGPU.
 *
 * @type {Feature}
 * @ignore
 */
export const lightsCoreWebgpu = /* #__PURE__ */ new Feature({
    chunks: lightChunksWGSL,
    requires: [lightsCode]
});
DebugHelper.setName(lightsCoreWebgpu, 'lightsCore-webgpu');
