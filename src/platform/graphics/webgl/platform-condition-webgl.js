import { Debug } from '../../../core/debug.js';

/**
 * Reports, in debug builds, a WebGPU device created by an engine bundled with the
 * `playcanvas-webgl` package condition, which leaves out the WebGPU shaders.
 * `#platform-condition` resolves to this module under that condition.
 *
 * @param {'webgl'|'webgpu'} platform - The platform of the device being created.
 * @ignore
 */
export const checkPlatformCondition = (platform) => {
    if (platform === 'webgpu') {
        Debug.error('A WebGPU device is created, but the engine was bundled with the \'playcanvas-webgl\' package condition, which leaves out the WebGPU shaders. Bundle with \'playcanvas-webgpu\', or with no platform condition to support both.');
    }
};
