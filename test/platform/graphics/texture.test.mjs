import { expect } from 'chai';
import { stub } from 'sinon';

import {
    PIXELFORMAT_RG11B10F, PIXELFORMAT_RGBA8, PIXELFORMAT_SRGBA8, PIXELFORMAT_DXT1, PIXELFORMAT_DXT1_SRGB,
    PIXELFORMAT_RGBA16F, PIXELFORMAT_RGBA32F, TEXTURELOCK_READ, isMultisampleCapablePixelFormat,
    PIXELFORMAT_DEPTH, PIXELFORMAT_R32U, PIXELFORMAT_A8, PIXELFORMAT_L8, PIXELFORMAT_LA8,
    PIXELFORMAT_RGB8, PIXELFORMAT_SRGB8, PIXELFORMAT_RGB16F, PIXELFORMAT_RGB32F,
    PIXELFORMAT_ETC1, PIXELFORMAT_ATC_RGB, PIXELFORMAT_ATC_RGBA,
    PIXELFORMAT_PVRTC_2BPP_RGB_1, PIXELFORMAT_PVRTC_2BPP_RGBA_1, PIXELFORMAT_PVRTC_4BPP_RGB_1, PIXELFORMAT_PVRTC_4BPP_RGBA_1,
    PIXELFORMAT_RGB565, PIXELFORMAT_RGBA5551, PIXELFORMAT_RGBA4, MIPMAPFILTER_GAUSSIAN, MIPMAPFILTER_NONE
} from '../../../src/platform/graphics/constants.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { createGraphicsDevice } from '../../device.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('Texture', function () {

    /** @type {import('../../../src/platform/graphics/graphics-device.js').GraphicsDevice} */
    let device;

    beforeEach(function () {
        jsdomSetup();
        const canvas = document.createElement('canvas');
        device = createGraphicsDevice(canvas);
    });

    afterEach(function () {
        device.destroy();
        device = null;
        jsdomTeardown();
    });

    describe('#constructor: srgb option', function () {

        it('creates the sRGB variant of the format when srgb is true', function () {
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA8, srgb: true });
            expect(texture.format).to.equal(PIXELFORMAT_SRGBA8);
            expect(texture.srgb).to.be.true;
            texture.destroy();
        });

        it('creates the sRGB variant of a compressed format when srgb is true', function () {
            const texture = new Texture(device, { format: PIXELFORMAT_DXT1, srgb: true });
            expect(texture.format).to.equal(PIXELFORMAT_DXT1_SRGB);
            texture.destroy();
        });

        it('keeps the requested format when srgb is not set', function () {
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA8 });
            expect(texture.format).to.equal(PIXELFORMAT_RGBA8);
            expect(texture.srgb).to.be.false;
            texture.destroy();
        });

        it('ignores srgb for a format with no sRGB variant', function () {
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA16F, srgb: true });
            expect(texture.format).to.equal(PIXELFORMAT_RGBA16F);
            texture.destroy();
        });
    });

    describe('#constructor: removed formats', function () {

        [
            ['PIXELFORMAT_A8', PIXELFORMAT_A8],
            ['PIXELFORMAT_L8', PIXELFORMAT_L8],
            ['PIXELFORMAT_LA8', PIXELFORMAT_LA8],
            ['PIXELFORMAT_RGB565', PIXELFORMAT_RGB565],
            ['PIXELFORMAT_RGBA5551', PIXELFORMAT_RGBA5551],
            ['PIXELFORMAT_RGBA4', PIXELFORMAT_RGBA4],
            ['PIXELFORMAT_RGB8', PIXELFORMAT_RGB8],
            ['PIXELFORMAT_SRGB8', PIXELFORMAT_SRGB8],
            ['PIXELFORMAT_RGB16F', PIXELFORMAT_RGB16F],
            ['PIXELFORMAT_RGB32F', PIXELFORMAT_RGB32F],
            ['PIXELFORMAT_ETC1', PIXELFORMAT_ETC1],
            ['PIXELFORMAT_PVRTC_2BPP_RGB_1', PIXELFORMAT_PVRTC_2BPP_RGB_1],
            ['PIXELFORMAT_PVRTC_2BPP_RGBA_1', PIXELFORMAT_PVRTC_2BPP_RGBA_1],
            ['PIXELFORMAT_PVRTC_4BPP_RGB_1', PIXELFORMAT_PVRTC_4BPP_RGB_1],
            ['PIXELFORMAT_PVRTC_4BPP_RGBA_1', PIXELFORMAT_PVRTC_4BPP_RGBA_1],
            ['PIXELFORMAT_ATC_RGB', PIXELFORMAT_ATC_RGB],
            ['PIXELFORMAT_ATC_RGBA', PIXELFORMAT_ATC_RGBA]
        ].forEach(([name, format]) => {
            it(`asserts on ${name}, and fails to create the texture`, function () {
                const error = stub(console, 'error');
                try {
                    expect(() => new Texture(device, { name, format })).to.throw();
                    expect(error.called).to.be.true;
                    expect(error.firstCall.args.join(' ')).to.contain('ASSERT FAILED').and.to.contain(name);
                } finally {
                    error.restore();
                }
            });
        });
    });

    describe('#constructor: samples option', function () {

        it('defaults to 1', function () {
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA16F });
            expect(texture.samples).to.equal(1);
            texture.destroy();
        });

        it('is ignored with a warning on a non-WebGPU device', function () {
            device.isWebGPU = false;
            const warn = console.warn;
            const messages = [];
            console.warn = (...args) => {
                messages.push(args.join(' '));
            };
            try {
                const texture = new Texture(device, { name: 'msTex', format: PIXELFORMAT_RGBA16F, samples: 4 });
                expect(texture.samples).to.equal(1);
                expect(messages.some(m => m.includes('samples'))).to.be.true;
                texture.destroy();
            } finally {
                console.warn = warn;
            }
        });

        it('is normalized to the device sample count on WebGPU', function () {
            device.isWebGPU = true;
            device.maxSamples = 4;
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA16F, samples: 2 });
            expect(texture.samples).to.equal(4);
            texture.destroy();
        });

        it('forces mipmaps off on a multisampled texture', function () {
            device.isWebGPU = true;
            device.maxSamples = 4;
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA16F, samples: 4, mipmaps: true, width: 16, height: 16 });
            expect(texture.mipmaps).to.be.false;
            expect(texture.numLevels).to.equal(1);
            texture.destroy();
        });

        it('accounts for the sample count in gpuSize and VRAM tracking', function () {
            device.isWebGPU = true;
            device.maxSamples = 4;
            const before = device._vram.tex;
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA8, width: 8, height: 8, samples: 4 });

            // 8x8 * 4 bytes * 4 samples
            expect(texture.gpuSize).to.equal(1024);

            // tracked at creation (a multisampled texture is never uploaded)
            expect(device._vram.tex - before).to.equal(1024);

            // re-accounted across a resize
            texture.resize(4, 4);
            expect(device._vram.tex - before).to.equal(256);

            // released on destroy
            texture.destroy();
            expect(device._vram.tex).to.equal(before);
        });

        it('reports multisample capability per format, including feature-gated RG11B10F', function () {
            expect(isMultisampleCapablePixelFormat(PIXELFORMAT_RGBA8)).to.be.true;
            expect(isMultisampleCapablePixelFormat(PIXELFORMAT_RG11B10F)).to.be.true;
            expect(isMultisampleCapablePixelFormat(PIXELFORMAT_RGBA32F)).to.be.false;
        });

        it('asserts on a multisampled texture with an incapable format', function () {
            // a real WebGPU device rejects the texture as well, which is what the assert guards
            if (device.isWebGPU) {
                this.skip();
            }
            device.isWebGPU = true;
            device.maxSamples = 4;
            const error = console.error;
            const errors = [];
            console.error = (...args) => {
                errors.push(args.join(' '));
            };
            try {
                const texture = new Texture(device, { format: PIXELFORMAT_RG11B10F, width: 8, height: 8, samples: 4 });
                expect(errors).to.have.lengthOf(0);
                texture.destroy();

                const texture2 = new Texture(device, { format: PIXELFORMAT_RGBA32F, width: 8, height: 8, samples: 4 });
                expect(errors.some(m => m.includes('does not support multisampling'))).to.be.true;
                texture2.destroy();
            } finally {
                console.error = error;
            }
        });
    });

    describe('#gpuSize', function () {

        it('accounts for all layers of a texture array', function () {
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA8, width: 8, height: 8, arrayLength: 3, mipmaps: false });

            // 8x8 * 4 bytes * 3 layers
            expect(texture.gpuSize).to.equal(768);
            texture.destroy();
        });

        it('gives each layer of a texture array a full mip chain', function () {
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA8, width: 8, height: 8, arrayLength: 3, mipmaps: true });

            // (8x8 + 4x4 + 2x2 + 1x1) * 4 bytes * 3 layers
            expect(texture.gpuSize).to.equal(1020);
            texture.destroy();
        });
    });

    describe('#gpuSize: volume textures', function () {

        it('accounts for all depth slices of a volume texture', function () {
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA8, width: 8, height: 8, depth: 4, volume: true, mipmaps: false });

            // 8x8x4 * 4 bytes
            expect(texture.gpuSize).to.equal(1024);
            texture.destroy();
        });

        it('halves the depth of a volume texture with each mip level', function () {
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA8, width: 8, height: 8, depth: 4, volume: true, mipmaps: true });

            // (8x8x4 + 4x4x2 + 2x2x1 + 1x1x1) * 4 bytes
            expect(texture.numLevels).to.equal(4);
            expect(texture.gpuSize).to.equal(1172);
            texture.destroy();
        });

        it('counts the mip levels of a volume texture deeper than it is wide and high', function () {
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA8, width: 4, height: 4, depth: 16, volume: true, mipmaps: true });

            // the depth dominates the mip chain: 16, 8, 4, 2, 1
            expect(texture.numLevels).to.equal(5);

            // (4x4x16 + 2x2x8 + 1x1x4 + 1x1x2 + 1x1x1) * 4 bytes
            expect(texture.gpuSize).to.equal(1180);
            texture.destroy();
        });
    });

    describe('#regenerate', function () {

        it('is null by default, and dropped when the texture is destroyed', function () {
            const texture = new Texture(device, { width: 2, height: 2, format: PIXELFORMAT_RGBA8, mipmaps: false });
            expect(texture.regenerate).to.equal(null);
            texture.regenerate = () => {};
            texture.destroy();
            expect(texture.regenerate).to.equal(null);
        });
    });

    describe('#keepCpuCopy', function () {

        // a texture whose backend records the regions it writes
        const createTexture = (options = {}) => {
            const texture = new Texture(device, { width: 4, height: 4, format: PIXELFORMAT_RGBA8, mipmaps: false, ...options });
            texture.writes = [];
            texture.impl.writeData = (d, data, region) => texture.writes.push(region);
            return texture;
        };

        it('keeps the levels the texture is created with by reference', function () {
            const level = new Uint8Array(4 * 4 * 4);
            const texture = createTexture({ levels: [level] });
            expect(texture.keepCpuCopy).to.be.true;
            expect(texture.getSource()).to.equal(level);
            texture.destroy();
        });

        it('keeps a whole level written by reference, and drops it when a region of it is written', function () {
            const texture = createTexture();
            const level = new Uint8Array(4 * 4 * 4);
            texture.write(level);
            expect(texture.getSource()).to.equal(level);

            texture.write(new Uint8Array(2 * 2 * 4).fill(7), { x: 1, y: 1, width: 2, height: 2 });
            expect(texture.getSource()).to.equal(null);
            expect(level[5]).to.equal(0);
            texture.destroy();
        });

        it('keeps nothing when created without a copy, or when the copy is dropped', function () {
            const texture = createTexture({ keepCpuCopy: false, levels: [new Uint8Array(4 * 4 * 4)] });
            expect(texture.getSource()).to.equal(null);

            const kept = createTexture({ levels: [new Uint8Array(4 * 4 * 4)] });
            kept.keepCpuCopy = false;
            expect(kept.getSource()).to.equal(null);
            kept.write(new Uint8Array(4 * 4 * 4));
            expect(kept.getSource()).to.equal(null);

            texture.destroy();
            kept.destroy();
        });

        it('keeps a write while the context is lost, and writes it once the content is restored', function () {
            const texture = createTexture();
            const isContextLost = device.isContextLost;
            device.isContextLost = () => true;
            const level = new Uint8Array(4 * 4 * 4);
            texture.write(level);
            device.isContextLost = isContextLost;

            expect(texture.writes).to.have.lengthOf(0);
            expect(texture.getSource()).to.equal(level);

            texture.restoreContent();
            expect(texture.writes).to.have.lengthOf(1);
            texture.destroy();
        });

        it('does not restore a level written in part, a region or a depth slice', function () {
            const texture = createTexture();
            texture.write(new Uint8Array(2 * 2 * 4).fill(9), { mipLevel: 0, x: 2, y: 2, width: 2, height: 2 });
            const volume = createTexture({ volume: true, depth: 2 });
            volume.write(new Uint8Array(4 * 4 * 2 * 4));
            volume.write(new Uint8Array(4 * 4 * 4), { slice: 1 });
            expect(texture.getSource()).to.equal(null);
            expect(volume.getSource()).to.equal(null);

            texture.writes.length = 0;
            texture.restoreContent();
            expect(texture.writes).to.have.lengthOf(0);
            texture.destroy();
            volume.destroy();
        });

        it('writes a browser source again with the options it was written with', function () {
            global.HTMLCanvasElement = window.HTMLCanvasElement;
            const texture = createTexture();
            const images = [];
            texture.impl.writeImage = (d, source, region, sourceX, sourceY, flipY) => images.push({ sourceX, flipY });
            const canvas = document.createElement('canvas');
            canvas.width = 5;
            canvas.height = 4;
            texture.write(canvas, { sourceX: 1, flipY: true });
            texture.restoreContent();
            expect(images).to.deep.equal([{ sourceX: 1, flipY: true }, { sourceX: 1, flipY: true }]);
            delete global.HTMLCanvasElement;
            texture.destroy();
        });

        it('writes a source the texture wrote again with the premultiplied alpha it specifies now', function () {
            global.HTMLCanvasElement = window.HTMLCanvasElement;
            const texture = createTexture();
            const alphas = [];
            texture.impl.writeImage = (d, source, region, sourceX, sourceY, flipY, premultiplyAlpha) => alphas.push(premultiplyAlpha);
            const canvas = document.createElement('canvas');
            canvas.width = 4;
            canvas.height = 4;
            texture.setSource(canvas);
            texture.premultiplyAlpha = true;
            texture.premultiplyAlpha = false;

            // a source written with its own alpha keeps it
            texture.write(canvas, { premultiplyAlpha: true });
            texture.premultiplyAlpha = true;
            texture.premultiplyAlpha = false;
            expect(alphas).to.deep.equal([false, true, false, true, true, true]);
            delete global.HTMLCanvasElement;
            texture.destroy();
        });

        it('generates the mipmaps from mip level 0 when mip levels between the kept ones are missing', function () {
            const texture = createTexture({ mipmaps: true });
            const calls = [];
            texture.impl.writeData = (d, data, region) => calls.push(region.mipLevel);
            texture.impl.generateMipmaps = () => calls.push('mipmaps');
            texture.write(new Uint8Array(4 * 4 * 4));
            texture.write(new Uint8Array(4), { mipLevel: 2 });
            calls.length = 0;
            texture.restoreContent();
            expect(calls).to.deep.equal([0, 'mipmaps', 2]);

            // with every mip level kept, they are written over the generated ones
            texture.write(new Uint8Array(2 * 2 * 4), { mipLevel: 1 });
            calls.length = 0;
            texture.restoreContent();
            expect(calls).to.deep.equal([0, 'mipmaps', 1, 2]);
            texture.destroy();
        });

        it('drops the mip levels the mipmaps generated by a write replace', function () {
            const levels = [new Uint8Array(4 * 4 * 4), new Uint8Array(2 * 2 * 4), new Uint8Array(4)];
            const texture = createTexture({ mipmaps: true, levels });
            texture.write(new Uint8Array(4 * 4 * 4));
            expect(texture.cpuLevelCount).to.equal(1);

            const calls = [];
            texture.impl.writeData = (d, data, region) => calls.push(region.mipLevel);
            texture.impl.generateMipmaps = () => calls.push('mipmaps');
            texture.restoreContent();
            expect(calls).to.deep.equal([0, 'mipmaps']);
            texture.destroy();
        });

        it('drops only the mip levels of the cubemap face a write generates the mipmaps of', function () {
            const face = size => new Uint8Array(size * size * 4);
            const levels = [0, 1, 2].map(mipLevel => new Array(6).fill(0).map(() => face(4 >> mipLevel)));
            const texture = createTexture({ cubemap: true, mipmaps: true, levels });
            texture.write(face(4), { face: 2 });
            expect(texture.getSource({ mipLevel: 1, face: 2 })).to.equal(null);
            expect(texture.getSource({ mipLevel: 1, face: 3 })).to.equal(levels[1][3]);
            texture.destroy();
        });

        it('writes back only the mip levels the texture has', function () {
            const levels = [new Uint8Array(4 * 4 * 4), new Uint8Array(2 * 2 * 4), new Uint8Array(4)];
            const texture = createTexture({ mipmaps: true, levels });
            texture.mipmaps = false;
            const written = [];
            texture.impl.writeData = (d, data, region) => written.push(region.mipLevel);
            texture.restoreContent();
            expect(written).to.deep.equal([0]);
            expect(texture.cpuLevelCount).to.equal(3);
            texture.destroy();
        });

        it('drops the copy when resized', function () {
            const texture = createTexture({ levels: [new Uint8Array(4 * 4 * 4)] });
            texture.resize(8, 8);
            expect(texture.cpuLevelCount).to.equal(0);
            texture.destroy();
        });

        it('closes the image bitmaps it holds when the copy is released', function () {
            const bitmap = { close: () => {
                bitmap.closed = true;
            } };
            const hadImageBitmap = typeof globalThis.ImageBitmap !== 'undefined';
            const ImageBitmapClass = hadImageBitmap ? globalThis.ImageBitmap : class {};
            globalThis.ImageBitmap = ImageBitmapClass;
            Object.setPrototypeOf(bitmap, ImageBitmapClass.prototype);

            const texture = createTexture();
            texture._cpuData.set(0, { data: bitmap });
            texture.releaseCpuCopy();
            expect(bitmap.closed).to.be.true;
            expect(texture.keepCpuCopy).to.be.false;

            if (!hadImageBitmap) {
                delete globalThis.ImageBitmap;
            }
            texture.destroy();
        });
    });

    describe('#setSource', function () {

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

    describe('#copy: multisampled textures', function () {

        let errors;
        let originalError;

        beforeEach(function () {
            originalError = console.error;
            errors = [];
            console.error = (...args) => {
                errors.push(args.join(' '));
            };
            device.isWebGPU = true;
            device.maxSamples = 4;
        });

        afterEach(function () {
            console.error = originalError;
        });

        const createMs = (options = {}) => {
            return new Texture(device, { format: PIXELFORMAT_RGBA16F, width: 8, height: 8, samples: 4, ...options });
        };

        it('allows a full-texture copy between multisampled textures', function () {
            const src = createMs({ name: 'src' });
            const dst = createMs({ name: 'dst' });
            expect(dst.copy(src)).to.be.true;
            expect(errors).to.have.lengthOf(0);
            src.destroy();
            dst.destroy();
        });

        it('rejects a copy between different sample counts', function () {
            const src = createMs({ name: 'src' });
            const dst = new Texture(device, { name: 'dst', format: PIXELFORMAT_RGBA16F, width: 8, height: 8, mipmaps: false });
            expect(dst.copy(src)).to.be.false;
            expect(errors.some(m => m.includes('sample counts'))).to.be.true;
            src.destroy();
            dst.destroy();
        });

        it('rejects a partial copy of multisampled textures', function () {
            const src = createMs({ name: 'src' });
            const dst = createMs({ name: 'dst' });
            expect(dst.copy(src, { width: 4, height: 4 })).to.be.false;
            expect(errors.some(m => m.includes('entire texture'))).to.be.true;
            src.destroy();
            dst.destroy();
        });

        it('rejects an offset copy of multisampled textures', function () {
            const src = createMs({ name: 'src', width: 4, height: 4 });
            const dst = createMs({ name: 'dst' });
            expect(dst.copy(src, { destX: 4, destY: 4 })).to.be.false;
            expect(errors.some(m => m.includes('entire texture'))).to.be.true;
            src.destroy();
            dst.destroy();
        });
    });

    describe('#read', function () {

        let calls;
        let warnings;
        let originalWarn;

        beforeEach(function () {
            calls = [];
            warnings = [];
            originalWarn = console.warn;
            console.warn = (...args) => {
                warnings.push(args.join(' '));
            };
        });

        afterEach(function () {
            console.warn = originalWarn;
        });

        const createTexture = () => {
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA8, width: 32, height: 16 });
            texture.impl.read = (...args) => {
                calls.push(args);
                return Promise.resolve(null);
            };
            return texture;
        };

        it('reads the whole of mip level 0 by default', function () {
            const texture = createTexture();
            texture.read();
            expect(calls[0].slice(0, 4)).to.deep.equal([0, 0, 32, 16]);
            texture.destroy();
        });

        it('defaults the region to the rest of the chosen mip level', function () {
            const texture = createTexture();
            texture.read({ x: 2, y: 1, mipLevel: 1 });
            expect(calls[0].slice(0, 4)).to.deep.equal([2, 1, 14, 7]);
            texture.destroy();
        });

        it('passes the region and the other options to the backend', function () {
            const texture = createTexture();
            texture.read({ x: 4, y: 2, width: 8, height: 4, immediate: true });
            expect(calls[0].slice(0, 4)).to.deep.equal([4, 2, 8, 4]);
            expect(calls[0][4].immediate).to.be.true;
            texture.destroy();
        });

        it('accepts the deprecated positional form, and reports it', function () {
            const texture = createTexture();
            texture.read(4, 2, 8, 4, { immediate: true });
            expect(calls[0].slice(0, 4)).to.deep.equal([4, 2, 8, 4]);
            expect(calls[0][4].immediate).to.be.true;
            expect(warnings.some(m => m.includes('Texture#read(x, y, width, height, options) is deprecated'))).to.be.true;
            texture.destroy();
        });
    });

    describe('#getSource', function () {

        let warnings;
        let originalWarn;

        beforeEach(function () {
            warnings = [];
            originalWarn = console.warn;
            console.warn = (...args) => {
                warnings.push(args.join(' '));
            };
        });

        afterEach(function () {
            console.warn = originalWarn;
        });

        const createTexture = options => new Texture(device, { format: PIXELFORMAT_RGBA8, width: 4, height: 4, mipmaps: false, ...options });
        const pixels = size => new Uint8Array(size * size * 4);

        it('returns the data last written to mip level 0 by default', function () {
            const level = pixels(4);
            const texture = createTexture({ levels: [level] });
            expect(texture.getSource()).to.equal(level);
            const written = pixels(4);
            texture.write(written);
            expect(texture.getSource()).to.equal(written);
            expect(texture.getSource({ mipLevel: 0 })).to.equal(written);
            texture.destroy();
        });

        it('returns the data of a mip level of a cubemap face or an array layer', function () {
            const levels = [0, 1].map(mipLevel => new Array(6).fill(0).map(() => pixels(4 >> mipLevel)));
            const cubemap = createTexture({ cubemap: true, mipmaps: true, levels });
            expect(cubemap.getSource({ mipLevel: 1, face: 4 })).to.equal(levels[1][4]);
            expect(cubemap.getSource({ face: 2 })).to.equal(levels[0][2]);
            const layer = pixels(4);
            const array = createTexture({ arrayLength: 3 });
            array.write(layer, { layer: 2 });
            expect(array.getSource({ layer: 2 })).to.equal(layer);
            expect(array.getSource({ layer: 1 })).to.equal(null);
            cubemap.destroy();
            array.destroy();
        });

        it('returns null when the CPU copy does not hold the data', function () {
            const noCopy = createTexture({ keepCpuCopy: false, levels: [pixels(4)] });
            const region = createTexture({ levels: [pixels(4)] });
            region.write(pixels(2), { x: 1, y: 1, width: 2, height: 2 });
            const generated = createTexture({ mipmaps: true, levels: [pixels(4)] });
            expect(noCopy.getSource()).to.equal(null);
            expect(region.getSource()).to.equal(null);
            expect(generated.getSource({ mipLevel: 1 })).to.equal(null);
            [noCopy, region, generated].forEach(t => t.destroy());
        });

        it('accepts the deprecated mip level form, returning the faces of a cubemap, and reports it', function () {
            const levels = [new Array(6).fill(0).map(() => pixels(4))];
            const cubemap = createTexture({ cubemap: true, levels });
            expect(cubemap.getSource(0)).to.deep.equal(levels[0]);
            expect(warnings.some(m => m.includes('Texture#getSource(mipLevel) is deprecated'))).to.be.true;
            cubemap.destroy();
        });
    });

    describe('#write', function () {

        let calls;
        let errors;
        let originalError;

        beforeEach(function () {
            calls = [];
            errors = [];
            originalError = console.error;
            console.error = (...args) => {
                errors.push(args.join(' '));
            };

            // the canvases created by the tests are browser sources
            global.HTMLCanvasElement = window.HTMLCanvasElement;
        });

        afterEach(function () {
            console.error = originalError;
            delete global.HTMLCanvasElement;
        });

        // a texture whose backend records the writes and mipmap generations
        const createTexture = (options = {}) => {
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA8, width: 16, height: 8, ...options });
            texture.impl.writeData = (d, data, region) => calls.push({ type: 'data', data, region });
            texture.impl.writeImage = (d, source, region, sourceX, sourceY, flipY, premultiplyAlpha) => {
                calls.push({ type: 'image', source, region, sourceX, sourceY, flipY, premultiplyAlpha });
            };
            texture.impl.generateMipmaps = (d, layer) => calls.push({ type: 'mipmaps', layer });
            return texture;
        };

        const pixels = (width, height, depth = 1) => new Uint8Array(width * height * depth * 4);

        it('writes the whole of mip level 0, and generates the mipmaps', function () {
            const texture = createTexture();
            texture.write(pixels(16, 8));
            expect(calls.map(c => c.type)).to.deep.equal(['data', 'mipmaps']);
            expect(calls[0].region).to.deep.equal({ mipLevel: 0, layer: 0, x: 0, y: 0, z: 0, width: 16, height: 8, depth: 1 });
            expect(errors).to.have.lengthOf(0);
            texture.destroy();
        });

        it('does not generate the mipmaps when the mip level is specified, even as 0', function () {
            const texture = createTexture();
            texture.write(pixels(16, 8), { mipLevel: 0 });
            texture.write(pixels(8, 4), { mipLevel: 1 });
            expect(calls.map(c => c.type)).to.deep.equal(['data', 'data']);
            expect(calls[1].region.width).to.equal(8);
            texture.destroy();
        });

        it('does not generate the mipmaps of a texture without them', function () {
            const texture = createTexture({ mipmaps: false });
            texture.write(pixels(16, 8));
            expect(calls.map(c => c.type)).to.deep.equal(['data']);
            texture.destroy();
        });

        it('writes a region, which defaults to the rest of the mip level', function () {
            const texture = createTexture();
            texture.write(pixels(12, 6), { mipLevel: 0, x: 4, y: 2 });
            expect(calls[0].region).to.include({ x: 4, y: 2, width: 12, height: 6 });
            texture.destroy();
        });

        it('writes a face of a cubemap, and generates the mipmaps of that face', function () {
            const texture = createTexture({ width: 8, height: 8, cubemap: true });
            texture.write(pixels(8, 8), { face: 3 });
            expect(calls[0].region.layer).to.equal(3);
            expect(calls[1]).to.deep.equal({ type: 'mipmaps', layer: 3 });
            texture.destroy();
        });

        it('writes a layer of a 2D array texture', function () {
            const texture = createTexture({ arrayLength: 4, mipmaps: false });
            texture.write(pixels(16, 8), { layer: 2 });
            expect(calls[0].region.layer).to.equal(2);
            texture.destroy();
        });

        it('writes all depth slices of a volume texture, or one of them', function () {
            const texture = createTexture({ width: 4, height: 4, depth: 4, volume: true, mipmaps: false });
            texture.write(pixels(4, 4, 4));
            texture.write(pixels(4, 4), { slice: 2 });
            expect(calls[0].region).to.include({ z: 0, depth: 4 });
            expect(calls[1].region).to.include({ z: 2, depth: 1 });
            expect(errors).to.have.lengthOf(0);
            texture.destroy();
        });

        it('passes the crop, flipY and premultiplyAlpha of a browser source', function () {
            const texture = createTexture({ mipmaps: false });
            const canvas = document.createElement('canvas');
            canvas.width = 18;
            canvas.height = 9;
            texture.write(canvas, { sourceX: 2, sourceY: 1, flipY: true, premultiplyAlpha: true });
            expect(calls[0]).to.include({ type: 'image', sourceX: 2, sourceY: 1, flipY: true, premultiplyAlpha: true });
            expect(errors).to.have.lengthOf(0);
            texture.destroy();
        });

        const rejects = (description, options, write, message) => {
            it(`rejects ${description}`, function () {
                const texture = createTexture(options);
                write(texture);
                expect(calls).to.have.lengthOf(0);
                expect(errors.some(m => m.includes(message)), errors.join('\n')).to.be.true;
                texture.destroy();
            });
        };

        rejects('data of the wrong size', {}, t => t.write(pixels(8, 8)), 'the region needs');
        rejects('a region out of bounds', {}, t => t.write(pixels(8, 8), { x: 12, width: 8, height: 8 }), 'out of bounds');
        rejects('a mip level out of range', {}, t => t.write(pixels(1, 1), { mipLevel: 10 }), 'mip level 10 is out of range');
        rejects('the face option on a 2D texture', {}, t => t.write(pixels(16, 8), { face: 1 }), 'only applies to cubemaps');
        rejects('a depth format', { format: PIXELFORMAT_DEPTH }, t => t.write(pixels(16, 8)), 'depth and stencil formats');
        rejects('flipY with a typed array', {}, t => t.write(pixels(16, 8), { flipY: true }), 'only apply to browser sources');
        rejects('a browser source of the wrong size', {}, (t) => {
            const canvas = document.createElement('canvas');
            canvas.width = 4;
            canvas.height = 4;
            t.write(canvas);
        }, 'must be the size of the region');
        rejects('a browser source into an integer format', { format: PIXELFORMAT_R32U }, (t) => {
            const canvas = document.createElement('canvas');
            canvas.width = 16;
            canvas.height = 8;
            t.write(canvas);
        }, 'browser sources cannot be written');
        rejects('a browser source into a volume texture', { width: 4, height: 4, depth: 4, volume: true }, (t) => {
            const canvas = document.createElement('canvas');
            canvas.width = 4;
            canvas.height = 4;
            t.write(canvas, { slice: 1 });
        }, 'volume textures');
    });

    describe('#generateMipmaps', function () {

        let calls;
        let errors;
        let originalError;

        beforeEach(function () {
            calls = [];
            errors = [];
            originalError = console.error;
            console.error = (...args) => {
                errors.push(args.join(' '));
            };
        });

        afterEach(function () {
            console.error = originalError;
        });

        // a texture whose backend records the writes and mipmap generations
        const createTexture = (options = {}) => {
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA8, width: 16, height: 8, ...options });
            texture.impl.writeData = (d, data, region) => calls.push(['data', region.mipLevel, region.layer]);
            texture.impl.generateMipmaps = (d, layer, baseMipLevel, mipLevelCount, filter) => {
                calls.push(['mipmaps', layer, baseMipLevel, mipLevelCount, filter]);
            };
            return texture;
        };

        it('generates all mip levels from mip level 0 by default, with the filter of the texture', function () {
            const texture = createTexture({ mipmapFilter: MIPMAPFILTER_GAUSSIAN });
            texture.generateMipmaps();
            expect(calls).to.deep.equal([['mipmaps', undefined, 0, 4, 'gaussian']]);
            texture.destroy();
        });

        it('generates a range of mip levels, of a face or a layer, with a given filter', function () {
            const texture = createTexture();
            texture.generateMipmaps({ baseMipLevel: 1, mipLevelCount: 2, filter: MIPMAPFILTER_GAUSSIAN });
            const cubemap = createTexture({ cubemap: true, width: 8, height: 8 });
            cubemap.generateMipmaps({ face: 2, baseMipLevel: 2 });
            const array = createTexture({ arrayLength: 3 });
            array.generateMipmaps({ layer: 1 });
            expect(calls).to.deep.equal([
                ['mipmaps', undefined, 1, 2, 'gaussian'],
                ['mipmaps', 2, 2, 1, 'box'],
                ['mipmaps', 1, 0, 4, 'box']
            ]);
            expect(errors).to.have.lengthOf(0);
            [texture, cubemap, array].forEach(t => t.destroy());
        });

        it('does nothing for a texture without mip levels to generate', function () {
            const texture = createTexture({ mipmaps: false });
            texture.generateMipmaps();
            expect(calls).to.have.lengthOf(0);
            expect(errors).to.have.lengthOf(0);
            texture.destroy();
        });

        it('rejects invalid options and formats', function () {
            const texture = createTexture();
            texture.generateMipmaps({ face: 1 });
            texture.generateMipmaps({ baseMipLevel: 2, mipLevelCount: 3 });
            texture.generateMipmaps({ filter: MIPMAPFILTER_NONE });
            const compressed = createTexture({ format: PIXELFORMAT_DXT1 });
            compressed.generateMipmaps();
            expect(calls).to.have.lengthOf(0);
            expect(errors).to.have.lengthOf(4);
            texture.destroy();
            compressed.destroy();
        });

        it('is not run automatically for a texture with the MIPMAPFILTER_NONE filter, which it uses the box filter for', function () {
            const texture = createTexture({ mipmapFilter: MIPMAPFILTER_NONE });
            texture.write(new Uint8Array(16 * 8 * 4));
            texture.generateMipmaps();
            expect(calls).to.deep.equal([['data', 0, 0], ['mipmaps', undefined, 0, 4, 'box']]);
            texture.destroy();
        });

        it('drops the mip levels it generates from the CPU copy', function () {
            const levels = [16 * 8, 8 * 4, 4 * 2, 2, 1].map(size => new Uint8Array(size * 4));
            const texture = createTexture({ levels });
            texture.generateMipmaps({ baseMipLevel: 1, mipLevelCount: 2 });
            expect([0, 1, 2, 3, 4].map(level => texture.getSource({ mipLevel: level }) !== null)).to.deep.equal([true, true, false, false, true]);
            texture.destroy();
        });

        it('restores only the written mip levels of a texture with the MIPMAPFILTER_NONE filter', function () {
            const texture = createTexture({ mipmapFilter: MIPMAPFILTER_NONE });
            texture.write(new Uint8Array(16 * 8 * 4));
            texture.write(new Uint8Array(4), { mipLevel: 4 });
            texture.generateMipmaps({ mipLevelCount: 3 });
            calls.length = 0;
            texture.restoreContent();
            expect(calls).to.deep.equal([['data', 0, 0], ['data', 4, 0]]);
            texture.destroy();
        });
    });

    describe('#resize', function () {

        it('gives a texture created at 1x1 with mipmaps its mip levels when resized', function () {
            const texture = new Texture(device, { width: 1, height: 1, format: PIXELFORMAT_RGBA8, mipmaps: true });
            expect(texture.mipmaps).to.be.false;
            texture.resize(64, 32);
            expect(texture.mipmaps).to.be.true;
            expect(texture.numLevels).to.equal(7);
            texture.destroy();
        });

        it('changes the size, and the number of mip levels', function () {
            const texture = new Texture(device, { format: PIXELFORMAT_RGBA8, width: 16, height: 16 });
            expect(texture.numLevels).to.equal(5);
            texture.resize(64, 32);
            expect(texture.width).to.equal(64);
            expect(texture.height).to.equal(32);
            expect(texture.numLevels).to.equal(7);
            texture.destroy();
        });
    });
});
