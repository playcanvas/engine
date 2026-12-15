import { Feature } from '../../../scene/features/feature.js';

/**
 * The part of {@link featureLocalShadows} on WebGPU, which `#features/local-shadows` resolves to
 * under the `playcanvas-webgpu` package condition: nothing, as local lights are always clustered
 * on WebGPU, which does not support their VSM shadows.
 *
 * @type {Feature}
 * @ignore
 */
export const localShadowsPlatform = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'localShadows-webgpu'
    // #endif
});
