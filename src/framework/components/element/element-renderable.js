import { GraphNode } from '../../../scene/graph-node.js';

/**
 * @import { ElementComponent } from './component.js'
 * @import { Layer } from '../../../scene/layer.js'
 * @import { Material } from '../../../scene/materials/material.js'
 * @import { MeshInstance } from '../../../scene/mesh-instance.js'
 * @import { StencilParameters } from '../../../platform/graphics/stencil-parameters.js'
 * @import { Texture } from '../../../platform/graphics/texture.js'
 */

/**
 * Owns the mesh instances that an image or text element renders with, the node they are attached
 * to and their membership of the element's layers. The element and the batcher add the mesh
 * instances to the layers and remove them through this class only, so that they are never added
 * twice, and stay out of the layers while the batcher renders them instead.
 *
 * @ignore
 */
class ElementRenderable {
    /**
     * The node the mesh instances are attached to. It is a child of the element's entity.
     *
     * @type {GraphNode}
     */
    node;

    /**
     * The mesh instances. Use {@link ElementRenderable#addMeshInstance} and
     * {@link ElementRenderable#removeMeshInstance} to change them, so that the layers stay in sync.
     *
     * @type {MeshInstance[]}
     */
    meshInstances = [];

    /**
     * The stencil parameters of the mesh instances, set by the element's masks.
     *
     * @type {StencilParameters|null}
     */
    stencil = null;

    /**
     * Culls a screen space mesh instance against the camera's viewport or the element's mask.
     * Created once, so that changing the culling allocates nothing.
     *
     * @type {Function}
     */
    visibleFunc;

    /**
     * @type {ElementComponent}
     * @protected
     */
    _element;

    /**
     * Whether the mesh instances are in the element's layers. They are not while the element is
     * disabled, nor while the batcher renders them.
     *
     * @type {boolean}
     * @private
     */
    _inLayers = false;

    /**
     * @param {ElementComponent} element - The element that renders the mesh instances.
     */
    constructor(element) {
        this._element = element;

        this.node = new GraphNode();
        element.entity.addChild(this.node);

        this.visibleFunc = camera => element.isVisibleForCamera(camera);
    }

    destroy() {
        this.removeFromLayers();

        const meshInstances = this.meshInstances;
        for (let i = 0; i < meshInstances.length; i++) {
            meshInstances[i].destroy();
        }
        meshInstances.length = 0;

        // the node was added as a child of the entity, so detach it - otherwise it lingers in
        // entity.children for the lifetime of the entity
        this.node.remove();
    }

    /**
     * Whether the mesh instances are in the element's layers.
     *
     * @type {boolean}
     */
    get inLayers() {
        return this._inLayers;
    }

    /**
     * Adds the mesh instances to the element's layers, unless they are there already.
     */
    addToLayers() {
        if (!this._inLayers) {
            this._inLayers = true;
            this._addToLayers(this._element.layers, this.meshInstances);
        }
    }

    /**
     * Removes the mesh instances from the element's layers, if they are in them.
     */
    removeFromLayers() {
        if (this._inLayers) {
            this._inLayers = false;
            this._removeFromLayers(this._element.layers, this.meshInstances);
        }
    }

    /**
     * Moves the mesh instances to the element's layers after its list of layer IDs has changed.
     *
     * @param {ReadonlyArray<number>} oldLayers - The IDs of the layers the element was in before.
     */
    onLayersSet(oldLayers) {
        if (this._inLayers) {
            this._removeFromLayers(oldLayers, this.meshInstances);
            this._addToLayers(this._element.layers, this.meshInstances);
        }
    }

    /**
     * Adds the mesh instances to the layers of a new layer composition. The layers of the old one
     * keep them, as with the other components.
     */
    onLayersChanged() {
        if (this._inLayers) {
            this._addToLayers(this._element.layers, this.meshInstances);
        }
    }

    /**
     * @param {Layer} layer - A layer added to the layer composition.
     */
    onLayerAdded(layer) {
        if (this._inLayers && this._element.layers.indexOf(layer.id) >= 0) {
            layer.addMeshInstances(this.meshInstances);
        }
    }

    /**
     * @param {Layer} layer - A layer removed from the layer composition.
     */
    onLayerRemoved(layer) {
        if (this._inLayers && this._element.layers.indexOf(layer.id) >= 0) {
            layer.removeMeshInstances(this.meshInstances);
        }
    }

    /**
     * Adds a mesh instance, and adds it to the layers if the other mesh instances are in them.
     *
     * @param {MeshInstance} meshInstance - The mesh instance to add.
     */
    addMeshInstance(meshInstance) {
        this.meshInstances.push(meshInstance);
        if (this._inLayers) {
            this._addToLayers(this._element.layers, [meshInstance]);
        }
    }

    /**
     * Removes a mesh instance, and removes it from the layers. It is not destroyed.
     *
     * @param {MeshInstance} meshInstance - The mesh instance to remove.
     */
    removeMeshInstance(meshInstance) {
        const index = this.meshInstances.indexOf(meshInstance);
        if (index >= 0) {
            this.meshInstances.splice(index, 1);
            if (this._inLayers) {
                this._removeFromLayers(this._element.layers, [meshInstance]);
            }
        }
    }

    /**
     * @param {Material|null} material - The material of the mesh instances.
     */
    setMaterial(material) {
        const meshInstances = this.meshInstances;
        for (let i = 0; i < meshInstances.length; i++) {
            meshInstances[i].material = material;
        }
    }

    /**
     * @param {string} name - The name of the parameter.
     * @param {number|number[]|Float32Array|Texture} value - The value of the parameter.
     */
    setParameter(name, value) {
        const meshInstances = this.meshInstances;
        for (let i = 0; i < meshInstances.length; i++) {
            meshInstances[i].setParameter(name, value);
        }
    }

    /**
     * @param {string} name - The name of the parameter.
     */
    deleteParameter(name) {
        const meshInstances = this.meshInstances;
        for (let i = 0; i < meshInstances.length; i++) {
            meshInstances[i].deleteParameter(name);
        }
    }

    /**
     * @param {number} drawOrder - The draw order of the mesh instances.
     */
    setDrawOrder(drawOrder) {
        const meshInstances = this.meshInstances;
        for (let i = 0; i < meshInstances.length; i++) {
            meshInstances[i].drawOrder = drawOrder;
        }
    }

    /**
     * @param {boolean} cull - Whether the mesh instances are culled.
     * @param {boolean} useVisibleFunc - Whether {@link ElementRenderable#visibleFunc} culls them.
     */
    setCull(cull, useVisibleFunc) {
        const visibleFunc = useVisibleFunc ? this.visibleFunc : null;
        const meshInstances = this.meshInstances;
        for (let i = 0; i < meshInstances.length; i++) {
            meshInstances[i].cull = cull;
            meshInstances[i].isVisibleFunc = visibleFunc;
        }
    }

    /**
     * @param {boolean} screenSpace - Whether the mesh instances render in screen space.
     */
    setScreenSpace(screenSpace) {
        const meshInstances = this.meshInstances;
        for (let i = 0; i < meshInstances.length; i++) {
            meshInstances[i].screenSpace = screenSpace;
        }
    }

    /**
     * @param {number} layer - The legacy sort layer of the mesh instances.
     */
    setLayer(layer) {
        const meshInstances = this.meshInstances;
        for (let i = 0; i < meshInstances.length; i++) {
            meshInstances[i].layer = layer;
        }
    }

    /**
     * @param {StencilParameters|null} stencilParameters - The stencil parameters of the mesh
     * instances, for both faces.
     */
    setStencil(stencilParameters) {
        this.stencil = stencilParameters;
        const meshInstances = this.meshInstances;
        for (let i = 0; i < meshInstances.length; i++) {
            meshInstances[i].stencilFront = stencilParameters;
            meshInstances[i].stencilBack = stencilParameters;
        }
    }

    /**
     * Makes the mesh instances recompute their bounding boxes.
     */
    forceUpdateAabb() {
        const meshInstances = this.meshInstances;
        for (let i = 0; i < meshInstances.length; i++) {
            meshInstances[i]._aabbVer = -1;
        }
    }

    /**
     * @param {Function|null} fn - The function that computes the bounding boxes of the mesh
     * instances, or null to compute them from their meshes.
     */
    setAabbFunc(fn) {
        const meshInstances = this.meshInstances;
        for (let i = 0; i < meshInstances.length; i++) {
            meshInstances[i]._updateAabbFunc = fn;
        }
    }

    /**
     * @param {ReadonlyArray<number>} layerIds - The IDs of the layers.
     * @param {MeshInstance[]} meshInstances - The mesh instances to add.
     * @private
     */
    _addToLayers(layerIds, meshInstances) {
        const layers = this._element.system.app.scene.layers;
        for (let i = 0; i < layerIds.length; i++) {
            layers.getLayerById(layerIds[i])?.addMeshInstances(meshInstances);
        }
    }

    /**
     * @param {ReadonlyArray<number>} layerIds - The IDs of the layers.
     * @param {MeshInstance[]} meshInstances - The mesh instances to remove.
     * @private
     */
    _removeFromLayers(layerIds, meshInstances) {
        const layers = this._element.system.app.scene.layers;
        for (let i = 0; i < layerIds.length; i++) {
            layers.getLayerById(layerIds[i])?.removeMeshInstances(meshInstances);
        }
    }
}

export { ElementRenderable };
