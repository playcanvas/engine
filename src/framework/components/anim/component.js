import { Debug } from '../../../core/debug.js';
import { Asset } from '../../asset/asset.js';
import { AnimEvaluator } from '../../anim/evaluator/anim-evaluator.js';
import { AnimController } from '../../anim/controller/anim-controller.js';
import { Component } from '../component.js';
import { AnimComponentBinder } from './component-binder.js';
import { AnimComponentLayer } from './component-layer.js';
import { AnimStateGraph } from '../../anim/state-graph/anim-state-graph.js';
import { Entity } from '../../entity.js';
import {
    ANIM_PARAMETER_BOOLEAN, ANIM_PARAMETER_FLOAT, ANIM_PARAMETER_INTEGER, ANIM_PARAMETER_TRIGGER, ANIM_CONTROL_STATES,
    OFFSCREENUPDATE_FULL, OFFSCREENUPDATE_NONE
} from '../../anim/controller/constants.js';
import { AnimTrack } from '../../anim/evaluator/anim-track.js';

// the result of AnimComponent#update
const ANIMUPDATE_EVALUATED = 0;
const ANIMUPDATE_OFFSCREEN = 1;
const ANIMUPDATE_INTERVAL = 2;

// for each evaluation interval, the number of anim components assigned a phase of it, used to spread
// the components with the same interval over the frames of the interval
const evaluationPhaseCounters = new Map();

// Distinguish generated runtime metadata from authored empty graphs, including when cloning.
class RuntimeAnimStateGraph extends AnimStateGraph { }

/**
 * The AnimComponent enables an {@link Entity} to play back animations on models and entity
 * properties. Animations are driven by animation state graphs, which can be authored in the
 * PlayCanvas Editor or constructed programmatically, and support blending between multiple
 * layers and clips.
 *
 * You should never need to use the AnimComponent constructor directly. To add an AnimComponent
 * to an {@link Entity}, use {@link Entity#addComponent}:
 *
 * ```javascript
 * const entity = new Entity();
 * entity.addComponent('anim', {
 *     activate: true,
 *     speed: 1
 * });
 * ```
 *
 * Once the AnimComponent is added to the entity, you can access it via the {@link Entity#anim}
 * property:
 *
 * ```javascript
 * entity.anim.speed = 2; // Play animations at double speed
 *
 * console.log(entity.anim.speed); // Get the playback speed and print it
 * ```
 *
 * Relevant Engine API examples:
 *
 * - [1D Blend Trees](https://playcanvas.github.io/#/animation/blend-trees-1d)
 * - [2D Cartesian Blend Trees](https://playcanvas.github.io/#/animation/blend-trees-2d-cartesian)
 * - [2D Directional Blend Trees](https://playcanvas.github.io/#/animation/blend-trees-2d-directional)
 * - [Animation Events](https://playcanvas.github.io/#/animation/events)
 * - [Component Properties](https://playcanvas.github.io/#/animation/component-properties)
 * - [Layer Masks](https://playcanvas.github.io/#/animation/layer-masks)
 * - [Locomotion](https://playcanvas.github.io/#/animation/locomotion)
 *
 * @hideconstructor
 * @category Animation
 */
class AnimComponent extends Component {
    /** @private */
    _stateGraphAsset = null;

    /** @private */
    _animationAssets = {};

    /** @private */
    _speed = 1;

    /** @private */
    _activate = true;

    /** @private */
    _playing = false;

    /** @private */
    _offscreenUpdate = OFFSCREENUPDATE_FULL;

    /** @private */
    _evaluationInterval = 1;

    /**
     * The frame of the evaluation interval in which the animation is evaluated, which spreads the
     * anim components with the same interval over its frames.
     *
     * @private
     */
    _evaluationPhase = 0;

    /**
     * True when the animation was not evaluated in the last update as the anim component was not
     * visible, so it is evaluated as soon as it is visible again.
     *
     * @private
     */
    _evaluationOffscreen = false;

    /** @private */
    _rootBone = null;

    /** @private */
    _stateGraph = null;

    /**
     * The generated runtime metadata currently installed on this component.
     *
     * @type {AnimStateGraph|null}
     * @private
     */
    _runtimeStateGraph = null;

    /** @private */
    _layers = [];

    /** @private */
    _layerIndices = {};

    /** @private */
    _parameters = {};

    /** @private */
    _targets = {};

    /** @private */
    _consumedTriggers = new Set();

    /** @private */
    _normalizeWeights = false;

    set stateGraphAsset(value) {
        if (value === null) {
            this.removeStateGraph();
            return;
        }

        // remove event from previous asset
        if (this._stateGraphAsset) {
            const stateGraphAsset = this.system.app.assets.get(this._stateGraphAsset);
            stateGraphAsset.off('change', this._onStateGraphAssetChangeEvent, this);
        }

        let _id;
        let _asset;

        if (value instanceof Asset) {
            _id = value.id;
            _asset = this.system.app.assets.get(_id);
            if (!_asset) {
                this.system.app.assets.add(value);
                _asset = this.system.app.assets.get(_id);
            }
        } else {
            _id = value;
            _asset = this.system.app.assets.get(_id);
        }
        if (!_asset || this._stateGraphAsset === _id) {
            return;
        }

        if (_asset.resource) {
            this._stateGraph = /** @type {any} */ (_asset.resource);
            this.loadStateGraph(this._stateGraph);
            _asset.on('change', this._onStateGraphAssetChangeEvent, this);
        } else {
            _asset.once('load', (asset) => {
                this._stateGraph = asset.resource;
                this.loadStateGraph(this._stateGraph);
            });
            _asset.on('change', this._onStateGraphAssetChangeEvent, this);
            this.system.app.assets.load(_asset);
        }
        this._stateGraphAsset = _id;
    }

    get stateGraphAsset() {
        return this._stateGraphAsset;
    }


    /**
     * Sets whether the animation component will normalize the weights of its layers by their sum total.
     *
     * @type {boolean}
     */
    set normalizeWeights(value) {
        this._normalizeWeights = value;
        this.unbind();
    }

    /**
     * Gets whether the animation component will normalize the weights of its layers by their sum total.
     *
     * @type {boolean}
     */
    get normalizeWeights() {
        return this._normalizeWeights;
    }

    set animationAssets(value) {
        this._animationAssets = value;
        this.loadAnimationAssets();
    }

    get animationAssets() {
        return this._animationAssets;
    }

    /**
     * Sets the speed multiplier for animation play back speed. 1.0 is playback at normal speed, 0.0 pauses
     * the animation. Negative values play the animations backwards and fire their animation events in
     * reverse order. Changing the sign reverses playback from the current position, including
     * non-looping animations that have already finished. State transitions and layer weight blends
     * always advance forwards, at the absolute speed.
     *
     * @example
     * // play a non-looping door animation backwards to close the door again
     * entity.anim.speed = -1;
     *
     * @type {number}
     */
    set speed(value) {
        this._speed = value;
        if (value !== 0) {
            for (let i = 0; i < this._layers.length; i++) {
                this._layers[i]._setPlaybackDirection(value < 0 ? -1 : 1);
            }
        }
    }

    /**
     * Gets the speed multiplier for animation play back speed.
     *
     * @type {number}
     */
    get speed() {
        return this._speed;
    }

    /**
     * Sets whether the first animation will begin playing when the scene is loaded.
     *
     * @type {boolean}
     */
    set activate(value) {
        this._activate = value;
    }

    /**
     * Gets whether the first animation will begin playing when the scene is loaded.
     *
     * @type {boolean}
     */
    get activate() {
        return this._activate;
    }


    /**
     * Sets whether to play or pause all animations in the component.
     *
     * @type {boolean}
     */
    set playing(value) {
        this._playing = value;
    }

    /**
     * Gets whether to play or pause all animations in the component.
     *
     * @type {boolean}
     */
    get playing() {
        return this._playing;
    }

    /**
     * Sets how the anim component updates when it is not visible. The anim component is visible
     * when a skinned or morphed mesh instance attached to its root (see {@link rootBone}) or a
     * descendant of it was rendered in the previous frame, by any camera, including shadow
     * casting. Can be:
     *
     * - {@link OFFSCREENUPDATE_FULL}: Always update fully. This is the default.
     * - {@link OFFSCREENUPDATE_STATE}: Update the state graph, transitions and animation events,
     * but do not evaluate and apply the animation.
     * - {@link OFFSCREENUPDATE_NONE}: Do not update at all. The animation resumes where it stopped.
     *
     * Visibility is determined in the previous frame, so a character which becomes visible renders
     * as it was last animated for one frame. To avoid this, the application can predict the visibility
     * (for example by testing the bounds of the character against the camera frustum) and set
     * {@link OFFSCREENUPDATE_FULL} on characters likely to become visible.
     *
     * Only skinned and morphed mesh instances are taken into account, so an anim component which
     * animates a hierarchy without them is never visible, and should use the default
     * {@link OFFSCREENUPDATE_FULL}.
     *
     * @type {string}
     */
    set offscreenUpdate(value) {
        this._offscreenUpdate = value ?? OFFSCREENUPDATE_FULL;
    }

    /**
     * Gets how the anim component updates when it is not visible.
     *
     * @type {string}
     */
    get offscreenUpdate() {
        return this._offscreenUpdate;
    }

    /**
     * Sets how often the animation is evaluated and applied to the animated entities and
     * properties, in frames. With the default value of 1, this happens every frame. With a value of
     * 2, it happens every other frame, and so on, while the state graph, transitions and animation
     * events still update every frame. This lowers the cost of characters which are far away or
     * small on the screen, where the lower animation rate is hard to notice. The anim components
     * using the same interval are spread over the frames, so they are not all evaluated in the
     * same frame. A character which becomes visible (see {@link offscreenUpdate}) is evaluated
     * immediately.
     *
     * @type {number}
     */
    set evaluationInterval(value) {
        const interval = Math.max(1, Math.floor(value || 1));
        if (interval !== this._evaluationInterval) {
            this._evaluationInterval = interval;

            // spread the anim components with the same interval over its frames
            const count = evaluationPhaseCounters.get(interval) ?? 0;
            evaluationPhaseCounters.set(interval, count + 1);
            this._evaluationPhase = count % interval;
        }
    }

    /**
     * Gets how often the animation is evaluated and applied, in frames.
     *
     * @type {number}
     */
    get evaluationInterval() {
        return this._evaluationInterval;
    }

    /**
     * Sets the entity that this anim component should use as the root of the animation hierarchy.
     *
     * @type {Entity}
     */
    set rootBone(value) {
        if (typeof value === 'string') {
            const entity = this.entity.root.findByGuid(value);
            Debug.assert(entity, `rootBone entity for supplied guid:${value} cannot be found in the scene`);
            this._rootBone = entity;
        } else if (value instanceof Entity) {
            this._rootBone = value;
        } else {
            this._rootBone = null;
        }
        this.rebind();
    }

    /**
     * Gets the entity that this anim component should use as the root of the animation hierarchy.
     *
     * @type {Entity}
     */
    get rootBone() {
        return this._rootBone;
    }

    set stateGraph(value) {
        if (value !== this._stateGraph) {
            this._runtimeStateGraph = null;
        }
        this._stateGraph = value;
    }

    get stateGraph() {
        return this._stateGraph;
    }

    /**
     * Returns the animation layers available in this anim component. Use addLayer or loadStateGraph
     * to change layers.
     *
     * @type {ReadonlyArray<AnimComponentLayer>}
     */
    get layers() {
        return this._layers;
    }

    set layerIndices(value) {
        this._layerIndices = value;
    }

    get layerIndices() {
        return this._layerIndices;
    }

    set parameters(value) {
        this._parameters = value;
    }

    get parameters() {
        return this._parameters;
    }

    set targets(value) {
        this._targets = value;
    }

    get targets() {
        return this._targets;
    }

    /**
     * Returns whether all component layers are currently playable.
     *
     * @type {boolean}
     */
    get playable() {
        for (let i = 0; i < this._layers.length; i++) {
            if (!this._layers[i].playable) {
                return false;
            }
        }
        return true;
    }

    /**
     * Returns the base layer of the state graph.
     *
     * @type {AnimComponentLayer|null}
     */
    get baseLayer() {
        if (this._layers.length > 0) {
            return this._layers[0];
        }
        return null;
    }

    _onStateGraphAssetChangeEvent(asset) {
        // both animationAssets and layer masks should be maintained when switching AnimStateGraph assets
        const prevAnimationAssets = this.animationAssets;
        const prevMasks = this.layers.map(layer => layer.mask);
        // clear the previous state graph
        this.removeStateGraph();
        // load the new state graph
        this._stateGraph = new AnimStateGraph(asset._data);
        this.loadStateGraph(this._stateGraph);
        // assign the previous animation assets
        this.animationAssets = prevAnimationAssets;
        this.loadAnimationAssets();
        // assign the previous layer masks then rebind all anim targets
        this.layers.forEach((layer, i) => {
            layer.mask = prevMasks[i];
        });
        this.rebind();
    }

    dirtifyTargets() {
        const targets = Object.values(this._targets);
        for (let i = 0; i < targets.length; i++) {
            targets[i].dirty = true;
        }
    }

    _addLayer({ name, states, transitions, weight, mask, blendType }) {
        let graph;
        if (this.rootBone) {
            graph = this.rootBone;
        } else {
            graph = this.entity;
        }
        const layerIndex = this._layers.length;
        const animBinder = new AnimComponentBinder(this, graph, name, mask, layerIndex);
        const animEvaluator = new AnimEvaluator(animBinder);
        const controller = new AnimController(
            animEvaluator,
            states,
            transitions,
            this._activate,
            this,
            this.findParameter,
            this.consumeTrigger
        );
        this._layers.push(new AnimComponentLayer(name, controller, this, weight, blendType));
        this._layerIndices[name] = layerIndex;
        return this._layers[layerIndex];
    }

    /**
     * Adds a new anim component layer to the anim component.
     *
     * @param {string} name - The name of the layer to create.
     * @param {number} [weight] - The blending weight of the layer. Defaults to 1.
     * @param {object} [mask] - The mask of bones in the model which should be animated in this
     * layer, keyed by bone path (see {@link AnimComponentLayer#mask}). If omitted the full model is
     * used. Defaults to null.
     * @param {string} [blendType] - Defines how properties animated by this layer blend with
     * animations of those properties in previous layers. Defaults to ANIM_LAYER_OVERWRITE.
     * @returns {AnimComponentLayer} The created anim component layer.
     */
    addLayer(name, weight, mask, blendType) {
        const layer = this.findLayer(name);
        if (layer) return layer;
        const states = [
            {
                'name': 'START',
                'speed': 1
            }
        ];
        const transitions = [];
        return this._addLayer({ name, states, transitions, weight, mask, blendType });
    }

    _assignParameters(stateGraph) {
        this._parameters = {};
        const paramKeys = Object.keys(stateGraph.parameters);
        for (let i = 0; i < paramKeys.length; i++) {
            const paramKey = paramKeys[i];
            this._parameters[paramKey] = {
                type: stateGraph.parameters[paramKey].type,
                value: stateGraph.parameters[paramKey].value
            };
        }
    }

    /**
     * Initializes component animation controllers using the provided state graph. Reloading this
     * component's own implicitly generated runtime graph preserves its programmatic layers.
     *
     * @param {object} stateGraph - The state graph asset to load into the component. Contains the
     * states, transitions and parameters used to define a complete animation controller.
     * @example
     * entity.anim.loadStateGraph({
     *     "layers": [
     *         {
     *             "name": layerName,
     *             "states": [
     *                 {
     *                     "name": "START",
     *                     "speed": 1
     *                 },
     *                 {
     *                     "name": "Initial State",
     *                     "speed": speed,
     *                     "loop": loop,
     *                     "defaultState": true
     *                 }
     *             ],
     *             "transitions": [
     *                 {
     *                     "from": "START",
     *                     "to": "Initial State"
     *                 }
     *             ]
     *         }
     *     ],
     *     "parameters": {}
     * });
     */
    loadStateGraph(stateGraph) {
        // Reloading our own metadata must not rebuild or clear the live runtime layers.
        if (this._runtimeStateGraph && stateGraph === this._runtimeStateGraph && stateGraph === this._stateGraph) {
            return;
        }
        this._runtimeStateGraph = stateGraph instanceof RuntimeAnimStateGraph ? stateGraph : null;
        this._stateGraph = stateGraph;
        this._assignParameters(stateGraph);
        this._layers = [];

        let containsBlendTree = false;
        for (let i = 0; i < stateGraph.layers.length; i++) {
            const layer = stateGraph.layers[i];
            this._addLayer({ ...layer });
            if (layer.states.some(state => state.blendTree)) {
                containsBlendTree = true;
            }
        }
        // blend trees do not support the automatic assignment of animation assets
        if (!containsBlendTree) {
            this.setupAnimationAssets();
        }
    }

    setupAnimationAssets() {
        for (let i = 0; i < this._layers.length; i++) {
            const layer = this._layers[i];
            const layerName = layer.name;
            for (let j = 0; j < layer.states.length; j++) {
                const stateName = layer.states[j];
                if (ANIM_CONTROL_STATES.indexOf(stateName) === -1) {
                    const stateKey = `${layerName}:${stateName}`;
                    if (!this._animationAssets[stateKey]) {
                        this._animationAssets[stateKey] = {
                            asset: null
                        };
                    }
                }
            }
        }
        this.loadAnimationAssets();
    }

    loadAnimationAssets() {
        for (let i = 0; i < this._layers.length; i++) {
            const layer = this._layers[i];
            for (let j = 0; j < layer.states.length; j++) {
                const stateName = layer.states[j];
                if (ANIM_CONTROL_STATES.indexOf(stateName) !== -1) continue;
                const animationAsset = this._animationAssets[`${layer.name}:${stateName}`];
                if (!animationAsset || !animationAsset.asset) {
                    this.findLayer(layer.name).assignAnimation(stateName, AnimTrack.EMPTY);
                    continue;
                }
                const assetId = animationAsset.asset;
                const asset = this.system.app.assets.get(assetId);
                // check whether assigned animation asset still exists
                if (asset) {
                    if (asset.resource) {
                        this.onAnimationAssetLoaded(layer.name, stateName, asset);
                    } else {
                        asset.once('load', function (layerName, stateName) {
                            return function (asset) {
                                this.onAnimationAssetLoaded(layerName, stateName, asset);
                            }.bind(this);
                        }.bind(this)(layer.name, stateName));
                        this.system.app.assets.load(asset);
                    }
                }
            }
        }
    }

    onAnimationAssetLoaded(layerName, stateName, asset) {
        this.findLayer(layerName).assignAnimation(stateName, asset.resource);
    }

    /**
     * Removes all layers from the anim component.
     */
    removeStateGraph() {
        this._runtimeStateGraph = null;
        this._stateGraph = null;
        this._stateGraphAsset = null;
        this._animationAssets = {};
        this._layers = [];
        this._layerIndices = {};
        this._parameters = {};
        this._playing = false;
        this.unbind();
        // clear all targets from previous binding
        this._targets = {};
    }

    /**
     * Reset all of the components layers and parameters to their initial states. If a layer was
     * playing before it will continue playing.
     */
    reset() {
        this._assignParameters(this._stateGraph);
        for (let i = 0; i < this._layers.length; i++) {
            const layerPlaying = this._layers[i].playing;
            this._layers[i].reset();
            this._layers[i].playing = layerPlaying;
        }
    }

    unbind() {
        if (!this._normalizeWeights) {
            Object.keys(this._targets).forEach((targetKey) => {
                this._targets[targetKey].unbind();
            });
        }
    }

    /**
     * Rebind all of the components layers.
     */
    rebind() {
        // clear all targets from previous binding
        this._targets = {};
        // rebind all layers
        for (let i = 0; i < this._layers.length; i++) {
            this._layers[i].rebind();
        }
    }

    /**
     * Tests whether the given entity is part of the hierarchy this component animates. The binders
     * resolve their targets within the root bone when one is assigned, and within this component's
     * entity otherwise, so anything they bind - including the mesh instances backing morph target
     * weights and animated material textures - belongs to an entity at or below that root.
     *
     * @param {Entity} entity - The entity to test.
     * @returns {boolean} True if the entity is part of the animated hierarchy.
     * @ignore
     */
    animatesEntity(entity) {
        const graph = this._rootBone || this.entity;
        return graph === entity || graph.isAncestorOf(entity);
    }

    /**
     * Finds an {@link AnimComponentLayer} in this component.
     *
     * @param {string} name - The name of the anim component layer to find.
     * @returns {AnimComponentLayer|null} The layer, or null if this component has no layer with
     * the given name.
     */
    findLayer(name) {
        const layerIndex = this._layerIndices[name];
        return this._layers[layerIndex] || null;
    }

    addAnimationState(nodeName, animTrack, speed = 1, loop = true, layerName = 'Base') {
        if (!this._stateGraph) {
            this.loadStateGraph(new AnimStateGraph({
                'layers': [
                    {
                        'name': layerName,
                        'states': [
                            {
                                'name': 'START',
                                'speed': 1
                            },
                            {
                                'name': nodeName,
                                'speed': speed,
                                'loop': loop,
                                'defaultState': true
                            }
                        ],
                        'transitions': [
                            {
                                'from': 'START',
                                'to': nodeName
                            }
                        ]
                    }
                ],
                'parameters': {}
            }));
        }
        const layer = this.findLayer(layerName);
        if (layer) {
            layer.assignAnimation(nodeName, animTrack, speed, loop);
        } else {
            this.addLayer(layerName)?.assignAnimation(nodeName, animTrack, speed, loop);
        }
    }

    /**
     * Associates an animation with a state or blend tree node in the loaded state graph. If all
     * states are linked and the {@link activate} value was set to true then the component will
     * begin playing. If there is no state graph and there are no layers, a default state graph
     * will be created with a single state based on the provided nodePath parameter.
     *
     * @param {string} nodePath - Either the state name or the path to a blend tree node that this
     * animation should be associated with. Each section of a blend tree path is split using a
     * period (`.`) therefore state names should not include this character (e.g "MyStateName" or
     * "MyStateName.BlendTreeNode").
     * @param {AnimTrack} animTrack - The animation track that will be assigned to this state and
     * played whenever this state is active.
     * @param {string} [layerName] - The name of the anim component layer to update. If omitted the
     * default layer is used. If there is no state graph and there are no layers, this parameter
     * is ignored and the default Base layer is created.
     * @param {number} [speed] - Update the speed of the state you are assigning an animation to.
     * Defaults to 1.
     * @param {boolean} [loop] - Update the loop property of the state you are assigning an
     * animation to. Defaults to true.
     */
    assignAnimation(nodePath, animTrack, layerName, speed = 1, loop = true) {
        if (!this._stateGraph && this._layers.length === 0 && nodePath.indexOf('.') === -1) {
            this.loadStateGraph(new AnimStateGraph({
                'layers': [
                    {
                        'name': 'Base',
                        'states': [
                            {
                                'name': 'START',
                                'speed': 1
                            },
                            {
                                'name': nodePath,
                                'speed': speed,
                                'loop': loop,
                                'defaultState': true
                            }
                        ],
                        'transitions': [
                            {
                                'from': 'START',
                                'to': nodePath
                            }
                        ]
                    }
                ],
                'parameters': {}
            }));
            this.baseLayer.assignAnimation(nodePath, animTrack);
            return;
        }
        const layer = layerName ? this.findLayer(layerName) : this.baseLayer;
        if (!layer) {
            Debug.error('assignAnimation: Trying to assign an anim track to a layer that doesn\'t exist');
            return;
        }
        if (!this._stateGraph && nodePath.indexOf('.') === -1) {
            // Runtime layers already have controllers and are not part of the state graph asset.
            // Initialize graph metadata without replacing those layers.
            this._runtimeStateGraph = new RuntimeAnimStateGraph({ layers: [], parameters: {} });
            this._stateGraph = this._runtimeStateGraph;
        }
        layer.assignAnimation(nodePath, animTrack, speed, loop);
    }

    /**
     * Removes animations from a node in the loaded state graph.
     *
     * @param {string} nodeName - The name of the node that should have its animation tracks removed.
     * @param {string} [layerName] - The name of the anim component layer to update. If omitted the
     * default layer is used.
     */
    removeNodeAnimations(nodeName, layerName) {
        const layer = layerName ? this.findLayer(layerName) : this.baseLayer;
        if (!layer) {
            Debug.error('removeStateAnimations: Trying to remove animation tracks from a state before the state graph has been loaded. Have you called loadStateGraph?');
            return;
        }
        layer.removeNodeAnimations(nodeName);
    }

    getParameterValue(name, type) {
        const param = this._parameters[name];
        if (param && param.type === type) {
            return param.value;
        }
        Debug.log(`Cannot get parameter value. No parameter found in anim controller named "${name}" of type "${type}"`);
        return undefined;
    }

    setParameterValue(name, type, value) {
        const param = this._parameters[name];
        if (param && param.type === type) {
            param.value = value;
            return;
        }
        Debug.log(`Cannot set parameter value. No parameter found in anim controller named "${name}" of type "${type}"`);
    }

    /**
     * Returns the parameter object for the specified parameter name. This function is anonymous so that it can be passed to the AnimController
     * while still being called in the scope of the AnimComponent.
     *
     * @param {string} name - The name of the parameter to return the value of.
     * @returns {object} The parameter object.
     * @private
     */
    findParameter = (name) => {
        return this._parameters[name];
    };

    /**
     * Sets a trigger parameter as having been used by a transition. This function is anonymous so that it can be passed to the AnimController
     * while still being called in the scope of the AnimComponent.
     *
     * @param {string} name - The name of the trigger to set as consumed.
     * @private
     */
    consumeTrigger = (name) => {
        this._consumedTriggers.add(name);
    };

    /**
     * Returns a float parameter value by name.
     *
     * @param {string} name - The name of the float to return the value of.
     * @returns {number} A float.
     */
    getFloat(name) {
        return this.getParameterValue(name, ANIM_PARAMETER_FLOAT);
    }

    /**
     * Sets the value of a float parameter that was defined in the animation components state graph.
     *
     * @param {string} name - The name of the parameter to set.
     * @param {number} value - The new float value to set this parameter to.
     */
    setFloat(name, value) {
        this.setParameterValue(name, ANIM_PARAMETER_FLOAT, value);
    }

    /**
     * Returns an integer parameter value by name.
     *
     * @param {string} name - The name of the integer to return the value of.
     * @returns {number} An integer.
     */
    getInteger(name) {
        return this.getParameterValue(name, ANIM_PARAMETER_INTEGER);
    }

    /**
     * Sets the value of an integer parameter that was defined in the animation components state
     * graph.
     *
     * @param {string} name - The name of the parameter to set.
     * @param {number} value - The new integer value to set this parameter to.
     */
    setInteger(name, value) {
        if (typeof value === 'number' && value % 1 === 0) {
            this.setParameterValue(name, ANIM_PARAMETER_INTEGER, value);
        } else {
            Debug.error('Attempting to assign non integer value to integer parameter', name, value);
        }
    }

    /**
     * Returns a boolean parameter value by name.
     *
     * @param {string} name - The name of the boolean to return the value of.
     * @returns {boolean} A boolean.
     */
    getBoolean(name) {
        return this.getParameterValue(name, ANIM_PARAMETER_BOOLEAN);
    }

    /**
     * Sets the value of a boolean parameter that was defined in the animation components state
     * graph.
     *
     * @param {string} name - The name of the parameter to set.
     * @param {boolean} value - The new boolean value to set this parameter to.
     */
    setBoolean(name, value) {
        this.setParameterValue(name, ANIM_PARAMETER_BOOLEAN, !!value);
    }

    /**
     * Returns a trigger parameter value by name.
     *
     * @param {string} name - The name of the trigger to return the value of.
     * @returns {boolean} A boolean.
     */
    getTrigger(name) {
        return this.getParameterValue(name, ANIM_PARAMETER_TRIGGER);
    }

    /**
     * Sets the value of a trigger parameter that was defined in the animation components state
     * graph to true.
     *
     * @param {string} name - The name of the parameter to set.
     * @param {boolean} [singleFrame] - If true, this trigger will be set back to false at the end
     * of the animation update. Defaults to false.
     */
    setTrigger(name, singleFrame = false) {
        this.setParameterValue(name, ANIM_PARAMETER_TRIGGER, true);
        if (singleFrame) {
            this._consumedTriggers.add(name);
        }
    }

    /**
     * Resets the value of a trigger parameter that was defined in the animation components state
     * graph to false.
     *
     * @param {string} name - The name of the parameter to set.
     */
    resetTrigger(name) {
        this.setParameterValue(name, ANIM_PARAMETER_TRIGGER, false);
    }

    onBeforeRemove() {
        if (Number.isFinite(this._stateGraphAsset)) {
            const stateGraphAsset = this.system.app.assets.get(this._stateGraphAsset);
            stateGraphAsset.off('change', this._onStateGraphAssetChangeEvent, this);
        }
    }

    /**
     * @param {number} dt - The time elapsed since the last update, in seconds.
     * @returns {number} ANIMUPDATE_EVALUATED if the animation was evaluated, ANIMUPDATE_OFFSCREEN if
     * it was not as the anim component is not visible, or ANIMUPDATE_INTERVAL if it was not due to
     * the evaluation interval.
     * @ignore
     */
    update(dt) {
        let result = ANIMUPDATE_EVALUATED;
        if (this._offscreenUpdate !== OFFSCREENUPDATE_FULL) {
            // visible if a deformed mesh instance in the animated hierarchy was rendered last frame
            const root = this._rootBone || this.entity;
            if (root._deformedRenderVersion !== this.system.app.graphicsDevice.renderVersion) {
                this._evaluationOffscreen = true;
                if (this._offscreenUpdate === OFFSCREENUPDATE_NONE) {
                    return ANIMUPDATE_OFFSCREEN;
                }
                result = ANIMUPDATE_OFFSCREEN;
            }
        }

        // with an evaluation interval, skip the evaluation until it is due, unless it is out of date
        // after the anim component was not visible
        if (result === ANIMUPDATE_EVALUATED) {
            // the phase is tested against an update index shared by all anim components, so an
            // evaluation forced by becoming visible does not change when the next ones happen
            const interval = this._evaluationInterval;
            if (interval > 1 && !this._evaluationOffscreen && (this.system.updateIndex + this._evaluationPhase) % interval !== 0) {
                result = ANIMUPDATE_INTERVAL;
            } else {
                this._evaluationOffscreen = false;
            }
        }

        const evaluate = result === ANIMUPDATE_EVALUATED;

        for (let i = 0; i < this.layers.length; i++) {
            this.layers[i].update(dt * Math.abs(this.speed), evaluate);
        }
        this._consumedTriggers.forEach((trigger) => {
            this.parameters[trigger].value = false;
        });
        this._consumedTriggers.clear();
        return result;
    }

    resolveDuplicatedEntityReferenceProperties(oldAnim, duplicatedIdsMap) {
        if (oldAnim.rootBone && duplicatedIdsMap[oldAnim.rootBone.guid]) {
            this.rootBone = duplicatedIdsMap[oldAnim.rootBone.guid];
        } else {
            this.rebind();
        }
    }

    // ---- deprecated block start ----

    /**
     * @param {string} name - The name of the anim component layer to find.
     * @returns {AnimComponentLayer} The layer, or null if not found. Typed as non-null, as it was
     * before the rename, so existing callers keep compiling under strictNullChecks.
     * @deprecated Use {@link AnimComponent#findLayer} instead.
     * @ignore
     */
    findAnimationLayer(name) {
        Debug.deprecated('AnimComponent#findAnimationLayer is deprecated. Use AnimComponent#findLayer instead.');
        return /** @type {AnimComponentLayer} */ (this.findLayer(name));
    }

    // ---- deprecated block end ----
}

export { AnimComponent, ANIMUPDATE_EVALUATED, ANIMUPDATE_OFFSCREEN, ANIMUPDATE_INTERVAL };
