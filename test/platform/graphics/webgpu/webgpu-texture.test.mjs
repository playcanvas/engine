import { expect } from 'chai';

import {
    ADDRESS_REPEAT, FILTER_LINEAR, FILTER_LINEAR_MIPMAP_LINEAR, FILTER_NEAREST, PIXELFORMAT_R32F,
    PIXELFORMAT_RGBA8, PIXELFORMAT_RGBA16F, PIXELFORMAT_RGBA16U, PIXELFORMAT_RGBA32F
} from '../../../../src/platform/graphics/constants.js';
import { WebgpuTexture } from '../../../../src/platform/graphics/webgpu/webgpu-texture.js';

// WebgpuTexture reads the WebGPU GPUTextureUsage global. The headless test runner has no
// GPUDevice; stub the enum with the spec values.
if (typeof globalThis.GPUTextureUsage === 'undefined') {
    globalThis.GPUTextureUsage = {
        COPY_SRC: 0x01,
        COPY_DST: 0x02,
        TEXTURE_BINDING: 0x04,
        STORAGE_BINDING: 0x08,
        RENDER_ATTACHMENT: 0x10,
        TRANSIENT_ATTACHMENT: 0x20
    };
}

// minimal mock of a WebGPU device - createTexture captures descriptors, and the error scope
// functions satisfy WebgpuDebug.validate / WebgpuDebug.end
const createMockDevice = (created) => {
    return {
        wgpu: {
            createTexture(desc) {
                created.push(desc);
                return {
                    ...desc.size,
                    mipLevelCount: desc.mipLevelCount,
                    createView() {
                        return {};
                    }
                };
            },
            pushErrorScope() {},
            popErrorScope() {
                return Promise.resolve(null);
            }
        }
    };
};

const createMockTexture = (device, overrides = {}) => {
    return {
        name: 'tex',
        format: PIXELFORMAT_RGBA16F,
        width: 8,
        height: 8,
        cubemap: false,
        volume: false,
        array: false,
        arrayLength: 0,
        storage: false,
        numLevels: 1,
        samples: 1,
        device,
        ...overrides
    };
};

describe('WebgpuTexture', function () {

    it('retains the readback owner across context loss but releases it on destruction', function () {
        const device = createMockDevice([]);
        device.deferDestroy = () => {};
        const owner = {};
        const impl = new WebgpuTexture(createMockTexture(device), owner);
        impl.loseContext();
        impl.create(device);
        expect(impl._readback).to.equal(owner);
        impl.destroy(device);
        expect(impl._readback).to.equal(null);
    });

    it('discards native textures, views and samplers when the device is lost', function () {
        const device = createMockDevice([]);
        const impl = new WebgpuTexture(createMockTexture(device));
        const oldTexture = impl.gpuTexture;
        const oldView = impl.view;
        impl.samplers.push({});
        impl.viewCache.set(1, {});

        impl.loseContext();
        expect(impl.gpuTexture).to.equal(null);
        expect(impl.view).to.equal(null);
        expect(impl.samplers).to.have.lengthOf(0);
        expect(impl.viewCache.size).to.equal(0);

        device.wgpu = createMockDevice([]).wgpu;
        impl.create(device);
        expect(impl.gpuTexture).not.to.equal(oldTexture);
        expect(impl.view).not.to.equal(oldView);
    });

    it('defers allocation and uploads during loss until the replacement device is ready', function () {
        const created = [];
        const device = createMockDevice(created);
        device.contextLost = true;
        const texture = createMockTexture(device, { _needsUpload: true, _needsMipmapsUpload: true });
        const impl = new WebgpuTexture(texture);
        let uploads = 0;
        impl.uploadData = () => uploads++;

        impl.uploadImmediate(device, texture);
        expect(created).to.have.lengthOf(0);
        expect(uploads).to.equal(0);
        expect(texture._needsUpload).to.be.true;
        expect(texture._needsMipmapsUpload).to.be.true;

        impl.create(device);
        device.contextLost = false;
        impl.uploadImmediate(device, texture);
        expect(created).to.have.lengthOf(1);
        expect(uploads).to.equal(1);
        expect(texture._needsUpload).to.be.false;
        expect(texture._needsMipmapsUpload).to.be.false;
    });

    it('creates a single-sampled texture by default', function () {
        const created = [];
        const device = createMockDevice(created);
        const impl = new WebgpuTexture(createMockTexture(device));

        expect(created).to.have.lengthOf(1);
        expect(created[0].sampleCount).to.equal(1);
        expect(impl.gpuTexture).to.not.equal(null);
    });

    it('creates a multisampled texture with the expected descriptor', function () {
        const created = [];
        const device = createMockDevice(created);
        const impl = new WebgpuTexture(createMockTexture(device, { name: 'msColor', samples: 4 }));

        expect(created).to.have.lengthOf(1);
        expect(impl.gpuTexture).to.not.equal(null);
        const desc = created[0];
        expect(desc.sampleCount).to.equal(4);
        expect(desc.mipLevelCount).to.equal(1);
        expect(desc.dimension).to.equal('2d');
        expect(desc.size).to.deep.equal({ width: 8, height: 8, depthOrArrayLayers: 1 });

        // RENDER_ATTACHMENT is required for multisampled textures, TEXTURE_BINDING and COPY_*
        // are allowed, STORAGE_BINDING is forbidden
        expect(desc.usage & GPUTextureUsage.RENDER_ATTACHMENT).to.not.equal(0);
        expect(desc.usage & GPUTextureUsage.TEXTURE_BINDING).to.not.equal(0);
        expect(desc.usage & GPUTextureUsage.COPY_SRC).to.not.equal(0);
        expect(desc.usage & GPUTextureUsage.COPY_DST).to.not.equal(0);
        expect(desc.usage & GPUTextureUsage.STORAGE_BINDING).to.equal(0);
    });

    it('creates a multisampled integer texture', function () {
        const created = [];
        const device = createMockDevice(created);
        const impl = new WebgpuTexture(createMockTexture(device, { name: 'msId', format: PIXELFORMAT_RGBA16U, samples: 4 }));

        expect(created).to.have.lengthOf(1);
        expect(impl.gpuTexture).to.not.equal(null);
        expect(created[0].format).to.equal('rgba16uint');
        expect(created[0].sampleCount).to.equal(4);
    });

    describe('#getSampler', function () {

        // returns the descriptor of the sampler created for a texture with mipmaps
        const getSamplerDesc = (minFilter, format = PIXELFORMAT_RGBA8, textureFloatFilterable = true) => {
            const samplers = [];
            const device = createMockDevice([]);
            device.wgpu.createSampler = (desc) => {
                samplers.push(desc);
                return {};
            };
            device.maxTextureAnisotropy = 1;
            device.textureFloatFilterable = textureFloatFilterable;
            const impl = new WebgpuTexture(createMockTexture(device, {
                format,
                numLevels: 4,
                minFilter,
                magFilter: FILTER_LINEAR,
                addressU: ADDRESS_REPEAT,
                addressV: ADDRESS_REPEAT,
                addressW: ADDRESS_REPEAT,
                _anisotropy: 1
            }));
            impl.getSampler(device);
            return samplers[0];
        };

        it('samples only the base level for filters without mipmapping', function () {
            for (const minFilter of [FILTER_NEAREST, FILTER_LINEAR]) {
                const desc = getSamplerDesc(minFilter);
                expect(desc.mipmapFilter).to.equal('nearest');
                expect(desc.lodMaxClamp).to.equal(0.25);
            }
        });

        it('samples all levels for mipmap filters', function () {
            const desc = getSamplerDesc(FILTER_LINEAR_MIPMAP_LINEAR);
            expect(desc.minFilter).to.equal('linear');
            expect(desc.mipmapFilter).to.equal('linear');
            expect(desc.lodMaxClamp).to.equal(undefined);
        });

        it('filters half-float formats without the float32-filterable feature', function () {
            const desc = getSamplerDesc(FILTER_LINEAR_MIPMAP_LINEAR, PIXELFORMAT_RGBA16F, false);
            expect(desc.minFilter).to.equal('linear');
            expect(desc.magFilter).to.equal('linear');
            expect(desc.mipmapFilter).to.equal('linear');
        });

        it('forces nearest filtering on 32-bit float formats without the float32-filterable feature', function () {
            for (const format of [PIXELFORMAT_R32F, PIXELFORMAT_RGBA32F]) {
                const desc = getSamplerDesc(FILTER_LINEAR_MIPMAP_LINEAR, format, false);
                expect(desc.minFilter).to.equal('nearest');
                expect(desc.magFilter).to.equal('nearest');
                expect(desc.mipmapFilter).to.equal('nearest');
            }
        });

        it('filters 32-bit float formats with the float32-filterable feature', function () {
            const desc = getSamplerDesc(FILTER_LINEAR_MIPMAP_LINEAR, PIXELFORMAT_RGBA32F, true);
            expect(desc.minFilter).to.equal('linear');
            expect(desc.magFilter).to.equal('linear');
            expect(desc.mipmapFilter).to.equal('linear');
        });
    });

    describe('#read', function () {
        const readback = { read: () => expect.fail('Invalid texture reads must not record a copy') };
        const makeTexture = options => new WebgpuTexture(createMockTexture(createMockDevice([]), options), readback);
        const expectOutOfRange = async (texture, options, x = 0, y = 0, width = 1, height = 1) => {
            const error = await texture.read(x, y, width, height, options).catch(e => e);
            expect(error).to.be.instanceOf(RangeError);
        };

        it('rejects mip levels outside the allocated chain', async function () {
            const texture = makeTexture({ numLevels: 2 });
            await Promise.all([-1, 0.5, 2, 32].map(mipLevel => expectOutOfRange(texture, { mipLevel })));
        });

        it('checks the entire rectangle against the selected mip dimensions', async function () {
            const texture = makeTexture({ width: 7, height: 5, numLevels: 2 });
            // Mip 1 is 3 x 2. In particular, checking just the origin is not enough.
            await expectOutOfRange(texture, { mipLevel: 1 }, 2, 0, 2, 1);
            await expectOutOfRange(texture, { mipLevel: 1 }, 0, 1, 1, 2);
            await expectOutOfRange(texture, {}, -1, 0);
            await expectOutOfRange(texture, {}, -0.5, 0);
            await expectOutOfRange(texture, {}, 0, Infinity);
            await expectOutOfRange(texture, {}, NaN, 0);
            await expectOutOfRange(texture, { mipLevel: 1 }, 3.25, 0);
            await expectOutOfRange(texture, {}, 0, 0, 1.5, 1);
        });

        it('checks array layers, cubemap faces and mip-relative volume slices', async function () {
            const array = makeTexture({ array: true, arrayLength: 3 });
            const cube = makeTexture({ cubemap: true });
            const volume = makeTexture({ volume: true, depth: 4, numLevels: 2 });
            await expectOutOfRange(array, { layer: 3 });
            await expectOutOfRange(cube, { face: 6 });
            await expectOutOfRange(volume, { mipLevel: 1, slice: 2 });
        });
    });
});
