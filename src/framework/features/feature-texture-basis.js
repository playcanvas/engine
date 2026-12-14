import { Feature } from '../../scene/features/feature.js';
import { BasisParser } from '../parsers/texture/basis.js';
import { Ktx2Parser } from '../parsers/texture/ktx2.js';
import { addTextureParsers } from './add-texture-parsers.js';
import { FEATURE_TEXTURE_BASIS } from './constants.js';
import { textureAssetsCore } from './feature-texture-assets-core.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * Basis textures: the loading of texture assets from Basis Universal files, in both the `.basis`
 * and the KTX2 container, including the Basis variants of texture assets and the KTX2 textures of
 * glTF files using `KHR_texture_basisu`. The textures are transcoded by the Basis transcoder,
 * which {@link WasmModule} configures with {@link WASMMODULE_BASIS}, and loads for the first
 * texture. Add it to {@link AppOptions#features} to load Basis and KTX2 files.
 * {@link featureTextureAssets} brings it, with the other texture formats.
 *
 * @type {Feature}
 * @category Asset
 * @example
 * WasmModule.setConfig(WASMMODULE_BASIS, {
 *     glueUrl: 'basis.wasm.js',
 *     wasmUrl: 'basis.wasm.wasm',
 *     fallbackUrl: 'basis.js'
 * });
 *
 * const options = new AppOptions();
 * options.features = [featureTextureBasis];
 */
export const featureTextureBasis = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_TEXTURE_BASIS,
    // #endif
    requires: [textureAssetsCore],
    // adds the parsers of Basis and KTX2 files to the texture handler
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        const device = app.graphicsDevice;
        addTextureParsers(app, [new BasisParser(device), new Ktx2Parser(device)]);
    }
});
