import { Color, Quat, Script, Vec3, LAYERID_SKYBOX, math } from 'playcanvas';

/** @import { Entity } from 'playcanvas' */

/**
 * Gets the heading of an entity: the angle in degrees about the world Y axis of the way it faces
 * across the ground, or of the way the top of its view points when it faces straight up or down.
 * The yaw of getEulerAngles() only covers -90 to 90 degrees, so it can't be used.
 *
 * @param {Entity} entity - The entity.
 * @returns {number} The heading in degrees, 0 when it faces -Z.
 */
const headingOf = (entity) => {
    const forward = entity.forward;
    let x = forward.x;
    let z = forward.z;
    if (x * x + z * z < 1e-6) {
        const up = entity.up;
        const sign = forward.y < 0 ? 1 : -1;
        x = up.x * sign;
        z = up.z * sign;
    }
    return Math.atan2(-x, -z) * math.RAD_TO_DEG;
};

/**
 * Manages WebXR session lifecycle for VR and AR experiences. This script handles starting and
 * ending XR sessions, manages camera rig transforms during XR, and provides automatic cleanup
 * when sessions end.
 *
 * Features:
 * - Supports both immersive-vr and immersive-ar session types
 * - Configurable app events for starting/ending sessions
 * - Automatic camera transform management for VR/AR transitions
 * - Each session starts with the user's head where the rig is placed, facing the way it faces
 * - AR mode automatically makes camera background transparent and hides skybox
 * - ESC key support to exit XR sessions
 * - Proper cleanup on session end and script destruction
 *
 * This script should be attached to a parent entity of the camera entity used for the XR
 * session. The entity hierarchy should be: CameraParent (with XrSession) > CameraEntity.
 * Use it in conjunction with `XrControllers`, `XrNavigation`, and `XrMenu` scripts.
 *
 * @example
 * // Add to camera parent entity
 * cameraParent.addComponent('script');
 * cameraParent.script.create(XrSession, {
 *     properties: {
 *         startVrEvent: 'vr:start',
 *         startArEvent: 'ar:start',
 *         endEvent: 'xr:end'
 *     }
 * });
 *
 * // Start VR from anywhere in your app
 * app.fire('vr:start');
 *
 * // Or start AR
 * app.fire('ar:start');
 * @category XR
 */
class XrSession extends Script {
    static scriptName = 'xrSession';

    /**
     * Event name to start the WebXR AR session.
     *
     * @type {string}
     * @attribute
     */
    startArEvent = 'ar:start';

    /**
     * Event name to start the WebXR VR session.
     *
     * @type {string}
     * @attribute
     */
    startVrEvent = 'vr:start';

    /**
     * Event name to end the WebXR VR session.
     *
     * @type {string}
     * @attribute
     */
    endEvent = 'xr:end';

    /**
     * Whether each session starts with the user's head, rather than the rig, at the start point:
     * where the rig is when the session starts, as placed by this script or by the application's
     * own 'start' handlers. On the first frame of the session, the rig moves and turns so that the
     * head is above that point, facing the way the rig does. Without it, the head starts as far
     * from that point as the user stands from the origin of the XR reference space, which isn't
     * always where they stand when the session starts.
     *
     * Turn it off for content that has to line up with the real room, such as room-scale VR built
     * around the play area, and put the rig at the origin in a 'start' handler. In AR, hit tests,
     * planes, meshes and anchors give their poses in the space of the rig, so parent what follows
     * them to the rig, or turn this off and put the rig at the origin. It is read on the first
     * frame of each session, so a 'start' handler can set it for that session.
     *
     * @type {boolean}
     * @attribute
     */
    recenter = true;

    /**
     * Whether the head is still to be placed at the start point, on the first frame of the
     * session.
     *
     * @type {boolean}
     * @private
     */
    _recenterPending = false;

    /**
     * Reference to the camera entity (child of this entity).
     *
     * @type {Entity|null}
     * @private
     */
    _cameraEntity = null;

    /**
     * Cached clear color for restoration after AR session.
     *
     * @type {Color}
     * @private
     */
    _clearColor = new Color();

    /**
     * Cached root entity position for restoration after XR session.
     *
     * @type {Vec3}
     * @private
     */
    _positionRoot = new Vec3();

    /**
     * Cached root entity rotation for restoration after XR session.
     *
     * @type {Quat}
     * @private
     */
    _rotationRoot = new Quat();

    /**
     * Cached camera entity position for restoration after XR session.
     *
     * @type {Vec3}
     * @private
     */
    _positionCamera = new Vec3();

    /**
     * Cached camera entity rotation for restoration after XR session.
     *
     * @type {Quat}
     * @private
     */
    _rotationCamera = new Quat();

    /**
     * Bound keydown event handler for ESC key detection.
     *
     * @type {((event: KeyboardEvent) => void)|null}
     * @private
     */
    _onKeyDownHandler = null;

    /**
     * Cached sky layer enabled state for restoration after AR session.
     *
     * @type {boolean}
     * @private
     */
    _skyEnabled = true;

    initialize() {
        this._cameraEntity = this.entity.findComponent('camera')?.entity ?? null;

        // Listen to global XR lifecycle to mirror example.mjs behavior
        this.app.xr?.on('start', this.onXrStart, this);
        this.app.xr?.on('update', this.onXrUpdate, this);
        this.app.xr?.on('end', this.onXrEnd, this);

        // Listen for external events to control session
        this.app.on(this.startArEvent, this.onStartArEvent, this);
        this.app.on(this.startVrEvent, this.onStartVrEvent, this);
        this.app.on(this.endEvent, this.onEndEvent, this);

        // ESC to exit
        this._onKeyDownHandler = (event) => {
            if (event.key === 'Escape' && this.app.xr?.active) {
                this.endSession();
            }
        };
        window.addEventListener('keydown', this._onKeyDownHandler);

        this.on('destroy', () => {
            this.onDestroy();
        });
    }

    onDestroy() {
        this.app.xr?.off('start', this.onXrStart, this);
        this.app.xr?.off('update', this.onXrUpdate, this);
        this.app.xr?.off('end', this.onXrEnd, this);

        this.app.off(this.startVrEvent, this.onStartVrEvent, this);
        this.app.off(this.startArEvent, this.onStartArEvent, this);
        this.app.off(this.endEvent, this.onEndEvent, this);

        if (this._onKeyDownHandler) {
            window.removeEventListener('keydown', this._onKeyDownHandler);
            this._onKeyDownHandler = null;
        }
    }

    onStartArEvent(space = 'local-floor') {
        this.startSession('immersive-ar', space);
    }

    onStartVrEvent(space = 'local-floor') {
        this.startSession('immersive-vr', space);
    }

    onEndEvent() {
        this.endSession();
    }

    startSession(type = 'immersive-vr', space = 'local-floor') {
        if (!this._cameraEntity?.camera) {
            console.error('XrSession: No camera component found on this entity or its descendants.');
            return;
        }

        // Start XR on the camera component
        this._cameraEntity.camera.startXr(type, space, {
            callback: (err) => {
                if (err) console.error(`WebXR ${type} failed to start: ${err.message}`);
            }
        });
    }

    endSession() {
        if (!this._cameraEntity?.camera) return;
        this._cameraEntity.camera.endXr();
    }

    onXrStart() {
        if (!this._cameraEntity) return;

        // Cache original camera rig transforms
        this._positionRoot.copy(this.entity.getPosition());
        this._rotationRoot.copy(this.entity.getRotation());
        this._positionCamera.copy(this._cameraEntity.getPosition());
        this._rotationCamera.copy(this._cameraEntity.getRotation());

        // Place root at camera position, but reset orientation to horizontal
        this.entity.setPosition(this._positionCamera.x, 0, this._positionCamera.z);

        // Keep the heading of the camera, with pitch and roll reset
        this.entity.setEulerAngles(0, headingOf(this._cameraEntity), 0);

        // The camera has no pose of the head until the first frame, after every 'start' handler
        // has run, so the head is placed then, where the rig is by that time
        this._recenterPending = true;

        if (this.app.xr.type === 'immersive-ar') {
            // Make camera background transparent and hide the sky
            this._clearColor.copy(this._cameraEntity.camera.clearColor);
            this._cameraEntity.camera.clearColor = new Color(0, 0, 0, 0);
            this.disableSky();
        }
    }

    onXrUpdate() {
        if (!this._recenterPending) return;
        this._recenterPending = false;

        // the camera the session poses, which moves with the rig only if the rig carries it
        const head = this.app.xr.camera;
        if (!this.recenter || !head?.isDescendantOf(this.entity)) return;

        // turn the rig so the head faces the way the rig does, then move it so the head is above
        // where the rig was. The session has already given the camera this frame's pose.
        const start = this.entity.getPosition().clone();
        this.entity.rotate(0, headingOf(this.entity) - headingOf(head), 0);
        const position = head.getPosition();
        this.entity.translate(start.x - position.x, 0, start.z - position.z);
    }

    onXrEnd() {
        if (!this._cameraEntity) return;

        // Restore original transforms
        this.entity.setPosition(this._positionRoot);
        this.entity.setRotation(this._rotationRoot);
        this._cameraEntity.setPosition(this._positionCamera);
        this._cameraEntity.setRotation(this._rotationCamera);

        if (this.app.xr.type === 'immersive-ar') {
            this._cameraEntity.camera.clearColor = this._clearColor;
            this.restoreSky();
        }
    }

    disableSky() {
        const layer = this.app.scene.layers.getLayerById(LAYERID_SKYBOX);
        if (layer) {
            this._skyEnabled = layer.enabled;
            layer.enabled = false;
        }
    }

    restoreSky() {
        const layer = this.app.scene.layers.getLayerById(LAYERID_SKYBOX);
        if (layer) {
            layer.enabled = this._skyEnabled;
        }
    }
}

export { XrSession };
