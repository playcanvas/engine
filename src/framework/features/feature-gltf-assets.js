import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { ContainerHandler } from '../handlers/container.js';
import { FEATURE_GLTF_ASSETS } from './constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * glTF assets: the loading of `container` assets, glTF and GLB files, into a
 * {@link ContainerResource}, with the {@link ContainerHandler}. Add it to
 * {@link AppOptions#features} to load glTF files. Use it with {@link featureTextureAssets} to load
 * glTF files with textures, with {@link featureGltfDraco} to load Draco compressed meshes, and with
 * {@link featureAnim} to load the animations of glTF files.
 *
 * @type {Feature}
 * @category Asset
 * @example
 * const options = new AppOptions();
 * options.features = [featureTextureAssets, featureGltfAssets];
 */
export const featureGltfAssets = /* #__PURE__ */ new Feature({
    // registers the handler of container assets, unless the application registered its own, such
    // as a custom handler listed in AppOptions#resourceHandlers
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        if (!app.loader.getHandler('container')) {
            app.loader.addHandler('container', new ContainerHandler(app));
        }
    }
});
DebugHelper.setName(featureGltfAssets, FEATURE_GLTF_ASSETS);
