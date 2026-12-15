/**
 * Reports, in debug builds, a device created for the other platform than the platform package
 * condition the engine was bundled with, whose shaders the bundle left out. `#platform-condition`
 * resolves to this module when no platform condition is set, and the engine then holds the
 * shaders of both WebGL and WebGPU, so a device of either platform is valid. Under
 * `playcanvas-webgl` or `playcanvas-webgpu`, it resolves to the module of that platform instead,
 * which reports a device of the other one.
 *
 * Devices call it inside `Debug.call`, so that release builds leave out the call and the module.
 *
 * @param {'webgl'|'webgpu'} platform - The platform of the device being created.
 * @ignore
 */
export const checkPlatformCondition = (platform) => {};
