import { backgroundChunks } from '#chunks/background';
import { Debug } from '../../core/debug.js';
import { BackgroundRenderer } from '../skybox/background-renderer.js';
import { FEATURE_BACKGROUND } from './constants.js';
import { Feature } from './feature.js';

/**
 * The engine code and the shader chunks drawing the sky behind the scene, which the public
 * background feature and the legacy sky feature require. Its chunks are in the language of the
 * platform package condition, or in both without one.
 *
 * @type {Feature}
 * @ignore
 */
export const backgroundCore = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_BACKGROUND,
    // #endif
    chunks: backgroundChunks,
    // creates the background renderer on the renderer of the host, which draws the sky each frame
    install: (host) => {
        const renderer = host.renderer;
        Debug.assert(renderer, 'The background feature needs a renderer');
        if (renderer) {
            renderer.backgroundRenderer ??= new BackgroundRenderer(host.graphicsDevice);
        }
    }
});
