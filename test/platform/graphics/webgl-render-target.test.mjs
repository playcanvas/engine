import { expect } from 'chai';

import { PIXELFORMAT_RGBA16F, PIXELFORMAT_RGBA8 } from '../../../src/platform/graphics/constants.js';
import { NullGraphicsDevice } from '../../../src/platform/graphics/null/null-graphics-device.js';
import { RenderTarget } from '../../../src/platform/graphics/render-target.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { WebglGraphicsDevice } from '../../../src/platform/graphics/webgl/webgl-graphics-device.js';
import { WebglRenderTarget } from '../../../src/platform/graphics/webgl/webgl-render-target.js';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('WebglRenderTarget', function () {

    /** @type {NullGraphicsDevice} */
    let device;

    /** @type {Array<Array<*>>} */
    let calls;

    // the number of alpha bits the canvas reports
    let alphaBits;

    beforeEach(function () {
        jsdomSetup();
        device = new NullGraphicsDevice(document.createElement('canvas'));
        device.maxSamples = 4;

        // a WebGL context recording its calls, its constants named as themselves, which creates
        // objects named by their type and order
        calls = [];
        const counts = {};
        device.gl = new Proxy({}, {
            get(target, name) {
                if (name === 'getParameter') {
                    return () => alphaBits;
                }
                if (typeof name === 'string' && /^[a-z]/.test(name)) {
                    return (...args) => {
                        calls.push([name, ...args]);
                        if (name.startsWith('create')) {
                            const type = name.slice(6);
                            counts[type] = (counts[type] ?? 0) + 1;
                            return { name: `${type}${counts[type]}` };
                        }
                    };
                }
                return name;
            }
        });
        device.setFramebuffer = framebuffer => calls.push(['setFramebuffer', framebuffer]);
    });

    afterEach(function () {
        device.destroy();
        device = null;
        jsdomTeardown();
    });

    it('allocates each multi-sampled color buffer once, and resolves from it', function () {
        const colorBuffers = [PIXELFORMAT_RGBA8, PIXELFORMAT_RGBA16F].map((format, i) => {
            const texture = new Texture(device, { format, width: 16, height: 8, mipmaps: false });
            Object.assign(texture.impl, { _glTexture: `texture${i}`, _glInternalFormat: `format${i}` });
            return texture;
        });
        const target = new RenderTarget({ colorBuffers, depth: false, samples: 4 });

        const impl = new WebglRenderTarget();
        impl.init(device, target);

        expect(calls.filter(call => call[0] === 'renderbufferStorageMultisample')).to.deep.equal([
            ['renderbufferStorageMultisample', 'RENDERBUFFER', 4, 'format0', 16, 8],
            ['renderbufferStorageMultisample', 'RENDERBUFFER', 4, 'format1', 16, 8]
        ]);

        // the framebuffer each color buffer is resolved from has its multi-sampled buffer attached
        expect(impl.colorMrtFramebuffers.length).to.equal(2);
        impl.colorMrtFramebuffers.forEach(({ msaaFB }, i) => {
            const bound = calls.findIndex(call => call[0] === 'setFramebuffer' && call[1] === msaaFB);
            const attach = calls.slice(bound).find(call => call[0] === 'framebufferRenderbuffer');
            expect(attach).to.deep.equal(['framebufferRenderbuffer', 'FRAMEBUFFER', 'COLOR_ATTACHMENT0', 'RENDERBUFFER', { name: `Renderbuffer${i + 1}` }]);
        });

        target.destroy();
        colorBuffers.forEach(texture => texture.destroy());
    });

    describe('multi-sampled back buffer', function () {

        const canvas = { name: 'canvas' };

        // recreates the back buffer of the device as multi-sampled, on a canvas with or without alpha
        const createBackBuffer = (alpha) => {
            device.backBuffer.destroy();
            device.createRenderTargetImpl = () => new WebglRenderTarget();
            device.samples = 4;
            WebglGraphicsDevice.prototype.createBackbuffer.call(device, canvas);
            alphaBits = alpha ? 8 : 0;
            WebglGraphicsDevice.prototype.updateBackbufferFormat.call(device, canvas);
            device.backBuffer.impl.init(device, device.backBuffer);
        };

        [[true, 'RGBA8'], [false, 'RGB8']].forEach(([alpha, format]) => {
            it(`is ${format} on a canvas ${alpha ? 'with' : 'without'} alpha, and is reported as RGBA8`, function () {
                createBackBuffer(alpha);
                expect(device.backBufferFormat).to.equal(PIXELFORMAT_RGBA8);
                const storage = calls.find(call => call[0] === 'renderbufferStorageMultisample');
                expect(storage[3]).to.equal(format);
            });
        });
    });
});
