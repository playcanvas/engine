import { DEVICETYPE_WEBGL2, DEVICETYPE_WEBGL2_BARE, DEVICETYPE_WEBGPU, DEVICETYPE_WEBGPU_BARE } from './constants.js';
import { createGraphicsDeviceFrom } from './graphics-device-create-core.js';
import { createWebglDevice } from './graphics-device-create-webgl.js';
import { createWebgpuDevice } from './graphics-device-create-webgpu.js';

/**
 * @import { GraphicsDevice } from './graphics-device.js'
 */

/**
 * Creates a WebGPU or WebGL 2 graphics device. To create a device that renders nothing, such as
 * for headless use, create a {@link NullGraphicsDevice} instead.
 *
 * @param {HTMLCanvasElement} canvas - The canvas element.
 * @param {object} [options] - Graphics device options.
 * @param {string[]} [options.deviceTypes] - An array of DEVICETYPE_*** constants, defining the
 * order in which the devices are attempted to get created. Defaults to
 * `[DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2]`, which creates a WebGPU device where the browser
 * supports it, and a WebGL 2 device otherwise. If the specified array does not contain
 * {@link DEVICETYPE_WEBGL2}, it is internally added to its end, so WebGL 2 is always attempted
 * last. Specify `[DEVICETYPE_WEBGL2]` to create a WebGL 2 device only, or
 * `[DEVICETYPE_WEBGL2, DEVICETYPE_WEBGPU]` to prefer WebGL 2. Use {@link DEVICETYPE_WEBGPU_BARE}
 * or {@link DEVICETYPE_WEBGL2_BARE} to create a device without optional features and with the
 * limits of the least capable devices, useful for testing on constrained devices. Other device
 * types, including {@link DEVICETYPE_NULL}, are ignored.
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
    return createGraphicsDeviceFrom(canvas, options, {
        entry: 'playcanvas',
        creators: new Map([
            [DEVICETYPE_WEBGPU, createWebgpuDevice],
            [DEVICETYPE_WEBGPU_BARE, createWebgpuDevice],
            [DEVICETYPE_WEBGL2, createWebglDevice],
            [DEVICETYPE_WEBGL2_BARE, createWebglDevice]
        ]),
        defaultDeviceTypes: [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2],
        fallbackDeviceType: DEVICETYPE_WEBGL2
    });
}

export { createGraphicsDevice };
