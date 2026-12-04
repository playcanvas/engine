import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { HdrParser } from '../parsers/texture/hdr.js';
import { addTextureParsers } from './add-texture-parsers.js';
import { FEATURE_TEXTURE_HDR } from './constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * HDR textures: the loading of texture assets from Radiance HDR files, such as the equirectangular
 * environment maps of skyboxes. Add it to {@link AppOptions#features}, together with
 * {@link TextureHandler} in {@link AppOptions#resourceHandlers}, to load HDR files.
 *
 * @type {Feature}
 * @category Asset
 * @example
 * const options = new AppOptions();
 * options.resourceHandlers = [TextureHandler];
 * options.features = [featureTextureHdr];
 */
export const featureTextureHdr = /* #__PURE__ */ new Feature({
    // adds the parser of HDR files to the texture handler
    install: (host) => {
        addTextureParsers(/** @type {AppBase} */ (host), [new HdrParser()], 'featureTextureHdr', 'HDR');
    }
});
DebugHelper.setName(featureTextureHdr, FEATURE_TEXTURE_HDR);
