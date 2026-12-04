import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { KtxParser } from '../parsers/texture/ktx.js';
import { addTextureParsers } from './add-texture-parsers.js';
import { FEATURE_TEXTURE_KTX } from './constants.js';
import { featureTextureAssets } from './feature-texture-assets.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * KTX textures: the loading of texture assets from KTX files, version 1 of the format. KTX2 files
 * load without it. Add it to {@link AppOptions#features} to load KTX files. It brings
 * {@link featureTextureAssets}, which loads the texture assets.
 *
 * @type {Feature}
 * @category Asset
 * @example
 * const options = new AppOptions();
 * options.features = [featureTextureKtx];
 */
export const featureTextureKtx = /* #__PURE__ */ new Feature({
    requires: [featureTextureAssets],
    // adds the parser of KTX files to the texture handler
    install: (host) => {
        addTextureParsers(/** @type {AppBase} */ (host), [new KtxParser()]);
    }
});
DebugHelper.setName(featureTextureKtx, FEATURE_TEXTURE_KTX);
