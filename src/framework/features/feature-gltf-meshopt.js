import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { meshoptCompression } from '../parsers/glb/extensions/meshopt-compression.js';
import { registerGlbResourceExtension } from '../parsers/glb-resource-extension.js';
import { FEATURE_GLTF_MESHOPT } from './constants.js';
import { gltfAssetsCore } from './feature-gltf-assets-core.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * Meshopt compressed glTF data: the loading of glTF files using `KHR_meshopt_compression` or
 * `EXT_meshopt_compression`, such as files produced by gltfpack or glTF-Transform. The data is
 * decoded by the meshoptimizer decoder, which {@link meshoptInitialize} sets. Add it to
 * {@link AppOptions#features} to load meshopt compressed glTF files, or add
 * {@link featureGltfAssets}, which brings it, with the other glTF features. Without it, they load
 * their uncompressed fallback data, or fail to load without one.
 *
 * @type {Feature}
 * @category Asset
 * @example
 * meshoptInitialize({ url: 'lib/meshopt_decoder.mjs' });
 *
 * const options = new AppOptions();
 * options.features = [featureTextureAssets, featureGltfMeshopt];
 */
export const featureGltfMeshopt = /* #__PURE__ */ new Feature({
    requires: [gltfAssetsCore],
    // registers the glTF extension decoding meshopt compressed buffer views
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        registerGlbResourceExtension(app.loader, meshoptCompression);
    }
});
DebugHelper.setName(featureGltfMeshopt, FEATURE_GLTF_MESHOPT);
