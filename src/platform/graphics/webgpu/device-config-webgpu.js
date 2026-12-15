import { DEVICETYPE_WEBGPU, DEVICETYPE_WEBGPU_BARE } from '../constants.js';
import { getCanvasNavigatorGpu } from './navigator-gpu.js';
import { WebgpuGraphicsDevice } from './webgpu-graphics-device.js';

/**
 * @import { GraphicsDevice } from '../graphics-device.js'
 * @import { GraphicsDeviceCreateConfig } from '../graphics-device-create-core.js'
 */

/**
 * Creates a WebGPU graphics device, for createGraphicsDevice.
 *
 * @param {HTMLCanvasElement} canvas - The canvas element.
 * @param {object} options - Graphics device options.
 * @param {string} deviceType - {@link DEVICETYPE_WEBGPU} or {@link DEVICETYPE_WEBGPU_BARE}.
 * @returns {Promise<GraphicsDevice|null>|null} A promise of the device, or null when the browser
 * does not support WebGPU.
 * @ignore
 */
const createWebgpuDevice = (canvas, options, deviceType) => {
    if (!getCanvasNavigatorGpu(canvas)) {
        return null;
    }
    const featureLevel = deviceType === DEVICETYPE_WEBGPU_BARE ? 'bare' : undefined;
    const device = new WebgpuGraphicsDevice(canvas, { ...options, featureLevel });
    return device.initWebGpu();
};

/**
 * The device types createGraphicsDevice creates on WebGPU: WebGPU only, without the WebGL device,
 * so with no fallback. Used by the createGraphicsDevice of the 'playcanvas/webgpu' entry point,
 * and by the root createGraphicsDevice under the `playcanvas-webgpu` package condition, which
 * `#device/config` resolves to this module.
 *
 * @type {GraphicsDeviceCreateConfig}
 * @ignore
 */
const deviceConfig = {
    // #if _DEBUG
    platform: 'webgpu',
    // #endif
    creators: /* #__PURE__ */ new Map([
        [DEVICETYPE_WEBGPU, createWebgpuDevice],
        [DEVICETYPE_WEBGPU_BARE, createWebgpuDevice]
    ]),
    defaultDeviceTypes: [DEVICETYPE_WEBGPU]
};

export { createWebgpuDevice, deviceConfig };
