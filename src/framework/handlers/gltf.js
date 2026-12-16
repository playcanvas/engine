import { Debug } from '../../core/debug.js';
import { path } from '../../core/path.js';
import { Asset } from '../asset/asset.js';
import { GlbParser } from '../parsers/glb-parser.js';
import { getGlbResourceExtensions } from '../parsers/glb-resource-extension.js';
import { GltfResource } from '../parsers/gltf-resource.js';
import { ResourceHandler } from './handler.js';

/**
 * @import { AppBase } from '../app-base.js'
 * @import { Material } from '../../scene/materials/material.js'
 * @import { ResourceHandlerCallback } from './handler.js'
 */

/**
 * Resource handler for the `gltf` asset type, and for the `container` type, its older name. Loads
 * glTF and GLB files, whose meshes, materials, textures, animations and Gaussian splats become one
 * {@link GltfResource}. It is registered by {@link featureGltfAssets}, or the glTF features it
 * brings, listed in {@link AppOptions#features}, and reached with `app.loader.getHandler('gltf')`.
 *
 * For glTF files, the asset options object can be used to pass load time callbacks for handling
 * the various resources at different stages of loading. The table below lists the resource types
 * and the corresponding supported process functions.
 *
 * | resource   | preprocess | process | processAsync | postprocess |
 * | ---------- | :--------: | :-----: | :----------: | :---------: |
 * | global     |      √     |         |              |      √      |
 * | node       |      √     |    √    |              |      √      |
 * | light      |      √     |    √    |              |      √      |
 * | camera     |      √     |    √    |              |      √      |
 * | animation  |      √     |         |              |      √      |
 * | material   |      √     |    √    |              |      √      |
 * | image      |      √     |         |      √       |      √      |
 * | texture    |      √     |         |      √       |      √      |
 * | buffer     |      √     |         |      √       |      √      |
 * | bufferView |      √     |         |      √       |      √      |
 *
 * Images are loaded only when a texture uses them, and the image callbacks are called for those
 * images only. A texture using `KHR_texture_basisu` uses its Basis image when
 * {@link featureTextureBasis} is listed in {@link AppOptions#features}, and its fallback image
 * otherwise. Meshes compressed with `KHR_draco_mesh_compression` need {@link featureGltfDraco}, and
 * data compressed with `KHR_meshopt_compression` or `EXT_meshopt_compression` needs
 * {@link featureGltfMeshopt}.
 *
 * Additional options that can be passed for glTF files:
 * [options.morphPreserveData] - When true, the morph target keeps its data passed using the options,
 * allowing the clone operation.
 * [options.morphPreferHighPrecision] - When true, high precision storage for morph targets should
 * be preferred. This is faster to create and allows higher precision, but takes more memory and
 * might be slower to render. Defaults to false.
 * [options.skipMeshes] - When true, the meshes and gaussian splats from the glTF file are not
 * created. This can be useful if you only need access to textures or animations and similar.
 *
 * For example, to receive a texture preprocess callback:
 *
 * ```javascript
 * const gltfAsset = new Asset(filename, 'gltf', { url: url, filename: filename }, null, {
 *     texture: {
 *         preprocess: (gltfTexture) => {
 *             console.log("texture preprocess");
 *         }
 *     }
 * });
 * ```
 *
 * @category Asset
 */
class GltfHandler extends ResourceHandler {
    /**
     * The material of meshes without one, shared by all glTF files the handler loads.
     *
     * @type {Material}
     * @private
     */
    _defaultMaterial;

    /**
     * Create a new GltfHandler instance.
     *
     * @param {AppBase} app - The running {@link AppBase}.
     * @ignore
     */
    constructor(app) {
        super(app, 'gltf');
        this._defaultMaterial = GlbParser.createDefaultMaterial();
    }

    /**
     * @param {string | {load: string, original: string}} url - The URL of the glTF file, or a
     * structure containing the load URL and the original URL.
     * @param {ResourceHandlerCallback} callback - Called with the {@link GltfResource}, or an
     * error.
     * @param {Asset} [asset] - The asset being loaded.
     * @ignore
     */
    load(url, callback, asset) {
        if (typeof url === 'string') {
            url = {
                load: url,
                original: url
            };
        }

        Asset.fetchArrayBuffer(url.load, (err, result) => {
            if (err) {
                callback(err);
            } else if (this._app.graphicsDevice._destroyed) {
                // nothing cancels the download, so it can complete after the application was
                // destroyed. Skip the parse, which needs the destroyed asset registry and device -
                // the loader drops the result anyway.
                callback(null, null);
            } else {
                GlbParser.parse(
                    url.original.split('?')[0],
                    path.extractPath(url.load),
                    result,
                    this._app.graphicsDevice,
                    asset.registry,
                    asset.options,
                    getGlbResourceExtensions(this._app.loader),
                    (err, result) => {
                        if (err) {
                            callback(err);
                        } else {
                            Debug.call(() => {
                                const count = result.gltf.animations?.length ?? 0;
                                if (count > 0 && result.animations.length === 0) {
                                    Debug.warnOnce(`The ${count} animations of ${url.original} are not loaded, as their loading is installed by featureAnim. Add it to AppOptions#features to load them.`);
                                }
                            });

                            callback(null, new GltfResource(result, asset, this._app.assets, this._defaultMaterial));
                        }
                    });
            }
        }, asset, this.maxRetries);
    }
}

// The previous name of the class, from when it was named after the container asset type. The
// alias is the class itself, so instanceof checks keep working, and its type, so type annotations
// do. The build copies the deprecation of the const onto its typedef
// (utils/plugins/rollup-types-fixup.mjs).

/**
 * @deprecated Use GltfHandler instead.
 * @ignore
 */
const ContainerHandler = GltfHandler;

/** @typedef {GltfHandler} ContainerHandler */

export { GltfHandler, ContainerHandler };
