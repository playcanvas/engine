import { Feature } from '../../../scene/features/feature.js';

/**
 * The part of {@link featureGsplat} on WebGL, which `#features/gsplat` resolves to under the
 * `playcanvas-webgl` package condition: nothing, as WebGL does not support the GPU-side sorted
 * rendering of WebGPU, so Gaussian splats are sorted on the CPU.
 *
 * @type {Feature}
 * @ignore
 */
export const gsplatPlatform = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'gsplat-webgl'
    // #endif
});
