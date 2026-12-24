import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { featureLegacyTexture } from '../../../src/framework/features/feature-legacy-texture.js';
import { featureLegacy } from '../../../src/framework/features/feature-legacy.js';
import { PIXELFORMAT_RG11B10F, PIXELFORMAT_RGBA8, TEXTURELOCK_NONE, TEXTURELOCK_READ, TEXTURELOCK_WRITE } from '../../../src/platform/graphics/constants.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { createGraphicsDevice } from '../../device.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';
import { useLegacyTexture } from '../../legacy-texture.mjs';

describe('Texture: featureLegacyTexture', function () {

    useLegacyTexture();

    /** @type {import('../../../src/platform/graphics/graphics-device.js').GraphicsDevice} */
    let device;

    beforeEach(function () {
        jsdomSetup();
        globalThis.HTMLCanvasElement = window.HTMLCanvasElement;
        globalThis.HTMLVideoElement = window.HTMLVideoElement;
        const canvas = document.createElement('canvas');
        device = createGraphicsDevice(canvas);
    });

    afterEach(function () {
        sinon.restore();
        device.destroy();
        device = null;
        delete globalThis.HTMLCanvasElement;
        delete globalThis.HTMLVideoElement;
        jsdomTeardown();
    });

    // a canvas of a size
    const createCanvas = (width, height) => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        return canvas;
    };

    // a video with a frame of a size
    const createVideo = (width, height) => {
        const video = document.createElement('video');
        Object.defineProperty(video, 'videoWidth', { get: () => width, configurable: true });
        Object.defineProperty(video, 'videoHeight', { get: () => height, configurable: true });
        Object.defineProperty(video, 'readyState', { get: () => 4, configurable: true });
        return {
            video,
            setSize: (w, h) => {
                width = w;
                height = h;
            }
        };
    };

    // records the sources written to a texture, which are not uploaded, as the browser sources of
    // the tests cannot be on all platforms
    const recordWrites = (texture) => {
        const writes = [];
        texture.write = (source, options) => writes.push({ source, options });
        return writes;
    };

    describe('feature', function () {

        it('is brought by featureLegacy', function () {
            expect(featureLegacy.requires).to.include(featureLegacyTexture);
        });

        it('leaves the texture as it is when installed again', function () {
            const getSource = Texture.prototype.getSource;
            const read = Texture.prototype.read;
            featureLegacyTexture.install();
            expect(Texture.prototype.getSource).to.equal(getSource);
            expect(Texture.prototype.read).to.equal(read);

            const deprecated = sinon.spy(Debug, 'deprecated');
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA8, mipmaps: false, levels: [new Uint8Array(4 * 4 * 4)] });
            texture.getSource(/** @type {any} */ (0));
            expect(deprecated.callCount).to.equal(1);
            texture.destroy();
        });
    });

    describe('#setSource: size', function () {

        let hadImageBitmap;

        before(function () {
            // Node has no ImageBitmap: the WebGPU test harness installs a stand-in, else provide one
            hadImageBitmap = typeof globalThis.ImageBitmap !== 'undefined';
            if (!hadImageBitmap) {
                globalThis.ImageBitmap = class {
                    constructor(width, height) {
                        this.width = width;
                        this.height = height;
                    }
                };
            }
        });

        after(function () {
            if (!hadImageBitmap) {
                delete globalThis.ImageBitmap;
            }
        });

        const createBitmap = (width, height) => new globalThis.ImageBitmap(width, height, new Uint8ClampedArray(width * height * 4));

        it('sizes the mip chain to a source larger than the texture', function () {
            // created at the default 4x4 size, with 3 mip levels
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA8 });
            texture.setSource(createBitmap(64, 64));

            expect(texture.width).to.equal(64);
            expect(texture.numLevels).to.equal(7);
            texture.destroy();
        });

        it('sizes the mip chain to a source smaller than the texture', function () {
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA8, width: 64, height: 64 });
            texture.setSource(createBitmap(16, 16));

            expect(texture.width).to.equal(16);
            expect(texture.numLevels).to.equal(5);
            texture.destroy();
        });

        it('sizes the mip chain to the 4x4 fallback when the source is rejected', function () {
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA8, width: 64, height: 64 });
            texture.setSource(/** @type {any} */ ({ width: 64, height: 64 }));

            expect(texture.width).to.equal(4);
            expect(texture.numLevels).to.equal(3);
            texture.destroy();
        });
    });

    describe('#lock: cubemap', function () {

        const createCubemap = (options = {}) => new Texture(device, {
            width: 8,
            height: 8,
            format: PIXELFORMAT_RGBA8,
            cubemap: true,
            ...options
        });

        it('stores each face in the requested mip level', function () {
            const texture = createCubemap();

            for (let level = 0; level < 2; level++) {
                for (let face = 0; face < 6; face++) {
                    const data = texture.lock({ level, face });
                    expect(data.length).to.equal((8 >> level) * (8 >> level) * 4);
                    texture.unlock();
                    expect(texture.getSource({ mipLevel: level, face: face })).to.equal(data);
                }
            }

            texture.destroy();
        });

        it('returns the face data the texture was created with', function () {
            const faces = [0, 1, 2, 3, 4, 5].map(() => new Uint8Array(8 * 8 * 4));
            const texture = createCubemap({ levels: [faces] });

            for (let face = 0; face < 6; face++) {
                expect(texture.lock({ face, mode: TEXTURELOCK_READ })).to.equal(faces[face]);
                texture.unlock();
            }

            texture.destroy();
        });

        it('writes only the face locked for writing', function () {
            const texture = createCubemap();
            const faces = [];
            texture.impl.writeData = (d, data, region) => faces.push(region.layer);

            texture.lock({ face: 2, mode: TEXTURELOCK_READ });
            texture.unlock();
            texture.lock({ face: 4 });
            texture.unlock();

            expect(faces).to.deep.equal([4]);

            texture.destroy();
        });
    });

    describe('#lock: packed formats', function () {

        it('returns 32-bit texels for PIXELFORMAT_RG11B10F', function () {
            const texture = new Texture(device, {
                width: 4,
                height: 2,
                format: PIXELFORMAT_RG11B10F,
                mipmaps: false
            });

            // WebGL rejects anything but a Uint32Array for the UNSIGNED_INT_10F_11F_11F_REV upload
            const data = texture.lock();
            expect(data).to.be.an.instanceof(Uint32Array);
            expect(data.length).to.equal(4 * 2);
            texture.unlock();

            texture.destroy();
        });
    });

    describe('#setSource and #upload', function () {

        it('writes the source, and writes it again on each upload', function () {
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA8 });
            const canvas = createCanvas(16, 8);
            const deprecated = sinon.spy(Debug, 'deprecated');
            texture.setSource(canvas);
            expect([texture.width, texture.height]).to.deep.equal([16, 8]);
            const writes = recordWrites(texture);
            texture.upload();
            texture.upload();
            expect(writes.map(w => w.source)).to.deep.equal([canvas, canvas]);
            expect(deprecated.calledWithMatch(/Texture#setSource is deprecated/)).to.be.true;
            expect(deprecated.calledWithMatch(/Texture#upload is deprecated/)).to.be.true;
            texture.destroy();
        });

        it('resizes the texture to a video set as its source when its size changes', function () {
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA8, mipmaps: false });
            const { video, setSize } = createVideo(64, 32);
            const writes = recordWrites(texture);
            texture.setSource(video);
            expect([texture.width, texture.height]).to.deep.equal([64, 32]);

            setSize(128, 64);
            texture.upload();
            expect([texture.width, texture.height]).to.deep.equal([128, 64]);
            expect(writes.map(w => w.source)).to.deep.equal([video, video]);
            expect(texture.getSource(/** @type {any} */ (0))).to.equal(video);
            texture.destroy();
        });

        it('drops the source when the texture is resized, as it no longer fits', function () {
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA8, mipmaps: false });
            texture.setSource(createCanvas(16, 16));
            texture.resize(32, 32);
            const writes = recordWrites(texture);
            texture.upload();
            expect(writes).to.have.lengthOf(0);
            expect(texture.getSource(/** @type {any} */ (0))).to.equal(null);
            texture.destroy();
        });

        it('returns the source from getSource without an argument, also without a CPU copy', function () {
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA8, mipmaps: false, keepCpuCopy: false });
            const canvas = createCanvas(16, 16);
            texture.setSource(canvas);
            expect(texture.getSource()).to.equal(canvas);
            expect(texture.getSource({ mipLevel: 0 })).to.equal(null);
            texture.destroy();
        });

        it('writes the source again when a texture without a CPU copy is restored', function () {
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA8, mipmaps: false, keepCpuCopy: false });
            const canvas = createCanvas(16, 16);
            texture.setSource(canvas);
            const writes = recordWrites(texture);
            texture.restoreContent();
            expect(writes.map(w => w.source)).to.deep.equal([canvas]);
            texture.destroy();
        });

        it('writes the CPU copy again on upload when no source is set', function () {
            const level = new Uint8Array(4 * 4 * 4);
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA8, mipmaps: false, levels: [level] });
            const writes = recordWrites(texture);
            texture.upload();
            expect(writes.map(w => w.source)).to.deep.equal([level]);
            texture.destroy();
        });
    });

    describe('#lock', function () {

        it('reports the lock mode, and that it is deprecated', function () {
            const deprecated = sinon.spy(Debug, 'deprecated');
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA8, mipmaps: false });
            expect(texture.lockedMode).to.equal(TEXTURELOCK_NONE);
            texture.lock();
            expect(texture.lockedMode).to.equal(TEXTURELOCK_WRITE);
            texture.unlock();
            expect(texture.lockedMode).to.equal(TEXTURELOCK_NONE);
            expect(deprecated.calledWithMatch(/Texture#lock is deprecated/)).to.be.true;
            texture.destroy();
        });
    });

    describe('#pot', function () {

        it('tells whether the width and height are powers of two', function () {
            const pot = new Texture(device, { width: 16, height: 8 });
            const npot = new Texture(device, { width: 16, height: 6 });
            expect(pot.pot).to.be.true;
            expect(npot.pot).to.be.false;
            pot.destroy();
            npot.destroy();
        });
    });

    describe('#read', function () {

        it('accepts the deprecated positional form, and reports it', function () {
            const deprecated = sinon.spy(Debug, 'deprecated');
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA8, width: 32, height: 16 });
            const calls = [];
            texture.impl.read = (...args) => {
                calls.push(args);
                return Promise.resolve(null);
            };
            texture.read(4, 2, 8, 4, { immediate: true });
            texture.read({ x: 1, y: 1, width: 2, height: 2 });
            expect(calls.map(c => c.slice(0, 4))).to.deep.equal([[4, 2, 8, 4], [1, 1, 2, 2]]);
            expect(calls[0][4].immediate).to.be.true;
            expect(deprecated.calledOnceWithMatch(/Texture#read\(x, y, width, height, options\) is deprecated/)).to.be.true;
            texture.destroy();
        });
    });

    describe('#getSource', function () {

        it('accepts the deprecated mip level form, returning the faces of a cubemap', function () {
            const levels = [new Array(6).fill(0).map(() => new Uint8Array(4 * 4 * 4))];
            const cubemap = new Texture(device, { format: PIXELFORMAT_RGBA8, width: 4, height: 4, mipmaps: false, cubemap: true, levels });
            expect(cubemap.getSource(/** @type {any} */ (0))).to.deep.equal(levels[0]);
            expect(cubemap.getSource({ face: 3 })).to.equal(levels[0][3]);
            cubemap.destroy();
        });
    });
});
