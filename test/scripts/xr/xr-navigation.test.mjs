import { readFileSync } from 'node:fs';

import { expect } from 'chai';

import { EventHandler } from '../../../src/core/event-handler.js';
import { Vec3 } from '../../../src/core/math/vec3.js';
import { Entity } from '../../../src/framework/entity.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

// the script imports the engine as 'playcanvas', so load it against the engine's source
const engineUrl = new URL('../../../src/index.js', import.meta.url);
const source = readFileSync(new URL('../../../scripts/esm/xr/xr-navigation.mjs', import.meta.url), 'utf8')
.replaceAll('from \'playcanvas\'', `from '${engineUrl}'`);
const { XrNavigation } = await import(`data:text/javascript,${encodeURIComponent(source)}`);

/**
 * Creates a stand-in for castRay over a world of boxes: it returns the first point at which a
 * segment meets one of them, or null.
 *
 * @param {{ min: number[], max: number[] }[]} boxes - The boxes, by their corners.
 * @returns {(start: Vec3, end: Vec3) => Vec3 | null} The function.
 */
const castOver = boxes => (start, end) => {
    const from = [start.x, start.y, start.z];
    const along = [end.x - start.x, end.y - start.y, end.z - start.z];
    let first = Infinity;
    for (const { min, max } of boxes) {
        let enter = 0;
        let leave = 1;
        for (let i = 0; i < 3; i++) {
            if (Math.abs(along[i]) < 1e-12) {
                if (from[i] < min[i] || from[i] > max[i]) enter = Infinity;
            } else {
                const a = (min[i] - from[i]) / along[i];
                const b = (max[i] - from[i]) / along[i];
                enter = Math.max(enter, Math.min(a, b));
                leave = Math.min(leave, Math.max(a, b));
            }
        }
        if (enter <= leave && enter < first) first = enter;
    }
    return first === Infinity ? null : new Vec3().lerp(start, end, first);
};

/**
 * Creates a stand-in for castRay over a world of boxes that, like some physics raycasts, misses a
 * box it starts inside or close to.
 *
 * @param {{ min: number[], max: number[] }[]} boxes - The boxes, by their corners.
 * @param {number} [near] - How close in meters a box it misses is.
 * @returns {(start: Vec3, end: Vec3) => Vec3 | null} The function.
 */
const castOverMissingNear = (boxes, near = 0.02) => (start, end) => {
    const far = boxes.filter(({ min, max }) => {
        const dx = Math.max(min[0] - start.x, 0, start.x - max[0]);
        const dy = Math.max(min[1] - start.y, 0, start.y - max[1]);
        const dz = Math.max(min[2] - start.z, 0, start.z - max[2]);
        return dx * dx + dy * dy + dz * dz > near * near;
    });
    return castOver(far)(start, end);
};

// the floor, its top at 0, under the rig and for 10 meters around it
const FLOOR = { min: [-10, -1, -10], max: [10, 0, 10] };

// a step 0.2 meters high, from just ahead of the rig on
const LOW_STEP = { min: [-10, 0, -10], max: [10, 0.2, -0.1] };

// a step 0.5 meters high, from just ahead of the rig on
const HIGH_STEP = { min: [-10, 0, -10], max: [10, 0.5, -0.1] };

// a wall 3 meters high, 3 meters ahead of the rig
const WALL = { min: [-10, 0, -3.2], max: [10, 3, -3] };

// a railing 1 meter high, 2 meters ahead of the rig, its top 4 centimeters deep
const RAILING = { min: [-10, 0, -2.04], max: [10, 1, -2] };

describe('XrNavigation', function () {

    let app;
    let rig;
    let camera;
    let script;
    let controller;
    let gamepad;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();

        // an XR session in progress, with its input
        const xr = new EventHandler();
        xr.active = true;
        xr.visibilityState = 'visible';
        xr.input = new EventHandler();
        xr.end = () => {};
        xr.destroy = () => {};
        app.xr = xr;

        // a rig at the origin, with the head 1.6 meters above it, looking down -z
        rig = new Entity('rig');
        camera = new Entity('camera');
        camera.addComponent('camera');
        camera.setLocalPosition(0, 1.6, 0);
        rig.addChild(camera);
        rig.addComponent('script');
        app.root.addChild(rig);
        script = rig.script.create(XrNavigation, {
            properties: { enableTeleport: false, enableSnapVertical: false }
        });

        // the left controller, whose thumbstick moves the rig
        gamepad = { buttons: [], axes: [0, 0, 0, 0] };
        controller = new EventHandler();
        Object.assign(controller, { handedness: 'left', hand: null, profiles: [], gamepad });
        xr.input.fire('add', controller);
    });

    afterEach(function () {
        app.destroy();
        app = null;
        jsdomTeardown();
    });

    /**
     * Pushes the left thumbstick forward for a number of frames of 0.1 seconds, at the default
     * speed of 1.5 meters per second: 0.15 meters a frame with the thumbstick pushed all the way.
     *
     * @param {number} frames - The number of frames.
     * @param {number} [push] - How far the thumbstick is pushed forward, from 0 to 1. Negative
     * pulls it back.
     */
    const push = (frames, push = 1) => {
        gamepad.axes[3] = -push;
        for (let i = 0; i < frames; i++) {
            script.update(0.1);
        }
        gamepad.axes[3] = 0;
    };

    /**
     * Lets the thumbstick go for three seconds, which the rig takes to ease to the height of the
     * ground it follows.
     */
    const settle = () => {
        for (let i = 0; i < 30; i++) {
            script.update(0.1);
        }
    };

    /**
     * Pushes the left thumbstick forward for a number of frames, then lets it go and settles.
     *
     * @param {number} frames - The number of frames.
     * @param {number} [amount] - How far the thumbstick is pushed forward, from 0 to 1.
     */
    const walk = (frames, amount = 1) => {
        push(frames, amount);
        settle();
    };

    /**
     * Moves the head on foot to a point, 5 millimeters a frame, then lets the rig settle.
     *
     * @param {number} x - Where the head goes along x, in the space of the rig.
     * @param {number} z - Where the head goes along z, in the space of the rig.
     */
    const stroll = (x, z) => {
        const from = camera.getLocalPosition().clone();
        const steps = Math.ceil(Math.hypot(x - from.x, z - from.z) / 0.005);
        for (let i = 1; i <= steps; i++) {
            camera.setLocalPosition(from.x + (x - from.x) * i / steps, 1.6, from.z + (z - from.z) * i / steps);
            script.update(0.1);
        }
        settle();
    };

    /**
     * Expects the rig to be at a position.
     *
     * @param {number} y - The height of the rig.
     * @param {number} z - How far along z the rig is.
     */
    const expectRigAt = (y, z) => {
        const position = rig.getPosition();
        expect(position.x).to.be.closeTo(0, 1e-6);
        expect(position.y).to.be.closeTo(y, 1e-6);
        expect(position.z).to.be.closeTo(z, 1e-6);
    };

    /**
     * Teleports with a select of the left controller, aimed from a point so that the arc passes
     * through a target on its way down.
     *
     * @param {Vec3} target - The point the arc passes through.
     * @param {Vec3} [from] - Where the controller aims from.
     */
    const teleportAt = (target, from = new Vec3(0, 1.2, 0)) => {
        // the lower of the arcs through the target, at the default speed of 8 meters per second
        const dx = target.x - from.x;
        const dz = target.z - from.z;
        const across = Math.hypot(dx, dz);
        const speed = 8;
        const g = 9.81;
        const rise = target.y - from.y;
        const slope = (speed * speed - Math.sqrt(speed ** 4 - g * (g * across * across + 2 * rise * speed * speed))) / (g * across);
        const cos = 1 / Math.sqrt(1 + slope * slope);
        const direction = new Vec3(dx / across * cos, slope * cos, dz / across * cos);
        Object.assign(controller, { getOrigin: () => from, getDirection: () => direction });
        controller.fire('selectstart');
        script.update(0.1);
        controller.fire('selectend');
    };

    describe('#movementSpeed', function () {

        it('is the speed with the thumbstick pushed all the way', function () {
            walk(2);
            expectRigAt(0, -0.3);
        });

        it('scales with how far past the deadzone the thumbstick is pushed', function () {
            // halfway between the deadzone of 0.1 and a full push
            walk(2, 0.55);
            expectRigAt(0, -0.15);
        });

        it('doesn\'t move the rig with the thumbstick in its deadzone', function () {
            walk(2, 0.1);
            expectRigAt(0, 0);
        });
    });

    describe('#followGround', function () {

        it('climbs a step no higher than maxStepHeight', function () {
            script.castRay = castOver([FLOOR, LOW_STEP]);
            walk(2);
            expectRigAt(0.2, -0.3);
            expect(script.currentGroundHeight).to.be.closeTo(0.2, 1e-6);
        });

        it('eases up a step rather than jump', function () {
            script.castRay = castOver([FLOOR, LOW_STEP]);
            push(1);
            const y = rig.getPosition().y;
            expect(y).to.be.above(0.05);
            expect(y).to.be.below(0.18);
            settle();
            expectRigAt(0.2, -0.15);
        });

        it('stops at a step higher than maxStepHeight', function () {
            script.castRay = castOver([FLOOR, HIGH_STEP]);
            walk(4);
            expectRigAt(0, 0);
        });

        it('climbs a higher step once maxStepHeight allows it', function () {
            script.maxStepHeight = 0.5;
            script.castRay = castOver([FLOOR, HIGH_STEP]);
            walk(1);
            expectRigAt(0.5, -0.15);
        });

        it('goes down a slope', function () {
            // a ramp falling 1 meter in every 4, from z = 0
            script.castRay = (start, end) => {
                const ground = Math.min(start.z, 0) / 4;
                return ground <= start.y && ground >= end.y ? new Vec3(start.x, ground, start.z) : null;
            };
            walk(4);
            expectRigAt(-0.15, -0.6);
        });

        it('walks off an edge onto the ground below', function () {
            // a deck 0.45 meters high under the rig, its edge just ahead
            rig.setPosition(0, 0.45, 0);
            script.currentGroundHeight = 0.45;
            script.castRay = castOver([FLOOR, { min: [-10, 0, -0.1], max: [10, 0.45, 10] }]);
            walk(2);
            expectRigAt(0, -0.3);
            expect(script.currentGroundHeight).to.be.closeTo(0, 1e-6);
        });

        it('keeps its height where there is no ground', function () {
            // a deck 0.45 meters high under the rig, its edge just ahead, and nothing below it
            rig.setPosition(0, 0.45, 0);
            script.currentGroundHeight = 0.45;
            script.castRay = castOver([{ min: [-10, 0, -0.1], max: [10, 0.45, 10] }]);
            walk(2);
            expectRigAt(0.45, -0.3);
            expect(script.currentGroundHeight).to.be.closeTo(0.45, 1e-6);
        });

        it('moves as it does without castRay when castRay never hits', function () {
            // such as in a scene with no colliders
            script.castRay = () => null;
            walk(2);
            expectRigAt(0, -0.3);
        });

        it('stops short of a wall', function () {
            script.castRay = castOver([FLOOR, { min: [-10, 0, -1], max: [10, 3, -0.82] }]);
            walk(20);
            // the last whole frame that keeps the head 0.2 meters from the wall
            expectRigAt(0, -0.6);
        });

        it('stops short of a wall where castRay finds no ground', function () {
            script.castRay = castOver([{ min: [-10, 0, -1], max: [10, 3, -0.82] }]);
            walk(20);
            expectRigAt(0, -0.6);
        });

        it('stops short of a wall lower than the head', function () {
            script.castRay = castOver([FLOOR, { min: [-10, 0, -1], max: [10, 1, -0.82] }]);
            walk(20);
            expectRigAt(0, -0.6);
        });

        it('stops short of a railing that falls between the frames\' steps', function () {
            script.castRay = castOver([FLOOR, { min: [-10, 0, -0.69], max: [10, 1, -0.67] }]);
            walk(20);
            expectRigAt(0, -0.45);
        });

        it('walks under something higher than the head', function () {
            script.castRay = castOver([FLOOR, { min: [-10, 1.8, -10], max: [10, 2, -0.1] }]);
            walk(2);
            expectRigAt(0, -0.3);
        });

        it('keeps the height of the rig above the ground it follows', function () {
            // half a meter up, such as after a snap up
            rig.setPosition(0, 0.5, 0);
            script.castRay = castOver([FLOOR, LOW_STEP]);
            walk(2);
            expectRigAt(0.7, -0.3);
        });

        it('moves with the head leaning out over a table, up to where the feet reach it', function () {
            // a table top 0.75 meters high, from 0.4 meters ahead
            script.castRay = castOver([FLOOR, { min: [-0.5, 0.7, -1.2], max: [0.5, 0.75, -0.4] }]);
            script.update(0.1);
            camera.setLocalPosition(0, 1.6, -0.6);
            walk(1, -1);
            expectRigAt(0, 0.15);

            walk(20);
            // the last whole frame that keeps the feet out from under the table
            expectRigAt(0, -0.3);
        });

        it('stops short of a railing the head leans out over', function () {
            script.castRay = castOver([FLOOR, { min: [-10, 0, -0.5], max: [10, 1, -0.48] }]);
            script.update(0.1);
            camera.setLocalPosition(0, 1.6, -0.7);
            walk(20);
            // the last whole frame that keeps the feet 0.2 meters from the railing
            expectRigAt(0, -0.15);
        });

        it('stops short of a railing the head leans out over, after turning', function () {
            script.castRay = castOver([FLOOR, { min: [-10, 0, -0.5], max: [10, 1, -0.48] }]);
            script.update(0.1);
            camera.setLocalPosition(0, 1.6, -0.7);
            script.update(0.1);

            // turned around with the head out over the railing, which takes the rig 1.4 meters
            // beyond it, the feet stay behind it, so backing into it stops them
            script._rotateRigAroundCamera(180);
            walk(20, -1);
            expectRigAt(0, -1.55);
        });

        it('follows the ground up a step on foot', function () {
            script.castRay = castOver([FLOOR, LOW_STEP]);
            script.update(0.1);
            camera.setLocalPosition(0, 1.6, -0.3);
            settle();
            expectRigAt(0.2, 0);
            expect(script.currentGroundHeight).to.be.closeTo(0.2, 1e-6);
        });

        it('doesn\'t follow the head on foot up onto something higher than a step', function () {
            script.castRay = castOver([FLOOR, HIGH_STEP]);
            script.update(0.1);
            camera.setLocalPosition(0, 1.6, -0.3);
            settle();
            expectRigAt(0, 0);
        });

        it('doesn\'t follow the head on foot out over a drop', function () {
            rig.setPosition(0, 0.45, 0);
            script.currentGroundHeight = 0.45;
            script.castRay = castOver([FLOOR, { min: [-10, 0, -0.1], max: [10, 0.45, 10] }]);
            script.update(0.1);
            camera.setLocalPosition(0, 1.6, -0.3);
            settle();
            expectRigAt(0.45, 0);
        });

        it('follows the head on foot down a drop once it\'s further out than a lean', function () {
            // a deck 0.45 meters high under the rig, its edge just ahead
            rig.setPosition(0, 0.45, 0);
            script.currentGroundHeight = 0.45;
            script.castRay = castOver([FLOOR, { min: [-10, 0, -0.1], max: [10, 0.45, 10] }]);
            script.update(0.1);
            stroll(0, -0.4);
            expectRigAt(0.45, 0);

            stroll(0, -0.8);
            expectRigAt(0, 0);
            expect(script.currentGroundHeight).to.be.closeTo(0, 1e-6);
        });

        it('keeps the feet behind an edge the head leans out over, along it', function () {
            rig.setPosition(0, 0.45, 0);
            script.currentGroundHeight = 0.45;
            script.castRay = castOver([FLOOR, { min: [-10, 0, -0.1], max: [10, 0.45, 10] }]);
            script.update(0.1);
            stroll(0, -0.4);
            stroll(1.5, -0.4);
            expectRigAt(0.45, 0);
        });

        it('keeps the feet behind a railing the head leans out over, along it', function () {
            script.castRay = castOver([FLOOR, { min: [-10, 0, -0.5], max: [10, 1, -0.48] }]);
            script.update(0.1);
            stroll(0, -0.7);
            stroll(1.5, -0.7);
            walk(20);
            expectRigAt(0, 0);
        });

        it('catches the feet up with the head on foot a meter past a railing', function () {
            script.castRay = castOver([FLOOR, { min: [-10, 0, -0.5], max: [10, 1, -0.48] }]);
            script.update(0.1);
            stroll(0, -1.65);

            // back toward the railing from beyond it, the feet stop 0.2 meters short of it
            walk(20, -1);
            expectRigAt(0, 0.9);
        });

        it('finishes easing before a teleport', function () {
            script.castRay = castOver([FLOOR, LOW_STEP]);
            push(1);

            // back down onto the floor, partway up the step
            script._arcHits.set(controller, { point: new Vec3(0, 0, 1), valid: true });
            script.tryTeleport(controller);
            expect(rig.getPosition().y).to.be.closeTo(0, 1e-6);
            settle();
            expectRigAt(0, 1);
        });

        it('starts on groundHeight again once a session ends', function () {
            script.castRay = castOver([FLOOR, LOW_STEP]);
            script._arcHits.set(controller, { point: new Vec3(0, 0.2, -1), valid: true });
            script.tryTeleport(controller);
            expect(script.currentGroundHeight).to.be.closeTo(0.2, 1e-6);
            app.xr.fire('end');
            expect(script.currentGroundHeight).to.equal(0);
        });

        it('stops easing once a session ends', function () {
            script.castRay = castOver([FLOOR, LOW_STEP]);
            push(1);
            const y = rig.getPosition().y;
            app.xr.fire('end');
            app.xr.active = false;
            settle();
            expect(rig.getPosition().y).to.equal(y);
        });

        it('keeps its height when turned off', function () {
            script.followGround = false;
            script.castRay = castOver([FLOOR, HIGH_STEP]);
            walk(2);
            expectRigAt(0, -0.3);
        });

        it('keeps its height without castRay', function () {
            walk(2);
            expectRigAt(0, -0.3);
        });
    });

    describe('#enableSnapVertical', function () {

        it('snaps up or down only with the right thumbstick pushed more that way than sideways', function () {
            script.enableSnapVertical = true;
            script.turnMode = 'none';
            const right = { buttons: [], axes: [0, 0, 0, 0] };
            const source = new EventHandler();
            Object.assign(source, { handedness: 'right', hand: null, profiles: [], gamepad: right });
            app.xr.input.fire('add', source);

            // turning, a little upward
            right.axes[2] = 0.9;
            right.axes[3] = -0.6;
            script.update(0.1);
            expect(rig.getPosition().y).to.equal(0);

            right.axes[2] = right.axes[3] = 0;
            script.update(0.1);

            // up
            right.axes[2] = 0.3;
            right.axes[3] = -0.9;
            script.update(0.1);
            expect(rig.getPosition().y).to.be.closeTo(0.5, 1e-6);

            // wobbling across the diagonal, more sideways, then up again
            right.axes[2] = 0.7;
            right.axes[3] = -0.65;
            script.update(0.1);
            right.axes[2] = 0.6;
            right.axes[3] = -0.7;
            script.update(0.1);
            expect(rig.getPosition().y).to.be.closeTo(0.5, 1e-6);
        });
    });

    describe('#castRay', function () {

        beforeEach(function () {
            script.enableTeleport = true;
        });

        /**
         * Expects the rig to have teleported to about a position: along z, within the 3
         * centimeters that where the arc comes down depends on, as it lands just back from there.
         *
         * @param {number} y - The height of the rig.
         * @param {number} z - About how far along z the rig is.
         * @param {number} [x] - How far along x the rig is.
         */
        const expectRigNear = (y, z, x = 0) => {
            const position = rig.getPosition();
            expect(position.x).to.be.closeTo(x, 1e-6);
            expect(position.y).to.be.closeTo(y, 1e-6);
            expect(position.z).to.be.closeTo(z, 0.03);
        };

        it('lands a teleport where the arc comes down', function () {
            script.castRay = castOver([FLOOR]);
            teleportAt(new Vec3(0, 0, -4));
            expectRigNear(0, -4);
        });

        it('doesn\'t teleport with a select that clicks a menu', function () {
            script.castRay = castOver([FLOOR]);
            // the menu reports the select as it starts, after the navigation has seen it start
            controller.once('selectstart', () => app.fire('xr:menu:select', controller));
            teleportAt(new Vec3(0, 0, -4));
            expectRigAt(0, 0);
        });

        it('lands a teleport on a stair', function () {
            script.castRay = castOver([
                FLOOR,
                { min: [-10, 0, -1.4], max: [10, 0.15, -1] },
                { min: [-10, 0, -1.8], max: [10, 0.3, -1.4] },
                { min: [-10, 0, -10], max: [10, 0.45, -1.8] }
            ]);
            teleportAt(new Vec3(0, 0.3, -1.6));
            expectRigNear(0.3, -1.6);
        });

        it('lands a teleport where the arc comes down, with a raycast that misses what it starts close to', function () {
            // a plinth 0.6 meters high, the arc coming down in the middle of it
            script.castRay = castOverMissingNear([FLOOR, { min: [-1, 0, -5], max: [1, 0.6, -3] }]);
            teleportAt(new Vec3(0, 0.6, -4));
            expectRigNear(0.6, -4);
        });

        it('lands a teleport on something higher, back from its edge', function () {
            // a plinth 0.6 meters high, the arc coming down on it 0.1 meters from its edge
            script.castRay = castOver([FLOOR, { min: [-1, 0, -5], max: [1, 0.6, -3] }]);
            teleportAt(new Vec3(0, 0.6, -3.1));
            expectRigNear(0.6, -3.3);
        });

        it('lands a teleport back from the edge of a drop', function () {
            // a deck 0.45 meters high, the arc coming down on it 0.1 meters from its edge
            rig.setPosition(0, 0.45, 0);
            script.currentGroundHeight = 0.45;
            script.castRay = castOver([FLOOR, { min: [-10, 0, -3], max: [10, 0.45, 10] }]);
            teleportAt(new Vec3(0, 0.45, -2.9), new Vec3(0, 1.65, 0));
            expectRigNear(0.45, -2.68);
        });

        it('lands a teleport in front of a wall the arc hits', function () {
            script.castRay = castOver([FLOOR, WALL]);
            teleportAt(new Vec3(0, 1.5, -3));
            expectRigAt(0, -2.79);
        });

        it('lands a teleport in front of a wall the arc comes down against, with a raycast that misses what it starts close to', function () {
            // the arc hits the wall a centimeter above the floor
            script.castRay = castOverMissingNear([FLOOR, WALL], 0.015);
            teleportAt(new Vec3(0, 0.01, -3));
            expectRigAt(0, -2.79);
        });

        it('lands a teleport in front of a wall just past where a segment of the arc starts, with a raycast that misses what it starts close to', function () {
            // where the segments of the arc end, aimed with nothing to hit
            const ends = [];
            script.castRay = (start, end) => {
                ends.push(end.clone());
                return null;
            };
            teleportAt(new Vec3(0, 1, -3));

            // a wall 5 millimeters past the end of the segment about 3 meters ahead, where the next
            // segment starts
            const face = ends.find(end => end.z < -2.8).z - 0.005;
            script.castRay = castOverMissingNear([FLOOR, { min: [-10, 0, face - 0.2], max: [10, 3, face] }]);
            teleportAt(new Vec3(0, 1, -3));
            expectRigAt(0, face + 0.21);
        });

        it('lands a teleport in front of a railing the arc comes down on', function () {
            script.castRay = castOver([FLOOR, RAILING]);
            teleportAt(new Vec3(0, 1, -2.02));
            expectRigAt(0, -1.79);
        });

        it('lands a teleport clear of a wall beside where the arc comes down', function () {
            script.castRay = castOver([FLOOR, { min: [0.1, 0, -10], max: [0.3, 3, 10] }]);
            teleportAt(new Vec3(0, 0, -4));
            expectRigNear(0, -4, -0.11);
        });

        it('doesn\'t teleport with nowhere to stand near where the arc stops', function () {
            // the top of a railing, over a drop on either side
            script.castRay = castOver([
                { min: [-10, -1, -1], max: [10, 0, 10] },
                { min: [-10, -5, -2.04], max: [10, 1, -2] }
            ]);
            teleportAt(new Vec3(0, 1, -2.02));
            expectRigAt(0, 0);
        });

        it('doesn\'t teleport under something lower than the head', function () {
            // a table top 0.7 meters high, the arc passing under it
            script.castRay = castOver([FLOOR, { min: [-1, 0.7, -5], max: [1, 0.75, -3] }]);
            teleportAt(new Vec3(0, 0, -4), new Vec3(0, 0.5, 0));
            expectRigAt(0, 0);
        });

        it('doesn\'t teleport under something lower than the knee', function () {
            // a slab 0.2 meters high, the arc coming down under it from a hand held low, so the
            // nearest ground back along the arc with nothing over it is half a meter back
            script.castRay = castOver([FLOOR, { min: [-1, 0.2, -1.5], max: [1, 0.25, -0.55] }]);
            teleportAt(new Vec3(0, 0, -1), new Vec3(0, 0.15, 0));
            expectRigNear(0, -0.5);
        });

        it('doesn\'t teleport under something, with a raycast that misses what it starts inside', function () {
            // a sofa from 0.15 to 0.45 meters high, the arc coming down under it from a hand held
            // low, with the knee inside it. The nearest ground back along the arc with nothing over
            // it is half a meter back, 5 centimeters in front of the sofa, out of reach of which it
            // lands
            script.castRay = castOverMissingNear([FLOOR, { min: [-1, 0.15, -1.5], max: [1, 0.45, -0.55] }]);
            teleportAt(new Vec3(0, 0, -1), new Vec3(0, 0.1, 0));
            expectRigNear(0, -0.34);
        });
    });
});
