import { expect } from 'chai';

import { createController } from './fake-webxr.mjs';
import { Vec3 } from '../../../src/core/math/vec3.js';
import { XrInputSource } from '../../../src/framework/xr/xr-input-source.js';
import { GraphNode } from '../../../src/scene/graph-node.js';

describe('XrHand', function () {

    // the joints of each finger, as the browser names them
    const FINGERS = {
        'thumb': ['metacarpal', 'phalanx-proximal', 'phalanx-distal', 'tip'],
        'index-finger': ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip'],
        'middle-finger': ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip'],
        'ring-finger': ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip'],
        'pinky-finger': ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip']
    };

    /**
     * Places the joints of a hand, palm down, its wrist at (0, 1, -0.3) and its fingers along -z.
     *
     * @param {number} spacing - The distance between the joints of a finger.
     * @returns {Map<string, { x: number, y: number, z: number }>} The position of each joint.
     */
    const placeJoints = (spacing) => {
        const positions = new Map([['wrist', { x: 0, y: 1, z: -0.3 }]]);
        Object.entries(FINGERS).forEach(([finger, joints], f) => {
            joints.forEach((joint, j) => {
                positions.set(`${finger}-${joint}`, { x: (f - 2) * 0.02, y: 1, z: -0.33 - j * spacing });
            });
        });
        return positions;
    };

    // an open hand, its fingertips 10 to 13 cm from its wrist
    const OPEN_HAND = placeJoints(0.025);

    // a fist: its fingertips are curled back to its palm, about 4 cm from its wrist
    const FIST = placeJoints(0.002);

    // a target ray from in front of the hand, turned 90 degrees to the left
    const TARGET_RAY = {
        position: { x: 0.05, y: 1.1, z: -0.5 },
        orientation: { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 }
    };

    // the space of the target ray of the hand
    const targetRaySpace = {};

    /**
     * Creates the input source of a hand, with no controller in it.
     *
     * @returns {XrInputSource} The input source.
     */
    const createHand = () => {
        const rig = new GraphNode();
        const camera = new GraphNode();
        rig.addChild(camera);

        const manager = {
            camera,
            input: { velocitiesSupported: true },
            _referenceSpace: {}
        };

        // the space of each joint, which carries its name
        const spaces = new Map([...OPEN_HAND.keys()].map(id => [id, { jointName: id }]));

        return new XrInputSource(manager, createController({
            handedness: 'left',
            profiles: ['oculus-hand', 'generic-hand', 'generic-hand-select', 'generic-trigger'],
            gamepad: { axes: [], buttons: [] },
            hand: { get: id => spaces.get(id) },
            targetRaySpace
        }));
    };

    /**
     * Creates a stand-in for an XRFrame that poses the joints of a hand, and its target ray.
     *
     * @param {(id: string) => ({ x: number, y: number, z: number }|null|undefined)} positionOf - The
     * position of a joint, or nothing where the browser gives it no pose.
     * @param {object|null} [targetRay] - The position and orientation of the target ray, or null
     * where the browser gives it no pose. Defaults to null.
     * @returns {object} The frame.
     */
    const createHandFrame = (positionOf, targetRay = null) => ({
        session: { visibilityState: 'visible' },
        getJointPose: (space) => {
            const position = positionOf(space.jointName);
            return position ? {
                transform: {
                    position,
                    orientation: { x: 0, y: 0, z: 0, w: 1 }
                },
                radius: 0.01
            } : null;
        },
        getPose: space => (space === targetRaySpace && targetRay ? { transform: targetRay } : null)
    });

    const open = createHandFrame(id => OPEN_HAND.get(id));

    describe('#tracking', function () {

        it('is true while the wrist has a pose', function () {
            const inputSource = createHand();
            let found = 0;
            inputSource.hand.on('tracking', () => found++);

            inputSource.update(open);

            expect(inputSource.hand.tracking).to.be.true;
            expect(found).to.equal(1);
        });

        it('is false once the wrist has no pose', function () {
            const inputSource = createHand();
            inputSource.update(open);
            let lost = 0;
            inputSource.hand.on('trackinglost', () => lost++);

            inputSource.update(createHandFrame(() => null));

            expect(inputSource.hand.tracking).to.be.false;
            expect(lost).to.equal(1);
        });

        it('stays true for a fist', function () {
            const inputSource = createHand();

            inputSource.update(createHandFrame(id => FIST.get(id)));

            expect(inputSource.hand.tracking).to.be.true;
        });

    });

    describe('target ray', function () {

        it('is the one the browser poses', function () {
            const inputSource = createHand();

            inputSource.update(createHandFrame(id => OPEN_HAND.get(id), TARGET_RAY));

            expect(inputSource.getOrigin().distance(new Vec3(0.05, 1.1, -0.5))).to.be.below(1e-6);
            expect(inputSource.getDirection().distance(new Vec3(-1, 0, 0))).to.be.below(1e-6);
        });

        it('is worked out from the joints where the browser poses none', function () {
            const inputSource = createHand();

            inputSource.update(open);

            // from between the tips of the thumb and index finger, 45 degrees up from the fingers
            expect(inputSource.getOrigin().distance(new Vec3(-0.03, 1, -0.4175))).to.be.below(1e-6);
            expect(inputSource.getDirection().distance(new Vec3(0, Math.SQRT1_2, -Math.SQRT1_2))).to.be.below(1e-6);
        });

    });

    describe('that Quest Browser has lost', function () {

        // Quest Browser goes on posing a hand it has lost, with every joint at one point, and its
        // target ray
        const collapsed = createHandFrame(() => ({ x: 0, y: 1.6, z: 0 }), {
            position: { x: 0, y: 1.6, z: 0 },
            orientation: { x: 0, y: 0, z: 0, w: 1 }
        });

        it('is not tracked', function () {
            const inputSource = createHand();
            inputSource.update(open);
            let lost = 0;
            inputSource.hand.on('trackinglost', () => lost++);

            inputSource.update(collapsed);

            expect(inputSource.hand.tracking).to.be.false;
            expect(lost).to.equal(1);
        });

        it('keeps its joints where they were', function () {
            const inputSource = createHand();
            inputSource.update(open);
            const tip = inputSource.hand.getJointById('index-finger-tip');
            const position = tip.getPosition().clone();

            inputSource.update(collapsed);

            expect(tip.getPosition().distance(position)).to.be.below(1e-6);
        });

        it('keeps its last target ray', function () {
            const inputSource = createHand();
            inputSource.update(createHandFrame(id => OPEN_HAND.get(id), TARGET_RAY));
            const origin = inputSource.getOrigin().clone();
            const direction = inputSource.getDirection().clone();

            inputSource.update(collapsed);

            expect(inputSource.getOrigin().distance(origin)).to.be.below(1e-6);
            expect(inputSource.getDirection().distance(direction)).to.be.below(1e-6);
        });

        it('is tracked again once its joints spread out', function () {
            const inputSource = createHand();
            inputSource.update(collapsed);
            expect(inputSource.hand.tracking).to.be.false;

            inputSource.update(open);

            expect(inputSource.hand.tracking).to.be.true;
        });

    });

});
