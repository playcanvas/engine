import { WebgpuGpuProfiler } from './webgpu-gpu-profiler.js';

/**
 * @import { GraphicsDevice } from '../graphics-device.js'
 * @import { GpuProfiler } from '../gpu-profiler.js'
 */

/**
 * Creates the GPU profiler of a WebGPU device, for featureGpuProfiler. `#device/gpu-profiler`
 * resolves to this module under the `playcanvas-webgpu` package condition.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @returns {GpuProfiler|null} The profiler, or null when the device is not a WebGPU device.
 * @ignore
 */
const createGpuProfiler = (device) => {
    return device.isWebGPU ? new WebgpuGpuProfiler(device) : null;
};

export { createGpuProfiler };
