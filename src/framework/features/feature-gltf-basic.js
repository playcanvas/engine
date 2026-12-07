import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { FEATURE_GLTF_BASIC } from './constants.js';
import { gltfAssetsCore } from './feature-gltf-assets-core.js';

/**
 * Basic glTF assets: the loading of `container` assets, glTF and GLB files, into a
 * {@link ContainerResource}, with the {@link ContainerHandler}, without the decoding of compressed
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
    requires: [gltfAssetsCore]
});
DebugHelper.setName(featureGltfBasic, FEATURE_GLTF_BASIC);
