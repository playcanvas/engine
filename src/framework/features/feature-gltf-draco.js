import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { khrDracoMeshCompression } from '../parsers/glb/extensions/khr-draco-mesh-compression.js';
import { registerGlbResourceExtension } from '../parsers/glb-resource-extension.js';
import { FEATURE_GLTF_DRACO } from './constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * Draco compressed glTF meshes: the loading of glTF files using `KHR_draco_mesh_compression`. The
 * meshes are decoded by the Draco decoder, which {@link dracoInitialize} configures. Add it to
 * {@link AppOptions#features}, together with {@link featureGltfAssets}, to load Draco compressed
 * glTF files. Without it, they fail to load.
 *
 * @type {Feature}
 * @category Asset
 * @example
 * dracoInitialize({
 *     jsUrl: 'draco.wasm.js',
 *     wasmUrl: 'draco.wasm.wasm'
 * });
 *
 * const options = new AppOptions();
 * options.features = [featureTextureAssets, featureGltfAssets, featureGltfDraco];
 */
export const featureGltfDraco = /* #__PURE__ */ new Feature({
    // registers the glTF extension decoding Draco compressed meshes
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        registerGlbResourceExtension(app.loader, khrDracoMeshCompression);
    }
});
DebugHelper.setName(featureGltfDraco, FEATURE_GLTF_DRACO);
