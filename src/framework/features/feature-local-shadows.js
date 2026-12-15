import { localShadowChunks } from '#chunks/local-shadow';
import { localShadowsPlatform } from '#features/local-shadows';
import { ShadowRendererLocal } from '../../scene/renderer/shadow-renderer-local.js';
import { FEATURE_LOCAL_SHADOWS } from '../../scene/features/constants.js';
import { Feature } from '../../scene/features/feature.js';
import { shadowsCore } from '../../scene/features/feature-shadows-core.js';
import { lightsCore } from './feature-lights-core.js';

/**
 * Shadows of local lights: the shadow rendering of omni and spot lights, in their shadow atlas
 * with clustered lighting. Add it to {@link AppOptions#features} for omni and spot lights casting
 * shadows.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureLocalShadows];
 */
export const featureLocalShadows = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_LOCAL_SHADOWS,
    // #endif
    chunks: localShadowChunks,
    // the lights and the shared shadow rendering, installed before the code that builds on them,
    // and the part of the platform package condition: the VSM shadows of spot lights, which only
    // non-clustered lighting supports, so WebGL only
    requires: [lightsCore, shadowsCore, localShadowsPlatform],
    // creates the shadow renderer of omni and spot lights on the renderer of the host, and
    // enables their shadows on its scene
    install: (host) => {
        const renderer = host.renderer;
        if (renderer?.shadowRenderer) {
            renderer._shadowRendererLocal = new ShadowRendererLocal(renderer, renderer.shadowRenderer);
            renderer.scene._localShadowsEnabled = true;
        }
    }
});
