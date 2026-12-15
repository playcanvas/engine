import { Debug } from '../../core/debug.js';
import { DEVICETYPE_NULL, DEVICETYPE_WEBGL2, DEVICETYPE_WEBGL2_BARE, DEVICETYPE_WEBGPU, DEVICETYPE_WEBGPU_BARE } from './constants.js';

/**
 * @import { GraphicsDevice } from './graphics-device.js'
 */

/**
 * Creates a graphics device of one device type. Returns null when the device type is not
 * available, such as WebGPU in a browser without it, in which case the next device type is
 * attempted without reporting an error.
 *
 * @callback DeviceTypeCreator
 * @param {HTMLCanvasElement} canvas - The canvas element.
 * @param {object} options - Graphics device options.
 * @param {string} deviceType - The DEVICETYPE_*** constant to create.
 * @returns {GraphicsDevice|Promise<GraphicsDevice|null>|null} The device, a promise of it, or null.
 * @ignore
 */

/**
 * @typedef {object} GraphicsDeviceCreateConfig
 * @property {'webgl'|'webgpu'|null} [platform] - The platform the config creates devices of, or
 * null for both, kept by debug builds only, for messages.
 * @property {Map<string, DeviceTypeCreator>} creators - The creator of each device type the config
 * creates. Other device types are ignored.
 * @property {string[]} defaultDeviceTypes - The device types attempted when none of the accepted
 * device types are passed.
 * @property {string} [fallbackDeviceType] - A device type added to the end of the list when it is
 * missing, so that it is always attempted last.
 * @ignore
 */

// device types created by createGraphicsDevice imported from the root entry point
const rootDeviceTypes = [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGPU_BARE, DEVICETYPE_WEBGL2, DEVICETYPE_WEBGL2_BARE];

/**
 * Creates a graphics device, attempting the requested device types in order, and resolving with
 * the first one created. Shared by the createGraphicsDevice of each entry point, which passes the
 * device types it creates, so that the device classes of other device types are not bundled.
 *
 * @param {HTMLCanvasElement} canvas - The canvas element.
 * @param {object} options - Graphics device options, see createGraphicsDevice.
 * @param {string} entry - The entry point the function is imported from, such as
 * 'playcanvas/webgl', used in messages.
 * @param {GraphicsDeviceCreateConfig} config - The device types the function creates.
 * @returns {Promise<GraphicsDevice>} The created device. It is rejected if none of the device
 * types can be created, with an `AggregateError` whose `errors` contain the error of each device
 * type that failed.
 * @ignore
 */
function createGraphicsDeviceFrom(canvas, options, entry, config) {
    const { creators, defaultDeviceTypes, fallbackDeviceType } = config;

    // a copy, so that the fallback added below does not modify the array passed in
    const deviceTypes = (options.deviceTypes ?? []).filter((deviceType) => {
        const accepted = creators.has(deviceType);
        Debug.call(() => {
            if (!accepted) {
                let hint = '';
                if (deviceType === DEVICETYPE_NULL) {
                    hint = ' To create a null device, use new NullGraphicsDevice() instead.';
                } else if (rootDeviceTypes.includes(deviceType)) {
                    hint = entry === 'playcanvas' ?
                        ` The engine was bundled with the 'playcanvas-${config.platform}' package condition; bundle with no platform condition to create both WebGPU and WebGL 2 devices.` :
                        ' Import createGraphicsDevice from \'playcanvas\' to create both WebGPU and WebGL 2 devices.';
                }
                Debug.warnOnce(`createGraphicsDevice from '${entry}' does not create a device of type '${deviceType}', which is ignored.${hint}`);
            }
        });
        return accepted;
    });

    // no accepted device types passed, attempt the defaults
    if (deviceTypes.length === 0) {
        deviceTypes.push(...defaultDeviceTypes);
    }

    // so that the promise rejects only when the fallback device cannot be created either
    if (fallbackDeviceType && !deviceTypes.includes(fallbackDeviceType)) {
        deviceTypes.push(fallbackDeviceType);
    }

    // attempt each device type in order, resolving with the first device created
    return new Promise((resolve, reject) => {
        let attempt = 0;
        const errors = [];
        const next = () => {
            if (attempt >= deviceTypes.length) {
                reject(new AggregateError(errors, 'Failed to create a graphics device'));
            } else {
                const deviceType = deviceTypes[attempt++];

                // create the device inside a promise, so that a synchronous throw (as from the
                // WebGL device when WebGL 2 is unavailable) is handled below as a rejection,
                // rather than escaping from next
                new Promise((resolveAttempt) => {
                    resolveAttempt(creators.get(deviceType)(canvas, options, deviceType));
                }).then((device) => {
                    if (device) {
                        resolve(device);
                    } else {
                        next();
                    }
                }).catch((err) => {
                    console.log(err);
                    errors.push(err);
                    next();
                });
            }
        };
        next();
    });
}

export { createGraphicsDeviceFrom };
