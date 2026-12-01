import { DEVICETYPE_WEBGL2, DEVICETYPE_WEBGL2_BARE } from './constants.js';
import { createGraphicsDeviceFrom } from './graphics-device-create-core.js';
import { WebglGraphicsDevice } from './webgl/webgl-graphics-device.js';

/**
 * @import { GraphicsDevice } from './graphics-device.js'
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
    return createGraphicsDeviceFrom(canvas, options, {
        entry: 'playcanvas/webgl',
        creators: new Map([
            [DEVICETYPE_WEBGL2, createWebglDevice],
            [DEVICETYPE_WEBGL2_BARE, createWebglDevice]
        ]),
        defaultDeviceTypes: [DEVICETYPE_WEBGL2],
        fallbackDeviceType: DEVICETYPE_WEBGL2
    });
}

export { createGraphicsDevice, createWebglDevice };
