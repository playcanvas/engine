import { vsmChunks } from '#chunks/vsm';
import { ShadowVsmBlur } from '../renderer/shadow-vsm-blur.js';
import { FEATURE_VSM } from './constants.js';
import { Feature } from './feature.js';
import { shadowsCore } from './feature-shadows-core.js';

/**
 * VSM shadows, shared by the VSM shadows of directional and spot lights: the blur of their shadow
 * maps and their shader chunks, in the language of the platform package condition, or in both
 * without one.
 *
 * @type {Feature}
 * @ignore
 */
export const vsmCore = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_VSM,
    // #endif
    chunks: vsmChunks,
    // the shared shadow rendering, installed before the code that builds on it
    requires: [shadowsCore],
    // creates the blur of VSM shadow maps on the shadow renderer of the host
    install: (host) => {
        const renderer = host.renderer;
        if (renderer?.shadowRenderer) {
            renderer.shadowRenderer.vsmBlur = new ShadowVsmBlur(host.graphicsDevice, renderer.shadowMapCache);
        }
    }
});
