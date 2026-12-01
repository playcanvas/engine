import { DEVICETYPE_WEBGPU, DEVICETYPE_WEBGPU_BARE } from './constants.js';
import { createGraphicsDeviceFrom } from './graphics-device-create-core.js';
import { getCanvasNavigatorGpu } from './webgpu/navigator-gpu.js';
import { WebgpuGraphicsDevice } from './webgpu/webgpu-graphics-device.js';

/**
 * @import { GraphicsDevice } from './graphics-device.js'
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
 * Creates a WebGPU graphics device. The createGraphicsDevice of the WebGPU entry point, which
 * does not bundle the WebGL device, so it has no fallback: the promise rejects where WebGPU is not
 * available. Takes the options of the root createGraphicsDevice, with `deviceTypes` accepting
 * {@link DEVICETYPE_WEBGPU} and {@link DEVICETYPE_WEBGPU_BARE} only.
 *
 * @param {HTMLCanvasElement} canvas - The canvas element.
 * @param {object} [options] - Graphics device options.
 * @returns {Promise<GraphicsDevice>} Promise object representing the created graphics device.
 * @ignore
 */
function createGraphicsDevice(canvas, options = {}) {
    return createGraphicsDeviceFrom(canvas, options, {
        entry: 'playcanvas/webgpu',
        creators: new Map([
            [DEVICETYPE_WEBGPU, createWebgpuDevice],
            [DEVICETYPE_WEBGPU_BARE, createWebgpuDevice]
        ]),
        defaultDeviceTypes: [DEVICETYPE_WEBGPU]
    });
}

export { createGraphicsDevice, createWebgpuDevice };
