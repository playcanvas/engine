/**
 * The platform package condition the engine was bundled with: `#platform-condition` resolves to
 * this module under `playcanvas-webgl`, which leaves out the WebGPU shaders.
 *
 * @type {'webgl'|'webgpu'|null}
 * @ignore
 */
export const platformCondition = 'webgl';
