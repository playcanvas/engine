/**
 * The part of {@link featureGsplat} that `#features/gsplat` resolves to when no platform package
 * condition is set: the one of WebGPU, whose GPU-side sorted rendering the application needs when
 * it runs on WebGPU. The renderer uses it on WebGPU devices only. The part of WebGL adds nothing.
 *
 * @ignore
 */
export { gsplatPlatform } from './gsplat-webgpu.js';
