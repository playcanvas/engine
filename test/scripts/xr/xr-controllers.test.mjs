import { readFileSync } from 'node:fs';

import { expect } from 'chai';

import { EventHandler } from '../../../src/core/event-handler.js';
import { Quat } from '../../../src/core/math/quat.js';
import { Vec3 } from '../../../src/core/math/vec3.js';
import { Entity } from '../../../src/framework/entity.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

// the script imports the engine as 'playcanvas', so load it against the engine's source
const engineUrl = new URL('../../../src/index.js', import.meta.url);
const source = readFileSync(new URL('../../../scripts/esm/xr/xr-controllers.mjs', import.meta.url), 'utf8')
.replaceAll('from \'playcanvas\'', `from '${engineUrl}'`);
const { XrControllers } = await import(`data:text/javascript,${encodeURIComponent(source)}`);

const ALL_STATES = ['default', 'touched', 'pressed'];

/**
 * A profile of the WebXR Input Profiles with a trigger, a thumbstick and a touchpad, whose parts
 * move or show the way the profiles of real controllers describe.
 */
const profile = {
    profileId: 'test-controller',
    layouts: {
        left: {
            assetPath: 'left.glb',
            components: {
                'xr-standard-trigger': {
                    gamepadIndices: { button: 0 },
                    visualResponses: {
                        trigger_pressed: {
                            componentProperty: 'button',
                            states: ALL_STATES,
                            valueNodeProperty: 'transform',
                            valueNodeName: 'trigger_value',
                            minNodeName: 'trigger_min',
                            maxNodeName: 'trigger_max'
                        }
                    }
                },
                'xr-standard-thumbstick': {
                    gamepadIndices: { button: 3, xAxis: 2, yAxis: 3 },
                    visualResponses: {
                        thumbstick_xaxis: {
                            componentProperty: 'xAxis',
                            states: ['touched', 'pressed'],
                            valueNodeProperty: 'transform',
                            valueNodeName: 'stick_x_value',
                            minNodeName: 'stick_x_min',
                            maxNodeName: 'stick_x_max'
                        },
                        thumbstick_yaxis: {
                            componentProperty: 'yAxis',
                            states: ['touched', 'pressed'],
                            valueNodeProperty: 'transform',
                            valueNodeName: 'stick_y_value',
                            minNodeName: 'stick_y_min',
                            maxNodeName: 'stick_y_max'
                        }
                    }
                },
                'xr-standard-touchpad': {
                    gamepadIndices: { button: 2 },
                    visualResponses: {
                        touchpad_dot: {
                            componentProperty: 'state',
                            states: ['touched', 'pressed'],
                            valueNodeProperty: 'visibility',
                            valueNodeName: 'touchpad_dot'
                        },
                        // the model has no node for this one
                        touchpad_pressed: {
                            componentProperty: 'button',
                            states: ALL_STATES,
                            valueNodeProperty: 'transform',
                            valueNodeName: 'touchpad_value',
                            minNodeName: 'touchpad_min',
                            maxNodeName: 'touchpad_max'
                        }
                    }
                }
            }
        }
    }
};

/**
 * Creates the model of the controller: for each moving part, a value node between its min and
 * max nodes, as the models of the WebXR Input Profiles have.
 *
 * @returns {Entity} The model.
 */
const createModel = () => {
    const root = new Entity('test-controller-left');
    const addPart = (name, min, max) => {
        const parent = new Entity(name);
        root.addChild(parent);
        const minNode = new Entity(`${name}_min`);
        minNode.setLocalPosition(min.position);
        minNode.setLocalRotation(min.rotation);
        const maxNode = new Entity(`${name}_max`);
        maxNode.setLocalPosition(max.position);
        maxNode.setLocalRotation(max.rotation);
        parent.addChild(minNode);
        parent.addChild(maxNode);
        parent.addChild(new Entity(`${name}_value`));
    };

    // the trigger turns 20 degrees about x as it is pulled
    addPart('trigger', { position: new Vec3(0, 0, 0), rotation: new Quat() },
        { position: new Vec3(0, 0, -0.01), rotation: new Quat().setFromEulerAngles(20, 0, 0) });
    // the thumbstick tilts 15 degrees each way
    addPart('stick_x', { position: new Vec3(-0.002, 0, 0), rotation: new Quat().setFromEulerAngles(0, 0, 15) },
        { position: new Vec3(0.002, 0, 0), rotation: new Quat().setFromEulerAngles(0, 0, -15) });
    addPart('stick_y', { position: new Vec3(0, 0, -0.002), rotation: new Quat().setFromEulerAngles(-15, 0, 0) },
        { position: new Vec3(0, 0, 0.002), rotation: new Quat().setFromEulerAngles(15, 0, 0) });

    const dot = new Entity('touchpad_dot');
    root.addChild(dot);
    return root;
};

/**
 * Creates the state of a gamepad button.
 *
 * @param {number} [value] - The value of the button.
 * @param {object} [options] - Options.
 * @param {boolean} [options.pressed] - Whether the button is pressed.
 * @param {boolean} [options.touched] - Whether the button is touched.
 * @returns {{ value: number, pressed: boolean, touched: boolean }} The button.
 */
const button = (value = 0, { pressed = false, touched = false } = {}) => ({ value, pressed, touched });

/**
 * Waits until the promises queued so far have settled.
 *
 * @returns {Promise<void>} Resolves on the next task.
 */
const settle = () => new Promise((resolve) => {
    setTimeout(resolve);
});

describe('XrControllers', function () {

    let app;
    let script;
    let gamepad;
    let model;
    let originalFetch;

    beforeEach(async function () {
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

        // the profile comes from its URL, and the model is made here rather than loaded
        originalFetch = globalThis.fetch;
        globalThis.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve(profile) });
        model = createModel();

        const rig = new Entity('rig');
        rig.addComponent('script');
        app.root.addChild(rig);
        script = rig.script.create(XrControllers);
        script._loadModel = () => Promise.resolve({
            resource: { instantiateRenderEntity: () => model }
        });

        gamepad = { buttons: [button(), button(), button(), button()], axes: [0, 0, 0, 0] };
        xr.input.fire('add', {
            targetRayMode: 'tracked-pointer',
            handedness: 'left',
            profiles: ['test-controller'],
            hand: null,
            gamepad,
            getPosition: () => new Vec3(0, 1, -0.3),
            getRotation: () => new Quat()
        });
        await settle();
    });

    afterEach(function () {
        globalThis.fetch = originalFetch;
        app.destroy();
        app = null;
        jsdomTeardown();
    });

    /**
     * Expects a part to be in the pose a fraction of the way from the pose of its min node to that
     * of its max node.
     *
     * @param {string} name - The name of the part.
     * @param {number} t - The fraction.
     */
    const expectPose = (name, t) => {
        const part = model.findByName(`${name}_value`);
        const min = model.findByName(`${name}_min`);
        const max = model.findByName(`${name}_max`);
        const position = new Vec3().lerp(min.getLocalPosition(), max.getLocalPosition(), t);
        const rotation = new Quat().slerp(min.getLocalRotation(), max.getLocalRotation(), t);
        expect(part.getLocalPosition().distance(position)).to.be.below(1e-6);
        expect(Math.abs(part.getLocalRotation().dot(rotation))).to.be.above(1 - 1e-6);
    };

    it('places the model at the grip', function () {
        script.update(0);
        expect(model.getPosition().distance(new Vec3(0, 1, -0.3))).to.be.below(1e-6);
    });

    it('moves a trigger between its min and max poses by its value', function () {
        gamepad.buttons[0] = button(0.5, { touched: true });
        script.update(0);
        expectPose('trigger', 0.5);

        gamepad.buttons[0] = button(1, { pressed: true, touched: true });
        script.update(0);
        expectPose('trigger', 1);

        gamepad.buttons[0] = button(0);
        script.update(0);
        expectPose('trigger', 0);
    });

    it('tilts a thumbstick as it is pushed, and centres it once it is let go', function () {
        gamepad.axes[2] = -0.6;
        gamepad.axes[3] = 0.4;
        script.update(0);
        expectPose('stick_x', 0.2);
        expectPose('stick_y', 0.7);

        // a slight drift, inside the threshold at which the stick counts as touched
        gamepad.axes[2] = 0.05;
        gamepad.axes[3] = 0;
        script.update(0);
        expectPose('stick_x', 0.5);
        expectPose('stick_y', 0.5);
    });

    it('keeps a thumbstick pushed into a corner on its rim', function () {
        gamepad.axes[2] = 1;
        gamepad.axes[3] = 1;
        script.update(0);
        expectPose('stick_x', 0.5 + 0.5 * Math.SQRT1_2);
        expectPose('stick_y', 0.5 + 0.5 * Math.SQRT1_2);
    });

    it('shows a part only in the states of its component that it lists', function () {
        const dot = model.findByName('touchpad_dot');
        script.update(0);
        expect(dot.enabled).to.be.false;

        gamepad.buttons[2] = button(0, { touched: true });
        script.update(0);
        expect(dot.enabled).to.be.true;

        gamepad.buttons[2] = button(0);
        script.update(0);
        expect(dot.enabled).to.be.false;
    });

    it('leaves out the parts the model lacks', function () {
        const { components } = script.controllers.values().next().value;
        const names = components.flatMap(c => c.parts.map(p => p.node.name));
        expect(names).to.have.members(['trigger_value', 'stick_x_value', 'stick_y_value', 'touchpad_dot']);
    });

});
