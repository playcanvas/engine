import { expect } from 'chai';
import sinon from 'sinon';

import { PIXELFORMAT_RGBA8 } from '../../../src/platform/graphics/constants.js';
import { NullGraphicsDevice } from '../../../src/platform/graphics/null/null-graphics-device.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { WebglTexture } from '../../../src/platform/graphics/webgl/webgl-texture.js';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('WebglTexture write of an HTML element', function () {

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
