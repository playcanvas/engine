import { Debug } from '../../core/debug.js';
import { SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL } from '../../platform/graphics/constants.js';
import { Feature } from '../../scene/features/feature.js';
import { gsplatChunksGLSL } from '../../scene/shader-lib/glsl/collections/gsplat-chunks-glsl.js';
import { gsplatChunksWGSL } from '../../scene/shader-lib/wgsl/collections/gsplat-chunks-wgsl.js';
import { gsplatGpuSort } from '../../scene/gsplat-unified/gsplat-gpu-sort.js';
import { GSplatComponentSystem } from '../components/gsplat/system.js';
import { GSplatHandler } from '../handlers/gsplat.js';
import { FEATURE_GSPLAT } from './constants.js';
import { textureImageCore } from './feature-texture-image.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

// The device independent part of Gaussian splats, shared by the feature for each device, so that
// the component system and the asset handler are added once however many of them an application
// installs. SOG files hold their data in WebP images, which load as texture assets, so it
// requires the image texture handler.
const gsplatCore = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_GSPLAT,
    // #endif
    componentSystems: [GSplatComponentSystem],
    requires: [textureImageCore],
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        app.loader.addHandler('gsplat', new GSplatHandler(app));
    }
});

// GPU-side sorted rendering, which only WebGPU supports, installed on the renderer by the WebGPU
// feature only, so that the WebGL feature does not bring it
const gsplatGpuSortWebgpu = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'gsplatGpuSort-webgpu',
    // #endif
    install: (host) => {
        Debug.assert(host.renderer, 'GPU-side sorting of Gaussian splats needs a renderer');
        if (host.renderer) {
            host.renderer.gsplatGpuSort = gsplatGpuSort;
        }
    }
});

/**
 * Gaussian splats on a WebGL device: {@link featureGsplat} with the shader chunks of WebGL only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureGsplatWebgl = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'gsplat-webgl',
    // #endif
    chunks: {
        language: SHADERLANGUAGE_GLSL,
        chunks: gsplatChunksGLSL
    },
    requires: [gsplatCore]
});

/**
 * Gaussian splats on a WebGPU device: {@link featureGsplat} with the shader chunks of WebGPU only,
 * and GPU-side sorting.
 *
 * @type {Feature}
 * @ignore
 */
export const featureGsplatWebgpu = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'gsplat-webgpu',
    // #endif
    chunks: {
        language: SHADERLANGUAGE_WGSL,
        chunks: gsplatChunksWGSL
    },
    requires: [gsplatCore, gsplatGpuSortWebgpu]
});

/**
 * Gaussian splats with the {@link GSplatComponent}: the {@link GSplatComponentSystem}, the
 * loading of `gsplat` assets by the {@link GSplatHandler}, and the shader chunks of Gaussian
 * splats for both WebGL and WebGPU devices. Add it to {@link AppOptions#features} to use gsplat
 * components.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureGsplat];
 */
export const featureGsplat = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'gsplat-all',
    // #endif
    requires: [featureGsplatWebgl, featureGsplatWebgpu]
});
