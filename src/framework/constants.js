/**
 * When resizing the window the size of the canvas will not change.
 */
export const FILLMODE_NONE = 'NONE';

/**
 * When resizing the window the size of the canvas will change to fill the window exactly.
 */
export const FILLMODE_FILL_WINDOW = 'FILL_WINDOW';

/**
 * When resizing the window the size of the canvas will change to fill the window as best it can,
 * while maintaining the same aspect ratio.
 */
export const FILLMODE_KEEP_ASPECT = 'KEEP_ASPECT';

/**
 * When the canvas is resized the resolution of the canvas will change to match the size of the
 * canvas.
 */
export const RESOLUTION_AUTO = 'AUTO';

/**
 * When the canvas is resized the resolution of the canvas will remain at the same value and the
 * output will just be scaled to fit the canvas.
 */
export const RESOLUTION_FIXED = 'FIXED';

/**
 * The name of the Ammo.js physics module, for {@link WasmModule}. Load it with
 * {@link WasmModule.getInstance} before the physics backend is created, which uses the `Ammo`
 * global the module defines.
 */
export const WASMMODULE_AMMO = 'Ammo';

/**
 * The name of the Basis Universal transcoder module, for {@link WasmModule}, which transcodes the
 * Basis and KTX2 textures {@link featureTextureBasis} loads. It runs on web workers.
 */
export const WASMMODULE_BASIS = 'BASIS';

/**
 * The name of the Draco mesh decoder module, for {@link WasmModule}, which decodes the Draco
 * compressed glTF meshes {@link featureGltfDraco} loads. It runs on web workers.
 */
export const WASMMODULE_DRACO = 'DracoDecoderModule';

/**
 * The name of the meshoptimizer decoder module, for {@link WasmModule}, which decodes the meshopt
 * compressed glTF data {@link featureGltfMeshopt} loads. It is a JavaScript module, set by its
 * `url` or as the decoder object itself.
 */
export const WASMMODULE_MESHOPT = 'MeshoptDecoder';

/**
 * The name of the zstd decoder module, for {@link WasmModule}, which decompresses the zstd
 * compressed data of Gaussian splat files.
 */
export const WASMMODULE_ZSTD = 'ZstdDecoderModule';
