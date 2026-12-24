import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import {
    PIXELFORMAT_RG11B10F, PIXELFORMAT_R16F, PIXELFORMAT_R32F, PIXELFORMAT_RG16F, PIXELFORMAT_RG32F,
    PIXELFORMAT_RGB9E5, PIXELFORMAT_RGBA16F, PIXELFORMAT_RGBA32F
} from '../../../src/platform/graphics/constants.js';
import { NullGraphicsDevice } from '../../../src/platform/graphics/null/null-graphics-device.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { createGraphicsDevice } from '../../device.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('GraphicsDevice', function () {

    describe('#regenerateTextures', function () {

        it('calls the regenerate callback of each live texture, including one it creates', function () {
            const device = createGraphicsDevice({ width: 4, height: 4 });
            const calls = [];
            const plain = new Texture(device, { width: 2, height: 2, mipmaps: false });
            const generated = new Texture(device, { width: 2, height: 2, mipmaps: false });
            const destroyed = new Texture(device, { width: 2, height: 2, mipmaps: false });

            // the WebGL and WebGPU devices track the textures they create, the null device does not
            for (const texture of [plain, generated, destroyed]) {
                device.textures.add(texture);
            }

            // regenerating may create and destroy textures, such as a temporary one
            generated.regenerate = () => {
                calls.push('generated');
                new Texture(device, { width: 2, height: 2, mipmaps: false }).destroy();
            };
            destroyed.regenerate = () => calls.push('destroyed');
            destroyed.destroy();

            device.regenerateTextures();
            expect(calls).to.deep.equal(['generated']);

            plain.destroy();
            generated.destroy();
            device.destroy();
        });
    });

    describe('#constructor', function () {

        it('does not throw with a mock canvas lacking getBoundingClientRect', function () {
            const device = createGraphicsDevice({ id: 'mock' });
            expect(device.clientRect.width).to.equal(0);
            expect(device.clientRect.height).to.equal(0);
            device.destroy();
        });

        it('initializes clientRect from mock canvas width and height', function () {
            const device = createGraphicsDevice({ width: 300, height: 150 });
            expect(device.clientRect.width).to.equal(300);
            expect(device.clientRect.height).to.equal(150);
            device.destroy();
        });

        describe('with a DOM canvas', function () {

            beforeEach(function () {
                jsdomSetup();
            });

            afterEach(function () {
                jsdomTeardown();
            });

            it('initializes clientRect using getBoundingClientRect', function () {
                const canvas = document.createElement('canvas');
                canvas.getBoundingClientRect = () => ({ width: 640, height: 480 });
                const device = createGraphicsDevice(canvas);
                expect(device.clientRect.width).to.equal(640);
                expect(device.clientRect.height).to.equal(480);
                device.destroy();
            });
        });
    });

    describe('#clearVertexBuffer', function () {

        it('empties the vertex buffers of the next draw, keeping the list', function () {
            const device = createGraphicsDevice({ width: 300, height: 150 });
            const list = device.vertexBuffers;
            const a = {};
            const b = {};
            const c = {};

            device.setVertexBuffer(a);
            device.setVertexBuffer(b);
            expect(device.vertexBuffers).to.deep.equal([a, b]);

            device.clearVertexBuffer();
            expect(device.vertexBuffers).to.have.lengthOf(0);
            expect(device.vertexBuffers).to.equal(list);

            device.setVertexBuffer(c);
            expect(device.vertexBuffers).to.deep.equal([c]);
            device.destroy();
        });

    });

    describe('#resizeCanvas', function () {

        it('resizes the canvas and fires resizecanvas', function () {
            const device = createGraphicsDevice({ width: 300, height: 150 });
            const sizes = [];
            device.on('resizecanvas', (w, h) => sizes.push([w, h]));

            device.resizeCanvas(640, 480);

            expect(device.canvas.width).to.equal(640);
            expect(device.canvas.height).to.equal(480);
            expect(sizes).to.deep.equal([[640, 480]]);
            device.destroy();
        });

        it('keeps the current resolution when the size is zero', function () {
            const device = createGraphicsDevice({ width: 300, height: 150 });
            device.resizeCanvas(640, 480);
            const sizes = [];
            device.on('resizecanvas', (w, h) => sizes.push([w, h]));

            device.resizeCanvas(0, 0);
            device.resizeCanvas(0, 480);
            device.resizeCanvas(640, 0);
            device.resizeCanvas(0.4, 480);

            expect(device.canvas.width).to.equal(640);
            expect(device.canvas.height).to.equal(480);
            expect(sizes).to.have.lengthOf(0);

            device.resizeCanvas(800, 600);

            expect(device.canvas.width).to.equal(800);
            expect(device.canvas.height).to.equal(600);
            expect(sizes).to.deep.equal([[800, 600]]);
            device.destroy();
        });
    });

    describe('#completeRestore', function () {

        /** @type {NullGraphicsDevice} */
        let device;

        /** @type {string[]} */
        let events;

        beforeEach(function () {
            device = createGraphicsDevice({ width: 4, height: 4 });
            events = [];
            device.on('devicerestored', () => events.push(`restored ${device.restoring}`));
        });

        afterEach(function () {
            sinon.restore();
            device.destroy();
        });

        // a promise and the function settling it
        const deferred = () => {
            let resolve;
            let reject;
            const promise = new Promise((res, rej) => {
                resolve = res;
                reject = rej;
            });
            return { promise, resolve, reject };
        };

        it('fires devicerestoring and devicerestored at once without work to wait for', function () {
            device.on('devicerestoring', () => events.push(`restoring ${device.restoring}`));
            device.loseContext();
            device.restoreContext();
            device.completeRestore();
            expect(events).to.deep.equal(['restoring true', 'restored false']);
            expect(device.restoring).to.be.false;
        });

        it('fires devicerestored once the work the handlers wait for has settled', async function () {
            const first = deferred();
            const second = deferred();
            device.on('devicerestoring', (event) => {
                event.waitUntil(first.promise);
                event.waitUntil(second.promise);
            });
            device.loseContext();
            device.restoreContext();
            device.completeRestore();
            expect(device.restoring).to.be.true;

            first.resolve();
            await first.promise;
            await Promise.resolve();
            expect(events).to.deep.equal([]);

            second.resolve();
            await new Promise((resolve) => {
                setTimeout(resolve, 0);
            });
            expect(events).to.deep.equal(['restored false']);
            expect(device.restoring).to.be.false;
        });

        it('completes the restore when the work fails, and reports it', async function () {
            const warn = sinon.stub(Debug, 'warn');
            const work = deferred();
            device.on('devicerestoring', event => event.waitUntil(work.promise));
            device.loseContext();
            device.restoreContext();
            device.completeRestore();

            work.reject(new Error('offline'));
            await new Promise((resolve) => {
                setTimeout(resolve, 0);
            });
            expect(events).to.deep.equal(['restored false']);
            expect(warn.calledWithMatch(/work restoring the device failed/)).to.be.true;
        });

        it('abandons a restore when the device is lost again, and completes the next one', async function () {
            const work = deferred();
            device.once('devicerestoring', event => event.waitUntil(work.promise));
            device.loseContext();
            device.restoreContext();
            device.completeRestore();

            device.loseContext();
            expect(device.restoring).to.be.false;
            work.resolve();
            await new Promise((resolve) => {
                setTimeout(resolve, 0);
            });
            expect(events).to.deep.equal([]);

            device.restoreContext();
            device.completeRestore();
            expect(events).to.deep.equal(['restored false']);
        });

        it('does not complete a restore abandoned while the event is handled', function () {
            device.on('devicerestoring', () => device.loseContext());
            device.loseContext();
            device.restoreContext();
            device.completeRestore();
            expect(events).to.deep.equal([]);
            expect(device.restoring).to.be.false;
        });

        it('completes the restore when a handler throws, and throws its error on', async function () {
            const work = deferred();
            device.on('devicerestoring', (event) => {
                event.waitUntil(work.promise);
                throw new Error('handler failed');
            });
            device.loseContext();
            device.restoreContext();
            expect(() => device.completeRestore()).to.throw('handler failed');
            expect(device.restoring).to.be.true;

            work.resolve();
            await new Promise((resolve) => {
                setTimeout(resolve, 0);
            });
            expect(events).to.deep.equal(['restored false']);
        });

        it('ignores work added after the event was handled, and reports it', function () {
            const error = sinon.stub(Debug, 'error');
            let restoringEvent;
            device.on('devicerestoring', (event) => {
                restoringEvent = event;
            });
            device.loseContext();
            device.restoreContext();
            device.completeRestore();
            restoringEvent.waitUntil(new Promise(() => {}));
            expect(events).to.deep.equal(['restored false']);
            expect(error.calledWithMatch(/waitUntil of the devicerestoring event/)).to.be.true;
        });
    });

    describe('#isContextLost', function () {

        it('reports a destroyed device as lost without a context loss event', function () {
            const device = createGraphicsDevice({ id: 'mock' });
            expect(device.isContextLost()).to.be.false;

            device.destroy();

            expect(device.isContextLost()).to.be.true;
        });
    });

    describe('#getRenderableHdrFormat', function () {

        let device;

        beforeEach(function () {
            // these tests check the format selection against the null device's capabilities: it is
            // renderable in both float precisions, but supports neither the filtering nor the
            // blending of the 32bit float formats
            device = new NullGraphicsDevice({ id: 'mock' });
        });

        afterEach(function () {
            device.destroy();
        });

        it('returns the first supported format from the supplied list', function () {
            expect(device.getRenderableHdrFormat([PIXELFORMAT_RGBA32F, PIXELFORMAT_RGBA16F], false)).to.equal(PIXELFORMAT_RGBA32F);
            expect(device.getRenderableHdrFormat([PIXELFORMAT_RG11B10F, PIXELFORMAT_RGBA16F], false)).to.equal(PIXELFORMAT_RGBA16F);
            expect(device.getRenderableHdrFormat()).to.equal(PIXELFORMAT_RGBA16F);
        });

        it('supports every channel count of both float precisions', function () {
            const formats = [
                PIXELFORMAT_R16F, PIXELFORMAT_RG16F, PIXELFORMAT_RGBA16F,
                PIXELFORMAT_R32F, PIXELFORMAT_RG32F, PIXELFORMAT_RGBA32F
            ];
            formats.forEach((format) => {
                expect(device.getRenderableHdrFormat([format], false)).to.equal(format);
            });
        });

        it('skips a format it does not handle instead of failing', function () {
            // the shared exponent format is not renderable on either backend
            expect(device.getRenderableHdrFormat([PIXELFORMAT_RGB9E5], false)).to.be.undefined;
            expect(device.getRenderableHdrFormat([PIXELFORMAT_RGB9E5, PIXELFORMAT_R16F], false)).to.equal(PIXELFORMAT_R16F);
        });

        it('falls back to a half float format when 32bit float blending is not supported', function () {
            expect(device.getRenderableHdrFormat([PIXELFORMAT_R32F, PIXELFORMAT_R16F], false, 1, true)).to.equal(PIXELFORMAT_R16F);
        });

        it('returns a 32bit float format when its blending is supported', function () {
            device.textureFloatBlendable = true;
            expect(device.getRenderableHdrFormat([PIXELFORMAT_R32F, PIXELFORMAT_R16F], false, 1, true)).to.equal(PIXELFORMAT_R32F);
        });

        it('tests filtering and blending independently', function () {

            // blendable but not filterable
            device.textureFloatBlendable = true;
            device.textureFloatFilterable = false;
            expect(device.getRenderableHdrFormat([PIXELFORMAT_R32F], true, 1, true)).to.be.undefined;
            expect(device.getRenderableHdrFormat([PIXELFORMAT_R32F], false, 1, true)).to.equal(PIXELFORMAT_R32F);

            // filterable but not blendable
            device.textureFloatBlendable = false;
            device.textureFloatFilterable = true;
            expect(device.getRenderableHdrFormat([PIXELFORMAT_R32F], true, 1, true)).to.be.undefined;
            expect(device.getRenderableHdrFormat([PIXELFORMAT_R32F], true, 1, false)).to.equal(PIXELFORMAT_R32F);
        });

        it('does not require a blending capability for the half float formats', function () {
            expect(device.textureFloatBlendable).to.be.false;
            expect(device.getRenderableHdrFormat([PIXELFORMAT_R16F], false, 1, true)).to.equal(PIXELFORMAT_R16F);
            expect(device.getRenderableHdrFormat([PIXELFORMAT_RGBA16F], false, 1, true)).to.equal(PIXELFORMAT_RGBA16F);
        });

        it('skips the multi-sampled 32bit float formats on WebGPU', function () {
            device.isWebGPU = true;
            expect(device.getRenderableHdrFormat([PIXELFORMAT_R32F, PIXELFORMAT_R16F], false, 4)).to.equal(PIXELFORMAT_R16F);
            expect(device.getRenderableHdrFormat([PIXELFORMAT_R32F], false, 4)).to.be.undefined;
        });

        it('returns undefined when no format in the list is renderable', function () {
            device.textureFloatRenderable = false;
            device.textureHalfFloatRenderable = false;
            expect(device.getRenderableHdrFormat([PIXELFORMAT_R32F, PIXELFORMAT_R16F], false)).to.be.undefined;
        });
    });
});
