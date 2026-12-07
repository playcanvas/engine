import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { featureTextureBasis } from './feature-texture-basis.js';
import { featureTextureDds } from './feature-texture-dds.js';
import { featureTextureHdr } from './feature-texture-hdr.js';
import { featureTextureImage } from './feature-texture-image.js';
import { featureTextureKtx } from './feature-texture-ktx.js';

/**
 * Texture assets: the loading of `texture` assets from all texture formats, with the
 * {@link TextureHandler}. Add it to {@link AppOptions#features} to load texture assets, including
 * the textures of glTF files, sprites and cubemaps. Textures created in code do not need it. It
 * brings the feature of each format: {@link featureTextureImage} for the image formats the browser
 * decodes, {@link featureTextureBasis} for Basis and KTX2 files, {@link featureTextureDds} for DDS
 * files, {@link featureTextureKtx} for KTX files and {@link featureTextureHdr} for HDR files. To
 * bundle only the formats an application loads, list their features instead. Basis and KTX2 files
 * need the Basis transcoder, which is loaded only when the first of them is.
 *
 * @type {Feature}
 * @category Asset
 * @example
 * const options = new AppOptions();
 * options.features = [featureTextureAssets];
 */
export const featureTextureAssets = /* #__PURE__ */ new Feature({
    requires: [featureTextureImage, featureTextureDds, featureTextureKtx, featureTextureHdr, featureTextureBasis]
});
DebugHelper.setName(featureTextureAssets, 'textureAssets-all');
