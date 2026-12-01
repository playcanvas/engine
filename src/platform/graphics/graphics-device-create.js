import { Debug } from '../../core/debug.js';
import { DEVICETYPE_WEBGL2, DEVICETYPE_WEBGL2_BARE, DEVICETYPE_WEBGPU, DEVICETYPE_WEBGPU_BARE } from './constants.js';
import { getCanvasNavigatorGpu } from './webgpu/navigator-gpu.js';
import { WebgpuGraphicsDevice } from './webgpu/webgpu-graphics-device.js';
import { WebglGraphicsDevice } from './webgl/webgl-graphics-device.js';

/**
 * @import { GraphicsDevice } from './graphics-device.js'
 */

const supportedDeviceTypes = [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGPU_BARE, DEVICETYPE_WEBGL2, DEVICETYPE_WEBGL2_BARE];

/**
 * Creates a WebGPU or WebGL 2 graphics device. To create a device that renders nothing, such as
 * for headless use, create a {@link NullGraphicsDevice} instead.
 *
 * @param {HTMLCanvasElement} canvas - The canvas element.
 * @param {object} [options] - Graphics device options.
 * @param {string[]} [options.deviceTypes] - An array of DEVICETYPE_*** constants, defining the
 * order in which the devices are attempted to get created. Defaults to an empty array. If the
 * specified array does not contain {@link DEVICETYPE_WEBGL2}, it is internally added to its end.
 * Typically, you'd only specify {@link DEVICETYPE_WEBGPU}, or leave it empty. Use
 * {@link DEVICETYPE_WEBGPU_BARE} or {@link DEVICETYPE_WEBGL2_BARE} to create a device without
 * optional features and with the limits of the least capable devices, useful for testing on
 * constrained devices. Other device types, including {@link DEVICETYPE_NULL}, are ignored.
 * @param {boolean} [options.antialias] - Boolean that indicates whether or not to perform
 * anti-aliasing if possible. Defaults to true.
 * @param {boolean} [options.alpha] - Boolean that indicates whether the canvas composites with
 * the page behind it. Defaults to true. This is a compositing option rather than a memory one -
 * neither backend has an alpha-less backbuffer format that saves any space. The backends
 * implement it differently:
 *
 * - {@link DEVICETYPE_WEBGL2}: forwarded as the WebGL `alpha` context attribute, so the browser
 * decides whether the drawing buffer actually has an alpha channel. When it does not, the device's
 * `backBufferFormat` becomes {@link PIXELFORMAT_RGB8} rather than {@link PIXELFORMAT_RGBA8}, which
 * also changes the format of the scene color grab pass.
 * - {@link DEVICETYPE_WEBGPU}: selects the canvas alpha mode ('premultiplied' when true, 'opaque'
 * when false). The backbuffer always has an alpha channel, so `backBufferFormat` is unaffected and
 * 'opaque' simply tells the compositor to ignore the alpha that is already there.
 *
 * Compositing is premultiplied on both backends, so a transparent canvas needs a camera
 * {@link CameraComponent#clearColor} with both its alpha and its RGB set to zero. A non-zero color
 * with zero alpha is not valid premultiplied data and composites inconsistently across browsers.
 *
 * @param {string} [options.displayFormat] - The display format of the canvas. Defaults to
 * {@link DISPLAYFORMAT_LDR}. Can be:
 *
 * - {@link DISPLAYFORMAT_LDR}
 * - {@link DISPLAYFORMAT_LDR_SRGB}
 * - {@link DISPLAYFORMAT_HDR}
 *
 * @param {boolean} [options.depth] - Boolean that indicates that the drawing buffer is
 * requested to have a depth buffer of at least 16 bits. Defaults to true.
 * @param {boolean} [options.stencil] - Boolean that indicates that the drawing buffer is
 * requested to have a stencil buffer of at least 8 bits. Defaults to true.
 * @param {boolean} [options.xrCompatible] - Boolean that hints to the user agent to use a
 * compatible graphics adapter for an immersive XR device. When omitted in a browser, defaults to
 * `true` if `navigator.xr` is present, otherwise `false` (see {@link GraphicsDevice} constructor).
 * @param {'default'|'high-performance'|'low-power'} [options.powerPreference] - A hint indicating
 * what configuration of GPU would be selected. Possible values are:
 *
 * - 'default': Let the user agent decide which GPU configuration is most suitable. This is the
 * default value.
 * - 'high-performance': Prioritizes rendering performance over power consumption.
 * - 'low-power': Prioritizes power saving over rendering performance.
 *
 * Defaults to 'default'.
 * @param {boolean} [options.transientColor] - Boolean that requests the multi-sampled (MSAA)
 * color attachment of the back-buffer to be allocated as a transient ("memoryless") attachment,
 * allowing tile-based GPUs to keep its contents in on-chip memory and avoid VRAM allocation.
 * WebGPU only, and only effective when anti-aliasing (MSAA) is enabled - it has no effect on
 * single-sampled color, which is always presented. Ignored on devices without transient attachment
 * support. Incompatible with a scene color grab pass (`sceneColorMap`): the attachment must be
 * cleared on load and discarded on store. Defaults to false.
 * @param {boolean} [options.transientDepth] - Boolean that requests the back-buffer depth
 * attachment to be allocated as a transient ("memoryless") attachment (see `transientColor`).
 * Applies to both single- and multi-sampled depth. WebGPU only; ignored on devices without
 * transient attachment support. Incompatible with a scene depth grab pass (`sceneDepthMap`), a
 * depth prepass, or any depth resolve, as the depth cannot be sampled or copied out. Defaults to
 * false.
 * @returns {Promise<GraphicsDevice>} - Promise object representing the created graphics device.
 * It is rejected if none of the device types can be created, with an `AggregateError` whose
 * `errors` contain the error of each device type that failed.
 * @category Graphics
 */
function createGraphicsDevice(canvas, options = {}) {

    // a copy, so that the fallback added below does not modify the array passed in
    const deviceTypes = (options.deviceTypes ?? []).filter((deviceType) => {
        const supported = supportedDeviceTypes.includes(deviceType);
        Debug.call(() => {
            if (!supported) {
                Debug.warnOnce(`createGraphicsDevice does not create a device of type '${deviceType}', which is ignored. To create a null device, use new NullGraphicsDevice() instead.`);
            }
        });
        return supported;
    });

    // automatically added fallback, so the promise rejects only when WebGL 2 is not available either
    if (!deviceTypes.includes(DEVICETYPE_WEBGL2)) {
        deviceTypes.push(DEVICETYPE_WEBGL2);
    }

    // make a list of device creation functions in priority order
    const deviceCreateFuncs = [];
    for (let i = 0; i < deviceTypes.length; i++) {
        const deviceType = deviceTypes[i];

        if ((deviceType === DEVICETYPE_WEBGPU || deviceType === DEVICETYPE_WEBGPU_BARE) && getCanvasNavigatorGpu(canvas)) {
            const featureLevel = deviceType === DEVICETYPE_WEBGPU_BARE ? 'bare' : undefined;
            deviceCreateFuncs.push(() => {
                const device = new WebgpuGraphicsDevice(canvas, { ...options, featureLevel });
                return device.initWebGpu();
            });
        }

        if (deviceType === DEVICETYPE_WEBGL2 || deviceType === DEVICETYPE_WEBGL2_BARE) {
            deviceCreateFuncs.push(() => {
                return new WebglGraphicsDevice(canvas, { ...options, deviceType });
            });
        }
    }

    // execute each device creation function returning the first successful result
    return new Promise((resolve, reject) => {
        let attempt = 0;
        const errors = [];
        const next = () => {
            if (attempt >= deviceCreateFuncs.length) {
                reject(new AggregateError(errors, 'Failed to create a graphics device'));
            } else {
                // create the device inside a promise, so that a synchronous throw (as from the
                // WebGL device when WebGL 2 is unavailable) is handled below as a rejection,
                // rather than escaping from next
                new Promise((resolveAttempt) => {
                    resolveAttempt(deviceCreateFuncs[attempt++]());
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

export { createGraphicsDevice };
