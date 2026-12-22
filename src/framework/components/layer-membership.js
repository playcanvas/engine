/**
 * @import { Component } from './component.js'
 * @import { EventHandle } from '../../core/event-handle.js'
 * @import { Layer } from '../../scene/layer.js'
 * @import { LayerComposition } from '../../scene/composition/layer-composition.js'
 */

/**
 * What a component needs to be a member of layers.
 *
 * @typedef {object} LayerMember
 * @property {ReadonlyArray<number>} layers - The IDs of the layers the component belongs to.
 * @property {(layer: Layer) => void} _addToLayer - Adds the component to a single layer. Can be
 * called for a layer the component is already in.
 * @property {(layer: Layer) => void} _removeFromLayer - Removes the component from a single layer.
 * Can be called for a layer the component is not in.
 * @ignore
 */

/**
 * Keeps a component in the layers listed in its `layers` property. While the component is enabled,
 * this follows the layer composition of the scene, and adds the component to its layers when the
 * composition is replaced, and when one of them is added to the composition later.
 *
 * @ignore
 */
class LayerMembership {
    /**
     * @type {Component & LayerMember}
     * @private
     */
    _component;

    /**
     * @type {(() => void)|null}
     * @private
     */
    _onReplaced;

    /**
     * @type {EventHandle|null}
     * @private
     */
    _evtSetLayers = null;

    /**
     * @type {EventHandle|null}
     * @private
     */
    _evtAdd = null;

    /**
     * @type {EventHandle|null}
     * @private
     */
    _evtRemove = null;

    /**
     * @param {Component & LayerMember} component - The component to keep in its layers.
     * @param {() => void} [onReplaced] - Adds the component to its layers after the composition is
     * replaced. Defaults to {@link LayerMembership#add}.
     */
    constructor(component, onReplaced) {
        this._component = component;
        this._onReplaced = onReplaced ?? null;
    }

    /**
     * Starts following the layer composition of the scene. This does not add the component to the
     * layers that are in it already.
     */
    follow() {
        const { scene } = this._component.system.app;

        this._evtSetLayers?.off();
        this._evtSetLayers = scene.on('set:layers', this._onSetLayers, this);

        this._followComposition(scene.layers);
    }

    /**
     * Stops following the layer composition of the scene. This does not remove the component from
     * its layers.
     */
    unfollow() {
        this._evtSetLayers?.off();
        this._evtSetLayers = null;

        this._followComposition(null);
    }

    /**
     * Adds the component to those of its layers that are in the composition.
     */
    add() {
        const component = this._component;
        const composition = component.system.app.scene.layers;
        const ids = component.layers;
        for (let i = 0; i < ids.length; i++) {
            const layer = composition.getLayerById(ids[i]);
            if (layer) {
                component._addToLayer(layer);
            }
        }
    }

    /**
     * Removes the component from those of its layers that are in the composition.
     */
    remove() {
        const component = this._component;
        const composition = component.system.app.scene.layers;
        const ids = component.layers;
        for (let i = 0; i < ids.length; i++) {
            const layer = composition.getLayerById(ids[i]);
            if (layer) {
                component._removeFromLayer(layer);
            }
        }
    }

    /**
     * @param {LayerComposition|null} composition - The composition to follow instead of the
     * current one.
     * @private
     */
    _followComposition(composition) {
        this._evtAdd?.off();
        this._evtAdd = composition?.on('add', this._onLayerAdded, this) ?? null;

        this._evtRemove?.off();
        this._evtRemove = composition?.on('remove', this._onLayerRemoved, this) ?? null;
    }

    /**
     * @param {LayerComposition} oldComposition - The composition that was replaced. Its layers
     * keep the component.
     * @param {LayerComposition} newComposition - The composition that replaces it.
     * @private
     */
    _onSetLayers(oldComposition, newComposition) {
        this._followComposition(newComposition);

        if (this._onReplaced) {
            this._onReplaced();
        } else {
            this.add();
        }
    }

    /**
     * @param {Layer} layer - The layer added to the composition.
     * @private
     */
    _onLayerAdded(layer) {
        if (this._component.layers.includes(layer.id)) {
            this._component._addToLayer(layer);
        }
    }

    /**
     * @param {Layer} layer - The layer removed from the composition.
     * @private
     */
    _onLayerRemoved(layer) {
        if (this._component.layers.includes(layer.id)) {
            this._component._removeFromLayer(layer);
        }
    }
}

export { LayerMembership };
