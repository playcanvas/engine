import { expect } from 'chai';
import sinon from 'sinon';

import {
    PIXELFORMAT_RGBA8, PIXELFORMAT_RGBA16F, TEXTUREPROJECTION_EQUIRECT, TEXTURETYPE_DEFAULT, TEXTURETYPE_RGBP
} from '../../../src/platform/graphics/constants.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { EnvLightingGenerator } from '../../../src/scene/graphics/env-lighting-generator.js';
import { ShaderUtils } from '../../../src/scene/shader-lib/shader-utils.js';
import { ImageSky } from '../../../src/scene/sky/image-sky.js';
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

    describe('.createLighting', function () {

        it('creates a square 2D RGBP equirect texture without mipmaps, 512 by default', function () {
            const target = EnvLightingGenerator.createLighting(app.graphicsDevice);
            expect(target.cubemap).to.equal(false);
            expect(target.width).to.equal(512);
            expect(target.height).to.equal(512);
            expect(target.projection).to.equal(TEXTUREPROJECTION_EQUIRECT);
            expect(target.mipmaps).to.equal(false);
            expect(target.format).to.equal(PIXELFORMAT_RGBA8);
            expect(target.type).to.equal(TEXTURETYPE_RGBP);
            target.destroy();
        });

        it('creates a target of the given size', function () {
            const target = EnvLightingGenerator.createLighting(app.graphicsDevice, { size: 256 });
            expect(target.width).to.equal(256);
            expect(target.height).to.equal(256);
            target.destroy();
        });

        it('generates the lighting from a source with a generator of its own, which it releases', function () {
            const lightingFromTexture = sinon.spy(EnvLightingGenerator.prototype, 'lightingFromTexture');
            const destroy = sinon.spy(EnvLightingGenerator.prototype, 'destroy');
            const source = equirect();

            const lighting = EnvLightingGenerator.createLighting(app.graphicsDevice, { size: 128, source, sourceSize: 32 });
            expect(lighting.width).to.equal(128);
            expect(lightingFromTexture.calledOnce).to.equal(true);
            const [calledSource, calledTarget, options] = lightingFromTexture.firstCall.args;
            expect(calledSource).to.equal(source);
            expect(calledTarget).to.equal(lighting);
            expect(options.sourceSize).to.equal(32);
            expect(destroy.calledOnce).to.equal(true);
            expect(destroy.firstCall.thisValue._lightingSource).to.equal(null);

            sinon.restore();
            lighting.destroy();
            source.destroy();
        });

        it('creates an empty texture without a source', function () {
            const lightingFromTexture = sinon.spy(EnvLightingGenerator.prototype, 'lightingFromTexture');
            const lighting = EnvLightingGenerator.createLighting(app.graphicsDevice);
            expect(lightingFromTexture.called).to.equal(false);
            sinon.restore();
            lighting.destroy();
        });
    });

    describe('.createSkyCubemap', function () {

        it('creates an RGBP cubemap without mipmaps, a quarter of an equirect width by default', function () {
            const source = equirect();
            const sky = EnvLightingGenerator.createSkyCubemap(source);
            expect(sky.cubemap).to.equal(true);
            expect(sky.width).to.equal(16);
            expect(sky.height).to.equal(16);
            expect(sky.format).to.equal(PIXELFORMAT_RGBA8);
            expect(sky.type).to.equal(TEXTURETYPE_RGBP);
            expect(sky.mipmaps).to.equal(false);
            sky.destroy();
            source.destroy();
        });

        it('takes the size of a cubemap source by default, or the given size', function () {
            const source = cubemap(false);
            const sky = EnvLightingGenerator.createSkyCubemap(source);
            expect(sky.width).to.equal(32);
            const sized = EnvLightingGenerator.createSkyCubemap(source, { size: 8 });
            expect(sized.width).to.equal(8);
            expect(sized.height).to.equal(8);
            sky.destroy();
            sized.destroy();
            source.destroy();
        });

        it('is half float with mipmaps when asked for and the device can render it', function () {
            const source = equirect();
            const device = app.graphicsDevice;
            const renderable = device.textureHalfFloatRenderable;

            device.textureHalfFloatRenderable = true;
            const hdr = EnvLightingGenerator.createSkyCubemap(source, { halfFloat: true });
            expect(hdr.format).to.equal(PIXELFORMAT_RGBA16F);
            expect(hdr.type).to.equal(TEXTURETYPE_DEFAULT);
            expect(hdr.mipmaps).to.equal(true);

            // without half float rendering, it falls back to RGBP
            device.textureHalfFloatRenderable = false;
            const fallback = EnvLightingGenerator.createSkyCubemap(source, { halfFloat: true });
            expect(fallback.format).to.equal(PIXELFORMAT_RGBA8);
            expect(fallback.type).to.equal(TEXTURETYPE_RGBP);
            expect(fallback.mipmaps).to.equal(false);

            device.textureHalfFloatRenderable = renderable;
            hdr.destroy();
            fallback.destroy();
            source.destroy();
        });
    });

    describe('regeneration after a restored device', function () {

        it('generates created lighting again from its source, with the same quality options', function () {
            const source = equirect();
            const lighting = EnvLightingGenerator.createLighting(app.graphicsDevice, { size: 128, source, sourceSize: 32 });
            expect(lighting.regenerate).to.be.a('function');

            // the WebGL and WebGPU devices track the textures they create, the null device does not
            app.graphicsDevice.textures.add(lighting);
            const lightingFromTexture = sinon.spy(EnvLightingGenerator.prototype, 'lightingFromTexture');
            app.graphicsDevice.regenerateTextures();
            expect(lightingFromTexture.calledOnce).to.equal(true);
            const [calledSource, calledTarget, options] = lightingFromTexture.firstCall.args;
            expect(calledSource).to.equal(source);
            expect(calledTarget).to.equal(lighting);
            expect(options.sourceSize).to.equal(32);
            expect(options.source).to.equal(undefined);

            sinon.restore();
            lighting.destroy();
            source.destroy();
        });

        it('does not regenerate empty lighting, or lighting whose source is destroyed', function () {
            const empty = EnvLightingGenerator.createLighting(app.graphicsDevice, { size: 128 });
            expect(empty.regenerate).to.equal(null);

            const source = equirect();
            const lighting = EnvLightingGenerator.createLighting(app.graphicsDevice, { size: 128, source });
            source.destroy();

            app.graphicsDevice.textures.add(empty);
            app.graphicsDevice.textures.add(lighting);
            const lightingFromTexture = sinon.spy(EnvLightingGenerator.prototype, 'lightingFromTexture');
            app.graphicsDevice.regenerateTextures();
            expect(lightingFromTexture.called).to.equal(false);

            sinon.restore();
            empty.destroy();
            lighting.destroy();
        });

        it('renders a sky cubemap again from its source while the source is alive', function () {
            const source = equirect();
            const sky = EnvLightingGenerator.createSkyCubemap(source);
            const startRenderPass = sinon.spy(app.graphicsDevice, 'startRenderPass');

            sky.regenerate();
            expect(startRenderPass.callCount).to.equal(6);

            source.destroy();
            sky.regenerate();
            expect(startRenderPass.callCount).to.equal(6);

            sinon.restore();
            sky.destroy();
        });
    });

    describe('#lightingFromTexture', function () {

        it('keeps one lighting source between calls, and replaces it for another source size', function () {
            const generator = new EnvLightingGenerator(app.graphicsDevice);
            const target = EnvLightingGenerator.createLighting(app.graphicsDevice, { size: 128 });
            const source = equirect();

            generator.lightingFromTexture(source, target);
            const lightingSource = generator._lightingSource;
            expect(lightingSource.cubemap).to.equal(true);
            expect(lightingSource.width).to.equal(128);

            generator.lightingFromTexture(source, target);
            expect(generator._lightingSource).to.equal(lightingSource);

            generator.lightingFromTexture(source, target, { sourceSize: 32 });
            expect(generator._lightingSource).to.not.equal(lightingSource);
            expect(generator._lightingSource.width).to.equal(32);

            generator.destroy();
            target.destroy();
            source.destroy();
        });

        it('prefilters a cubemap with mipmaps directly, and reprojects one without', function () {
            const generator = new EnvLightingGenerator(app.graphicsDevice);
            const target = EnvLightingGenerator.createLighting(app.graphicsDevice, { size: 128 });

            const withMipmaps = cubemap(true);
            generator.lightingFromTexture(withMipmaps, target);
            expect(generator._lightingSource).to.equal(null);

            const withoutMipmaps = cubemap(false);
            generator.lightingFromTexture(withoutMipmaps, target);
            expect(generator._lightingSource).to.not.equal(null);

            generator.destroy();
            target.destroy();
            withMipmaps.destroy();
            withoutMipmaps.destroy();
        });
    });

    describe('lighting source without float rendering', function () {

        it('is RGBP without mipmaps, as RGBP values cannot be averaged', function () {
            const device = app.graphicsDevice;
            device.textureHalfFloatRenderable = false;
            device.textureFloatRenderable = false;

            const generator = new EnvLightingGenerator(device);
            const target = EnvLightingGenerator.createLighting(device, { size: 128 });
            const source = equirect();
            generator.lightingFromTexture(source, target);
            const lightingSource = generator._lightingSource;
            expect(lightingSource.format).to.equal(PIXELFORMAT_RGBA8);
            expect(lightingSource.type).to.equal(TEXTURETYPE_RGBP);
            expect(lightingSource.mipmaps).to.equal(false);

            generator.destroy();
            target.destroy();
            source.destroy();
        });
    });

    describe('#lightingFromSky', function () {

        it('renders the sky into the lighting source it shares with textures, with the values of the sky', function () {
            const generator = new EnvLightingGenerator(app.graphicsDevice);
            const target = EnvLightingGenerator.createLighting(app.graphicsDevice, { size: 128 });
            const skybox = cubemap(false);
            const sky = new ImageSky({ skyCubemap: skybox });
            const setParameters = sinon.spy(sky, 'setParameters');

            generator.lightingFromSky(sky, target);
            const lightingSource = generator._lightingSource;
            expect(lightingSource.cubemap).to.equal(true);
            expect(lightingSource.mipmaps).to.equal(true);
            expect(lightingSource.width).to.equal(128);
            expect(setParameters.calledOnce).to.equal(true);

            // the values of the sky are set under the prefix of its chunk in the face shader
            const scope = app.graphicsDevice.scope;
            expect(scope.resolve('skySource_skybox').value).to.equal(skybox);

            // a texture of the same source size reuses it, and another size replaces it
            const source = equirect();
            generator.lightingFromTexture(source, target);
            expect(generator._lightingSource).to.equal(lightingSource);
            generator.lightingFromSky(sky, target, { sourceSize: 32 });
            expect(generator._lightingSource.width).to.equal(32);

            sinon.restore();
            generator.destroy();
            target.destroy();
            skybox.destroy();
            source.destroy();
        });

        it('tells the sky that its radiance is a source of lighting', function () {
            const generator = new EnvLightingGenerator(app.graphicsDevice);
            const target = EnvLightingGenerator.createLighting(app.graphicsDevice, { size: 128 });
            const skybox = cubemap(false);
            const sky = new ImageSky({ skyCubemap: skybox });
            const createShader = sinon.spy(ShaderUtils, 'createShader');

            generator.lightingFromSky(sky, target);
            const options = createShader.args.map(args => args[1]).find(o => o.fragmentChunk === 'skyToCubemapPS');
            expect(options.fragmentDefines.get('SKY_LIGHTING_SOURCE')).to.equal(true);

            // the defines of the sky, which it is also drawn with, are left alone
            expect(sky.defines.has('SKY_LIGHTING_SOURCE')).to.equal(false);

            sinon.restore();
            generator.destroy();
            target.destroy();
            skybox.destroy();
        });
    });

    describe('#destroy', function () {

        it('releases the lighting source, and leaves the target to its owner', function () {
            const generator = new EnvLightingGenerator(app.graphicsDevice);
            const target = EnvLightingGenerator.createLighting(app.graphicsDevice, { size: 128 });
            const source = equirect();
            generator.lightingFromTexture(source, target);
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
