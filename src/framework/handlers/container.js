import { GlbContainerParser } from '../parsers/glb-container-parser.js';
import { ResourceHandler } from './handler.js';

/**
 * @import { AnimTrack } from '../anim/evaluator/anim-track.js'
 * @import { AppBase } from '../app-base.js'
 * @import { Asset } from '../asset/asset.js'
 * @import { Entity } from '../entity.js'
 * @import { MeshInstance } from '../../scene/mesh-instance.js'
 */

/**
 * Container for a list of animations, textures, materials, renders, gsplats and a model.
 *
 * @interface
 * @category Graphics
 */
class ContainerResource {
    // The fields are initialized only so that they are declared, and therefore emitted into the
    // type declarations, without tripping strictPropertyInitialization. The engine never
    // instantiates this interface stub: GlbContainerResource implements it without extending it.

    /**
     * An array of the render assets. Each holds the meshes of one glTF mesh.
     *
     * @type {Asset<'render'>[]}
     */
    renders = [];

    /**
     * An array of the {@link Material} and/or {@link StandardMaterial} assets.
     *
     * @type {Asset<'material'>[]}
     */
    materials = [];

    /**
     * An array of the {@link Texture} assets.
     *
     * @type {Asset<'texture'>[]}
     */
    textures = [];

    /**
     * An array of the animation assets. Each resource is an {@link AnimTrack}. Animations are only
     * loaded when the application installs {@link featureAnim}, and the array is empty otherwise.
     *
     * @type {Asset<'animation'>[]}
     */
    animations = [];

    /**
     * An array of the gsplat assets, created for meshes using the KHR_gaussian_splatting glTF
     * extension.
     *
     * @type {Asset<'gsplat'>[]}
     */
    gsplats = [];

    /**
     * Instantiates an entity with a model component. Needs {@link featureModel}, listed in
     * {@link AppOptions#features}, which brings the model component and the model of containers.
     * Without it, this asserts in debug builds and returns null.
     *
     * @param {object} [options] - The initialization data for the model component type
     * {@link ModelComponent}.
     * @returns {Entity} A single entity with a model component. Model component internally
     * contains a hierarchy based on {@link GraphNode}.
     * @example
     * // load a glb file and instantiate an entity with a model component based on it
     * app.assets.loadFromUrl("statue.glb", "container", (err, asset) => {
     *     const entity = asset.resource.instantiateModelEntity({
     *         castShadows: true
     *     });
     *     app.root.addChild(entity);
     * });
     */
    instantiateModelEntity(options) {
        return null;
    }

    /**
     * Instantiates an entity with a render component.
     *
     * @param {object} [options] - The initialization data for the render component type
     * {@link RenderComponent}.
     * @returns {Entity} A hierarchy of entities with render components on entities containing
     * renderable geometry.
     * @example
     * // load a glb file and instantiate an entity with a render component based on it
     * app.assets.loadFromUrl("statue.glb", "container", (err, asset) => {
     *     const entity = asset.resource.instantiateRenderEntity({
     *         castShadows: true
     *     });
     *     app.root.addChild(entity);
     *
     *     // find all render components containing mesh instances, and change blend mode on their materials
     *     const renders = entity.findComponents("render");
     *     renders.forEach((render) => {
     *         render.meshInstances.forEach((meshInstance) => {
     *             meshInstance.material.blendType = BLEND_MULTIPLICATIVE;
     *             meshInstance.material.update();
     *         });
     *     });
     * });
     */
    instantiateRenderEntity(options) {
        return null;
    }

    /**
     * Queries the list of available material variants.
     *
     * @returns {string[]} An array of variant names.
     */
    getMaterialVariants() {
        return null;
    }

    /**
     * Applies a material variant to an entity hierarchy.
     *
     * @param {Entity} entity - The entity root to which material variants will be applied.
     * @param {string} [name] - The name of the variant, as queried from getMaterialVariants, if
     * null the variant will be reset to the default.
     * @example
     * // load a glb file and instantiate an entity with a render component based on it
     * app.assets.loadFromUrl("statue.glb", "container", (err, asset) => {
     *     const entity = asset.resource.instantiateRenderEntity({
     *         castShadows: true
     *     });
     *     app.root.addChild(entity);
     *     const materialVariants = asset.resource.getMaterialVariants();
     *     asset.resource.applyMaterialVariant(entity, materialVariants[0]);
     * });
     */
    applyMaterialVariant(entity, name) {}

    /**
     * Applies a material variant to a set of mesh instances. Compared to the applyMaterialVariant,
     * this method allows for setting the variant on a specific set of mesh instances instead of the
     * whole entity.
     *
     * @param {MeshInstance[]} instances - An array of mesh instances.
     * @param {string} [name] - The name of the variant, as queried by getMaterialVariants. If null,
     * the variant will be reset to the default.
     * @example
     * // load a glb file and instantiate an entity with a render component based on it
     * app.assets.loadFromUrl("statue.glb", "container", (err, asset) => {
     *     const entity = asset.resource.instantiateRenderEntity({
     *         castShadows: true
     *     });
     *     app.root.addChild(entity);
     *     const materialVariants = asset.resource.getMaterialVariants();
     *     const renders = entity.findComponents("render");
     *     for (let i = 0; i < renders.length; i++) {
     *         const renderComponent = renders[i];
     *         asset.resource.applyMaterialVariantInstances(renderComponent.meshInstances, materialVariants[0]);
     *     }
     * });
     */
    applyMaterialVariantInstances(instances, name) {}
}

/**
 * Resource handler for the `container` asset type. Loads glTF and GLB files, whose meshes,
 * materials, textures, animations and Gaussian splats become one {@link ContainerResource}. It is
 * registered by {@link featureGltfAssets}, or the glTF features it brings, listed in
 * {@link AppOptions#features}, and reached with `app.loader.getHandler('container')`.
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
 * [options.skipMeshes] - When true, the meshes and gaussian splats from the container are not
 * created. This can be useful if you only need access to textures or animations and similar.
 *
 * For example, to receive a texture preprocess callback:
 *
 * ```javascript
 * const containerAsset = new Asset(filename, 'container', { url: url, filename: filename }, null, {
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
class ContainerHandler extends ResourceHandler {
    /**
     * Create a new ContainerResource instance.
     *
     * @param {AppBase} app - The running {@link AppBase}.
     * @ignore
     */
    constructor(app) {
        super(app, 'container');

        // GLB is the only built-in container format and acts as the catch-all; users can register
        // more specific parsers (for example usdz), which are consulted first (newest-first).
        this.addParser(new GlbContainerParser(app.graphicsDevice, app.assets));
    }
}

export { ContainerResource, ContainerHandler };
