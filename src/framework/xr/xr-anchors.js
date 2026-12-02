import { EventHandler } from '../../core/event-handler.js';
import { platform } from '../../core/platform.js';
import { XrAnchor } from './xr-anchor.js';

/**
 * @import { Quat } from '../../core/math/quat.js'
 * @import { Vec3 } from '../../core/math/vec3.js'
 * @import { XrAnchorForgetCallback } from './xr-anchor.js'
 * @import { XrManager } from './xr-manager.js'
 */

/**
 * @callback XrAnchorCreateCallback
 * Callback used by {@link XrAnchors#create}.
 * @param {Error|null} err - The Error object if failed to create an anchor or null.
 * @param {XrAnchor|null} anchor - The anchor that is tracked against real world geometry.
 * @returns {void}
 */

/**
 * Anchors provide an ability to specify a point in the world that needs to be updated to
 * correctly reflect the evolving understanding of the world by the underlying AR system,
 * such that the anchor remains aligned with the same place in the physical world.
 * Anchors tend to persist better relative to the real world, especially during a longer
 * session with lots of movement.
 *
 * ```javascript
 * app.xr.start(camera, XRTYPE_AR, XRSPACE_LOCALFLOOR, {
 *     anchors: true
 * });
 * ```
 *
 * @category XR
 */
class XrAnchors extends EventHandler {
    /**
     * Fired when anchors become available.
     *
     * @event
     * @example
     * app.xr.anchors.on('available', () => {
     *     console.log('Anchors are available');
     * });
     */
    static EVENT_AVAILABLE = 'available';

    /**
     * Fired when anchors become unavailable.
     *
     * @event
     * @example
     * app.xr.anchors.on('unavailable', () => {
     *     console.log('Anchors are unavailable');
     * });
     */
    static EVENT_UNAVAILABLE = 'unavailable';

    /**
     * Fired when an anchor failed to be created. The handler is passed an Error object.
     *
     * @event
     * @example
     * app.xr.anchors.on('error', (err) => {
     *     console.error(err.message);
     * });
     */
    static EVENT_ERROR = 'error';

    /**
     * Fired when a new {@link XrAnchor} is added. The handler is passed the {@link XrAnchor} that
     * was added.
     *
     * @event
     * @example
     * app.xr.anchors.on('add', (anchor) => {
     *     console.log('Anchor added');
     * });
     */
    static EVENT_ADD = 'add';

    /**
     * Fired when an {@link XrAnchor} is destroyed. The handler is passed the {@link XrAnchor} that
     * was destroyed.
     *
     * @event
     * @example
     * app.xr.anchors.on('destroy', (anchor) => {
     *     console.log('Anchor destroyed');
     * });
     */
    static EVENT_DESTROY = 'destroy';

    /**
     * @type {XrManager}
     * @ignore
     */
    manager;

    /**
     * @type {boolean}
     * @private
     */
    _supported = platform.browser && !!window.XRAnchor;

    /** @private */
    _available = false;

    /** @private */
    _checkingAvailability = false;

    /**
     * @type {boolean}
     * @private
     */
    _persistence = platform.browser && !!window?.XRSession?.prototype.restorePersistentAnchor;

    /**
     * List of anchor creation requests.
     *
     * @type {object[]}
     * @private
     */
    _creationQueue = [];

    /**
     * Index of XrAnchors, with XRAnchor (native handle) used as a key.
     *
     * @type {Map<XRAnchor,XrAnchor>}
     * @private
     */
    _index = new Map();

    /**
     * Index of XrAnchors, with UUID (persistent string) used as a key.
     *
     * @type {Map<string,XrAnchor>}
     * @private
     */
    _indexByUuid = new Map();

    /**
     * @type {XrAnchor[]}
     * @private
     */
    _list = [];

    /**
     * Anchors that have been created or restored, but are not tracked yet, with their UUIDs and
     * callbacks. An anchor is added in {@link XrAnchors#update} once it is tracked, so that it has
     * a pose.
     *
     * @type {Map<XRAnchor, { uuid: string|null, callback: XrAnchorCreateCallback|undefined }>}
     * @private
     */
    _pendingAnchors = new Map();

    /**
     * Create a new XrAnchors instance.
     *
     * @param {XrManager} manager - WebXR Manager.
     * @ignore
     */
    constructor(manager) {
        super();

        this.manager = manager;

        if (this._supported) {
            this.manager.on('start', this._onSessionStart, this);
            this.manager.on('end', this._onSessionEnd, this);
        }
    }

    /** @private */
    _onSessionStart() {
        const available = this.manager.session.enabledFeatures?.indexOf('anchors') >= 0;
        if (!available) return;
        this._available = available;
        this.fire('available');
    }

    /** @private */
    _onSessionEnd() {
        if (!this._available) return;
        this._available = false;

        // clear anchor creation queue
        for (let i = 0; i < this._creationQueue.length; i++) {
            if (!this._creationQueue[i].callback) {
                continue;
            }

            this._creationQueue[i].callback(new Error('session ended'), null);
        }
        this._creationQueue.length = 0;

        // anchors created during the session that were never tracked
        for (const { callback } of this._pendingAnchors.values()) {
            callback?.(new Error('session ended'), null);
        }
        this._pendingAnchors.clear();

        this._index.clear();
        this._indexByUuid.clear();

        // destroy all anchors
        let i = this._list.length;
        while (i--) {
            this._list[i].destroy();
        }
        this._list.length = 0;

        this.fire('unavailable');
    }

    /**
     * @param {XRAnchor} xrAnchor - XRAnchor that has been added.
     * @param {string|null} [uuid] - UUID string associated with persistent anchor.
     * @returns {XrAnchor} new instance of XrAnchor.
     * @private
     */
    _createAnchor(xrAnchor, uuid = null) {
        const anchor = new XrAnchor(this, xrAnchor, uuid);
        this._index.set(xrAnchor, anchor);
        if (uuid) this._indexByUuid.set(uuid, anchor);
        this._list.push(anchor);
        anchor.once('destroy', this._onAnchorDestroy, this);
        return anchor;
    }

    /**
     * Called when the promise of a created or restored XRAnchor resolves. The anchor can already
     * be tracked by then, in which case {@link XrAnchors#update} has added it, as the promise
     * resolves in the frame that first tracks the anchor, and its callbacks run after the
     * frame's.
     *
     * @param {XRAnchor} xrAnchor - XRAnchor that has been created or restored.
     * @param {string|null} uuid - UUID string associated with persistent anchor.
     * @param {XrAnchorCreateCallback} [callback] - Callback to fire once the anchor is added.
     * @private
     */
    _onAnchorCreated(xrAnchor, uuid, callback) {
        if (!this._available) {
            xrAnchor.delete();
            callback?.(new Error('session ended'), null);
            return;
        }

        const anchor = this._index.get(xrAnchor);
        if (anchor) {
            // already added by update
            if (uuid && !anchor.uuid) {
                anchor._uuid = uuid;
                this._indexByUuid.set(uuid, anchor);
            }
            callback?.(null, anchor);
        } else {
            // update adds it once it is tracked
            this._pendingAnchors.set(xrAnchor, { uuid, callback });
        }
    }

    /**
     * @param {XRAnchor} xrAnchor - XRAnchor that has been destroyed.
     * @param {XrAnchor} anchor - Anchor that has been destroyed.
     * @private
     */
    _onAnchorDestroy(xrAnchor, anchor) {
        this._index.delete(xrAnchor);
        if (anchor.uuid) this._indexByUuid.delete(anchor.uuid);
        const ind = this._list.indexOf(anchor);
        if (ind !== -1) this._list.splice(ind, 1);
        this.fire('destroy', anchor);
    }

    /**
     * Create an anchor using position and rotation, or from hit test result.
     *
     * @param {Vec3|XRHitTestResult} position - Position for an anchor or a hit test result.
     * @param {Quat|XrAnchorCreateCallback} [rotation] - Rotation for an anchor or a callback if
     * creating from a hit test result.
     * @param {XrAnchorCreateCallback} [callback] - Callback to fire when anchor was created or
     * failed to be created.
     * @example
     * // create an anchor using a position and rotation
     * app.xr.anchors.create(position, rotation, (err, anchor) => {
     *     if (!err) {
     *         // new anchor has been created
     *     }
     * });
     * @example
     * // create an anchor from a hit test result
     * hitTestSource.on('result', (position, rotation, inputSource, hitTestResult) => {
     *     app.xr.anchors.create(hitTestResult, (err, anchor) => {
     *         if (!err) {
     *             // new anchor has been created
     *         }
     *     });
     * });
     */
    create(position, rotation, callback) {
        if (!this._available) {
            callback?.(new Error('Anchors API is not available'), null);
            return;
        }

        if (window.XRHitTestResult && position instanceof XRHitTestResult) {
            const hitResult = position;
            callback = rotation;

            if (!this._supported) {
                callback?.(new Error('Anchors API is not supported'), null);
                return;
            }

            if (!hitResult.createAnchor) {
                callback?.(new Error('Creating Anchor from Hit Test is not supported'), null);
                return;
            }

            hitResult.createAnchor()
            .then((xrAnchor) => {
                this._onAnchorCreated(xrAnchor, null, callback);
            })
            .catch((ex) => {
                callback?.(ex, null);
                this.fire('error', ex);
            });
        } else {
            this._creationQueue.push({
                transform: new XRRigidTransform(position, rotation),
                callback: callback
            });
        }
    }

    /**
     * Restore anchor using persistent UUID.
     *
     * @param {string} uuid - UUID string associated with persistent anchor.
     * @param {XrAnchorCreateCallback} [callback] - Callback to fire when anchor was created or
     * failed to be created.
     * @example
     * // restore an anchor using uuid string
     * app.xr.anchors.restore(uuid, (err, anchor) => {
     *     if (!err) {
     *         // new anchor has been created
     *     }
     * });
     * @example
     * // restore all available persistent anchors
     * const uuids = app.xr.anchors.uuids;
     * for(let i = 0; i < uuids.length; i++) {
     *     app.xr.anchors.restore(uuids[i]);
     * }
     */
    restore(uuid, callback) {
        if (!this._available) {
            callback?.(new Error('Anchors API is not available'), null);
            return;
        }

        if (!this._persistence) {
            callback?.(new Error('Anchor Persistence is not supported'), null);
            return;
        }

        if (!this.manager.active) {
            callback?.(new Error('WebXR session is not active'), null);
            return;
        }

        this.manager.session.restorePersistentAnchor(uuid)
        .then((xrAnchor) => {
            this._onAnchorCreated(xrAnchor, uuid, callback);
        })
        .catch((ex) => {
            callback?.(ex, null);
            this.fire('error', ex);
        });
    }

    /**
     * Forget an anchor by removing its UUID from underlying systems.
     *
     * @param {string} uuid - UUID string associated with persistent anchor.
     * @param {XrAnchorForgetCallback} [callback] - Callback to fire when anchor persistent data
     * was removed or error if failed.
     * @example
     * // forget all available anchors
     * const uuids = app.xr.anchors.uuids;
     * for (let i = 0; i < uuids.length; i++) {
     *     app.xr.anchors.forget(uuids[i]);
     * }
     */
    forget(uuid, callback) {
        if (!this._available) {
            callback?.(new Error('Anchors API is not available'));
            return;
        }

        if (!this._persistence) {
            callback?.(new Error('Anchor Persistence is not supported'));
            return;
        }

        if (!this.manager.active) {
            callback?.(new Error('WebXR session is not active'));
            return;
        }

        this.manager.session.deletePersistentAnchor(uuid)
        .then(() => {
            callback?.(null);
        })
        .catch((ex) => {
            callback?.(ex);
            this.fire('error', ex);
        });
    }

    /**
     * @param {XRFrame} frame - XRFrame from requestAnimationFrame callback.
     * @ignore
     */
    update(frame) {
        if (!this._available) {
            // enabledFeatures - is not available, requires alternative way to check feature availability
            if (!this.manager.session.enabledFeatures && !this._checkingAvailability) {
                this._checkingAvailability = true;

                frame.createAnchor(new XRRigidTransform(), this.manager._referenceSpace)
                .then((xrAnchor) => {
                    // successfully created an anchor - feature is available
                    xrAnchor.delete();
                    if (this.manager.active) {
                        this._available = true;
                        this.fire('available');
                    }
                })
                .catch(() => { }); // stay unavailable
            }
            return;
        }

        // check if need to create anchors
        if (this._creationQueue.length) {
            for (let i = 0; i < this._creationQueue.length; i++) {
                const request = this._creationQueue[i];

                frame.createAnchor(request.transform, this.manager._referenceSpace)
                .then((xrAnchor) => {
                    this._onAnchorCreated(xrAnchor, null, request.callback);
                })
                .catch((ex) => {
                    if (request.callback) {
                        request.callback(ex, null);
                    }

                    this.fire('error', ex);
                });
            }

            this._creationQueue.length = 0;
        }

        // check if destroyed
        for (const [xrAnchor, anchor] of this._index) {
            if (frame.trackedAnchors.has(xrAnchor)) {
                continue;
            }

            this._index.delete(xrAnchor);
            anchor.destroy();
        }

        // update existing anchors
        for (let i = 0; i < this._list.length; i++) {
            this._list[i].update(frame);
        }

        // check if added
        for (const xrAnchor of frame.trackedAnchors) {
            if (this._index.has(xrAnchor)) {
                continue;
            }

            try {
                const tmp = xrAnchor.anchorSpace; // eslint-disable-line no-unused-vars
            } catch (ex) {
                // if anchorSpace is not available, then anchor is invalid
                // and should not be created
                continue;
            }

            const pending = this._pendingAnchors.get(xrAnchor);
            this._pendingAnchors.delete(xrAnchor);

            const anchor = this._createAnchor(xrAnchor, pending?.uuid);
            anchor.update(frame);

            pending?.callback?.(null, anchor);

            this.fire('add', anchor);
        }
    }

    /**
     * True if Anchors are supported.
     *
     * @type {boolean}
     */
    get supported() {
        return this._supported;
    }

    /**
     * True if Anchors are available. This information is available only when session has started.
     *
     * @type {boolean}
     */
    get available() {
        return this._available;
    }

    /**
     * True if Anchors support persistence.
     *
     * @type {boolean}
     */
    get persistence() {
        return this._persistence;
    }

    /**
     * Array of UUID strings of persistent anchors, or null if not available.
     *
     * @type {null|string[]}
     */
    get uuids() {
        if (!this._available) {
            return null;
        }

        if (!this._persistence) {
            return null;
        }

        if (!this.manager.active) {
            return null;
        }

        return this.manager.session.persistentAnchors;
    }

    /**
     * List of available {@link XrAnchor}s.
     *
     * @type {XrAnchor[]}
     */
    get list() {
        return this._list;
    }
}

export { XrAnchors };
