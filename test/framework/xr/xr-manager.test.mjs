import { expect } from 'chai';
import { replace, restore, spy, stub } from 'sinon';

import { createController, createFrame, createViewerFrame, FakeAnimationFrames, FakeXRSystem } from './fake-webxr.mjs';
import { Debug } from '../../../src/core/debug.js';
import { Vec3 } from '../../../src/core/math/vec3.js';
import { platform } from '../../../src/core/platform.js';
import { Entity } from '../../../src/framework/entity.js';
import { XRSPACE_LOCALFLOOR, XRTYPE_VR } from '../../../src/framework/xr/constants.js';
import { XrManager } from '../../../src/framework/xr/xr-manager.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

/**
 * @import { FakeXRSession } from './fake-webxr.mjs'
 */

describe('XrManager', function () {

    let app;
    let camera;
    let xr;
    let attachPresentation;
    let setFramebufferScaleFactor;
    let presentationLayer;

    /**
     * Starts an immersive VR session.
     *
     * @param {Entity} [cameraEntity] - The camera to start the session on. Defaults to the test
     * camera.
     * @returns {Promise<Error|null>} Resolves with the error passed to the start callback.
     */
    const startVr = (cameraEntity = camera) => new Promise((resolve) => {
        app.xr.start(cameraEntity.camera, XRTYPE_VR, XRSPACE_LOCALFLOOR, {
            callback: resolve
        });
    });

    /**
     * Ends the active session.
     *
     * @returns {Promise<FakeXRSession>} Resolves with the session once its end event has fired.
     */
    const endVr = async () => {
        const session = app.xr.session;
        app.xr.end();
        await session.endEventFired;
        return session;
    };

    /**
     * Records the start, end and error events fired by the XR manager.
     *
     * @returns {{ start: number, end: number, errors: Error[] }} The recorded events.
     */
    const recordEvents = () => {
        const events = { start: 0, end: 0, errors: [] };
        app.xr.on('start', () => events.start++);
        app.xr.on('end', () => events.end++);
        app.xr.on('error', err => events.errors.push(err));
        return events;
    };

    beforeEach(function () {
        jsdomSetup();

        xr = new FakeXRSystem();
        Object.defineProperty(navigator, 'xr', { value: xr, configurable: true });

        app = createApp();

        // availability is only probed in a browser
        app.xr._available[XRTYPE_VR] = true;

        // the null graphics device has no XR presentation backend, so provide one that, like the
        // real ones, sets the depth range of the session, and presents nothing
        attachPresentation = (session, options) => {
            session.updateRenderState({ depthNear: options.depthNear, depthFar: options.depthFar });
        };
        setFramebufferScaleFactor = spy();
        presentationLayer = null;
        app.graphicsDevice.xrBridgeImpl = class {
            attachPresentation(session, options) {
                attachPresentation(session, options);
            }

            setFramebufferScaleFactor(scale) {
                setFramebufferScaleFactor(scale);
            }

            get presentationLayer() {
                return presentationLayer;
            }

            releasePresentation() {}

            beginFrame() {}

            endFrame() {}

            getFramebufferSize(frame, out) {
                return out.set(1, 1);
            }

            getViewport() {
                return { x: 0, y: 0, width: 1, height: 1 };
            }

            destroy() {}
        };

        camera = new Entity();
        camera.addComponent('camera');
        app.root.addChild(camera);
    });

    afterEach(async function () {
        restore();

        // end any session a test left running, so its end event fires before teardown
        if (app.xr.active) {
            app.xr.end();
        }
        await Promise.all(xr.sessions.map(session => session.endEventFired));

        app.destroy();
        app = null;
        delete navigator.xr;
        jsdomTeardown();
    });

    describe('#start', function () {

        it('starts and ends a session', async function () {
            const events = recordEvents();

            expect(await startVr()).to.be.null;
            expect(events.start).to.equal(1);
            expect(app.xr.active).to.be.true;
            expect(app.xr.type).to.equal(XRTYPE_VR);
            expect(app.xr.camera).to.equal(camera);
            expect(camera.camera.camera.xrViews).to.equal(app.xr.views.list);

            await new Promise((resolve) => {
                app.xr.end(resolve);
            });
            expect(events.end).to.equal(1);
            expect(events.errors).to.be.empty;
            expect(app.xr.active).to.be.false;
            expect(app.xr.type).to.be.null;
            expect(app.xr.camera).to.be.null;
            expect(camera.camera.camera.xrViews).to.be.null;
        });

        it('rejects a second start while the first is pending, and still starts the first', async function () {
            const events = recordEvents();

            // for example, a double-click on an Enter VR button
            const [firstError, secondError] = await Promise.all([startVr(), startVr()]);

            expect(firstError).to.be.null;
            expect(secondError).to.be.an('error');
            expect(secondError.message).to.equal('XR session is already starting');
            expect(xr.requestCount).to.equal(1);
            expect(events.start).to.equal(1);
            expect(events.errors).to.be.empty;
            expect(app.xr.active).to.be.true;
            expect(app.xr.type).to.equal(XRTYPE_VR);
            expect(app.xr.camera).to.equal(camera);
            expect(camera.camera.camera.xrViews).to.equal(app.xr.views.list);
        });

        it('rejects a start while a session is active', async function () {
            expect(await startVr()).to.be.null;

            const err = await startVr();
            expect(err).to.be.an('error');
            expect(err.message).to.equal('XR session is already started');
            expect(xr.requestCount).to.equal(1);
            expect(app.xr.active).to.be.true;
        });

        it('can start again after the session request is rejected', async function () {
            const events = recordEvents();
            const requestError = new DOMException('The session mode is not supported.', 'NotSupportedError');
            xr.nextRequestError = requestError;

            expect(await startVr()).to.equal(requestError);
            expect(events.errors).to.deep.equal([requestError]);
            expect(app.xr.active).to.be.false;
            expect(app.xr.type).to.be.null;
            expect(app.xr.camera).to.be.null;

            expect(await startVr()).to.be.null;
            expect(app.xr.active).to.be.true;
        });

        it('can start again after preparing the tracked images fails', async function () {
            // image tracking is only supported in browsers that implement it
            app.xr.imageTracking._supported = true;
            const trackedImage = app.xr.imageTracking.add({}, 0.2);

            const events = recordEvents();
            const prepareError = new Error('The image could not be decoded.');
            trackedImage.prepare = () => Promise.reject(prepareError);

            expect(await startVr()).to.equal(prepareError);
            expect(events.errors).to.deep.equal([prepareError]);
            expect(xr.requestCount).to.equal(0);
            expect(app.xr.type).to.be.null;
            expect(app.xr.camera).to.be.null;

            trackedImage.prepare = () => Promise.resolve({ image: {}, widthInMeters: 0.2 });

            expect(await startVr()).to.be.null;
            expect(app.xr.active).to.be.true;
        });

        it('ends the session and restores the camera when presentation setup fails', async function () {
            const events = recordEvents();
            const setupError = new Error('The XR layer could not be created.');
            attachPresentation = () => {
                throw setupError;
            };

            expect(await startVr()).to.equal(setupError);
            expect(events.errors).to.deep.equal([setupError]);

            // the session is ended rather than left running without a layer to present to
            const session = xr.sessions[0];
            expect(session.ended).to.be.true;
            expect(app.xr.active).to.be.false;
            expect(app.xr.type).to.be.null;
            expect(app.xr.camera).to.be.null;
            expect(camera.camera.camera.xrViews).to.be.null;

            // the session never started, so its end is not reported
            await session.endEventFired;
            expect(events.start).to.equal(0);
            expect(events.end).to.equal(0);

            attachPresentation = () => {};
            expect(await startVr()).to.be.null;
            expect(app.xr.active).to.be.true;
        });

    });

    describe('#end', function () {

        it('lets end handlers read the session, and remove handlers read input source poses', async function () {
            // the camera is on a rig, as for locomotion, so input source poses depend on the camera
            const rig = new Entity();
            rig.setLocalPosition(1, 2, 3);
            app.root.addChild(rig);
            camera.reparent(rig);

            xr.inputSources = [createController()];
            expect(await startVr()).to.be.null;
            app.xr.input.inputSources[0].update(createFrame({ x: 0, y: 0, z: -0.5 }));

            // the input sources are removed as the session ends
            const removed = [];
            app.xr.input.on('remove', (inputSource) => {
                removed.push({
                    position: inputSource.getPosition().clone(),
                    origin: inputSource.getOrigin().clone()
                });
            });

            let ended = null;
            app.xr.on('end', () => {
                ended = { camera: app.xr.camera, type: app.xr.type };
            });

            const session = await endVr();

            expect(session.listenerErrors).to.be.empty;
            expect(removed).to.deep.equal([{
                position: new Vec3(1, 2, 2.5),
                origin: new Vec3(1, 2, 2.5)
            }]);
            expect(ended.camera).to.equal(camera);
            expect(ended.type).to.equal(XRTYPE_VR);
            expect(app.xr.active).to.be.false;
            expect(app.xr.camera).to.be.null;
            expect(app.xr.type).to.be.null;
        });

        it('finishes ending the session when an end handler throws', async function () {
            expect(await startVr()).to.be.null;

            const handlerError = new Error('The end handler failed.');
            app.xr.on('end', () => {
                throw handlerError;
            });
            const requestAnimationFrame = spy(app, 'requestAnimationFrame');

            const session = await endVr();

            // the error still reaches the browser
            expect(session.listenerErrors).to.deep.equal([handlerError]);

            // and the manager is reset, with the frame loop of the application resumed
            expect(app.xr.active).to.be.false;
            expect(app.xr.camera).to.be.null;
            expect(camera.camera.camera.xrViews).to.be.null;
            expect(requestAnimationFrame.called).to.be.true;

            expect(await startVr()).to.be.null;
        });

        it('can read the pose of an input source after the session has ended', async function () {
            xr.inputSources = [createController()];
            expect(await startVr()).to.be.null;

            const [inputSource] = app.xr.input.inputSources;
            inputSource.update(createFrame({ x: 0, y: 0, z: -0.5 }));

            await endVr();

            expect(inputSource.getPosition()).to.deep.equal(new Vec3(0, 0, -0.5));
            expect(inputSource.getOrigin()).to.deep.equal(new Vec3(0, 0, -0.5));
        });

    });

    describe('#update', function () {

        it('follows changes to the clip planes of the camera', async function () {
            camera.camera.nearClip = 0.1;
            camera.camera.farClip = 100;
            expect(await startVr()).to.be.null;

            const session = xr.sessions[0];
            app.xr.update(createViewerFrame(session));

            // the session is given the clip planes set on the camera
            camera.camera.nearClip = 0.5;
            camera.camera.farClip = 50;
            expect(session.renderState.depthNear).to.equal(0.5);
            expect(session.renderState.depthFar).to.equal(50);

            // and the camera reports them once the views are projected with them
            app.xr.update(createViewerFrame(session));
            expect(camera.camera.nearClip).to.be.closeTo(0.5, 1e-4);
            expect(camera.camera.farClip).to.be.closeTo(50, 1e-2);
        });

        it('derives the camera properties on the first frame of every session', async function () {
            expect(await startVr()).to.be.null;
            app.xr.update(createViewerFrame(xr.sessions[0]));
            await endVr();

            // a session on another camera, projected in the same way
            const other = new Entity();
            other.addComponent('camera', { fov: 45 });
            app.root.addChild(other);

            expect(await startVr(other)).to.be.null;
            app.xr.update(createViewerFrame(xr.sessions[1]));
            expect(other.camera.fov).to.be.closeTo(90, 1e-4);
        });

    });

    describe('#framebufferScaleFactor', function () {

        /**
         * Records the framebuffer scale factor of every layer the sessions start with.
         *
         * @returns {number[]} The scale factors.
         */
        const recordStartScales = () => {
            const scales = [];
            const attach = attachPresentation;
            attachPresentation = (session, options) => {
                scales.push(options.framebufferScaleFactor);
                attach(session, options);
            };
            return scales;
        };

        it('makes the layer of the session again at a new scale, scaled as the one it started with', async function () {
            app.graphicsDevice.maxPixelRatio = 2;
            const scales = recordStartScales();

            expect(await startVr()).to.be.null;
            expect(scales).to.deep.equal([2]);

            app.xr.framebufferScaleFactor = 0.5;
            expect(app.xr.framebufferScaleFactor).to.equal(0.5);
            expect(setFramebufferScaleFactor.calledOnceWithExactly(1)).to.be.true;

            // the same scale again makes no new layer
            app.xr.framebufferScaleFactor = 0.5;
            expect(setFramebufferScaleFactor.calledOnce).to.be.true;
        });

        it('starts a session at a scale set while it starts', async function () {
            const scales = recordStartScales();

            const started = startVr();
            app.xr.framebufferScaleFactor = 0.7;
            expect(await started).to.be.null;
            expect(scales).to.deep.equal([0.7]);
            expect(setFramebufferScaleFactor.called).to.be.false;
        });

        it('ignores a scale set with no session, or once the session starts to end', async function () {
            const events = recordEvents();

            app.xr.framebufferScaleFactor = 0.5;
            expect(app.xr.framebufferScaleFactor).to.equal(1);

            // between the end of the session and its end event, and in its end handlers, the
            // session can no longer present a new layer
            expect(await startVr()).to.be.null;
            app.xr.on('end', () => {
                app.xr.framebufferScaleFactor = 0.25;
            });
            const session = app.xr.session;
            app.xr.end();
            app.xr.framebufferScaleFactor = 0.5;
            await session.endEventFired;
            expect(setFramebufferScaleFactor.called).to.be.false;
            expect(app.xr.framebufferScaleFactor).to.equal(1);

            // the next session starts at its own scale, and takes changes again
            expect(await startVr()).to.be.null;
            expect(app.xr.framebufferScaleFactor).to.equal(1);
            app.xr.framebufferScaleFactor = 0.5;
            expect(setFramebufferScaleFactor.calledOnceWithExactly(0.5)).to.be.true;
            expect(events.errors).to.be.empty;
        });

    });

    describe('#fixedFoveation', function () {

        let warnOnce;

        beforeEach(async function () {
            warnOnce = stub(Debug, 'warnOnce');

            // a session that presents a layer with fixed foveation
            presentationLayer = { fixedFoveation: 0 };
            expect(await startVr()).to.be.null;
        });

        it('warns that it has no effect on WebGL while the graphics device renders with MSAA', function () {
            app.graphicsDevice.isWebGL2 = true;
            app.graphicsDevice.samples = 4;

            app.xr.fixedFoveation = 0.5;

            expect(presentationLayer.fixedFoveation).to.equal(0.5);
            expect(app.xr.fixedFoveation).to.equal(0.5);
            expect(warnOnce.calledOnce).to.be.true;
            expect(warnOnce.firstCall.args[0]).to.include('MSAA');
        });

        it('sets it without a warning on WebGL without MSAA', function () {
            app.graphicsDevice.isWebGL2 = true;
            app.graphicsDevice.samples = 1;

            app.xr.fixedFoveation = 0.5;

            expect(presentationLayer.fixedFoveation).to.equal(0.5);
            expect(warnOnce.called).to.be.false;
        });

        it('sets it without a warning on WebGPU with MSAA, which foveation applies to', function () {
            app.graphicsDevice.isWebGPU = true;
            app.graphicsDevice.samples = 4;

            app.xr.fixedFoveation = 0.5;

            expect(presentationLayer.fixedFoveation).to.equal(0.5);
            expect(warnOnce.called).to.be.false;
        });

    });

    describe('frame loop', function () {

        // outside a session, the application runs on the animation frames of the window, which
        // Node.js doesn't have
        let windowFrames;
        let savedRequest;
        let savedCancel;

        before(function () {
            savedRequest = globalThis.requestAnimationFrame;
            savedCancel = globalThis.cancelAnimationFrame;
            globalThis.requestAnimationFrame = callback => windowFrames.request(callback);
            globalThis.cancelAnimationFrame = handle => windowFrames.cancel(handle);
        });

        beforeEach(function () {
            windowFrames = new FakeAnimationFrames();
        });

        // restored after all the tests, as each one's application cancels its frame when destroyed
        after(function () {
            globalThis.requestAnimationFrame = savedRequest;
            globalThis.cancelAnimationFrame = savedCancel;
            if (savedRequest === undefined) delete globalThis.requestAnimationFrame;
            if (savedCancel === undefined) delete globalThis.cancelAnimationFrame;
        });

        it('runs no update between the start of a session and its first frame', async function () {
            // on the desktop, the camera is away from the origin of the session
            camera.setLocalPosition(0.4, 1.6, 0.15);

            // the last frame before the session starts requests another frame of the window
            app.start();
            windowFrames.run(1000);
            expect(await startVr()).to.be.null;

            const positions = [];
            app.on('update', () => positions.push(camera.getLocalPosition().clone()));
            const render = spy(app, 'render');

            // that frame comes after the session has started, when the camera has no pose in it
            windowFrames.run(1016);
            expect(positions).to.be.empty;
            expect(render.called).to.be.false;

            // the first frame of the session updates and renders, with the camera at the viewer
            xr.sessions[0].runFrame(1033);
            expect(positions).to.deep.equal([new Vec3(0, 0, 0)]);
            expect(render.calledOnce).to.be.true;
        });

        it('goes back to the frames of the window once the session has ended', async function () {
            app.start();
            expect(await startVr()).to.be.null;

            const update = spy();
            app.on('update', update);

            // the frame of the window requested before the session started comes as it ends
            const session = xr.sessions[0];
            app.xr.end();
            windowFrames.run(1016);
            expect(update.called).to.be.false;

            await session.endEventFired;
            windowFrames.run(1033);
            expect(update.calledOnce).to.be.true;
        });

    });

    describe('#destroy', function () {

        it('stops listening for XR device changes', function () {
            // availability is only checked in a browser
            replace(platform, 'browser', true);
            const manager = new XrManager(app);

            // a device change checks availability again
            const checks = xr.supportChecks;
            xr.dispatchEvent(new Event('devicechange'));
            expect(xr.supportChecks).to.be.above(checks);

            // until the manager is destroyed
            manager.destroy();
            const checksAfterDestroy = xr.supportChecks;
            xr.dispatchEvent(new Event('devicechange'));
            expect(xr.supportChecks).to.equal(checksAfterDestroy);
        });

    });

});
