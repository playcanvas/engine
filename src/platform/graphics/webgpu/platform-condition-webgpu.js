/**
 * The platform package condition the engine was bundled with: `#platform-condition` resolves to
 * this module under `playcanvas-webgpu`, which leaves out the WebGL shaders.
 *
 * @type {'webgl'|'webgpu'|null}
 * @ignore
 */
export const platformCondition = 'webgpu';
