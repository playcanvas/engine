import { DebugHelper } from '../../core/debug.js';
import { ShadowVsmBlur } from '../renderer/shadow-vsm-blur.js';
import { vsmChunksGLSL } from '../shader-lib/glsl/collections/vsm-chunks-glsl.js';
import { vsmChunksWGSL } from '../shader-lib/wgsl/collections/vsm-chunks-wgsl.js';
import { FEATURE_VSM } from './constants.js';
import { Feature } from './feature.js';
import { shadowsCoreWebgl, shadowsCoreWebgpu } from './feature-shadows-core.js';

// The engine code of VSM shadows, installed once when a host installs the features of both
// devices.
const vsmCode = /* #__PURE__ */ new Feature({
    // creates the blur of VSM shadow maps on the shadow renderer of the host
    install: (host) => {
        const renderer = host.renderer;
        if (renderer?.shadowRenderer) {
            renderer.shadowRenderer.vsmBlur = new ShadowVsmBlur(host.graphicsDevice, renderer.shadowMapCache);
        }
    }
});
DebugHelper.setName(vsmCode, FEATURE_VSM);

/**
 * The VSM shadows of directional and spot lights on a WebGL device, required by the directional
 * VSM feature, and by the local shadows feature for the VSM shadows of non-clustered spot lights.
 *
 * @type {Feature}
 * @ignore
 */
export const vsmCoreWebgl = /* #__PURE__ */ new Feature({
    chunks: vsmChunksGLSL,
    // the shared shadow rendering of the same device, installed before the code that builds on it
    requires: [shadowsCoreWebgl, vsmCode]
});
DebugHelper.setName(vsmCoreWebgl, 'vsmCore-webgl');

/**
 * The VSM shadows of directional lights on a WebGPU device, required by the directional VSM
 * feature.
 *
 * @type {Feature}
 * @ignore
 */
export const vsmCoreWebgpu = /* #__PURE__ */ new Feature({
    chunks: vsmChunksWGSL,
    // the shared shadow rendering of the same device, installed before the code that builds on it
    requires: [shadowsCoreWebgpu, vsmCode]
});
DebugHelper.setName(vsmCoreWebgpu, 'vsmCore-webgpu');
