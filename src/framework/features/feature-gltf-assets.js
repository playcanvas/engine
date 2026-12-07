import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { featureGltfBasic } from './feature-gltf-basic.js';
import { featureGltfDraco } from './feature-gltf-draco.js';
import { featureGltfMeshopt } from './feature-gltf-meshopt.js';

/**
 * glTF assets: the loading of `container` assets, glTF and GLB files, into a
 * {@link ContainerResource}, with the {@link ContainerHandler}, including the decoding of
 * compressed meshes. Add it to {@link AppOptions#features} to load glTF files. It brings the glTF
 * features: {@link featureGltfBasic} for glTF files, {@link featureGltfDraco} for Draco compressed
 * meshes and {@link featureGltfMeshopt} for meshopt compressed data. To bundle only what an
 * application loads, list those features instead. The Draco and meshopt decoders are loaded only
 * when the first file needing them is. Use it with {@link featureTextureAssets} to load glTF files
 * with textures, and with {@link featureAnim} to load the animations of glTF files.
 *
 * @type {Feature}
 * @category Asset
 * @example
 * const options = new AppOptions();
 * options.features = [featureTextureAssets, featureGltfAssets];
 */
export const featureGltfAssets = /* #__PURE__ */ new Feature({
    requires: [featureGltfBasic, featureGltfDraco, featureGltfMeshopt]
});
DebugHelper.setName(featureGltfAssets, 'gltfAssets-all');
