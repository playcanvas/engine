import { gsplatChunks } from '#chunks/gsplat';
import { gsplatPlatform } from '#features/gsplat';
import { Feature } from '../../scene/features/feature.js';
import { GSplatComponentSystem } from '../components/gsplat/system.js';
import { GSplatHandler } from '../handlers/gsplat.js';
import { FEATURE_GSPLAT } from './constants.js';
import { textureImageCore } from './feature-texture-image.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * Gaussian splats with the {@link GSplatComponent}: the {@link GSplatComponentSystem}, the
 * loading of `gsplat` assets by the {@link GSplatHandler}, and the shader chunks of Gaussian
 * splats, with GPU-side sorted rendering on WebGPU. Add it to {@link AppOptions#features} to use
 * gsplat components.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureGsplat];
 */
export const featureGsplat = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_GSPLAT,
    // #endif
    chunks: gsplatChunks,
    componentSystems: [GSplatComponentSystem],
    // SOG files hold their data in WebP images, which load as texture assets, so it requires the
    // image texture handler, and the part of the platform package condition: the GPU-side sorted
    // rendering of WebGPU
    requires: [textureImageCore, gsplatPlatform],
    // registers the handler of gsplat assets
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        app.loader.addHandler('gsplat', new GSplatHandler(app));
    }
});
