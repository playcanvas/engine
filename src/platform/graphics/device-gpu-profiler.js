import { createGpuProfiler as createWebglGpuProfiler } from './webgl/device-gpu-profiler-webgl.js';
import { createGpuProfiler as createWebgpuGpuProfiler } from './webgpu/device-gpu-profiler-webgpu.js';

/**
 * @import { GraphicsDevice } from './graphics-device.js'
 * @import { GpuProfiler } from './gpu-profiler.js'
 */

/**
 * Creates the GPU profiler of a device, for featureGpuProfiler. `#device/gpu-profiler` resolves to
 * this module when no platform package condition is set, so it holds the profilers of both
 * devices. Under `playcanvas-webgl` or `playcanvas-webgpu`, it resolves to the profiler of that
 * platform instead, and the profiler of the other one is left out of the bundle.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @returns {GpuProfiler|null} The profiler, or null for a device without one, such as the null
 * device.
 * @ignore
 */
const createGpuProfiler = (device) => {
    return createWebgpuGpuProfiler(device) ?? createWebglGpuProfiler(device);
};

export { createGpuProfiler };
