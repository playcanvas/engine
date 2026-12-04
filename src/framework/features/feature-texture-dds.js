import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { DdsParser } from '../parsers/texture/dds.js';
import { addTextureParsers } from './add-texture-parsers.js';
import { FEATURE_TEXTURE_DDS } from './constants.js';
import { featureTextureAssets } from './feature-texture-assets.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * DDS textures: the loading of texture assets from DDS files, including the prefiltered cubemaps
 * of cubemap assets stored in DDS files. Add it to {@link AppOptions#features} to load DDS files.
 * It brings {@link featureTextureAssets}, which loads the texture assets.
 *
 * @type {Feature}
 * @category Asset
 * @example
 * const options = new AppOptions();
 * options.features = [featureTextureDds];
 */
export const featureTextureDds = /* #__PURE__ */ new Feature({
    requires: [featureTextureAssets],
    // adds the parser of DDS files to the texture handler
    install: (host) => {
        addTextureParsers(/** @type {AppBase} */ (host), [new DdsParser()]);
    }
});
DebugHelper.setName(featureTextureDds, FEATURE_TEXTURE_DDS);
