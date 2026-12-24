import { expect } from 'chai';
import sinon from 'sinon';

import { PIXELFORMAT_ETC2_RGB, PIXELFORMAT_RGBA8 } from '../../../src/platform/graphics/constants.js';
import { NullGraphicsDevice } from '../../../src/platform/graphics/null/null-graphics-device.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { WebglTexture } from '../../../src/platform/graphics/webgl/webgl-texture.js';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';
import { useLegacyTexture } from '../../legacy-texture.mjs';

describe('WebglTexture write of an HTML element', function () {

    // the element is set by the deprecated setSource and upload
    useLegacyTexture();

    /** @type {NullGraphicsDevice} */
    let device;

    let hadHTMLElement;

    beforeEach(function () {
        jsdomSetup();
        // jsdom does not expose HTMLElement globally, provide a stand-in the engine detects
        hadHTMLElement = typeof globalThis.HTMLElement !== 'undefined';
        if (!hadHTMLElement) {
            globalThis.HTMLElement = class {};
        }
        device = new NullGraphicsDevice(document.createElement('canvas'));
        device.supportsHtmlTextures = true;
    });

    afterEach(function () {
        device.destroy();
        device = null;
        if (!hadHTMLElement) {
            delete globalThis.HTMLElement;
        }
        jsdomTeardown();
    });

    // an HTML element whose layout size can be changed
    const createElement = (width, height) => {
        const element = Object.create(HTMLElement.prototype);
        element.size = { width, height };
        element.getBoundingClientRect = () => element.size;
        return element;
    };

    // a texture written by a WebglTexture to a WebGL context recording its calls, which has the
    // texElementSubImage2D API
    const createTexture = () => {
        const gl = {
            TEXTURE_2D: 0x0DE1,
            texElementSubImage2D: sinon.spy()
        };
        Object.assign(device, {
            gl,
            setUnpackFlipY() {},
            setUnpackPremultiplyAlpha() {}
        });

        const texture = new Texture(device, { format: PIXELFORMAT_RGBA8, mipmaps: false });

        // the texture is written by a WebglTexture, created again by each resize
        const useWebgl = () => {
            const impl = new WebglTexture(texture);
            impl._bindForWrite = () => {};
            texture.impl = impl;
        };
        const resize = texture.resize.bind(texture);
        texture.resize = (...args) => {
            resize(...args);
            useWebgl();
        };
        useWebgl();

        return {
            texture,
            draws: () => gl.texElementSubImage2D.getCalls().map(call => [call.args[5].width, call.args[5].height])
        };
    };

    it('resizes the texture to the element, and draws the element at that size', function () {
        const { texture, draws } = createTexture();
        texture.setSource(createElement(32, 32));

        expect([texture.width, texture.height]).to.deep.equal([32, 32]);
        expect(draws()).to.deep.equal([[32, 32]]);
        texture.destroy();
    });

    it('draws the element again at the texture size when it repaints', function () {
        const { texture, draws } = createTexture();
        const element = createElement(32, 32);
        texture.setSource(element);
        element.size = { width: 64, height: 16 };
        texture.upload();

        expect([texture.width, texture.height]).to.deep.equal([32, 32]);
        expect(draws()).to.deep.equal([[32, 32], [32, 32]]);
        texture.destroy();
    });

    it('resizes the texture again when the resized element is set as the source again', function () {
        const { texture, draws } = createTexture();
        const element = createElement(32, 32);
        texture.setSource(element);
        element.size = { width: 64, height: 16 };
        texture.setSource(element);

        expect([texture.width, texture.height]).to.deep.equal([64, 16]);
        expect(draws()).to.deep.equal([[32, 32], [64, 16]]);
        texture.destroy();
    });
});

describe('WebglTexture storage', function () {

    /** @type {NullGraphicsDevice} */
    let device;

    /** @type {Array<Array<*>>} */
    let calls;

    beforeEach(function () {
        jsdomSetup();
        globalThis.HTMLVideoElement = window.HTMLVideoElement;
        device = new NullGraphicsDevice(document.createElement('canvas'));

        // a WebGL context recording its calls, its constants named as themselves
        calls = [];
        const gl = new Proxy({}, {
            get(target, name) {
                if (typeof name === 'string' && /^[a-z]/.test(name)) {
                    return (...args) => {
                        calls.push([name, ...args]);
                        return {};
                    };
                }
                return name;
            }
        });
        Object.assign(device, {
            gl,
            textureUnits: [],
            setUnpackFlipY() {},
            setUnpackPremultiplyAlpha() {},
            setUnpackAlignment() {}
        });
    });

    afterEach(function () {
        device.destroy();
        device = null;
        delete globalThis.HTMLVideoElement;
        jsdomTeardown();
    });

    // a texture written by a WebglTexture, created and allocated when bound, as the device does
    const createTexture = (options) => {
        const texture = new Texture(device, { format: PIXELFORMAT_RGBA8, width: 4, height: 4, mipmaps: false, ...options });
        const impl = new WebglTexture(texture);
        impl._bindForWrite = () => {
            if (!impl._glTexture) {
                impl.initialize(device, texture);
                impl.allocate(device);
            }
        };
        impl._bindForWrite();
        return { texture, impl };
    };

    const names = () => calls.map(call => call[0]).filter(name => name !== 'pixelStorei');

    it('allocates fixed-size storage, and updates it by texSubImage', function () {
        const { impl } = createTexture({ width: 16, height: 8, mipmaps: true });
        expect(calls).to.deep.equal([['createTexture'], ['texStorage2D', 'TEXTURE_2D', 5, 'RGBA8', 16, 8]]);

        calls.length = 0;
        impl.writeData(device, new Uint8Array(16 * 8 * 4), { mipLevel: 0, layer: 0, x: 0, y: 0, z: 0, width: 16, height: 8, depth: 1 });
        expect(names()).to.deep.equal(['texSubImage2D']);
    });

    it('allocates an opaque RGBA8 texture as RGB8', function () {
        const texture = new Texture(device, { format: PIXELFORMAT_RGBA8, width: 4, height: 4, mipmaps: false });
        texture._opaque = true;
        const impl = new WebglTexture(texture);
        impl.initialize(device, texture);
        impl.allocate(device);
        expect(texture.format).to.equal(PIXELFORMAT_RGBA8);
        expect(calls).to.deep.equal([['createTexture'], ['texStorage2D', 'TEXTURE_2D', 1, 'RGB8', 4, 4]]);
    });

    it('allocates fixed-size storage of cubemaps, array and volume textures', function () {
        createTexture({ cubemap: true });
        createTexture({ array: true, arrayLength: 3 });
        createTexture({ volume: true, depth: 2 });
        expect(calls.filter(call => call[0] !== 'createTexture')).to.deep.equal([
            ['texStorage2D', 'TEXTURE_CUBE_MAP', 1, 'RGBA8', 4, 4],
            ['texStorage3D', 'TEXTURE_2D_ARRAY', 1, 'RGBA8', 4, 4, 3],
            ['texStorage3D', 'TEXTURE_3D', 1, 'RGBA8', 4, 4, 2]
        ]);
    });

    it('allocates fixed-size storage of compressed formats, and updates it', function () {
        device.extCompressedTextureETC = { COMPRESSED_RGB8_ETC2: 'ETC2' };
        const { impl } = createTexture({ format: PIXELFORMAT_ETC2_RGB });
        expect(names()).to.deep.equal(['createTexture', 'texStorage2D']);

        calls.length = 0;
        impl.writeData(device, new Uint8Array(8), { mipLevel: 0, layer: 0, x: 0, y: 0, z: 0, width: 4, height: 4, depth: 1 });
        expect(names()).to.deep.equal(['compressedTexSubImage2D']);
    });

    it('switches to mutable storage once, for a video written whole to mip level 0', function () {
        const video = document.createElement('video');
        const { impl } = createTexture();
        calls.length = 0;
        impl.writeImage(device, video, { mipLevel: 0, layer: 0, x: 0, y: 0, width: 4, height: 4 }, 0, 0, false, false);
        impl.writeImage(device, video, { mipLevel: 0, layer: 0, x: 0, y: 0, width: 4, height: 4 }, 0, 0, false, false);
        expect(names()).to.deep.equal(['deleteTexture', 'createTexture', 'texImage2D', 'texImage2D', 'texImage2D']);
        expect(impl.dirtyParameterFlags).to.not.equal(0);

        // a region of a video is written to the fixed-size storage
        const other = createTexture();
        calls.length = 0;
        other.impl.writeImage(device, video, { mipLevel: 0, layer: 0, x: 0, y: 0, width: 2, height: 2 }, 0, 0, false, false);
        expect(names()).to.deep.equal(['texSubImage2D']);
    });

    it('creates the render targets using the texture again when it switches to mutable storage', function () {
        const { texture, impl } = createTexture();
        const other = createTexture();
        const target = { depthBuffer: null, _colorBuffers: [texture], destroyFrameBuffers: sinon.spy() };
        const unrelated = { depthBuffer: other.texture, _colorBuffers: [other.texture], destroyFrameBuffers: sinon.spy() };
        device.targets = new Set([target, unrelated]);

        impl.writeImage(device, document.createElement('video'), { mipLevel: 0, layer: 0, x: 0, y: 0, width: 4, height: 4 }, 0, 0, false, false);
        expect(target.destroyFrameBuffers.calledOnce).to.be.true;
        expect(unrelated.destroyFrameBuffers.called).to.be.false;
    });

    it('switches a mipmapped texture for a video only when its mipmaps are generated from it', function () {
        const video = document.createElement('video');
        const region = { mipLevel: 0, layer: 0, x: 0, y: 0, width: 4, height: 4 };

        // the other mip levels keep their content, written, copied or rendered
        const kept = createTexture({ mipmaps: true });
        calls.length = 0;
        kept.impl.writeImage(device, video, region, 0, 0, false, false, false);
        expect(names()).to.deep.equal(['texSubImage2D']);
        expect(kept.impl._mutable).to.be.false;

        // the other mip levels are generated from the written one
        const generated = createTexture({ mipmaps: true });
        calls.length = 0;
        generated.impl.writeImage(device, video, region, 0, 0, false, false, true);
        expect(names()).to.deep.equal(['deleteTexture', 'createTexture', 'texImage2D', 'texImage2D', 'texImage2D', 'texImage2D']);
        expect(generated.impl._mutable).to.be.true;
    });
});
