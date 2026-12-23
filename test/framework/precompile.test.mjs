import { expect } from 'chai';
import { restore, stub } from 'sinon';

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
});
