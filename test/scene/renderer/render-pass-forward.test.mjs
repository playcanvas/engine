import { expect } from 'chai';
import { restore, stub } from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { Color } from '../../../src/core/math/color.js';
import { Entity } from '../../../src/framework/entity.js';
import { PIXELFORMAT_R32F, PIXELFORMAT_RGBA16F, PIXELFORMAT_RGBA8, PIXELFORMAT_SRGBA8 } from '../../../src/platform/graphics/constants.js';
import { FramePass } from '../../../src/platform/graphics/frame-pass.js';
import { RenderTarget } from '../../../src/platform/graphics/render-target.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { LayerComposition } from '../../../src/scene/composition/layer-composition.js';
import { GAMMA_NONE, GAMMA_SRGB } from '../../../src/scene/constants.js';
import { LayerRenderStep } from '../../../src/scene/renderer/layer-render-step.js';
import { RenderPassForward } from '../../../src/scene/renderer/render-pass-forward.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

/**
 * @import { Application } from '../../../src/framework/application.js'
 * @import { CameraComponent } from '../../../src/framework/components/camera/component.js'
 */

describe('RenderPassForward', function () {
    /** @type {Application} */
    let app;

    /** @type {CameraComponent} */
    let first;

    /** @type {CameraComponent} */
    let second;

    const createCamera = (name) => {
        const entity = new Entity(name);
        entity.addComponent('camera');
        app.root.addChild(entity);
        return entity.camera;
    };

    // a pass rendering the world opaque and the ui transparent sublayers with the camera
    const createPass = (camera) => {
        const pass = new RenderPassForward(app.graphicsDevice, app.scene, camera);
        pass.init(null);
        pass.addLayer(app.scene.layers.getLayerByName('World'), false);
        pass.addLayer(app.scene.layers.getLayerByName('UI'), true);
        return pass;
    };

    // schedules the passes in a new frame
    const schedule = (...passes) => {
        app.renderer.frameUpdate();
        passes.forEach(pass => pass.frameUpdate());
    };

    // the passes, flagged as [firstCameraUse, lastCameraUse]
    const flags = (...passes) => passes.map(pass => [pass.firstCameraUse, pass.lastCameraUse]);

    // true if an assertion failed
    const assertFailed = assertion => assertion.getCalls().some(call => !call.args[0]);

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
        first = createCamera('First');
        second = createCamera('Second');
    });

    afterEach(function () {
        restore();
        app?.destroy();
        app = null;
        jsdomTeardown();
    });

    describe('#addLayer', function () {

        it('renders the layers with the camera of the pass', function () {
            const pass = createPass(first);

            expect(pass.cameraComponent).to.equal(first);
            expect(pass.layerRenderSteps.map(step => step.cameraComponent)).to.deep.equal([first, first]);
        });

        it('asserts a camera component passed in place of the layer', function () {
            const pass = createPass(first);
            const assertion = stub(Debug, 'assert');

            pass.addLayer(first, app.scene.layers.getLayerByName('World'), false);
            expect(assertFailed(assertion)).to.equal(true);
        });
    });

    describe('#constructor', function () {

        it('renders with the renderer of the scene', function () {
            const pass = createPass(first);

            expect(pass.renderer).to.equal(app.renderer);
            expect(pass.scene).to.equal(app.scene);
        });

        it('asserts a missing camera component', function () {
            const assertion = stub(Debug, 'assert');

            new RenderPassForward(app.graphicsDevice, app.scene); // eslint-disable-line no-new
            expect(assertFailed(assertion)).to.equal(true);
        });

        it('asserts the layer composition and the renderer passed before the scene', function () {
            const assertion = stub(Debug, 'assert');

            new RenderPassForward(app.graphicsDevice, app.scene.layers, app.scene, app.renderer, first); // eslint-disable-line no-new
            expect(assertFailed(assertion)).to.equal(true);
        });
    });

    describe('#layerComposition', function () {

        it('renders the layers of the scene, unless the forward renderer sets another composition', function () {
            const pass = createPass(first);
            expect(pass.layerComposition).to.equal(app.scene.layers);

            const composition = new LayerComposition('Other');
            pass.layerComposition = composition;
            expect(pass.layerComposition).to.equal(composition);
        });
    });

    describe('#addLayerRenderStep', function () {

        it('asserts a step rendering with another camera', function () {
            const pass = createPass(first);
            const assertion = stub(Debug, 'assert');

            pass.addLayerRenderStep(new LayerRenderStep(first, app.scene.layers.getLayerByName('World'), false, null));
            expect(assertFailed(assertion)).to.equal(false);

            pass.addLayerRenderStep(new LayerRenderStep(second, app.scene.layers.getLayerByName('World'), false, null));
            expect(assertFailed(assertion)).to.equal(true);
        });
    });

    describe('#updateClears', function () {

        // a pass clearing a render target of the given color format with the first camera, whose
        // clear color is in sRGB space
        const createClearingPass = (format, gammaCorrection) => {
            first.clearColor = new Color(0.5, 0.25, 1, 1);
            const colorBuffer = new Texture(app.graphicsDevice, { width: 4, height: 4, format, mipmaps: false });
            const pass = new RenderPassForward(app.graphicsDevice, app.scene, first);
            pass.init(new RenderTarget({ colorBuffer, depth: true }));
            pass.gammaCorrection = gammaCorrection;
            pass.addLayer(app.scene.layers.getLayerByName('World'), false, true);
            pass.updateClears();
            return pass.colorArrayOps[0].clearValue;
        };

        it('clears a linear pass to the linear value of the camera\'s clear color', function () {
            for (const format of [PIXELFORMAT_RGBA16F, PIXELFORMAT_RGBA8]) {
                const clearValue = createClearingPass(format, GAMMA_NONE);
                expect(clearValue.r).to.be.closeTo(0.21404, 1e-4);
                expect(clearValue.g).to.be.closeTo(0.05088, 1e-4);
                expect(clearValue.b).to.be.closeTo(1, 1e-6);
                expect(clearValue.a).to.equal(1);
            }
        });

        it('clears to the camera\'s clear color as given when the pass outputs gamma space', function () {
            for (const gammaCorrection of [GAMMA_SRGB, undefined]) {
                const clearValue = createClearingPass(PIXELFORMAT_RGBA8, gammaCorrection);
                expect([clearValue.r, clearValue.g, clearValue.b, clearValue.a]).to.deep.equal([0.5, 0.25, 1, 1]);
            }
        });

        it('leaves the clear color of an sRGB render target to the linear clear value of the render pass', function () {
            const clearValue = createClearingPass(PIXELFORMAT_SRGBA8, GAMMA_NONE);
            expect([clearValue.r, clearValue.g, clearValue.b, clearValue.a]).to.deep.equal([0.5, 0.25, 1, 1]);
        });
    });

    describe('#frameUpdate', function () {

        it('collects the before-passes of the camera again each time, without rendering in between', function () {
            const before = new FramePass(app.graphicsDevice);
            first.beforePasses.push(before);

            const pass = createPass(first);
            pass.frameUpdate();
            pass.frameUpdate();

            expect(pass.internalBeforePasses).to.deep.equal([before]);
        });

        it('keeps the before-passes set up by the user', function () {
            const cameraBefore = new FramePass(app.graphicsDevice);
            first.beforePasses.push(cameraBefore);

            const pass = createPass(first);
            const own = new FramePass(app.graphicsDevice);
            pass.beforePasses.push(own);

            pass.frameUpdate();
            pass.frameUpdate();

            expect(pass.beforePasses).to.deep.equal([own]);
            expect(pass.internalBeforePasses).to.deep.equal([cameraBefore]);
        });

        describe('camera use', function () {

            it('marks the first and the last pass rendering each camera', function () {
                const passA = createPass(first);
                const passB = createPass(second);
                const passC = createPass(first);
                schedule(passA, passB, passC);

                expect(flags(passA, passC)).to.deep.equal([[true, false], [false, true]]);
                expect(flags(passB)).to.deep.equal([[true, true]]);
            });

            it('marks the passes of each frame in the order they are scheduled', function () {
                const passA = createPass(first);
                const passB = createPass(first);
                schedule(passA, passB);
                schedule(passB, passA);

                expect(flags(passB, passA)).to.deep.equal([[true, false], [false, true]]);
            });

            it('marks a pass scheduled on its own as the first and the last use of the camera', function () {
                const passA = createPass(first);
                const passB = createPass(first);
                schedule(passA, passB);
                schedule(passB);

                expect(flags(passB)).to.deep.equal([[true, true]]);
            });

            it('collects the before-passes of the camera only in the pass rendering it first', function () {
                const before = new FramePass(app.graphicsDevice);
                first.beforePasses.push(before);

                const passA = createPass(first);
                const passB = createPass(first);
                schedule(passA, passB);

                expect(passA.internalBeforePasses).to.deep.equal([before]);
                expect(passB.internalBeforePasses).to.deep.equal([]);
            });
        });

        describe('nesting', function () {

            it('asserts a RenderPassForward among its before-passes or after-passes', function () {
                for (const list of ['beforePasses', 'afterPasses']) {
                    const pass = createPass(first);
                    pass[list].push(createPass(second));

                    const assertion = stub(Debug, 'assert');
                    schedule(pass);
                    expect(assertFailed(assertion), list).to.equal(true);
                    restore();
                }
            });

            it('asserts a RenderPassForward among the before-passes of its camera', function () {
                first.beforePasses.push(createPass(first));
                const pass = createPass(first);

                const assertion = stub(Debug, 'assert');
                schedule(pass);
                expect(assertFailed(assertion)).to.equal(true);
            });

            it('asserts a RenderPassForward nested deeper, under another pass', function () {
                const container = new FramePass(app.graphicsDevice);
                container.beforePasses.push(createPass(second));
                const pass = createPass(first);
                pass.beforePasses.push(container);

                const assertion = stub(Debug, 'assert');
                schedule(pass);
                expect(assertFailed(assertion)).to.equal(true);
            });

            it('does not assert its own passes, nor a container of RenderPassForward passes', function () {
                const pass = createPass(first);
                pass.beforePasses.push(new FramePass(app.graphicsDevice));
                first.beforePasses.push(new FramePass(app.graphicsDevice));

                const assertion = stub(Debug, 'assert');
                schedule(pass);
                expect(assertFailed(assertion)).to.equal(false);
            });
        });
    });

    describe('#before', function () {

        const createTexture = format => new Texture(app.graphicsDevice, {
            width: 4, height: 4, format, mipmaps: false
        });

        it('warns when the scene depth is an attachment of the render target it renders into', function () {
            const colorBuffer = createTexture(PIXELFORMAT_RGBA8);
            const depthTexture = createTexture(PIXELFORMAT_R32F);
            const renderTarget = new RenderTarget({ colorBuffer, depth: true });
            const pass = new RenderPassForward(app.graphicsDevice, app.scene, first);
            pass.init(renderTarget);
            pass.addLayer(app.scene.layers.getLayerByName('World'), false);
            schedule(pass);

            const warn = stub(Debug, 'warnOnce');

            // a depth rendered to a texture of its own
            first.publishSceneDepthMap(depthTexture);
            pass.before();
            expect(warn.called).to.equal(false);

            // a color buffer of the render target the pass renders into, for a camera without a
            // CameraFrame, which leaves the uniform as published
            first.publishSceneDepthMap(colorBuffer);
            pass.before();
            expect(warn.calledOnce).to.equal(true);
            expect(warn.firstCall.args[0]).to.include('attachment');

            renderTarget.destroy();
            colorBuffer.destroy();
            depthTexture.destroy();
        });
    });
});
