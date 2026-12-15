/**
 * The source of a shader of the language the bundle leaves out. Under the `playcanvas-webgl`
 * package condition, `#wgsl/*` imports resolve to this module, and under `playcanvas-webgpu`,
 * `#glsl/*` imports do, so the shaders of the other language are not bundled. A device of the
 * condition's platform never reads it, as it only uses the shaders of its own language.
 *
 * @type {string}
 * @ignore
 */
export default '';
