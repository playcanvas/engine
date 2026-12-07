import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { ImgParser } from '../parsers/texture/img.js';
import { addTextureParsers } from './add-texture-parsers.js';
import { FEATURE_TEXTURE_IMAGE } from './constants.js';
import { textureAssetsCore } from './feature-texture-assets-core.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * Image textures: the loading of texture assets from the image formats the browser decodes, such
 * as PNG, JPEG, WebP and AVIF. Add it to {@link AppOptions#features} to load image files, or add
 * {@link featureTextureAssets}, which brings all texture formats.
 *
 * @type {Feature}
 * @category Asset
 * @example
 * const options = new AppOptions();
 * options.features = [featureTextureImage];
 */
export const featureTextureImage = /* #__PURE__ */ new Feature({
    requires: [textureAssetsCore],
    // adds the parser of the image formats the browser decodes to the texture handler
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        const parser = new ImgParser(app.assets, app.graphicsDevice);
        addTextureParsers(app, [parser]);
        app.loader.getHandler('texture').imgParser = parser;
    }
});
DebugHelper.setName(featureTextureImage, FEATURE_TEXTURE_IMAGE);
