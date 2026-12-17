import { EventHandler } from '../../core/event-handler.js';
import { Vec3 } from '../../core/math/vec3.js';
import { XRHAND_LEFT } from './constants.js';
import { XrFinger } from './xr-finger.js';
import { XrJoint } from './xr-joint.js';

/**
 * @import { XrInputSource } from './xr-input-source.js'
 * @import { XrManager } from './xr-manager.js'
 */

/**
 * The joints of each finger, from the palm to the tip.
 *
 * @type {string[][]}
 */
const fingerJointIds = [
    ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'],
    ['index-finger-metacarpal', 'index-finger-phalanx-proximal', 'index-finger-phalanx-intermediate', 'index-finger-phalanx-distal', 'index-finger-tip'],
    ['middle-finger-metacarpal', 'middle-finger-phalanx-proximal', 'middle-finger-phalanx-intermediate', 'middle-finger-phalanx-distal', 'middle-finger-tip'],
    ['ring-finger-metacarpal', 'ring-finger-phalanx-proximal', 'ring-finger-phalanx-intermediate', 'ring-finger-phalanx-distal', 'ring-finger-tip'],
    ['pinky-finger-metacarpal', 'pinky-finger-phalanx-proximal', 'pinky-finger-phalanx-intermediate', 'pinky-finger-phalanx-distal', 'pinky-finger-tip']
];

// A hand with every fingertip this close to its wrist (1 cm, squared) has collapsed to a point: no
// real hand is that small, even as a fist
const COLLAPSED_DISTANCE_SQ = 0.01 * 0.01;

const vecA = new Vec3();
const vecB = new Vec3();
const vecC = new Vec3();

/**
 * Represents a hand with fingers and joints.
 *
 * @category XR
 */
class XrHand extends EventHandler {
    /**
     * Fired when tracking becomes available.
     *
     * @event
     * @example
     * hand.on('tracking', () => {
     *     console.log('Hand tracking is available');
     * });
     */
    static EVENT_TRACKING = 'tracking';

    /**
     * Fired when tracking is lost.
     *
     * @event
     * @example
     * hand.on('trackinglost', () => {
     *     console.log('Hand tracking is lost');
     * });
     */
    static EVENT_TRACKINGLOST = 'trackinglost';

    /**
     * @type {XrManager}
     * @private
     */
    _manager;

    /**
     * @type {XrInputSource}
     * @private
     */
    _inputSource;

    /** @private */
    _tracking = false;

    /**
     * @type {XrFinger[]}
     * @private
     */
    _fingers = [];

    /**
     * @type {XrJoint[]}
     * @private
     */
    _joints = [];

    /**
     * @type {Object<string, XrJoint>}
     * @private
     */
    _jointsById = {};

    /**
     * @type {XrJoint[]}
     * @private
     */
    _tips = [];

    /**
     * @type {XrJoint|null}
     * @private
     */
    _wrist = null;

    /**
     * The pose of each joint, held while the hand updates.
     *
     * @type {(XRJointPose|null)[]}
     * @private
     */
    _poses = [];

    /**
     * Represents a hand with fingers and joints.
     *
     * @param {XrInputSource} inputSource - Input Source that hand is related to.
     * @ignore
     */
    constructor(inputSource) {
        super();

        const xrHand = inputSource._xrInputSource.hand;

        this._manager = inputSource._manager;
        this._inputSource = inputSource;

        if (xrHand.get('wrist')) {
            const joint = new XrJoint(0, 'wrist', this, null);
            this._wrist = joint;
            this._joints.push(joint);
            this._jointsById.wrist = joint;
        }

        for (let f = 0; f < fingerJointIds.length; f++) {
            const finger = new XrFinger(f, this);

            for (let j = 0; j < fingerJointIds[f].length; j++) {
                const jointId = fingerJointIds[f][j];
                if (!xrHand.get(jointId)) continue;

                const joint = new XrJoint(j, jointId, this, finger);

                this._joints.push(joint);
                this._jointsById[jointId] = joint;
                if (joint.isTip) {
                    this._tips.push(joint);
                    finger._tip = joint;
                }

                finger._joints.push(joint);
            }
        }

        this._poses = new Array(this._joints.length).fill(null);
    }

    /**
     * @param {XRFrame} frame - XRFrame from requestAnimationFrame callback.
     * @ignore
     */
    update(frame) {
        const xrInputSource = this._inputSource._xrInputSource;
        const joints = this._joints;
        const poses = this._poses;

        // The pose of every joint comes first, before any joint moves, as a hand that is lost keeps
        // its joints where they were
        let wristPose = null;
        if (frame.session.visibilityState !== 'hidden') {
            for (let j = 0; j < joints.length; j++) {
                const joint = joints[j];
                const jointSpace = xrInputSource.hand.get(joint._id);
                const pose = jointSpace ? frame.getJointPose(jointSpace, this._manager._referenceSpace) : null;

                if (joint.isWrist) {
                    // a hand is tracked while its wrist has a pose
                    if (!pose) break;
                    wristPose = pose;
                }
                poses[j] = pose ?? null;
            }
        }

        // Quest Browser goes on posing a hand it has lost, with every joint at one point
        const tracking = !!wristPose && !this._isCollapsed(wristPose);

        if (tracking) {
            for (let j = 0; j < joints.length; j++) {
                const pose = poses[j];
                if (pose) {
                    joints[j].update(pose);
                }
            }
        }
        poses.fill(null);

        if (tracking !== this._tracking) {
            this._tracking = tracking;
            this.fire(tracking ? 'tracking' : 'trackinglost');
        }

        // a controller's hand (posed from its finger sensors) keeps the controller's own squeeze,
        // and a hand that is not tracked keeps its last one
        if (!this._inputSource._bareHand || !tracking) return;

        // emulate squeeze events by folding all 4 fingers
        const squeezing = this._fingerIsClosed(1) && this._fingerIsClosed(2) && this._fingerIsClosed(3) && this._fingerIsClosed(4);

        if (squeezing) {
            if (!this._inputSource._squeezing) {
                this._inputSource._squeezing = true;
                this._inputSource.fire('squeezestart');
                this._manager.input.fire('squeezestart', this._inputSource);
            }
        } else {
            if (this._inputSource._squeezing) {
                this._inputSource._squeezing = false;

                this._inputSource.fire('squeeze');
                this._manager.input.fire('squeeze', this._inputSource);

                this._inputSource.fire('squeezeend');
                this._manager.input.fire('squeezeend', this._inputSource);
            }
        }
    }

    /**
     * Aims the target ray of a bare hand from its joints, where the browser poses none. The ray
     * starts between the tips of the thumb and index finger, and points halfway between the normal
     * of the palm and the direction from the wrist to the knuckles.
     *
     * @ignore
     */
    _updateRay() {
        const j1 = this._jointsById['thumb-metacarpal'];
        const j4 = this._jointsById['thumb-tip'];
        const j6 = this._jointsById['index-finger-phalanx-proximal'];
        const j9 = this._jointsById['index-finger-tip'];
        const j16 = this._jointsById['ring-finger-phalanx-proximal'];
        const j21 = this._jointsById['pinky-finger-phalanx-proximal'];

        // ray
        if (j1 && j4 && j6 && j9 && j16 && j21) {
            this._inputSource._dirtyRay = true;

            // ray origin
            // get point between thumb tip and index tip
            this._inputSource._rayLocal.origin.lerp(j4._localPosition, j9._localPosition, 0.5);

            // ray direction
            let jointL = j1;
            let jointR = j21;

            if (this._inputSource.handedness === XRHAND_LEFT) {
                const t = jointL;
                jointL = jointR;
                jointR = t;
            }

            // (A) calculate normal vector between 3 joints: wrist, thumb metacarpal, little phalanx proximal
            vecA.sub2(jointL._localPosition, this._wrist._localPosition);
            vecB.sub2(jointR._localPosition, this._wrist._localPosition);
            vecC.cross(vecA, vecB).normalize();

            // get point between: index phalanx proximal and right phalanx proximal
            vecA.lerp(j6._localPosition, j16._localPosition, 0.5);
            // (B) get vector between that point and a wrist
            vecA.sub(this._wrist._localPosition).normalize();

            // mix normal vector (A) with hand directional vector (B)
            this._inputSource._rayLocal.direction.lerp(vecC, vecA, 0.5).normalize();
        }
    }

    /**
     * @param {number} index - Finger index.
     * @returns {boolean} True if finger is closed and false otherwise.
     * @private
     */
    _fingerIsClosed(index) {
        const finger = this._fingers[index];
        vecA.sub2(finger.joints[0]._localPosition, finger.joints[1]._localPosition).normalize();
        vecB.sub2(finger.joints[2]._localPosition, finger.joints[3]._localPosition).normalize();
        return vecA.dot(vecB) < -0.8;
    }

    /**
     * @param {XRJointPose} wristPose - The pose of the wrist, this frame.
     * @returns {boolean} True if every fingertip posed this frame is at the wrist, as no real hand
     * can be.
     * @private
     */
    _isCollapsed(wristPose) {
        const joints = this._joints;
        const poses = this._poses;
        const wrist = wristPose.transform.position;

        let tips = 0;
        for (let j = 0; j < joints.length; j++) {
            const pose = poses[j];
            if (!pose || !joints[j].isTip) continue;

            const position = pose.transform.position;
            const dx = position.x - wrist.x;
            const dy = position.y - wrist.y;
            const dz = position.z - wrist.z;
            if (dx * dx + dy * dy + dz * dz > COLLAPSED_DISTANCE_SQ) {
                return false;
            }
            tips++;
        }
        return tips > 0;
    }

    /**
     * Returns joint by its XRHand id.
     *
     * @param {string} id - Id of a joint based on specs ID's in XRHand: https://immersive-web.github.io/webxr-hand-input/#skeleton-joints-section.
     * @returns {XrJoint|null} Joint or null if not available.
     */
    getJointById(id) {
        return this._jointsById[id] || null;
    }

    /**
     * Array of fingers of the hand.
     *
     * @type {XrFinger[]}
     */
    get fingers() {
        return this._fingers;
    }

    /**
     * Array of joints in the hand.
     *
     * @type {XrJoint[]}
     */
    get joints() {
        return this._joints;
    }

    /**
     * Array of joints that are fingertips.
     *
     * @type {XrJoint[]}
     */
    get tips() {
        return this._tips;
    }

    /**
     * Wrist of a hand, or null if it is not available by WebXR underlying system.
     *
     * @type {XrJoint|null}
     */
    get wrist() {
        return this._wrist;
    }

    /**
     * True if tracking is available, otherwise tracking might be lost.
     *
     * @type {boolean}
     */
    get tracking() {
        return this._tracking;
    }
}

export { XrHand };
