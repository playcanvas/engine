import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { ContainerHandler } from '../handlers/container.js';
import { FEATURE_GLTF_ASSETS } from './constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * The handler of container assets, with the glTF parser, shared by the glTF features.
 *
 * @type {Feature}
 * @ignore
 */
export const gltfAssetsCore = /* #__PURE__ */ new Feature({
    // registers the handler of container assets, unless the application registered its own, such
    // as a custom handler listed in AppOptions#resourceHandlers
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        if (!app.loader.getHandler('container')) {
            app.loader.addHandler('container', new ContainerHandler(app));
        }
    }
});
DebugHelper.setName(gltfAssetsCore, FEATURE_GLTF_ASSETS);
