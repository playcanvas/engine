import { DEVICETYPE_WEBGL2, DEVICETYPE_WEBGL2_BARE } from '../constants.js';
import { WebglGraphicsDevice } from './webgl-graphics-device.js';

/**
 * @import { GraphicsDevice } from '../graphics-device.js'
 * @import { GraphicsDeviceCreateConfig } from '../graphics-device-create-core.js'
 */

/**
 * Creates a WebGL 2 graphics device, for createGraphicsDevice.
 *
 * @param {HTMLCanvasElement} canvas - The canvas element.
 * @param {object} options - Graphics device options.
 * @param {string} deviceType - {@link DEVICETYPE_WEBGL2} or {@link DEVICETYPE_WEBGL2_BARE}.
 * @returns {GraphicsDevice} The device. Throws when WebGL 2 is not available.
 * @ignore
 */
const createWebglDevice = (canvas, options, deviceType) => {
    return new WebglGraphicsDevice(canvas, { ...options, deviceType });
};

/**
 * The device types createGraphicsDevice creates on WebGL: WebGL 2 only, without the WebGPU
 * device. Used by the createGraphicsDevice of the 'playcanvas/webgl' entry point, and by the root
 * createGraphicsDevice under the `playcanvas-webgl` package condition, which `#device/config`
 * resolves to this module.
 *
 * @type {GraphicsDeviceCreateConfig}
 * @ignore
 */
const deviceConfig = {
    // #if _DEBUG
    platform: 'webgl',
    // #endif
    creators: /* #__PURE__ */ new Map([
        [DEVICETYPE_WEBGL2, createWebglDevice],
        [DEVICETYPE_WEBGL2_BARE, createWebglDevice]
    ]),
    defaultDeviceTypes: [DEVICETYPE_WEBGL2],
    fallbackDeviceType: DEVICETYPE_WEBGL2
};

export { createWebglDevice, deviceConfig };
