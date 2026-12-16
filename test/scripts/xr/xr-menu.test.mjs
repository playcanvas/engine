import { readFileSync } from 'node:fs';

import { expect } from 'chai';

import { EventHandler } from '../../../src/core/event-handler.js';
import { Mat4 } from '../../../src/core/math/mat4.js';
import { Quat } from '../../../src/core/math/quat.js';
import { Vec3 } from '../../../src/core/math/vec3.js';
import { Entity } from '../../../src/framework/entity.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

// the script imports the engine as 'playcanvas', so load it against the engine's source
const engineUrl = new URL('../../../src/index.js', import.meta.url);
const source = readFileSync(new URL('../../../scripts/esm/xr/xr-menu.mjs', import.meta.url), 'utf8')
.replaceAll('from \'playcanvas\'', `from '${engineUrl}'`);
const { XrMenu } = await import(`data:text/javascript,${encodeURIComponent(source)}`);

describe('XrMenu', function () {

    let app;
    let xr;
    let rig;
    let script;
    let left;
    let right;

    // the radius of an index fingertip
    const TIP_RADIUS = 0.005;

    /**
     * Creates a stand-in for a controller. As with XR input, its pose and its target ray are in
     * the space of the rig, so that moving the rig moves them.
     *
     * @param {string} handedness - 'left' or 'right'.
     * @returns {EventHandler} The controller.
     */
    const createController = (handedness) => {
        const controller = new EventHandler();
        const buttons = [];
        for (let i = 0; i < 6; i++) {
            buttons.push({ pressed: false });
        }
        Object.assign(controller, {
            handedness,
            hand: null,
            profiles: [],
            grip: true,
            targetRayMode: 'tracked-pointer',
            gamepad: { buttons, axes: [0, 0, 0, 0] },
            localPosition: new Vec3(),
            localRotation: new Quat(),
            rayOrigin: null,
            rayDirection: null,
            getPosition: () => rig.getWorldTransform().transformPoint(controller.localPosition, new Vec3()),
            getRotation: () => new Quat().mul2(rig.getRotation(), controller.localRotation),
            getOrigin: () => controller.rayOrigin && rig.getWorldTransform().transformPoint(controller.rayOrigin, new Vec3()),
            getDirection: () => controller.rayDirection && rig.getRotation().transformVector(controller.rayDirection, new Vec3())
        });
        return controller;
    };

    /**
     * Creates a stand-in for a tracked hand, whose index fingertip is at a point in the world. As
     * with a controller, its target ray, once it has one, is in the space of the rig.
     *
     * @param {string} handedness - 'left' or 'right'.
     * @param {Vec3} tip - Where the index fingertip is. Moving the point moves the fingertip.
     * @returns {EventHandler} The hand.
     */
    const createHand = (handedness, tip) => {
        const hand = new EventHandler();
        const joint = { getPosition: () => tip, radius: TIP_RADIUS };
        Object.assign(hand, {
            handedness,
            profiles: [],
            gamepad: null,
            targetRayMode: 'tracked-pointer',
            hand: {
                tracking: true,
                getJointById: id => (id === 'index-finger-tip' ? joint : null)
            },
            rayOrigin: null,
            rayDirection: null,
            getOrigin: () => hand.rayOrigin && rig.getWorldTransform().transformPoint(hand.rayOrigin, new Vec3()),
            getDirection: () => hand.rayDirection && rig.getRotation().transformVector(hand.rayDirection, new Vec3())
        });
        return hand;
    };

    beforeEach(function () {
        jsdomSetup();
        app = createApp();

        // an XR session in progress, with its input
        xr = new EventHandler();
        xr.active = true;
        xr.input = new EventHandler();
        xr.end = () => {};
        xr.destroy = () => {};
        app.xr = xr;

        // a rig at the origin, with the head 1.6 meters above it, looking down -z
        rig = new Entity('rig');
        const camera = new Entity('camera');
        camera.addComponent('camera');
        camera.setLocalPosition(0, 1.6, 0);
        rig.addChild(camera);
        app.root.addChild(rig);

        const menu = new Entity('menu');
        menu.addComponent('script');
        app.root.addChild(menu);
        script = menu.script.create(XrMenu, {
            properties: {
                menuItems: [
                    { label: 'FIRST', eventName: 'menu:first' },
                    { label: 'SECOND', eventName: 'menu:second' }
                ]
            }
        });

        // the left controller, which holds the menu, and the right one, which points at it
        left = createController('left');
        left.localPosition.set(-0.2, 1.2, -0.4);
        right = createController('right');
        right.localPosition.set(0.2, 1.2, -0.3);
        xr.input.fire('add', left);
        xr.input.fire('add', right);
    });

    afterEach(function () {
        app.destroy();
        app = null;
        jsdomTeardown();
    });

    /**
     * Runs frames at 90 frames a second.
     *
     * @param {number} count - The number of frames.
     */
    const frames = (count) => {
        for (let i = 0; i < count; i++) {
            script.update(1 / 90);
        }
    };

    /**
     * Shows the menu, or hides it, with the X button of the left controller, and lets it fade.
     */
    const toggle = () => {
        left.gamepad.buttons[4].pressed = true;
        frames(1);
        left.gamepad.buttons[4].pressed = false;
        frames(30);
    };
    const show = toggle;
    const hide = toggle;

    /**
     * Points the ray of an input source at a point, from 0.3 meters in front of it.
     *
     * @param {Vec3} target - The point, in the world.
     * @param {EventHandler} [source] - The input source, the right controller by default.
     */
    const aimAt = (target, source = right) => {
        const toRig = new Mat4().copy(rig.getWorldTransform()).invert();
        source.rayOrigin = toRig.transformPoint(target, new Vec3()).add(new Vec3(0, 0, 0.3));
        source.rayDirection = new Vec3(0, 0, -1);
    };

    const button = index => app.root.findByName(`MenuButton_${index}`);
    const container = () => app.root.findByName('XrMenuContainer');

    /**
     * Where the left controller holds the menu: 10 centimeters above its grip, and 6 centimeters
     * from it across the floor toward the camera.
     *
     * @returns {Vec3} The point, in the world.
     */
    const held = () => {
        const grip = left.getPosition();
        const camera = app.root.findByName('camera').getPosition();
        const toward = new Vec3(camera.x - grip.x, 0, camera.z - grip.z).normalize();
        return grip.add(new Vec3(0, 0.1, 0)).add(toward.mulScalar(0.06));
    };

    /**
     * How well the menu faces the camera: the cosine of the angle between its front and the way to
     * the camera, and how far its right side tilts up or down out of the level.
     *
     * @returns {{ toCamera: number, roll: number }} The cosine, and the vertical part of its right
     * side's direction.
     */
    const facing = () => {
        const transform = container().getWorldTransform();
        const front = transform.getZ(new Vec3()).normalize();
        const side = transform.getX(new Vec3()).normalize();
        const toCamera = app.root.findByName('camera').getPosition().clone().sub(container().getPosition()).normalize();
        return { toCamera: front.dot(toCamera), roll: Math.abs(side.y) };
    };

    describe('on a controller', function () {

        it('takes a select that starts on a button a ray points at', function () {
            show();
            aimAt(button(1).getPosition());
            frames(1);
            expect(script.isPointerOverMenu).to.equal(true);

            const selects = [];
            let clicks = 0;
            app.on('xr:menu:select', source => selects.push(source));
            app.on('menu:second', () => clicks++);
            xr.input.fire('selectstart', right);
            expect(selects).to.have.lengthOf(1);
            expect(selects[0]).to.equal(right);
            expect(clicks).to.equal(1);
        });

        it('leaves alone a select that starts off its buttons', function () {
            show();
            aimAt(button(1).getPosition());
            right.rayDirection.set(0, 0, 1);
            frames(1);
            expect(script.isPointerOverMenu).to.equal(false);

            let selects = 0;
            let clicks = 0;
            app.on('xr:menu:select', () => selects++);
            app.on('menu:second', () => clicks++);
            xr.input.fire('selectstart', right);
            expect(selects).to.equal(0);
            expect(clicks).to.equal(0);
        });

        it('takes the select of a press that has clicked a button, though the ray has left it', function () {
            show();
            aimAt(button(1).getPosition());
            frames(1);

            const selects = [];
            let clicks = 0;
            app.on('xr:menu:select', source => selects.push(source));
            app.on('menu:second', () => clicks++);

            // the trigger clicks the button as it goes down
            right.gamepad.buttons[0].pressed = true;
            frames(1);
            expect(clicks).to.equal(1);

            // the select starts once the ray has left the button, as a pinch turns the ray of a hand
            right.rayDirection.set(0, 0, 1);
            frames(1);
            expect(script.isPointerOverMenu).to.equal(false);
            xr.input.fire('selectstart', right);
            expect(selects).to.deep.equal([right]);
            expect(clicks).to.equal(1);
        });

        it('leaves alone the select of a later press that starts off its buttons', function () {
            show();
            aimAt(button(1).getPosition());
            frames(1);

            // a press that clicks a button and ends with no select
            right.gamepad.buttons[0].pressed = true;
            frames(1);
            right.gamepad.buttons[0].pressed = false;
            frames(1);

            let selects = 0;
            app.on('xr:menu:select', () => selects++);
            right.rayDirection.set(0, 0, 1);
            frames(1);
            right.gamepad.buttons[0].pressed = true;
            frames(1);
            xr.input.fire('selectstart', right);
            expect(selects).to.equal(0);
        });

        it('leaves alone a select that starts while it is hidden, after a press that clicked', function () {
            show();
            aimAt(button(1).getPosition());
            frames(1);

            // a press that clicks a button and has no select, and ends once the menu has hidden
            right.gamepad.buttons[0].pressed = true;
            frames(1);
            hide();
            right.gamepad.buttons[0].pressed = false;
            frames(1);

            // the next press, to teleport, starts while it is hidden
            let selects = 0;
            app.on('xr:menu:select', () => selects++);
            right.gamepad.buttons[0].pressed = true;
            xr.input.fire('selectstart', right);
            expect(selects).to.equal(0);
        });

        it('takes no input while it is hidden', function () {
            aimAt(held());
            frames(1);
            expect(script.isPointerOverMenu).to.equal(false);
        });

        it('moves with the rig at once', function () {
            show();
            expect(container().getPosition().distance(held())).to.be.below(1e-4);

            // the rig teleports, and turns
            rig.setPosition(5, 0, -3);
            rig.setEulerAngles(0, 90, 0);
            frames(1);
            expect(container().getPosition().distance(held())).to.be.below(1e-4);
            expect(facing().toCamera).to.be.above(0.9999);
        });

        it('shows above the controller, facing the camera, however the controller is turned', function () {
            // level, tilted, on its side, pointing down and askew
            const turns = [[0, 0, 0], [40, 0, 0], [0, 0, 90], [-90, 0, 0], [30, 70, 160]];
            for (const [x, y, z] of turns) {
                left.localRotation.setFromEulerAngles(x, y, z);
                show();
                expect(container().getPosition().distance(held())).to.be.below(1e-4);
                const { toCamera, roll } = facing();
                expect(toCamera).to.be.above(0.9999);
                expect(roll).to.be.below(1e-4);
                hide();
            }
        });

        it('puts the menu to the right, up and toward the camera as menuOffset says', function () {
            script.menuOffset = new Vec3(0.05, 0.02, 0.1);
            show();

            const grip = left.getPosition();
            const camera = app.root.findByName('camera').getPosition();
            const toward = new Vec3(camera.x - grip.x, 0, camera.z - grip.z).normalize();
            const right = new Vec3(toward.z, 0, -toward.x);
            const expected = grip.clone()
            .add(right.clone().mulScalar(0.05))
            .add(new Vec3(0, 0.02, 0))
            .add(toward.clone().mulScalar(0.1));
            expect(container().getPosition().distance(expected)).to.be.below(1e-4);

            // and from there, it faces the camera, level
            const { toCamera, roll } = facing();
            expect(toCamera).to.be.above(0.9999);
            expect(roll).to.be.below(1e-4);
        });

        it('picks no buttons with the ray of the controller holding it', function () {
            show();
            aimAt(button(1).getPosition(), left);
            frames(1);
            expect(script.isPointerOverMenu).to.equal(false);
        });

        it('picks its buttons where they are once the rig has moved', function () {
            show();

            // where the second button will be once the rig has moved 5 meters, and the menu with it
            const target = button(1).getPosition().clone().add(new Vec3(5, 0, 0));

            // the ray on the first button for a frame, then on where the second will be
            aimAt(button(0).getPosition());
            frames(1);
            rig.setPosition(5, 0, 0);
            aimAt(target);
            frames(1);
            expect(script.isPointerOverMenu).to.equal(true);
            expect(button(1).getLocalScale().x).to.be.above(1);
        });

        it('eases toward where the controller moves within the rig', function () {
            show();
            const before = container().getPosition().clone();
            left.localPosition.x += 0.1;
            frames(1);
            const moved = container().getPosition().distance(before);
            expect(moved).to.be.above(0.01).and.below(0.09);
            frames(60);
            expect(container().getPosition().distance(held())).to.be.below(1e-3);
        });
    });

    describe('with hands', function () {

        let clicks;

        beforeEach(function () {
            // the menu pinned in front of the camera, facing it along +z
            script.alwaysVisible = true;
            frames(30);
            clicks = [];
            app.on('menu:first', () => clicks.push('first'));
            app.on('menu:second', () => clicks.push('second'));
        });

        /**
         * A point on a button, halfway up it, or in front of it.
         *
         * @param {number} index - The button.
         * @param {number} across - How far across the button, from 0 at its left edge to 1 at
         * its right.
         * @param {number} depth - How far in front of the button, in meters.
         * @returns {Vec3} The point, in the world.
         */
        const onButton = (index, across, depth) => {
            const [bl, br, , tl] = button(index).element.worldCorners;
            return new Vec3().lerp(bl, br, across).add(new Vec3().sub2(tl, bl).mulScalar(0.5)).add(new Vec3(0, 0, depth));
        };

        /**
         * Brings in the hands: the left one out of the way, and the right one with its index
         * fingertip at a point.
         *
         * @param {Vec3} tip - Where the right index fingertip is.
         * @returns {EventHandler} The right hand.
         */
        const addHands = (tip) => {
            xr.input.fire('add', createHand('left', new Vec3(0, -10, 0)));
            const hand = createHand('right', tip);
            xr.input.fire('add', hand);
            frames(1);
            return hand;
        };

        /**
         * Moves a fingertip to a point in steps, one a frame.
         *
         * @param {Vec3} tip - The fingertip.
         * @param {Vec3} to - The point.
         * @param {number} [steps] - The number of frames it takes.
         */
        const moveTip = (tip, to, steps = 10) => {
            const from = tip.clone();
            for (let i = 1; i <= steps; i++) {
                tip.lerp(from, to, i / steps);
                frames(1);
            }
        };

        it('hovers the button a fingertip is on rather than one a ray is on', function () {
            // the right index fingertip 4 centimeters in front of the first button, near enough
            // to hover it without pressing it, and the right controller's ray on the second
            const tip = onButton(0, 0.5, 0.04);
            addHands(tip);
            aimAt(button(1).getPosition());
            frames(1);
            expect(button(0).getLocalScale().x).to.be.above(1);
            expect(button(1).getLocalScale().x).to.equal(1);
            expect(clicks).to.be.empty;
        });

        it('lightens the button a fingertip hovers as the fingertip nears it', function () {
            const tip = onButton(0, 0.5, TIP_RADIUS + 0.04);
            addHands(tip);
            const far = button(0).element.color.clone();
            tip.copy(onButton(0, 0.5, TIP_RADIUS + 0.01));
            frames(1);
            const near = button(0).element.color.clone();

            // from the hover color toward the press color
            expect(far.b).to.be.above(script.hoverColor.b);
            expect(near.r).to.be.above(far.r);
            expect(near.r).to.be.below(script.pressColor.r);
            expect(clicks).to.be.empty;
        });

        it('keeps the hover color of a button a ray is on', function () {
            const hand = addHands(onButton(0, 0.5, 0.3));
            aimAt(button(1).getPosition(), hand);
            frames(1);
            const { r, g, b } = button(1).element.color;
            expect([r, g, b]).to.deep.equal([script.hoverColor.r, script.hoverColor.g, script.hoverColor.b]);
        });

        it('presses a button where a fingertip reaches its surface, even near its ends', function () {
            const tip = onButton(0, 0.95, 0.03);
            addHands(tip);
            moveTip(tip, onButton(0, 0.95, 0));
            expect(clicks).to.deep.equal(['first']);
        });

        it('presses the button a fingertip reaches rather than one it passes on the way', function () {
            // from in front of the first button, down at an angle to the second
            const tip = onButton(0, 0.5, 0.03);
            addHands(tip);
            moveTip(tip, onButton(1, 0.5, 0), 20);
            expect(clicks).to.deep.equal(['second']);
        });

        it('takes no press from a fingertip coming out from behind its buttons', function () {
            const tip = onButton(0, 0.5, -0.03);
            addHands(tip);
            moveTip(tip, onButton(0, 0.5, 0.03));
            expect(clicks).to.be.empty;

            // in front now, it presses
            moveTip(tip, onButton(0, 0.5, 0));
            expect(clicks).to.deep.equal(['first']);
        });

        it('presses its buttons where they are once the rig has moved', function () {
            const tip = onButton(0, 0.5, 0.03);
            const surface = onButton(0, 0.5, 0).add(new Vec3(5, 0, 0));
            addHands(tip);

            // the rig moves 5 meters, and the menu and the hand with it
            rig.setPosition(5, 0, 0);
            tip.add(new Vec3(5, 0, 0));
            moveTip(tip, surface);
            expect(clicks).to.deep.equal(['first']);
        });

        it('moves with the rig when a press moves it', function () {
            // the first button takes the rig 5 meters, as going back to the start does
            app.on('menu:first', () => rig.setPosition(5, 0, 0));
            const camera = app.root.findByName('camera');
            const tip = onButton(0, 0.5, 0.03);
            const surface = onButton(0, 0.5, 0);
            addHands(tip);
            const offset = container().getPosition().clone().sub(camera.getPosition());

            // the frame the fingertip presses the button
            moveTip(tip, surface, 1);
            expect(clicks).to.deep.equal(['first']);
            const now = container().getPosition().clone().sub(camera.getPosition());
            expect(now.distance(offset)).to.be.below(1e-4);
        });

        it('presses again only once the fingertip has come back out', function () {
            script.pressCooldown = 0;
            const tip = onButton(0, 0.5, 0.03);
            addHands(tip);
            moveTip(tip, onButton(0, 0.5, 0));
            frames(30);
            expect(clicks).to.deep.equal(['first']);

            // back out by half a centimeter, and in again
            moveTip(tip, onButton(0, 0.5, TIP_RADIUS + 0.005));
            moveTip(tip, onButton(0, 0.5, 0));
            expect(clicks).to.deep.equal(['first']);

            // back out by 2 centimeters, and in again
            moveTip(tip, onButton(0, 0.5, TIP_RADIUS + 0.02));
            moveTip(tip, onButton(0, 0.5, 0));
            expect(clicks).to.deep.equal(['first', 'first']);
        });

        it('ignores the ray of a hand reaching for its buttons', function () {
            // the right index fingertip 8 centimeters in front of the first button, too far to
            // hover it, and the right hand's ray on the second
            const tip = onButton(0, 0.5, 0.08);
            const hand = addHands(tip);
            aimAt(button(1).getPosition(), hand);
            frames(1);
            expect(script.isPointerOverMenu).to.equal(false);

            // the hand draws back, and its ray picks the second button
            tip.copy(onButton(0, 0.5, 0.3));
            frames(1);
            expect(button(1).getLocalScale().x).to.be.above(1);
            expect(clicks).to.be.empty;
        });
    });

    describe('buttons', function () {

        it('take no input from ElementInput', function () {
            expect(button(0).element.useInput).to.equal(false);
            expect(button(0).button).to.equal(undefined);
        });

        it('shrink a label too long for them to fit it', function () {
            const text = button(0).findByName('ButtonText').element;
            expect(text.autoFitWidth).to.equal(true);
            expect(text.maxFontSize).to.equal(script.fontSize);
            expect(text.minFontSize).to.be.below(script.fontSize);
        });
    });
});
