import { Feature } from '../../../scene/features/feature.js';
import { xrPlatform as xrWebgl } from './xr-webgl.js';
import { xrPlatform as xrWebgpu } from './xr-webgpu.js';

/**
 * The part of {@link featureXr} that `#features/xr` resolves to when no platform package condition
 * is set: the XR presentation of both WebGL and WebGPU devices, each installed only on its device.
 *
 * @type {Feature}
 * @ignore
 */
export const xrPlatform = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'xr-all',
    // #endif
    requires: [xrWebgl, xrWebgpu]
});
