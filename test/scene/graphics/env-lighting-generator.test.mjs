import { expect } from 'chai';
import sinon from 'sinon';

import { TEXTUREPROJECTION_EQUIRECT } from '../../../src/platform/graphics/constants.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { EnvLightingGenerator } from '../../../src/scene/graphics/env-lighting-generator.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

/**
 * @import { AppBase } from '../../../src/framework/app-base.js'
 */

describe('EnvLightingGenerator', function () {
    /** @type {AppBase} */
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

    const equirect = () => new Texture(app.graphicsDevice, {
        name: 'equirect',
        width: 64,
        height: 32,
        projection: TEXTUREPROJECTION_EQUIRECT,
        mipmaps: false
    });

    const cubemap = mipmaps => new Texture(app.graphicsDevice, {
        name: 'cubemap',
        cubemap: true,
        width: 32,
        height: 32,
        mipmaps
    });

    describe('.createTarget', function () {

        it('creates a square 2D equirect texture without mipmaps, 512 by default', function () {
            const target = EnvLightingGenerator.createTarget(app.graphicsDevice);
            expect(target.cubemap).to.equal(false);
            expect(target.width).to.equal(512);
            expect(target.height).to.equal(512);
            expect(target.projection).to.equal(TEXTUREPROJECTION_EQUIRECT);
            expect(target.mipmaps).to.equal(false);
            target.destroy();
        });

        it('creates a target of the given size', function () {
            const target = EnvLightingGenerator.createTarget(app.graphicsDevice, 256);
            expect(target.width).to.equal(256);
            expect(target.height).to.equal(256);
            target.destroy();
        });
    });

    describe('#fromTexture', function () {

        it('keeps one lighting source between calls, and replaces it for another source size', function () {
            const generator = new EnvLightingGenerator(app.graphicsDevice);
            const target = EnvLightingGenerator.createTarget(app.graphicsDevice, 128);
            const source = equirect();

            generator.fromTexture(source, target);
            const lightingSource = generator._lightingSource;
            expect(lightingSource.cubemap).to.equal(true);
            expect(lightingSource.width).to.equal(128);

            generator.fromTexture(source, target);
            expect(generator._lightingSource).to.equal(lightingSource);

            generator.fromTexture(source, target, { sourceSize: 32 });
            expect(generator._lightingSource).to.not.equal(lightingSource);
            expect(generator._lightingSource.width).to.equal(32);

            generator.destroy();
            target.destroy();
            source.destroy();
        });

        it('prefilters a cubemap with mipmaps directly, and reprojects one without', function () {
            const generator = new EnvLightingGenerator(app.graphicsDevice);
            const target = EnvLightingGenerator.createTarget(app.graphicsDevice, 128);

            const withMipmaps = cubemap(true);
            generator.fromTexture(withMipmaps, target);
            expect(generator._lightingSource).to.equal(null);

            const withoutMipmaps = cubemap(false);
            generator.fromTexture(withoutMipmaps, target);
            expect(generator._lightingSource).to.not.equal(null);

            generator.destroy();
            target.destroy();
            withMipmaps.destroy();
            withoutMipmaps.destroy();
        });
    });

    describe('#destroy', function () {

        it('releases the lighting source, and leaves the target to its owner', function () {
            const generator = new EnvLightingGenerator(app.graphicsDevice);
            const target = EnvLightingGenerator.createTarget(app.graphicsDevice, 128);
            const source = equirect();
            generator.fromTexture(source, target);
            const lightingSource = generator._lightingSource;
            const lightingSourceDestroy = sinon.spy(lightingSource, 'destroy');
            const targetDestroy = sinon.spy(target, 'destroy');

            generator.destroy();
            expect(generator._lightingSource).to.equal(null);
            expect(lightingSourceDestroy.calledOnce).to.equal(true);
            expect(targetDestroy.called).to.equal(false);

            sinon.restore();
            target.destroy();
            source.destroy();
        });
    });
});
