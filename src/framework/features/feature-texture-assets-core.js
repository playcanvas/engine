import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { TextureHandler } from '../handlers/texture.js';
import { FEATURE_TEXTURE_ASSETS } from './constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * The texture handler, without the parser of any texture format, shared by the features of the
 * texture formats, which add their parsers to it.
 *
 * @type {Feature}
 * @ignore
 */
export const textureAssetsCore = /* #__PURE__ */ new Feature({
    // registers the handler of texture assets, unless the application registered its own, such
    // as a custom handler listed in AppOptions#resourceHandlers, which the features of texture
    // formats then add their parsers to
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        if (!app.loader.getHandler('texture')) {
            app.loader.addHandler('texture', new TextureHandler(app));
        }
    }
});
DebugHelper.setName(textureAssetsCore, FEATURE_TEXTURE_ASSETS);
