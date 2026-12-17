import { expect } from 'chai';

import { Quat } from '../../../../src/core/math/quat.js';
import { Vec3 } from '../../../../src/core/math/vec3.js';
import { Entity } from '../../../../src/framework/entity.js';
import { createApp } from '../../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../../jsdom.mjs';

describe('ElementComponent transform', function () {
    let app;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
    });

    afterEach(function () {
        app?.destroy();
        app = null;
        jsdomTeardown();
    });

    const sync = () => app.root.syncHierarchy();

    // a world-space screen is placed, rotated and scaled, so its elements have a non-trivial
    // world transform
    const createScreen = (screenSpace) => {
        const screen = new Entity('screen');
        screen.addComponent('screen', { screenSpace, resolution: [800, 600], referenceResolution: [800, 600] });
        if (!screenSpace) {
            screen.setLocalPosition(1, 2, 3);
            screen.setLocalEulerAngles(0, 30, 10);
            screen.setLocalScale(0.01, 0.01, 0.01);
        }
        app.root.addChild(screen);
        return screen;
    };

    const createElement = (name, parent, data) => {
        const e = new Entity(name);
        e.addComponent('element', Object.assign({ type: 'group' }, data));
        parent.addChild(e);
        return e;
    };

    // a parent element with its own anchor, pivot and rotation, and a child placed by a point
    // anchor or split anchors
    const createElements = (screen, splitAnchors) => {
        const parent = createElement('parent', screen, {
            anchor: [0.5, 0.5, 0.5, 0.5],
            pivot: [0.25, 0.75],
            width: 200,
            height: 100
        });
        parent.setLocalEulerAngles(0, 0, 15);
        const element = createElement('element', parent, splitAnchors ? {
            anchor: [0.1, 0.2, 0.9, 0.8],
            pivot: [0.5, 0.5],
            margin: [5, 6, -7, -8]
        } : {
            anchor: [0.3, 0.4, 0.3, 0.4],
            pivot: [0.2, 0.6],
            width: 20,
            height: 10
        });
        sync();
        return element;
    };

    // a plain entity under the same parent, to compare an element without a screen with
    const createTwin = (parent) => {
        const twin = new Entity('twin');
        parent.addChild(twin);
        return twin;
    };

    const expectVec3 = (actual, expected, message) => {
        expect(actual.x).to.be.closeTo(expected.x, 1e-4, `${message} x`);
        expect(actual.y).to.be.closeTo(expected.y, 1e-4, `${message} y`);
        expect(actual.z).to.be.closeTo(expected.z, 1e-4, `${message} z`);
    };

    const expectMargin = (element, expected) => {
        const margin = element.element.margin;
        expect(margin.x).to.be.closeTo(expected.x, 1e-3, 'left');
        expect(margin.y).to.be.closeTo(expected.y, 1e-3, 'bottom');
        expect(margin.z).to.be.closeTo(expected.z, 1e-3, 'right');
        expect(margin.w).to.be.closeTo(expected.w, 1e-3, 'top');
    };

    // places the element at a local position, and returns its world position and margins there
    const placeAt = (element, x, y, z) => {
        element.setLocalPosition(x, y, z);
        sync();
        return {
            local: new Vec3(x, y, z),
            world: element.getPosition().clone(),
            margin: element.element.margin.clone()
        };
    };

    for (const screenSpace of [true, false]) {
        for (const splitAnchors of [false, true]) {
            describe(`on a ${screenSpace ? 'screen-space' : 'world-space'} screen, with ${splitAnchors ? 'split anchors' : 'a point anchor'}`, function () {

                it('setLocalPosition updates the margins', function () {
                    const element = createElements(createScreen(screenSpace), splitAnchors);
                    const target = placeAt(element, 30, -20, 0);
                    placeAt(element, 0, 0, 0);

                    element.setLocalPosition(target.local);
                    expectMargin(element, target.margin);
                    sync();
                    expectVec3(element.getPosition(), target.world, 'position');
                    expectMargin(element, target.margin);
                });

                it('setPosition places the element at a world position', function () {
                    const element = createElements(createScreen(screenSpace), splitAnchors);
                    const target = placeAt(element, 30, -20, 0);
                    placeAt(element, 0, 0, 0);

                    element.setPosition(target.world);
                    sync();
                    expectVec3(element.getLocalPosition(), target.local, 'local position');
                    expectVec3(element.getPosition(), target.world, 'position');
                    expectMargin(element, target.margin);
                });

                it('setPosition updates the margins', function () {
                    const element = createElements(createScreen(screenSpace), splitAnchors);
                    const target = placeAt(element, 30, -20, 0);
                    placeAt(element, 0, 0, 0);

                    element.setPosition(target.world);
                    expectMargin(element, target.margin);
                });

                it('setPositionAndRotation places the element at a world position and rotation', function () {
                    const element = createElements(createScreen(screenSpace), splitAnchors);

                    // a screen-space screen scales x and y differently, so only a world-space
                    // screen has a world rotation that can be set back
                    element.setLocalEulerAngles(0, 0, screenSpace ? 0 : 20);
                    const target = placeAt(element, 30, -20, 0);
                    const rotation = element.getRotation().clone();
                    element.setLocalEulerAngles(0, 0, 0);
                    placeAt(element, 0, 0, 0);

                    element.setPositionAndRotation(target.world, rotation);
                    expectMargin(element, target.margin);
                    sync();
                    expectVec3(element.getLocalPosition(), target.local, 'local position');
                    expectVec3(element.getPosition(), target.world, 'position');
                    expectMargin(element, target.margin);
                    if (!screenSpace) {
                        expectVec3(element.getLocalEulerAngles(), new Vec3(0, 0, 20), 'local rotation');
                    }
                });

                it('setPosition places the element when its hierarchy has changed', function () {
                    const element = createElements(createScreen(screenSpace), splitAnchors);
                    const target = placeAt(element, 30, -20, 0);
                    placeAt(element, 0, 0, 0);

                    // the parent moves, and the hierarchy is not synced before the position is set
                    element.parent.translateLocal(50, 40, 0);
                    element.setPosition(target.world);
                    sync();
                    expectVec3(element.getPosition(), target.world, 'position');
                });

                it('translate moves the element in world space', function () {
                    const element = createElements(createScreen(screenSpace), splitAnchors);
                    const target = placeAt(element, 30, -20, 0);
                    const start = placeAt(element, 10, 5, 0);

                    element.translate(new Vec3().sub2(target.world, start.world));
                    sync();
                    expectVec3(element.getLocalPosition(), target.local, 'local position');
                    expectMargin(element, target.margin);
                });

                it('translateLocal moves the element, and the margins follow when it syncs', function () {
                    const element = createElements(createScreen(screenSpace), splitAnchors);
                    const target = placeAt(element, 30, -20, 0);
                    placeAt(element, 10, 5, 0);

                    element.translateLocal(20, -25, 0);
                    sync();
                    expectVec3(element.getPosition(), target.world, 'position');
                    expectMargin(element, target.margin);
                });
            });
        }
    }

    it('places an element without a screen like an entity', function () {
        const parent = new Entity('parent');
        parent.setLocalPosition(1, 2, 3);
        parent.setLocalEulerAngles(10, 20, 30);
        parent.setLocalScale(2, 3, 4);
        app.root.addChild(parent);

        const element = createElement('element', parent, { pivot: [0.2, 0.6], width: 20, height: 10 });
        const twin = createTwin(parent);
        sync();

        const position = new Vec3(4, 5, 6);
        const rotation = new Quat().setFromEulerAngles(40, 50, 60);
        for (const e of [element, twin]) {
            e.setPosition(position);
        }
        sync();
        expectVec3(element.getLocalPosition(), twin.getLocalPosition(), 'setPosition');

        for (const e of [element, twin]) {
            e.setPositionAndRotation(new Vec3(7, 8, 9), rotation);
        }
        sync();
        expectVec3(element.getLocalPosition(), twin.getLocalPosition(), 'setPositionAndRotation position');
        expectVec3(element.getLocalEulerAngles(), twin.getLocalEulerAngles(), 'setPositionAndRotation rotation');
        expectVec3(element.getPosition(), new Vec3(7, 8, 9), 'world position');
    });

    it('places an element moved off its screen like an entity', function () {
        const screen = createScreen(false);
        const element = createElements(screen, false);

        const parent = new Entity('parent');
        parent.setLocalPosition(1, 2, 3);
        parent.setLocalEulerAngles(10, 20, 30);
        app.root.addChild(parent);
        element.reparent(parent);
        const twin = createTwin(parent);
        sync();

        for (const e of [element, twin]) {
            e.setPosition(4, 5, 6);
        }
        sync();
        expectVec3(element.getLocalPosition(), twin.getLocalPosition(), 'local position');
        expectVec3(element.getPosition(), new Vec3(4, 5, 6), 'position');
    });

    it('places an entity like any other once its element component is removed', function () {
        const screen = createScreen(false);
        const element = createElements(screen, false);
        const parent = element.parent;
        const twin = createTwin(parent);

        element.removeComponent('element');

        const rotation = new Quat().setFromEulerAngles(40, 50, 60);
        for (const e of [element, twin]) {
            e.setLocalPosition(10, 20, 30);
        }
        sync();
        expectVec3(element.getPosition(), twin.getPosition(), 'setLocalPosition');

        for (const e of [element, twin]) {
            e.setPosition(4, 5, 6);
        }
        sync();
        expectVec3(element.getLocalPosition(), twin.getLocalPosition(), 'setPosition');

        for (const e of [element, twin]) {
            e.setPositionAndRotation(new Vec3(7, 8, 9), rotation);
        }
        sync();
        expectVec3(element.getLocalPosition(), twin.getLocalPosition(), 'setPositionAndRotation position');
        expectVec3(element.getLocalEulerAngles(), twin.getLocalEulerAngles(), 'setPositionAndRotation rotation');
    });

    it('keeps the margins of an element whose size changes', function () {
        const element = createElements(createScreen(true), false);
        placeAt(element, 30, -20, 0);

        element.element.width = 50;
        element.element.height = 40;
        sync();
        const pivot = element.element.pivot;
        const position = element.getLocalPosition();
        const margin = element.element.margin;
        expect(margin.x).to.be.closeTo(position.x - 50 * pivot.x, 1e-4);
        expect(margin.y).to.be.closeTo(position.y - 40 * pivot.y, 1e-4);
        expect(margin.z).to.be.closeTo(-50 - margin.x, 1e-4);
        expect(margin.w).to.be.closeTo(-40 - margin.y, 1e-4);
    });
});
