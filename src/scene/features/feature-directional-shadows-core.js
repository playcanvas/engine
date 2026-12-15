import { directionalShadowChunks } from '#chunks/directional-shadow';
import { ShadowRendererDirectional } from '../renderer/shadow-renderer-directional.js';
import { FEATURE_DIRECTIONAL_SHADOWS } from './constants.js';
import { Feature } from './feature.js';
import { shadowsCore } from './feature-shadows-core.js';

/**
 * The shadow rendering of directional lights, shared by the features of their shadow types: the
 * engine code and the shader chunks, in the language of the platform package condition, or in
 * both without one.
 *
 * @type {Feature}
 * @ignore
 */
export const directionalShadowsCore = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_DIRECTIONAL_SHADOWS,
    // #endif
    chunks: directionalShadowChunks,
    // the shared shadow rendering, installed before the code that builds on it
    requires: [shadowsCore],
    // creates the shadow renderer of directional lights on the renderer of the host
    install: (host) => {
        const renderer = host.renderer;
        if (renderer?.shadowRenderer) {
            renderer._shadowRendererDirectional = new ShadowRendererDirectional(renderer, renderer.shadowRenderer);
        }
    }
});
