import { Debug } from '../../../core/debug.js';

/**
 * Reports, in debug builds, a WebGL device created by an engine bundled with the
 * `playcanvas-webgpu` package condition, which leaves out the WebGL shaders.
 * `#platform-condition` resolves to this module under that condition.
 *
 * @param {'webgl'|'webgpu'} platform - The platform of the device being created.
 * @ignore
 */
export const checkPlatformCondition = (platform) => {
    if (platform === 'webgl') {
        Debug.error('A WebGL device is created, but the engine was bundled with the \'playcanvas-webgpu\' package condition, which leaves out the WebGL shaders. Bundle with \'playcanvas-webgl\', or with no platform condition to support both.');
    }
};
