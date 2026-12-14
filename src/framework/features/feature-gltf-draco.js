import { Feature } from '../../scene/features/feature.js';
import { khrDracoMeshCompression } from '../parsers/glb/extensions/khr-draco-mesh-compression.js';
import { registerGlbResourceExtension } from '../parsers/glb-resource-extension.js';
import { FEATURE_GLTF_DRACO } from './constants.js';
import { gltfAssetsCore } from './feature-gltf-assets-core.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * Draco compressed glTF meshes: the loading of glTF files using `KHR_draco_mesh_compression`. The
 * meshes are decoded by the Draco decoder, which {@link WasmModule} configures with
 * {@link WASMMODULE_DRACO}, and loads for the first mesh. Add it to {@link AppOptions#features}
 * to load Draco compressed glTF files, or add {@link featureGltfAssets}, which brings it, with the
 * other glTF features. Without it, they load their uncompressed data, or fail to load without it.
 *
 * @type {Feature}
 * @category Asset
 * @example
 * WasmModule.setConfig(WASMMODULE_DRACO, {
 *     glueUrl: 'draco.wasm.js',
 *     wasmUrl: 'draco.wasm.wasm'
 * });
 *
 * const options = new AppOptions();
 * options.features = [featureTextureAssets, featureGltfDraco];
 */
export const featureGltfDraco = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_GLTF_DRACO,
    // #endif
    requires: [gltfAssetsCore],
    // registers the glTF extension decoding Draco compressed meshes
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        registerGlbResourceExtension(app.loader, khrDracoMeshCompression);
    }
});
