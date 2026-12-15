import { createGraphicsDeviceFrom } from './graphics-device-create-core.js';
import { deviceConfig } from './webgpu/device-config-webgpu.js';

/**
 * @import { GraphicsDevice } from './graphics-device.js'
 */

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
    return createGraphicsDeviceFrom(canvas, options, 'playcanvas/webgpu', deviceConfig);
}

export { createGraphicsDevice };
