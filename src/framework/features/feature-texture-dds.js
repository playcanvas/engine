import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { DdsParser } from '../parsers/texture/dds.js';
import { addTextureParsers } from './add-texture-parsers.js';
import { FEATURE_TEXTURE_DDS } from './constants.js';
import { textureAssetsCore } from './feature-texture-assets-core.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * DDS textures: the loading of texture assets from DDS files, including the prefiltered cubemaps
 * of cubemap assets stored in DDS files. Add it to {@link AppOptions#features} to load DDS files.
 * {@link featureTextureAssets} brings it, with the other texture formats.
 *
 * @type {Feature}
 * @category Asset
 * @example
 * const options = new AppOptions();
 * options.features = [featureTextureDds];
 */
export const featureTextureDds = /* #__PURE__ */ new Feature({
    requires: [textureAssetsCore],
    // adds the parser of DDS files to the texture handler
    install: (host) => {
        addTextureParsers(/** @type {AppBase} */ (host), [new DdsParser()]);
    }
});
DebugHelper.setName(featureTextureDds, FEATURE_TEXTURE_DDS);
