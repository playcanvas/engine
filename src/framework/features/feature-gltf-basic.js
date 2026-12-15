import { Feature } from '../../scene/features/feature.js';
import { FEATURE_GLTF_BASIC } from './constants.js';
import { gltfAssetsCore } from './feature-gltf-assets-core.js';

/**
 * Basic glTF assets: the loading of `gltf` (and `container`) assets, glTF and GLB files, into a
 * {@link GltfResource}, with the {@link GltfHandler}, without the decoding of compressed
 * meshes. Add it to {@link AppOptions#features} to load glTF files, or add
 * {@link featureGltfAssets}, which also brings the decoding of compressed meshes.
 *
 * @type {Feature}
 * @category Asset
 * @example
 * const options = new AppOptions();
 * options.features = [featureTextureAssets, featureGltfBasic];
 */
export const featureGltfBasic = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_GLTF_BASIC,
    // #endif
    requires: [gltfAssetsCore]
});
