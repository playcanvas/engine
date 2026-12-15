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
     * Creates a stand-in for a tracked hand, with no target ray of its own, whose index fingertip
     * is at a point in the world.
     *
     * @param {string} handedness - 'left' or 'right'.
     * @param {Vec3} tip - Where the index fingertip is.
     * @returns {EventHandler} The hand.
     */
    const createHand = (handedness, tip) => {
        const hand = new EventHandler();
        Object.assign(hand, {
            handedness,
            profiles: [],
            gamepad: null,
            targetRayMode: 'tracked-pointer',
            hand: {
                tracking: true,
                getJointById: id => (id === 'index-finger-tip' ? { getPosition: () => tip } : null)
            },
            getOrigin: () => null,
            getDirection: () => null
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
     * Points the ray of the right controller at a point, from 0.3 meters in front of it.
     *
     * @param {Vec3} target - The point, in the world.
     */
    const aimAt = (target) => {
        const toRig = new Mat4().copy(rig.getWorldTransform()).invert();
        right.rayOrigin = toRig.transformPoint(target, new Vec3()).add(new Vec3(0, 0, 0.3));
        right.rayDirection = new Vec3(0, 0, -1);
    };

    const button = index => app.root.findByName(`MenuButton_${index}`);
    const container = () => app.root.findByName('XrMenuContainer');

    /**
     * Where the left controller holds the menu: 6 centimeters along its z axis.
     *
     * @returns {Vec3} The point, in the world.
     */
    const held = () => left.getRotation().transformVector(new Vec3(0, 0, 0.06), new Vec3()).add(left.getPosition());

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
            aimAt(new Vec3(-0.2, 1.2, -0.34));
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
            const rotation = container().getRotation();
            const facing = left.getRotation();
            const dot = rotation.x * facing.x + rotation.y * facing.y + rotation.z * facing.z + rotation.w * facing.w;
            expect(Math.abs(dot)).to.be.above(0.9999);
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

        it('hovers the button a fingertip is on rather than one a ray is on', function () {
            script.alwaysVisible = true;
            frames(30);

            // the right index fingertip 4 centimeters in front of the first button, near enough
            // to hover it without pressing it, and the right controller's ray on the second
            const tip = button(0).getPosition().clone().add(new Vec3(0, 0, 0.04));
            xr.input.fire('add', createHand('left', new Vec3(0, -10, 0)));
            xr.input.fire('add', createHand('right', tip));
            aimAt(button(1).getPosition());
            frames(1);
            expect(button(0).getLocalScale().x).to.be.above(1);
            expect(button(1).getLocalScale().x).to.equal(1);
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
