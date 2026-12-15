import { createGraphicsDeviceFrom } from './graphics-device-create-core.js';
import { deviceConfig } from './webgl/device-config-webgl.js';

/**
 * @import { GraphicsDevice } from './graphics-device.js'
 */

/**
 * Creates a WebGL 2 graphics device. The createGraphicsDevice of the WebGL entry point, which
 * does not bundle the WebGPU device. Takes the options of the root createGraphicsDevice, with
 * `deviceTypes` accepting {@link DEVICETYPE_WEBGL2} and {@link DEVICETYPE_WEBGL2_BARE} only.
 *
 * @param {HTMLCanvasElement} canvas - The canvas element.
 * @param {object} [options] - Graphics device options.
 * @returns {Promise<GraphicsDevice>} Promise object representing the created graphics device.
 * @ignore
 */
function createGraphicsDevice(canvas, options = {}) {
    return createGraphicsDeviceFrom(canvas, options, 'playcanvas/webgl', deviceConfig);
}

export { createGraphicsDevice };
