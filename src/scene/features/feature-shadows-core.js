import { shadowChunks } from '#chunks/shadow';
import { Debug } from '../../core/debug.js';
import { ShadowMapCache } from '../renderer/shadow-map-cache.js';
import { ShadowRenderer } from '../renderer/shadow-renderer.js';
import { FEATURE_SHADOWS } from './constants.js';
import { Feature } from './feature.js';

/**
 * The engine code and the shader chunks shared by the shadows of all light types, which the shadow
 * features of each light type require. Its chunks are in the language of the platform package
 * condition, or in both without one.
 *
 * @type {Feature}
 * @ignore
 */
export const shadowsCore = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_SHADOWS,
    // #endif
    chunks: shadowChunks,
    // creates the shadow renderer shared by the shadows of all light types on the renderer of
    // the host
    install: (host) => {
        const renderer = host.renderer;
        Debug.assert(renderer, 'The shadows feature needs a renderer');
        if (!renderer) {
            return;
        }

        const shadowMapCache = new ShadowMapCache();
        renderer.shadowMapCache = shadowMapCache;
        renderer.shadowRenderer = new ShadowRenderer(renderer, shadowMapCache);
    }
});
