import { expect } from 'chai';
import { restore, spy } from 'sinon';

import { platform } from '../../../src/core/platform.js';
import { Application } from '../../../src/framework/application.js';
import { Entity } from '../../../src/framework/entity.js';
import {
    ElementInput, ElementMouseEvent, ElementTouchEvent
} from '../../../src/framework/input/element-input.js';
import { XRSPACE_LOCALFLOOR, XRTYPE_VR } from '../../../src/framework/xr/constants.js';
import { createGraphicsDevice } from '../../device.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';
import { FakeXRSystem } from '../xr/fake-webxr.mjs';

describe('ElementInput', function () {
    let app;
    let canvas;
    let element;
    let platformTouch;

    beforeEach(function () {
        jsdomSetup();

        // ElementInput only listens for touches on a touch platform, and getTouchTargetCoords
        // needs the HTMLElement global, which jsdomSetup does not copy
        platformTouch = platform.touch;
        platform.touch = true;
        global.HTMLElement = window.HTMLElement;

        // jsdom does no layout, so give the canvas the client size that hit testing scales by
        canvas = document.createElement('canvas');
        canvas.width = 300;
        canvas.height = 400;
        Object.defineProperty(canvas, 'clientWidth', { value: 300 });
        Object.defineProperty(canvas, 'clientHeight', { value: 400 });

        app = new Application(canvas, {
            graphicsDevice: createGraphicsDevice(canvas),
            elementInput: new ElementInput(canvas)
        });

        const camera = new Entity('camera', app);
        camera.addComponent('camera');
        app.root.addChild(camera);

        // a screen-space element that covers the whole canvas
        const screen = new Entity('screen', app);
        screen.addComponent('screen', { screenSpace: true, referenceResolution: [300, 400] });
        app.root.addChild(screen);

        const entity = new Entity('element', app);
        element = entity.addComponent('element', {
            type: 'group',
            anchor: [0, 0, 1, 1],
            margin: [0, 0, 0, 0],
            useInput: true
        });
        screen.addChild(entity);
    });

    afterEach(function () {
        app.destroy();
        platform.touch = platformTouch;
        delete global.HTMLElement;
        jsdomTeardown();
    });

    it('passes the browser TouchEvent and Touch to touch handlers', function () {
        let received = null;
        element.on('touchstart', (event) => {
            received = event;
        });

        const touch = { identifier: 7, target: canvas, pageX: 50, pageY: 60 };
        const touchEvent = new window.TouchEvent('touchstart', {
            touches: [touch],
            changedTouches: [touch]
        });
        canvas.dispatchEvent(touchEvent);

        expect(received).to.be.an.instanceof(ElementTouchEvent);
        expect(received.event).to.equal(touchEvent);
        expect(received.touches).to.equal(touchEvent.touches);
        expect(received.changedTouches).to.equal(touchEvent.changedTouches);
        expect(received.touch).to.equal(touch);
    });

    it('passes the browser MouseEvent to mouse handlers', function () {
        let received = null;
        element.on('mousedown', (event) => {
            received = event;
        });

        const mouseEvent = new window.MouseEvent('mousedown', { clientX: 50, clientY: 60 });
        window.dispatchEvent(mouseEvent);

        expect(received).to.be.an.instanceof(ElementMouseEvent);
        expect(received.event).to.equal(mouseEvent);
    });

    describe('touchenter', function () {
        let other;

        beforeEach(function () {
            // Two buttons with a gap in the middle of the canvas.
            element.right = 200;
            element.entity.addComponent('button');
            const entity = new Entity('other', app);
            other = entity.addComponent('element', {
                type: 'group',
                anchor: [0, 0, 1, 1],
                margin: [200, 0, 0, 0],
                useInput: true
            });
            entity.addComponent('button');
            element.entity.parent.addChild(entity);
        });

        const touch = (pageX, identifier = 0) => ({ identifier, target: canvas, pageX, pageY: 60 });

        const send = (type, changedTouches, touches = changedTouches) => {
            const event = new window.TouchEvent(type, { changedTouches, touches, cancelable: true });
            canvas.dispatchEvent(event);
            return event;
        };

        it('enters on each crossing without transferring the press or repeating touchleave', function () {
            const events = [];
            for (const target of [element, other]) {
                for (const type of ['touchstart', 'touchmove', 'touchenter', 'touchleave', 'touchend', 'click']) {
                    target.on(type, () => events.push(`${target.entity.name} ${type}`));
                }
                target.entity.button.on('pressedstart', () => events.push(`${target.entity.name} pressed`));
            }

            send('touchstart', [touch(50)]);
            send('touchmove', [touch(60)]);
            send('touchmove', [touch(250)]);
            send('touchmove', [touch(260)]);
            send('touchmove', [touch(50)]);
            send('touchmove', [touch(250)]);
            send('touchend', [touch(250)], []);

            expect(events).to.deep.equal([
                'element pressed', 'element touchstart', 'element touchmove',
                'element touchleave', 'element touchmove', 'other touchenter',
                'element touchmove',
                'element touchmove', 'element touchenter',
                'element touchmove', 'other touchenter',
                'element touchend'
            ]);
        });

        it('reports the current hit even when the touch started in empty space', function () {
            const enter = spy();
            const action = spy();
            other.on('touchenter', enter);
            other.on('touchend', action);
            other.on('click', action);

            send('touchstart', [touch(150)]);
            const point = touch(250);
            const move = send('touchmove', [point]);
            send('touchmove', [touch(150)]);
            send('touchmove', [touch(270)]);
            send('touchend', [touch(270)], []);

            expect(action.called).to.be.false;
            expect(move.defaultPrevented).to.be.true;
            expect(enter.callCount).to.equal(2);
            const event = enter.firstCall.args[0];
            expect(event).to.be.an.instanceof(ElementTouchEvent);
            expect(event.event).to.equal(move);
            expect(event.touch).to.equal(point);
            expect(event.touches).to.equal(move.touches);
            expect(event.changedTouches).to.equal(move.changedTouches);
            expect(event.element).to.equal(other);
            expect(event.camera).to.equal(app.root.findByName('camera').camera);
            expect([event.x, event.y]).to.deep.equal([250, 60]);
        });

        it('tracks fingers independently through cancellation and identifier reuse', function () {
            const ids = [];
            other.on('touchenter', event => ids.push(event.touch.identifier));
            const cancel = spy();
            element.on('touchcancel', cancel);

            send('touchstart', [touch(50), touch(150, 1)]);
            send('touchmove', [touch(250), touch(250, 1)]);
            send('touchcancel', [touch(250)], [touch(250, 1)]);
            send('touchstart', [touch(150)], [touch(150), touch(250, 1)]);
            send('touchmove', [touch(250), touch(260, 1)]);
            send('touchend', [touch(250), touch(260, 1)], []);

            expect(cancel.calledOnce).to.be.true;
            expect(ids).to.deep.equal([0, 1, 0]);
            expect(app.elementInput._touchTargets.size).to.equal(0);
        });

        it('skips a target disabled during the move and forgets removed targets', function () {
            const enter = spy();
            other.on('touchenter', enter);
            element.once('touchleave', () => {
                other.enabled = false;
            });

            send('touchstart', [touch(50)]);
            send('touchmove', [touch(250)]);
            expect(enter.called).to.be.false;
            other.enabled = true;
            send('touchmove', [touch(260)]);
            expect(enter.calledOnce).to.be.true;
            other.useInput = false;
            other.useInput = true;
            send('touchmove', [touch(265)]);
            expect(enter.calledTwice).to.be.true;
            other.entity.removeComponent('element');
            send('touchmove', [touch(270)]);
            send('touchend', [touch(270)], []);
            expect(enter.calledTwice).to.be.true;
        });
    });

    describe('in XR sessions', function () {
        let xr;

        beforeEach(function () {
            xr = new FakeXRSystem();
            Object.defineProperty(navigator, 'xr', { value: xr, configurable: true });

            // XR is only supported and available in a browser, and the null graphics device has no
            // XR presentation backend, so provide one that presents nothing
            app.xr._supported = true;
            app.xr._available[XRTYPE_VR] = true;
            app.graphicsDevice.createXrBridgeImpl = () => ({
                attachPresentation: () => {},
                releasePresentation: () => {},
                endFrame: () => {},
                destroy: () => {}
            });

            // the element input listens for XR sessions once XR is supported
            app.elementInput.attachSelectEvents();
        });

        afterEach(async function () {
            restore();

            // end any session a test left running, so its end event fires before teardown
            if (app.xr.active) {
                app.xr.end();
            }
            await Promise.all(xr.sessions.map(session => session.endEventFired));

            delete navigator.xr;
        });

        /**
         * Starts an immersive VR session on the test camera, then ends it.
         *
         * @returns {Promise<void>} Resolves once the end event of the session has fired.
         */
        const runSession = async () => {
            const camera = app.root.findByName('camera');
            await new Promise((resolve) => {
                app.xr.start(camera.camera, XRTYPE_VR, XRSPACE_LOCALFLOOR, { callback: resolve });
            });

            const session = app.xr.session;
            app.xr.end();
            await session.endEventFired;
        };

        it('keeps receiving selections of an active session after attaching again', async function () {
            const camera = app.root.findByName('camera');
            await new Promise((resolve) => {
                app.xr.start(camera.camera, XRTYPE_VR, XRSPACE_LOCALFLOOR, { callback: resolve });
            });

            const selectStarts = () => app.xr.input._callbacks.get('selectstart')?.length ?? 0;
            expect(selectStarts()).to.equal(1);

            app.elementInput.attach(canvas);
            app.elementInput.attach(document.createElement('canvas'));

            expect(app.xr.active).to.be.true;
            expect(selectStarts()).to.equal(1);
        });

        it('stops listening for the end of a session once it has ended', async function () {
            const onXrEnd = spy(app.elementInput, '_onXrEnd');

            await runSession();
            await runSession();
            await runSession();

            // once per session, rather than once more for every session before it
            expect(onXrEnd.callCount).to.equal(3);
        });
    });

    describe('touch-action', function () {

        it('sets touch-action to none while attached and restores it on detach', function () {
            const target = document.createElement('div');
            target.style.touchAction = 'pan-y';
            const input = new ElementInput(target);
            expect(target.style.touchAction).to.equal('none');

            input.detach();
            expect(target.style.touchAction).to.equal('pan-y');
        });

        it('restores touch-action after attaching to the same element again', function () {
            const target = document.createElement('div');
            const input = new ElementInput(target);
            input.attach(target);
            expect(target.style.touchAction).to.equal('none');

            input.detach();
            expect(target.style.touchAction).to.equal('');
        });

        it('restores touch-action of the previous element when attached to another', function () {
            const first = document.createElement('div');
            const second = document.createElement('div');
            const input = new ElementInput(first);
            input.attach(second);
            expect(first.style.touchAction).to.equal('');
            expect(second.style.touchAction).to.equal('none');

            input.detach();
            expect(second.style.touchAction).to.equal('');
        });

        it('stops listening to the previous element when attached to another', function () {
            const first = document.createElement('div');
            const input = new ElementInput(first);
            const removeEventListener = spy(first, 'removeEventListener');
            input.attach(document.createElement('div'));

            expect(removeEventListener.calledWith('touchmove')).to.be.true;
            input.detach();
        });
    });
});
