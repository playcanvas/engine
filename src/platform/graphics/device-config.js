import { DEVICETYPE_WEBGL2, DEVICETYPE_WEBGL2_BARE, DEVICETYPE_WEBGPU, DEVICETYPE_WEBGPU_BARE } from './constants.js';
import { createWebglDevice } from './webgl/device-config-webgl.js';
import { createWebgpuDevice } from './webgpu/device-config-webgpu.js';

/**
 * @import { GraphicsDeviceCreateConfig } from './graphics-device-create-core.js'
 */

/**
 * The device types the root createGraphicsDevice creates when no platform package condition is
 * set, which `#device/config` resolves to this module: WebGPU first, and WebGL 2 as the fallback.
 * Under `playcanvas-webgl` or `playcanvas-webgpu`, `#device/config` resolves to the config of that
 * platform instead, and the device of the other one is left out of the bundle.
 *
 * @type {GraphicsDeviceCreateConfig}
 * @ignore
 */
const deviceConfig = {
    // #if _DEBUG
    platform: null,
    // #endif
    creators: /* #__PURE__ */ new Map([
        [DEVICETYPE_WEBGPU, createWebgpuDevice],
        [DEVICETYPE_WEBGPU_BARE, createWebgpuDevice],
        [DEVICETYPE_WEBGL2, createWebglDevice],
        [DEVICETYPE_WEBGL2_BARE, createWebglDevice]
    ]),
    defaultDeviceTypes: [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2],
    fallbackDeviceType: DEVICETYPE_WEBGL2
};

export { deviceConfig };
