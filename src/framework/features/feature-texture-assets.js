import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { TextureHandler } from '../handlers/texture.js';
import { FEATURE_TEXTURE_ASSETS } from './constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * Texture assets: the loading of `texture` assets from the image formats the browser decodes,
 * such as PNG, JPEG, WebP and AVIF, with the {@link TextureHandler}. Add it to
 * {@link AppOptions#features} to load texture assets, including the textures of glTF files, fonts,
 * sprites and cubemaps. Textures created in code do not need it. Other file formats need their own
 * features, which bring this one: {@link featureTextureBasis}, {@link featureTextureDds},
 * {@link featureTextureKtx} and {@link featureTextureHdr}.
 *
 * @type {Feature}
 * @category Asset
 * @example
 * const options = new AppOptions();
 * options.features = [featureTextureAssets];
 */
export const featureTextureAssets = /* #__PURE__ */ new Feature({
    // registers the handler of texture assets, unless the application registered its own, such
    // as a custom handler listed in AppOptions#resourceHandlers, which the features of texture
    // file formats then add their parsers to
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        if (!app.loader.getHandler('texture')) {
            app.loader.addHandler('texture', new TextureHandler(app));
        }
    }
});
DebugHelper.setName(featureTextureAssets, FEATURE_TEXTURE_ASSETS);
