import { expect } from 'chai';
import { restore, spy, stub } from 'sinon';

import { Entity } from '../../src/framework/entity.js';
import { createApp } from '../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../jsdom.mjs';

/**
 * @import { Application } from '../../src/framework/application.js'
 */

describe('AppBase#precompile', function () {

    /** @type {Application} */
    let app;

    /** @type {Entity} */
    let camera;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
        camera = new Entity('camera');
        camera.addComponent('camera');
        app.root.addChild(camera);
    });

    afterEach(function () {
        restore();
        app.destroy();
        jsdomTeardown();
    });

    const rejection = promise => promise.then(() => null, error => error);

    it('rejects with the error thrown while preparing the frame, and ends', async function () {
        const error = new Error('precull');
        app.scene.once('precull', () => {
            throw error;
        });

        const promise = app.precompile();
        expect(app._precompileFrame()).to.equal(false);

        expect(await rejection(promise)).to.equal(error);
        expect(app._precompile).to.equal(null);
    });

    it('restores the frustum culling of the cameras when culling throws', async function () {
        stub(app.renderer, 'cull').throws(new Error('cull'));

        const promise = app.precompile();
        app._precompileFrame();

        expect((await rejection(promise)).message).to.equal('cull');
        expect(camera.camera.frustumCulling).to.equal(true);
    });

    it('starts again after a failure', async function () {
        app.scene.once('precull', () => {
            throw new Error('precull');
        });

        const failed = app.precompile();
        app._precompileFrame();
        await rejection(failed);

        const promise = app.precompile();
        expect(promise).to.not.equal(failed);
        expect(app._precompileFrame()).to.equal(true);
    });

    it('ends the precompile pass when the warm-up throws inside of it', async function () {
        const device = app.graphicsDevice;
        device.precompileNeedsWarmup = true;

        const promise = app.precompile();
        expect(app._precompileFrame()).to.equal(true);

        // a pass of the warm-up is not flagged as a precompile pass on WebGL
        stub(app.frameGraph, 'precompile').callsFake(() => {
            device.insideRenderPass = true;
            throw new Error('warm-up');
        });
        const endPass = spy(device, 'endPrecompilePass');
        expect(app._precompileFrame()).to.equal(false);

        expect((await rejection(promise)).message).to.equal('warm-up');
        expect(endPass.calledOnce).to.equal(true);
        expect(device.precompileWarmup).to.equal(false);
    });

    it('resolves when a precompile:end handler throws', async function () {
        app.once('precompile:end', () => {
            throw new Error('end');
        });

        const promise = app.precompile();
        app._precompileFrame();
        expect(() => app._precompileFrame()).to.throw('end');

        expect(await promise).to.have.property('shaders');
    });
});
