import { Debug } from '../../../core/debug.js';
import { gsplatGpuSort } from '../../../scene/gsplat-unified/gsplat-gpu-sort.js';
import { Feature } from '../../../scene/features/feature.js';

/**
 * The part of {@link featureGsplat} on WebGPU, which `#features/gsplat` resolves to under the
 * `playcanvas-webgpu` package condition, and without a condition: GPU-side sorted rendering, which
 * only WebGPU supports, installed on the renderer.
 *
 * @type {Feature}
 * @ignore
 */
export const gsplatPlatform = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'gsplat-webgpu',
    // #endif
    install: (host) => {
        Debug.assert(host.renderer, 'GPU-side sorting of Gaussian splats needs a renderer');
        if (host.renderer) {
            host.renderer.gsplatGpuSort = gsplatGpuSort;
        }
    }
});
