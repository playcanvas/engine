import { Debug, DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { DdsParser } from '../parsers/texture/dds.js';
import { FEATURE_TEXTURE_DDS } from './constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * DDS textures: the loading of texture assets from DDS files, including the prefiltered cubemaps
 * of cubemap assets stored in DDS files. Add it to {@link AppOptions#features}, together with
 * {@link TextureHandler} in {@link AppOptions#resourceHandlers}, to load DDS files.
 *
 * @type {Feature}
 * @category Asset
 * @example
 * const options = new AppOptions();
 * options.resourceHandlers = [TextureHandler];
 * options.features = [featureTextureDds];
 */
export const featureTextureDds = /* #__PURE__ */ new Feature({
    // adds the parser of DDS files to the texture handler
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        const handler = app.loader.getHandler('texture');
        Debug.assert(handler, 'featureTextureDds loads DDS files with the texture handler. List TextureHandler in AppOptions#resourceHandlers.');
        handler?.addParser(new DdsParser());
    }
});
DebugHelper.setName(featureTextureDds, FEATURE_TEXTURE_DDS);
