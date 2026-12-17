import { math, Quat, Script, Vec3 } from 'playcanvas';

/** @import { Entity, GraphNode, XrInputSource } from 'playcanvas' */

// The values past which the WebXR Input Profiles count a button or a thumbstick as touched
const BUTTON_TOUCH_THRESHOLD = 0.05;
const AXIS_TOUCH_THRESHOLD = 0.1;

const tmpPosition = new Vec3();
const tmpRotation = new Quat();

/**
 * A part of a controller model that moves, or shows, as one of its buttons, its trigger or its
 * thumbstick is used: a visual response of the profile.
 *
 * @typedef {object} MovingPart
 * @property {'button'|'xAxis'|'yAxis'|'state'} property - The value of the component that drives
 * the part.
 * @property {string[]} states - The states of the component in which the part follows that value.
 * In the others it rests.
 * @property {GraphNode} node - The part.
 * @property {{ minPosition: Vec3, minRotation: Quat, maxPosition: Vec3, maxRotation: Quat }|null} poses -
 * The local transforms of the part at a value of 0 and of 1, which it moves between. Null for a
 * part that shows by the value instead.
 */

/**
 * A button, trigger or thumbstick of a controller, with the parts of its model it moves.
 *
 * @typedef {object} MovingComponent
 * @property {{ button?: number, xAxis?: number, yAxis?: number }} indices - Where the component
 * reads its values in the gamepad.
 * @property {MovingPart[]} parts - The parts it moves.
 */

/**
 * Automatically loads and displays WebXR controller models (hands or gamepads) based on the
 * WebXR Input Profiles specification. The script fetches controller models from the WebXR
 * Input Profiles asset repository and updates their transforms each frame to match the
 * tracked input sources.
 *
 * Features:
 * - Automatic controller model loading from WebXR Input Profiles repository
 * - Support for both hand tracking and gamepad controllers
 * - Buttons, triggers and thumbsticks that move on the controller models as they are used, as
 *   their profiles describe
 * - Automatic cleanup on input source removal or XR session end, with each model loaded once and
 *   kept for later input sources and sessions until the script is destroyed
 * - Models hidden while their pose is not tracked, such as behind the system menu
 * - Visibility control for integration with other XR scripts
 * - Fires events for controller lifecycle coordination
 *
 * This script should be attached to a parent entity (typically the same entity as XrSession).
 * Use it in conjunction with the `XrNavigation` and `XrMenu` scripts.
 *
 * @example
 * // Add to camera parent entity
 * cameraParent.addComponent('script');
 * cameraParent.script.create(XrControllers, {
 *     properties: {
 *         basePath: 'https://cdn.jsdelivr.net/npm/@webxr-input-profiles/assets/dist/profiles'
 *     }
 * });
 * @category XR
 */
class XrControllers extends Script {
    static scriptName = 'xrControllers';

    /**
     * The base URL for fetching the WebXR input profiles.
     *
     * @attribute
     * @type {string}
     */
    basePath = 'https://cdn.jsdelivr.net/npm/@webxr-input-profiles/assets/dist/profiles';

    /**
     * Map of input sources to their controller data (entity, joint mappings, the components that
     * move parts of the model, asset, whether its pose is tracked, and the enabled state its entity
     * returns to once tracking resumes). The asset is owned by the script and shared by every input
     * source that uses the same model.
     *
     * @type {Map<XrInputSource, { entity: import('playcanvas').Entity, jointMap: Map, components: MovingComponent[], asset: import('playcanvas').Asset<'container'>, tracked: boolean, enabledWhenTracked: boolean }>}
     */
    controllers = new Map();

    /**
     * Set of input sources currently being loaded (to handle race conditions).
     *
     * @type {Set<XrInputSource>}
     * @private
     */
    _pendingInputSources = new Set();

    /**
     * Model loads by URL, shared by every input source that uses the model. The asset registry
     * hands back one asset per URL, so a model is loaded once and only unloaded when the script is
     * destroyed: unloading it as one input source went away would take it from any other input
     * source using it, or still waiting for it to load.
     *
     * @type {Map<string, { load: Promise<import('playcanvas').Asset<'container'>>, asset: import('playcanvas').Asset<'container'> | null }>}
     * @private
     */
    _models = new Map();

    /**
     * Whether controller models are currently visible.
     *
     * @type {boolean}
     * @private
     */
    _visible = true;

    /**
     * Bound event handlers for proper cleanup.
     *
     * @type {{ onAdd: (inputSource: XrInputSource) => void, onRemove: (inputSource: XrInputSource) => void, onXrEnd: () => void } | null}
     * @private
     */
    _handlers = null;

    initialize() {
        if (!this.app.xr) {
            console.error('XrControllers script requires XR to be enabled on the application');
            return;
        }

        // Create bound handlers for proper cleanup
        this._handlers = {
            onAdd: this._onInputSourceAdd.bind(this),
            onRemove: this._onInputSourceRemove.bind(this),
            onXrEnd: this._onXrEnd.bind(this)
        };

        // Listen for input source changes
        this.app.xr.input.on('add', this._handlers.onAdd);
        this.app.xr.input.on('remove', this._handlers.onRemove);

        // Listen for XR session end to clean up all controllers
        this.app.xr.on('end', this._handlers.onXrEnd);

        // Clean up on script destroy
        this.once('destroy', () => {
            this._onDestroy();
        });
    }

    /**
     * Cleans up all resources when the script is destroyed.
     *
     * @private
     */
    _onDestroy() {
        if (this._handlers && this.app.xr) {
            this.app.xr.input.off('add', this._handlers.onAdd);
            this.app.xr.input.off('remove', this._handlers.onRemove);
            this.app.xr.off('end', this._handlers.onXrEnd);
        }

        // Destroy all controller entities
        this._destroyAllControllers();

        this._handlers = null;
        this._pendingInputSources.clear();

        // Release the models now, as an application being destroyed drops its asset registry next,
        // and those still loading once they land
        for (const model of this._models.values()) {
            if (model.asset) {
                this._releaseModel(model.asset);
            } else {
                model.load.then(asset => this._releaseModel(asset), () => {});
            }
        }
        this._models.clear();
    }

    /**
     * Handles XR session end by cleaning up all controllers.
     *
     * @private
     */
    _onXrEnd() {
        this._destroyAllControllers();
        this._pendingInputSources.clear();
    }

    /**
     * Destroys a single controller and its associated resources.
     *
     * @param {XrInputSource} inputSource - The input source to destroy.
     * @private
     */
    _destroyController(inputSource) {
        const controller = this.controllers.get(inputSource);
        if (!controller) return;

        // the model asset stays loaded for other input sources and later sessions
        controller.entity.destroy();

        this.controllers.delete(inputSource);
        this.app.fire('xr:controller:remove', inputSource);
    }

    /**
     * Destroys all controller entities and clears the map.
     *
     * @private
     */
    _destroyAllControllers() {
        for (const inputSource of this.controllers.keys()) {
            this._destroyController(inputSource);
        }
    }

    /**
     * Tries to load profiles sequentially, returning the first successful result.
     *
     * @param {XrInputSource} inputSource - The input source.
     * @param {string[]} profiles - Array of profile IDs to try.
     * @param {number} [index=0] - Current index in the profiles array.
     * @returns {Promise<{ profileId: string, asset: import('playcanvas').Asset<'container'>, layout: object } | null>} The result or null.
     * @private
     */
    async _tryLoadProfiles(inputSource, profiles, index = 0) {
        if (index >= profiles.length) return null;
        if (!this._pendingInputSources.has(inputSource)) return null;

        const result = await this._loadProfile(inputSource, profiles[index]);
        if (result) return result;

        return this._tryLoadProfiles(inputSource, profiles, index + 1);
    }

    /**
     * Called when an input source is added.
     *
     * @param {XrInputSource} inputSource - The input source that was added.
     * @private
     */
    async _onInputSourceAdd(inputSource) {
        // a transient pointer (looking and pinching on Apple Vision Pro) is neither a hand nor a
        // device to draw: its profile's model would float at every select. Nor is a screen's
        // touch (a phone in AR), whose profile has no model, so each touch would warn below
        if (inputSource.targetRayMode === 'transient-pointer' || inputSource.targetRayMode === 'screen') {
            return;
        }

        if (!inputSource.profiles?.length) {
            console.warn('XrControllers: No profiles available for input source');
            return;
        }

        // Track this input source as pending to handle race conditions
        this._pendingInputSources.add(inputSource);

        // Load profiles sequentially and stop on first success
        const successfulResult = await this._tryLoadProfiles(inputSource, inputSource.profiles);

        // Check if input source was removed during loading. Its model stays loaded, as an input
        // source added since may be using it
        if (!this._pendingInputSources.has(inputSource)) {
            return;
        }

        // Remove from pending set
        this._pendingInputSources.delete(inputSource);

        if (successfulResult) {
            const { asset, layout } = successfulResult;
            // loaded by _loadProfile, so the resource is present
            const container = /** @type {import('playcanvas').ContainerResource} */ (asset.resource);
            const entity = container.instantiateRenderEntity();
            this.app.root.addChild(entity);

            // Apply current visibility state
            entity.enabled = this._visible;

            // Build joint map for hand tracking
            const jointMap = new Map();
            if (inputSource.hand) {
                for (const joint of inputSource.hand.joints) {
                    const jointEntity = entity.findByName(joint.id);
                    if (jointEntity) {
                        jointMap.set(joint, jointEntity);
                    }
                }
            }

            // a hand model is posed by its joints, a controller's moves its buttons
            const components = jointMap.size > 0 ? [] : this._findMovingParts(entity, layout);

            this.controllers.set(inputSource, { entity, jointMap, components, asset, tracked: true, enabledWhenTracked: true });

            // Fire event for other scripts to coordinate
            this.app.fire('xr:controller:add', inputSource, entity);
        } else {
            console.warn('XrControllers: No compatible profiles found for input source');
        }
    }

    /**
     * Loads a single profile and its model.
     *
     * @param {XrInputSource} inputSource - The input source.
     * @param {string} profileId - The profile ID to load.
     * @returns {Promise<{ profileId: string, asset: import('playcanvas').Asset<'container'>, layout: object } | null>} The result, with the
     * profile's layout for the handedness of the input source, or null on failure.
     * @private
     */
    async _loadProfile(inputSource, profileId) {
        const profileUrl = `${this.basePath}/${profileId}/profile.json`;

        try {
            const response = await fetch(profileUrl);
            if (!response.ok) {
                return null;
            }

            const profile = await response.json();
            const layout = profile.layouts[inputSource.handedness];
            const layoutPath = layout?.assetPath || '';
            // the layout's file is named for its handedness ('left.glb', 'none.glb'), which leads
            // the path once
            const assetPath = `${this.basePath}/${profile.profileId}/${inputSource.handedness}${layoutPath.replace(/^\/?(left|right|none)/, '')}`;

            // the input source was removed, or the script destroyed, while the profile loaded
            if (!this._pendingInputSources.has(inputSource)) return null;

            const asset = await this._loadModel(assetPath);
            return { profileId, asset, layout };
        } catch (error) {
            // Silently fail for individual profiles - we'll try the next one
            return null;
        }
    }

    /**
     * Loads a model, or returns the load already made for its URL.
     *
     * @param {string} url - The model URL.
     * @returns {Promise<import('playcanvas').Asset<'container'>>} The loaded model asset.
     * @private
     */
    _loadModel(url) {
        const existing = this._models.get(url);
        if (existing) return existing.load;

        const model = {
            load: new Promise((resolve, reject) => {
                this.app.assets.loadFromUrl(url, 'container', (err, asset) => {
                    if (err) reject(err);
                    else resolve(asset);
                });
            }),
            asset: null
        };
        this._models.set(url, model);

        model.load.then((asset) => {
            model.asset = asset;
        }, () => {
            // forget a failed load, so a later input source can try again
            if (this._models.get(url) === model) this._models.delete(url);
        });

        return model.load;
    }

    /**
     * Removes a model from the asset registry and unloads it.
     *
     * @param {import('playcanvas').Asset<'container'>} asset - The model asset.
     * @private
     */
    _releaseModel(asset) {
        // a destroyed application has unloaded its assets and dropped its registry
        const { assets } = this.app;
        if (!assets) return;

        assets.remove(asset);
        asset.unload();
    }

    /**
     * Finds the parts of a controller model that move, or show, as its buttons, its trigger and
     * its thumbstick are used: the visual responses its profile lists for its components. Parts the
     * model lacks are left out.
     *
     * @param {Entity} entity - The controller model.
     * @param {object} [layout] - The profile's layout for the handedness of the controller.
     * @returns {MovingComponent[]} The components with parts to move.
     * @private
     */
    _findMovingParts(entity, layout) {
        const components = [];
        for (const component of Object.values(layout?.components ?? {})) {
            const parts = [];
            for (const response of Object.values(component.visualResponses ?? {})) {
                const node = entity.findByName(response.valueNodeName);
                if (!node) continue;

                // a part that moves does so between the local transforms of two of its siblings
                let poses = null;
                if (response.valueNodeProperty !== 'visibility') {
                    const min = entity.findByName(response.minNodeName);
                    const max = entity.findByName(response.maxNodeName);
                    if (!min || !max) continue;

                    poses = {
                        minPosition: min.getLocalPosition().clone(),
                        minRotation: min.getLocalRotation().clone(),
                        maxPosition: max.getLocalPosition().clone(),
                        maxRotation: max.getLocalRotation().clone()
                    };
                }

                /** @type {MovingPart} */
                const part = { property: response.componentProperty, states: response.states, node, poses };
                parts.push(part);
            }

            if (parts.length) {
                components.push({ indices: component.gamepadIndices ?? {}, parts });
            }
        }
        return components;
    }

    /**
     * Moves the parts of a controller model to match its gamepad, the way the WebXR Input Profiles
     * define: each part follows the value of its component while the component is in one of the
     * part's states, and rests otherwise.
     *
     * @param {MovingComponent[]} components - The components with parts to move.
     * @param {Gamepad} gamepad - The gamepad of the controller.
     * @private
     */
    _moveParts(components, gamepad) {
        const { buttons, axes } = gamepad;

        for (let i = 0; i < components.length; i++) {
            const { indices, parts } = components[i];

            // the state of the component, and its values
            let state = 'default';
            let button = 0;
            let x = 0;
            let y = 0;

            if (indices.button !== undefined && indices.button < buttons.length) {
                const { pressed, touched, value } = buttons[indices.button];
                button = math.clamp(value, 0, 1);
                if (pressed || button === 1) {
                    state = 'pressed';
                } else if (touched || button > BUTTON_TOUCH_THRESHOLD) {
                    state = 'touched';
                }
            }
            if (indices.xAxis !== undefined && indices.xAxis < axes.length) {
                x = math.clamp(axes[indices.xAxis], -1, 1);
                if (state === 'default' && Math.abs(x) > AXIS_TOUCH_THRESHOLD) {
                    state = 'touched';
                }
            }
            if (indices.yAxis !== undefined && indices.yAxis < axes.length) {
                y = math.clamp(axes[indices.yAxis], -1, 1);
                if (state === 'default' && Math.abs(y) > AXIS_TOUCH_THRESHOLD) {
                    state = 'touched';
                }
            }

            // a thumbstick pushed into a corner can report more than 1 along its diagonal: keep it
            // on the rim
            const length = Math.sqrt(x * x + y * y);
            if (length > 1) {
                x /= length;
                y /= length;
            }

            for (let j = 0; j < parts.length; j++) {
                const part = parts[j];
                const active = part.states.includes(state);

                // from 0 to 1. The thumbstick's -1 to 1 maps onto it, so a resting stick is centred
                let value;
                switch (part.property) {
                    case 'xAxis':
                        value = active ? x * 0.5 + 0.5 : 0.5;
                        break;
                    case 'yAxis':
                        value = active ? y * 0.5 + 0.5 : 0.5;
                        break;
                    case 'button':
                        value = active ? button : 0;
                        break;
                    default:
                        value = active ? 1 : 0;
                }

                const { node, poses } = part;
                if (poses) {
                    node.setLocalPosition(tmpPosition.lerp(poses.minPosition, poses.maxPosition, value));
                    node.setLocalRotation(tmpRotation.slerp(poses.minRotation, poses.maxRotation, value));
                } else {
                    node.enabled = value > 0;
                }
            }
        }
    }

    /**
     * Called when an input source is removed.
     *
     * @param {XrInputSource} inputSource - The input source that was removed.
     * @private
     */
    _onInputSourceRemove(inputSource) {
        // Remove from pending set if still loading
        this._pendingInputSources.delete(inputSource);
        this._destroyController(inputSource);
    }

    /**
     * Sets the visibility state of controller models.
     *
     * @type {boolean}
     */
    set visible(value) {
        if (this._visible === value) return;

        this._visible = value;

        for (const [, controller] of this.controllers) {
            // a model hidden while untracked takes the new state once tracking resumes
            if (controller.tracked) {
                controller.entity.enabled = value;
            } else {
                controller.enabledWhenTracked = value;
            }
        }
    }

    /**
     * Gets the visibility state of controller models.
     *
     * @type {boolean}
     */
    get visible() {
        return this._visible;
    }

    update(dt) {
        if (!this.app.xr?.active || !this._visible) return;

        // While the session is not fully visible, such as behind the system menu, the browser
        // sends no poses, so the models would stay frozen where they were last tracked
        const sessionVisible = this.app.xr.visibilityState === 'visible';

        for (const [inputSource, controller] of this.controllers) {
            const { entity, jointMap } = controller;

            // a hand model is posed joint by joint; any other model at the grip. Some runtimes
            // (SteamVR) give a controller a hand too, posed from its finger sensors, while its
            // profile still loads the controller's model, which has no joints to pose
            const handModel = jointMap.size > 0;

            // a hand also loses tracking when it leaves the view of the headset. A model hidden
            // while untracked gets back the enabled state it had, so one the app hid stays hidden
            const tracked = sessionVisible && (!handModel || inputSource.hand.tracking);
            if (controller.tracked !== tracked) {
                controller.tracked = tracked;
                if (tracked) {
                    controller.entity.enabled = controller.enabledWhenTracked;
                } else {
                    controller.enabledWhenTracked = controller.entity.enabled;
                    controller.entity.enabled = false;
                }
            }
            if (!tracked) continue;

            if (handModel) {
                // Update hand joint positions
                for (const [joint, jointEntity] of jointMap) {
                    jointEntity.setPosition(joint.getPosition());
                    jointEntity.setRotation(joint.getRotation());
                }
            } else {
                // Update controller position
                const position = inputSource.getPosition();
                const rotation = inputSource.getRotation();
                if (position) entity.setPosition(position);
                if (rotation) entity.setRotation(rotation);

                // and move its buttons, trigger and thumbstick
                const gamepad = inputSource.gamepad;
                if (gamepad && controller.components.length) {
                    this._moveParts(controller.components, gamepad);
                }
            }
        }
    }
}

export { XrControllers };
