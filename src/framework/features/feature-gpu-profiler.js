import { createGpuProfiler } from '#device/gpu-profiler';
import { Feature } from '../../scene/features/feature.js';
import { FEATURE_GPU_PROFILER } from './constants.js';

/**
 * GPU profiling: {@link GraphicsDevice#gpuProfiler}, which measures the GPU time of each frame and
 * of its render and compute passes, read through {@link AppStats#gpuFrameTime}. Add it to
 * {@link AppOptions#features} to profile the GPU, then enable the profiler. Without it,
 * `device.gpuProfiler` is null. {@link MiniStats} installs it for its GPU graphs. WebGL needs the
 * disjoint timer query extension and WebGPU the timestamp-query feature; without them the profiler
 * produces no timings.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureGpuProfiler];
 * // after app.init(options)
 * app.graphicsDevice.gpuProfiler.enabled = true;
 */
export const featureGpuProfiler = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_GPU_PROFILER,
    // #endif
    // creates the profiler of the device, of the platform package condition, or of both devices
    // without one. It belongs to the device, so applications sharing the device share it.
    install: (host) => {
        const device = host.graphicsDevice;
        device.gpuProfiler ??= createGpuProfiler(device);
    }
});
