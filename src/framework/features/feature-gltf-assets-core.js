import { Feature } from '../../scene/features/feature.js';
import { GltfHandler } from '../handlers/gltf.js';
import { FEATURE_GLTF_ASSETS } from './constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * The handler of gltf assets, shared by the glTF features.
 *
 * @type {Feature}
 * @ignore
 */
export const gltfAssetsCore = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_GLTF_ASSETS,
    // #endif
    // registers the handler of gltf assets, also for the container type, the older name of the
    // gltf type that projects store
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        const handler = new GltfHandler(app);
        app.loader.addHandler('gltf', handler);
        app.loader.addHandler('container', handler);
    }
});
