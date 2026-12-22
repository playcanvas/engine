import { Feature } from '../../scene/features/feature.js';
import { CubemapHandler } from '../handlers/cubemap.js';
import { FEATURE_CUBEMAP_ASSETS } from './constants.js';
import { textureImageCore } from './feature-texture-image.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * The loading of `cubemap` assets, each a cube map texture made of six face textures, and its
 * prefiltered environment atlas, such as a skybox or the environment lighting of a scene. Add it
 * to {@link AppOptions#features} to load cubemap assets, and for the skybox of the scene settings,
 * see {@link AppBase#applySceneSettings}, which is one. It brings the loading of the images the
 * browser decodes, such as PNG and JPEG, for the faces and the atlas. Legacy prefiltered cubemap
 * data stored in DDS files also needs {@link featureTextureDds}, which
 * {@link featureTextureAssets} brings.
 *
 * @type {Feature}
 * @category Asset
 * @example
 * const options = new AppOptions();
 * options.features = [featureTextureAssets, featureCubemapAssets];
 */
export const featureCubemapAssets = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_CUBEMAP_ASSETS,
    // #endif
    // the faces of a cubemap load as texture assets, through the texture handler
    requires: [textureImageCore],
    // the handler of cubemap assets, which also makes the sky of the one the scene settings have
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        app.loader.addHandler('cubemap', new CubemapHandler(app));
    }
});
