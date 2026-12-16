import { Debug } from '../../core/debug.js';

import { MeshInstance } from '../../scene/mesh-instance.js';
import { MorphInstance } from '../../scene/morph-instance.js';

import { Entity } from '../entity.js';
import { Asset } from '../asset/asset.js';
import { VertexFormat } from '../../platform/graphics/vertex-format.js';
import { VertexBuffer } from '../../platform/graphics/vertex-buffer.js';

/**
 * @import { AnimTrack } from '../anim/evaluator/anim-track.js'
 * @import { AssetRegistry } from '../asset/asset-registry.js'
 * @import { GraphNode } from '../../scene/graph-node.js'
 * @import { Material } from '../../scene/materials/material.js'
 */

/**
 * Creates a loaded asset holding a resource created from a glTF file.
 *
 * @param {string} assetName - The name of the glTF asset.
 * @param {string} type - The type of the asset.
 * @param {*} resource - The resource of the asset.
 * @param {number} index - The index of the resource in the glTF file.
 * @returns {Asset} The asset.
 */
function createSubAsset(assetName, type, resource, index) {
    const subAsset = new Asset(`${assetName}/${type}/${index}`, type, {
        url: ''
    });
    subAsset.resource = resource;
    subAsset.loaded = true;
    return subAsset;
}

/**
 * Creates a single hierarchy from the root nodes of the glTF scenes: the single scene, or a new
 * node holding all of them.
 *
 * @template {GraphNode} T
 * @param {T[]} sceneNodes - The root nodes of the scenes.
 * @param {new (name: string) => T} nodeType - The class of the node to create as the parent of
 * multiple scenes.
 * @returns {T} The root of the hierarchy.
 * @ignore
 */
function createSceneHierarchy(sceneNodes, nodeType) {
    if (sceneNodes.length === 1) {
        return sceneNodes[0];
    }

    const root = new nodeType('SceneGroup');
    for (const scene of sceneNodes) {
        root.addChild(scene);
    }
    return root;
}

/**
 * The resource of a `gltf` (or `container`) asset, loaded from a glTF or GLB file by the
 * {@link GltfHandler}. It holds the assets created from the file - its renders, materials,
 * textures, animations and Gaussian splats - and instantiates entities from its scenes.
 *
 * @category Graphics
 */
class GltfResource {
    /**
     * An array of the render assets. Each holds the meshes of one glTF mesh.
     *
     * @type {Asset<'render'>[]}
     */
    renders;

    /**
     * An array of the {@link Material} and/or {@link StandardMaterial} assets.
     *
     * @type {Asset<'material'>[]}
     */
    materials;

    /**
     * An array of the {@link Texture} assets.
     *
     * @type {Asset<'texture'>[]}
     */
    textures;

    /**
     * An array of the animation assets. Each resource is an {@link AnimTrack}. Animations are only
     * loaded when the application installs {@link featureAnim}, and the array is empty otherwise.
     *
     * @type {Asset<'animation'>[]}
     */
    animations;

    /**
     * An array of the gsplat assets, created for meshes using the KHR_gaussian_splatting glTF
     * extension.
     *
     * @type {Asset<'gsplat'>[]}
     */
    gsplats;

    /**
     * Create a new GltfResource instance, adding the assets of its resources to the registry.
     *
     * @param {*} data - The glTF data created by the GlbParser.
     * @param {Asset} asset - The glTF asset.
     * @param {AssetRegistry} assets - The asset registry.
     * @param {Material} defaultMaterial - The material of meshes without one.
     * @ignore
     */
    constructor(data, asset, assets, defaultMaterial) {
        const createAsset = function (type, resource, index) {
            const subAsset = createSubAsset(asset.name, type, resource, index);
            assets.add(subAsset);
            return subAsset;
        };

        // render assets
        const renders = [];
        for (let i = 0; i < data.renders.length; ++i) {
            renders.push(createAsset('render', data.renders[i], i));
        }

        // create material assets
        const materials = [];
        for (let i = 0; i < data.materials.length; ++i) {
            materials.push(createAsset('material', data.materials[i], i));
        }

        // create animation assets
        const animations = [];
        for (let i = 0; i < data.animations.length; ++i) {
            animations.push(createAsset('animation', data.animations[i], i));
        }

        // create gsplat assets - flat list of assets, and per gltf-mesh lists used at
        // instantiation time
        const gsplats = [];
        const meshGSplats = [];
        if (data.gsplats) {
            for (let i = 0; i < data.gsplats.length; ++i) {
                const resources = data.gsplats[i];
                meshGSplats.push(resources ? resources.map((resource) => {
                    const gsplatAsset = createAsset('gsplat', resource, gsplats.length);
                    gsplats.push(gsplatAsset);
                    return gsplatAsset;
                }) : null);
            }
        }

        this.data = data;
        this._model = null;
        this._assetName = asset.name;
        this._assets = assets;
        this._defaultMaterial = defaultMaterial;
        this.renders = renders;
        this.materials = materials;
        this.textures = data.textures; // texture assets are created directly
        this.animations = animations;
        this.gsplats = gsplats;
        this._meshGSplats = meshGSplats;
    }

    get model() {
        if (!this._model) {
            // the model is created by the handler of model assets, which featureModel adds, so that
            // loading glTF does not bundle the model, which only the legacy model component uses
            const modelHandler = this._assets._loader.getHandler('model');
            Debug.assert(modelHandler, 'The model of a glTF resource needs featureModel, listed in AppOptions#features.');
            if (!modelHandler) {
                return null;
            }

            // create model only when needed
            const model = modelHandler.createGlbModel(this.data, this._defaultMaterial);
            const modelAsset = createSubAsset(this._assetName, 'model', model, 0);
            this._assets.add(modelAsset);
            this._model = modelAsset;
        }
        return this._model;
    }

    /**
     * Instantiates an entity with a model component. Needs {@link featureModel}, listed in
     * {@link AppOptions#features}, which brings the model component and the model of glTF
     * resources. Without it, this asserts in debug builds and returns null.
     *
     * @param {object} [options] - The initialization data for the model component type
     * {@link ModelComponent}.
     * @returns {Entity} A single entity with a model component. Model component internally
     * contains a hierarchy based on {@link GraphNode}.
     * @example
     * // load a glb file and instantiate an entity with a model component based on it
     * app.assets.loadFromUrl("statue.glb", "gltf", (err, asset) => {
     *     const entity = asset.resource.instantiateModelEntity({
     *         castShadows: true
     *     });
     *     app.root.addChild(entity);
     * });
     */
    instantiateModelEntity(options) {
        const model = this.model;
        if (!model) {
            return null;
        }

        const entity = new Entity(undefined, this._assets._loader._app);
        entity.addComponent('model', Object.assign({ type: 'asset', asset: model }, options));
        return entity;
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
     * app.assets.loadFromUrl("statue.glb", "gltf", (err, asset) => {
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

        const defaultMaterial = this._defaultMaterial;
        const skinnedMeshInstances = [];

        const createMeshInstance = function (root, mesh, materials, meshDefaultMaterials, skins, gltfNode, nodeInstancingMap) {

            // clone mesh instance
            const materialIndex = meshDefaultMaterials[mesh.id];
            const material = (materialIndex === undefined) ? defaultMaterial : materials[materialIndex];
            const meshInstance = new MeshInstance(mesh, material);

            // create morph instance
            if (mesh.morph) {
                meshInstance.morphInstance = new MorphInstance(mesh.morph);
            }

            // store data to set up skinning after the hierarchy is created
            if (gltfNode.hasOwnProperty('skin')) {
                skinnedMeshInstances.push({
                    meshInstance: meshInstance,
                    rootBone: root
                });
            }

            // if the node is instanced, hook up instancing
            const instData = nodeInstancingMap.get(gltfNode);
            if (instData) {

                const matrices = instData.matrices;
                const vbFormat = VertexFormat.getDefaultInstancingFormat(mesh.device);
                const vb = new VertexBuffer(mesh.device, vbFormat, matrices.length / 16, {
                    data: matrices
                });
                meshInstance.setInstancing(vb);

                // mark the vertex buffer for destruction when the mesh instance is destroyed
                meshInstance.instancingData._destroyVertexBuffer = true;
            }

            return meshInstance;
        };

        // helper function to recursively clone a hierarchy of GraphNodes to Entities
        const cloneHierarchy = (root, node, glb) => {

            const entity = new Entity(undefined, this._assets._loader._app);
            node._cloneInternal(entity);

            // first entity becomes the root
            if (!root) root = entity;

            // find all components needed for this node
            let attachedMi = null;
            let renderAsset = null;
            for (let i = 0; i < glb.nodes.length; i++) {
                const glbNode = glb.nodes[i];
                if (glbNode === node) {
                    const gltfNode = glb.gltf.nodes[i];

                    // mesh
                    if (gltfNode.hasOwnProperty('mesh')) {
                        const meshGroup = glb.renders[gltfNode.mesh].meshes;
                        renderAsset = this.renders[gltfNode.mesh];
                        for (let mi = 0; mi < meshGroup.length; mi++) {
                            const mesh = meshGroup[mi];
                            if (mesh) {
                                const cloneMi = createMeshInstance(root, mesh, glb.materials, glb.meshDefaultMaterials, glb.skins, gltfNode, glb.nodeInstancingMap);

                                // add it to list
                                if (!attachedMi) {
                                    attachedMi = [];
                                }
                                attachedMi.push(cloneMi);
                            }
                        }
                    }

                    // gaussian splats - the first one is added to the entity, additional splat
                    // primitives get child entities
                    if (gltfNode.hasOwnProperty('mesh')) {
                        const splatAssets = this._meshGSplats[gltfNode.mesh];
                        if (splatAssets) {
                            for (let sa = 0; sa < splatAssets.length; sa++) {
                                let target = entity;
                                if (sa > 0) {
                                    target = new Entity(`${entity.name}_gsplat_${sa}`, this._assets._loader._app);
                                    entity.addChild(target);
                                }
                                target.addComponent('gsplat', { asset: splatAssets[sa] });
                            }
                        }
                    }

                    // light - its component is cloned into the entity, as lights shine down the
                    // negative z-axis of their entity, as glTF lights do. The entity is cloned as a
                    // child instead when it is turned for featureLegacyLightDirection, or has no
                    // light component, from a light process callback of the application
                    if (glb.lights) {
                        const lightEntity = glb.lights.get(gltfNode);
                        if (lightEntity) {
                            const light = lightEntity.light;
                            if (light && !light.light._frame) {
                                light.system.cloneComponent(lightEntity, entity);
                            } else {
                                entity.addChild(lightEntity.clone());
                            }
                        }
                    }

                    // camera
                    if (glb.cameras) {
                        const cameraEntity = glb.cameras.get(gltfNode);
                        if (cameraEntity) {
                            // clone camera component into the entity
                            cameraEntity.camera.system.cloneComponent(cameraEntity, entity);
                        }
                    }
                }
            }

            // create render components for mesh instances
            if (attachedMi) {
                entity.addComponent('render', Object.assign({
                    type: 'asset',
                    meshInstances: attachedMi
                }, options));

                // assign asset id without recreating mesh instances which are already set up with materials
                entity.render.assignAsset(renderAsset);
            }

            // recursively clone children
            const children = node.children;
            for (let i = 0; i < children.length; i++) {
                const childClone = cloneHierarchy(root, children[i], glb);
                entity.addChild(childClone);
            }

            return entity;
        };

        // clone scenes hierarchies
        const sceneClones = [];
        for (const scene of this.data.scenes) {
            sceneClones.push(cloneHierarchy(null, scene, this.data));
        }

        // now that the hierarchy is created, set the root bone of the skinned render components - this creates the
        // skin instances of their mesh instances and resolves bones using the hierarchy. The render component
        // releases the skin instances it creates, so they are not created here.
        skinnedMeshInstances.forEach((data) => {
            data.meshInstance.node.render.rootBone = data.rootBone;
        });

        // return the scene hierarchy created from scene clones
        return createSceneHierarchy(sceneClones, Entity);
    }

    /**
     * Queries the list of available material variants.
     *
     * @returns {string[]} An array of variant names.
     */
    getMaterialVariants() {
        return this.data.variants ? Object.keys(this.data.variants) : [];
    }

    /**
     * Applies a material variant to an entity hierarchy.
     *
     * @param {Entity} entity - The entity root to which material variants will be applied.
     * @param {string} [name] - The name of the variant, as queried from getMaterialVariants, if
     * null the variant will be reset to the default.
     * @example
     * // load a glb file and instantiate an entity with a render component based on it
     * app.assets.loadFromUrl("statue.glb", "gltf", (err, asset) => {
     *     const entity = asset.resource.instantiateRenderEntity({
     *         castShadows: true
     *     });
     *     app.root.addChild(entity);
     *     const materialVariants = asset.resource.getMaterialVariants();
     *     asset.resource.applyMaterialVariant(entity, materialVariants[0]);
     * });
     */
    applyMaterialVariant(entity, name) {
        const variant = name ? this.data.variants[name] : null;
        if (variant === undefined) {
            Debug.warn(`No variant named ${name} exists in resource`);
            return;
        }
        const renders = entity.findComponents('render');
        for (let i = 0; i < renders.length; i++) {
            const renderComponent = renders[i];
            this._applyMaterialVariant(variant, renderComponent.meshInstances);
        }
    }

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
     * app.assets.loadFromUrl("statue.glb", "gltf", (err, asset) => {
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
    applyMaterialVariantInstances(instances, name) {
        const variant = name ? this.data.variants[name] : null;
        if (variant === undefined) {
            Debug.warn(`No variant named ${name} exists in resource`);
            return;
        }
        this._applyMaterialVariant(variant, instances);
    }

    /**
     * @param {*} variant - The variant index, or null for the default materials.
     * @param {MeshInstance[]} instances - The mesh instances.
     * @private
     */
    _applyMaterialVariant(variant, instances) {
        instances.forEach((instance) => {
            if (variant === null) {
                instance.material = this._defaultMaterial;
            } else {
                const meshVariants = this.data.meshVariants[instance.mesh.id];
                if (meshVariants) {
                    instance.material = this.data.materials[meshVariants[variant]];
                }
            }
            Debug.assert(instance.material);
        });
    }

    /**
     * Destroys the resource, removing the assets it created from the registry and unloading them.
     * Called when the glTF asset is unloaded.
     *
     * @ignore
     */
    destroy() {
        const registry = this._assets;

        const destroyAsset = function (asset) {
            registry.remove(asset);
            asset.unload();
        };

        const destroyAssets = function (assets) {
            assets.forEach((asset) => {
                destroyAsset(asset);
            });
        };

        // unload and destroy assets
        if (this.animations) {
            destroyAssets(this.animations);
            this.animations = null;
        }

        if (this.textures) {
            destroyAssets(this.textures);
            this.textures = null;
        }

        if (this.materials) {
            destroyAssets(this.materials);
            this.materials = null;
        }

        if (this.renders) {
            destroyAssets(this.renders);
            this.renders = null;
        }

        if (this.gsplats) {
            destroyAssets(this.gsplats);
            this.gsplats = null;
            this._meshGSplats = null;
        }

        if (this._model) {
            destroyAsset(this._model);
            this._model = null;
        }

        this.data = null;
        this.assets = null;
    }
}

// The previous name of the class, from when it was named after the container asset type. The
// alias is the class itself, so instanceof checks keep working, and its type, so type annotations
// do. The build copies the deprecation of the const onto its typedef
// (utils/plugins/rollup-types-fixup.mjs).

/**
 * @deprecated Use GltfResource instead.
 * @ignore
 */
const ContainerResource = GltfResource;

/** @typedef {GltfResource} ContainerResource */

export { GltfResource, createSceneHierarchy, ContainerResource };
