/**
 * The platform package condition the engine was bundled with: `'webgl'` for `playcanvas-webgl`,
 * `'webgpu'` for `playcanvas-webgpu`, or `null` without one. `#platform-condition` resolves to
 * this module when no platform condition is set, and the engine then holds the shaders of both
 * WebGL and WebGPU. With a condition, it resolves to the module of that platform, and each device
 * refuses to be created for the other platform, whose shaders the bundle left out.
 *
 * @type {'webgl'|'webgpu'|null}
 * @ignore
 */
export const platformCondition = null;
