import { WebglGpuProfiler } from './webgl-gpu-profiler.js';

/**
 * @import { GraphicsDevice } from '../graphics-device.js'
 * @import { GpuProfiler } from '../gpu-profiler.js'
 */

/**
 * Creates the GPU profiler of a WebGL device, for featureGpuProfiler. `#device/gpu-profiler`
 * resolves to this module under the `playcanvas-webgl` package condition.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @returns {GpuProfiler|null} The profiler, or null when the device is not a WebGL device.
 * @ignore
 */
const createGpuProfiler = (device) => {
    return device.isWebGL2 ? new WebglGpuProfiler(device) : null;
};

export { createGpuProfiler };
