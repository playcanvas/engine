import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { BasisParser } from '../parsers/texture/basis.js';
import { Ktx2Parser } from '../parsers/texture/ktx2.js';
import { addTextureParsers } from './add-texture-parsers.js';
import { FEATURE_TEXTURE_BASIS } from './constants.js';
import { featureTextureAssets } from './feature-texture-assets.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * Basis textures: the loading of texture assets from Basis Universal files, in both the `.basis`
 * and the KTX2 container, including the Basis variants of texture assets and the KTX2 textures of
 * glTF files using `KHR_texture_basisu`. The textures are transcoded by the Basis transcoder,
 * which {@link basisInitialize} configures. Add it to {@link AppOptions#features} to load Basis
 * and KTX2 files. It brings {@link featureTextureAssets}, which loads the texture assets.
 *
 * @type {Feature}
 * @category Asset
 * @example
 * basisInitialize({
 *     glueUrl: 'basis.wasm.js',
 *     wasmUrl: 'basis.wasm.wasm',
 *     fallbackUrl: 'basis.js'
 * });
 *
 * const options = new AppOptions();
 * options.features = [featureTextureBasis];
 */
export const featureTextureBasis = /* #__PURE__ */ new Feature({
    requires: [featureTextureAssets],
    // adds the parsers of Basis and KTX2 files to the texture handler
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        const device = app.graphicsDevice;
        addTextureParsers(app, [new BasisParser(device), new Ktx2Parser(device)]);
    }
});
DebugHelper.setName(featureTextureBasis, FEATURE_TEXTURE_BASIS);
