import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { CubemapHandler } from '../handlers/cubemap.js';
import { FEATURE_CUBEMAP_ASSETS } from './constants.js';
import { textureImageCore } from './feature-texture-image.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * The loading of `cubemap` assets, each a cube map texture made of six face textures, and its
 * prefiltered levels, such as a skybox or the environment lighting of a scene. Add it to
 * {@link AppOptions#features} to load cubemap assets. It brings the loading of the images the
 * browser decodes, such as PNG and JPEG, for the faces. Prefiltered cubemaps stored as DDS files
 * also need {@link featureTextureDds}, which {@link featureTextureAssets} brings.
 *
 * @type {Feature}
 * @category Asset
 * @example
 * const options = new AppOptions();
 * options.features = [featureTextureAssets, featureCubemapAssets];
 */
export const featureCubemapAssets = /* #__PURE__ */ new Feature({
    // the faces of a cubemap load as texture assets, through the texture handler
    requires: [textureImageCore],
    // the handler of cubemap assets
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        app.loader.addHandler('cubemap', new CubemapHandler(app));
    }
});
DebugHelper.setName(featureCubemapAssets, FEATURE_CUBEMAP_ASSETS);
