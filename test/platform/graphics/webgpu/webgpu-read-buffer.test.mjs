import { expect } from 'chai';
import sinon from 'sinon';

import {
    BUFFERUSAGE_COPY_DST, BUFFERUSAGE_COPY_SRC, BUFFERUSAGE_READ,
    PIXELFORMAT_DEPTH, PIXELFORMAT_DEPTH16, PIXELFORMAT_DEPTHSTENCIL, PIXELFORMAT_RGBA8
} from '../../../../src/platform/graphics/constants.js';
import { StorageBuffer } from '../../../../src/platform/graphics/storage-buffer.js';
import { Texture } from '../../../../src/platform/graphics/texture.js';
import { WebgpuBuffer } from '../../../../src/platform/graphics/webgpu/webgpu-buffer.js';
import { WebgpuGraphicsDevice } from '../../../../src/platform/graphics/webgpu/webgpu-graphics-device.js';
import { createGraphicsDevice, getTestDeviceType } from '../../../device.mjs';

// Dawn's null backend validates commands but does not execute the copies.
const executesGpuWork = !!process.env.PC_WEBGPU_BACKEND && process.env.PC_WEBGPU_BACKEND !== 'null';

describe('WebGPU buffer readback', function () {
    const originalMapMode = globalThis.GPUMapMode;

    before(function () {
        globalThis.GPUMapMode = { READ: 1 };
    });

    after(function () {
        if (originalMapMode === undefined) {
            delete globalThis.GPUMapMode;
        } else {
            globalThis.GPUMapMode = originalMapMode;
        }
    });

    it('copies a mapped result into the caller array and releases the staging buffer', async function () {
        const source = new Uint32Array([3, 5]);
        const destination = new Uint32Array(2);
        const buffer = {
            mapAsync: sinon.stub().resolves(),
            getMappedRange: sinon.stub().returns(source.buffer),
            unmap: sinon.spy()
        };
        const staging = { buffer, destroy: sinon.spy() };
        const device = { submit: sinon.spy() };
        const result = await WebgpuGraphicsDevice.prototype.readBuffer.call(device, staging, 8, destination, true);
        expect(result).to.equal(destination);
        expect([...result]).to.deep.equal([3, 5]);
        expect(device.submit.calledBefore(buffer.mapAsync)).to.be.true;
        expect(buffer.unmap.calledOnce).to.be.true;
        expect(staging.destroy.calledOnceWithExactly(device)).to.be.true;
    });

    for (const name of ['AbortError', 'OperationError']) {
        it(`preserves ${name} before the device-lost event and releases the staging buffer`, async function () {
            const error = new DOMException('Mapping failed', name);
            const buffer = { mapAsync: sinon.stub().rejects(error), unmap: sinon.spy() };
            const staging = { buffer, destroy: sinon.spy() };
            const device = { contextLost: false };
            let rejection;
            try {
                await WebgpuGraphicsDevice.prototype.readBuffer.call(device, staging, 8);
            } catch (error) {
                rejection = error;
            }
            expect(rejection).to.equal(error);
            expect(buffer.unmap.calledOnce).to.be.true;
            expect(staging.destroy.calledOnceWithExactly(device)).to.be.true;
        });
    }

    it('destroys a pending readback buffer even when its cleanup runs after device destruction', async function () {
        const device = new WebgpuGraphicsDevice({ width: 1, height: 1 });
        const error = new DOMException('Device destroyed', 'AbortError');
        let rejectMapping;
        const buffer = {
            mapAsync: () => new Promise((resolve, reject) => {
                rejectMapping = reject;
            }),
            unmap: sinon.spy(),
            destroy: sinon.spy()
        };
        const staging = new WebgpuBuffer();
        staging.buffer = buffer;
        device.wgpu = { destroy: () => rejectMapping(error) };

        const result = device.readBuffer(staging, 4, null, true).catch(error => error);
        device.destroy();

        expect(await result).to.equal(error);
        expect(buffer.unmap.calledOnce).to.be.true;
        expect(buffer.destroy.calledOnce).to.be.true;
        expect(device._deferredDestroys).to.be.empty;
    });

    it('rejects and cleans up when copying the mapped result fails', async function () {
        const error = new Error('Mapped range unavailable');
        const buffer = {
            mapAsync: sinon.stub().resolves(),
            getMappedRange: sinon.stub().throws(error),
            unmap: sinon.spy()
        };
        const staging = { buffer, destroy: sinon.spy() };
        let rejection;
        try {
            await WebgpuGraphicsDevice.prototype.readBuffer.call({}, staging, 8);
        } catch (error) {
            rejection = error;
        }
        expect(rejection).to.equal(error);
        expect(buffer.unmap.calledOnce).to.be.true;
        expect(staging.destroy.calledOnce).to.be.true;
    });

    it('keeps a late mapping out of the pool after device resources are recreated', async function () {
        const device = new WebgpuGraphicsDevice({ width: 1, height: 1 });
        device.wgpu = {
            queue: { submit() {} },
            pushErrorScope() {},
            popErrorScope: () => Promise.resolve(null),
            destroy() {}
        };
        device.dynamicBuffers = { submit() {}, onCommandBuffersSubmitted() {}, destroy() {} };
        device.addCommandBuffer({});
        const pending = {
            size: 4,
            mapAsync: sinon.stub().resolves(),
            getMappedRange: () => new ArrayBuffer(4),
            unmap: sinon.spy(),
            destroy: sinon.spy()
        };
        const replacement = { size: 4, destroy: sinon.spy() };
        device.createBufferImpl = sinon.stub();
        device.createBufferImpl.onFirstCall().returns({ buffer: pending, allocate() {} });
        device.createBufferImpl.onSecondCall().returns({ buffer: replacement, allocate() {} });
        device.getCommandEncoder = () => ({ copyBufferToBuffer() {} });
        const read = device.readStorageBuffer({ buffer: { size: 4, usage: BUFFERUSAGE_COPY_SRC } }, 0, 4, null, true);
        device.destroyDeviceResources();
        const fresh = device.getReadbackBuffer(4);
        await read;
        expect(pending.unmap.calledBefore(pending.destroy)).to.be.true;
        expect(pending.destroy.calledOnce).to.be.true;
        fresh.buffer.destroy();
        device.destroy();
    });

    it('discards the borrowed buffer when recording the copy throws', function () {
        const device = new WebgpuGraphicsDevice({ width: 1, height: 1 });
        const error = new TypeError('Invalid copy source');
        const buffer = { destroy: sinon.spy() };
        device.createBufferImpl = () => ({ buffer, allocate() {} });
        device.getCommandEncoder = () => ({ copyBufferToBuffer: sinon.stub().throws(error) });
        expect(() => device.readStorageBuffer({ buffer: { size: 4, usage: BUFFERUSAGE_COPY_SRC } }, 0, 4)).to.throw(error);
        expect(buffer.destroy.calledOnce).to.be.true;
        device.destroy();
    });

    it('propagates the mapping error and never lends the failed buffer again', async function () {
        const device = new WebgpuGraphicsDevice({ width: 1, height: 1 });
        const error = new DOMException('Mapping canceled', 'AbortError');
        const buffer = { size: 4, mapAsync: sinon.stub().rejects(error), unmap: sinon.spy(), destroy: sinon.spy() };
        device.createBufferImpl = () => ({ buffer, allocate() {} });
        device.getCommandEncoder = () => ({ copyBufferToBuffer() {} });
        const result = await device.readStorageBuffer({ buffer: { size: 4, usage: BUFFERUSAGE_COPY_SRC } }, 0, 4, null, true).catch(e => e);
        expect(result).to.equal(error);
        expect(buffer.unmap.calledBefore(buffer.destroy)).to.be.true;
        expect(buffer.destroy.calledOnce).to.be.true;
        device.destroy();
    });
});

describe('WebGPU readback staging buffers', function () {
    let device;
    let source;
    let create;

    beforeEach(function () {
        if (getTestDeviceType() !== 'webgpu') {
            this.skip();
        }
        device = createGraphicsDevice({ width: 8, height: 8 });
        source = new StorageBuffer(device, 256, BUFFERUSAGE_COPY_SRC | BUFFERUSAGE_COPY_DST);
        create = sinon.spy(device, 'createBufferImpl');
    });

    afterEach(function () {
        sinon.restore();
        source?.destroy();
        device?.destroy();
    });

    const allocations = () => create.withArgs(BUFFERUSAGE_READ | BUFFERUSAGE_COPY_DST).callCount;

    it('reuses a size class but copies only the requested bytes and preserves earlier results', async function () {
        source.write(0, new Uint32Array([1, 2, 3, 4]));
        const first = await source.read(0, 16, new Uint32Array(4), true);
        const next = new Uint32Array(5).fill(99);
        const slice = next.subarray(1, 4);
        expect(await source.read(4, 12, slice, true)).to.equal(slice);
        expect(allocations()).to.equal(1);
        if (executesGpuWork) {
            expect([...first]).to.deep.equal([1, 2, 3, 4]);
            expect([...next]).to.deep.equal([99, 2, 3, 4, 99]);
        }
    });

    it('batches deferred copies and submits them before mapping even outside a frame', async function () {
        source.write(0, new Uint32Array([111, 222]));
        await source.read(0, 4, null, true);
        const version = device.submitVersion;
        const first = source.read(4, 4, new Uint32Array(1));
        const second = source.read(0, 4, new Uint32Array(1));
        expect(device.submitVersion).to.equal(version);
        const [a, b] = await Promise.all([first, second]);
        expect(device.submitVersion).to.equal(version + 1);
        expect(allocations()).to.equal(2);
        if (executesGpuWork) {
            expect([a[0], b[0]]).to.deep.equal([222, 111]);
        }
    });

    it('shares unmapped buffers with texture reads and strips row padding', async function () {
        const pixels = Uint8Array.from({ length: 28 }, (_, i) => i + 1);
        const texture = new Texture(device, { width: 7, height: 1, format: PIXELFORMAT_RGBA8, mipmaps: false, levels: [pixels] });
        texture.upload();
        await source.read(0, 256, null, true);
        const result = await texture.read(0, 0, 7, 1, { immediate: true });
        texture.destroy();
        expect(result.byteLength).to.equal(28);
        expect(allocations()).to.equal(1);
        if (executesGpuWork) {
            expect([...result]).to.deep.equal([...pixels]);
        }
    });

    it('rejects an out-of-bounds texture read before borrowing a previous readback', async function () {
        const pixels = new Uint8Array([21, 53, 81, 255]);
        const texture = new Texture(device, { width: 1, height: 1, format: PIXELFORMAT_RGBA8, mipmaps: false, levels: [pixels] });
        texture.upload();
        try {
            await texture.read(0, 0, 1, 1, { immediate: true });
            const borrow = sinon.spy(device, 'getReadbackBuffer');
            const target = new Uint8Array(4).fill(99);
            const error = await texture.read(1, 0, 1, 1, { immediate: true, data: target }).catch(e => e);
            expect(error).to.be.instanceOf(RangeError);
            expect(borrow.called).to.be.false;
            expect([...target]).to.deep.equal([99, 99, 99, 99]);

            const result = await texture.read(0, 0, 1, 1, { immediate: true });
            expect(allocations()).to.equal(1);
            if (executesGpuWork) {
                expect([...result]).to.deep.equal([...pixels]);
            }
        } finally {
            texture.destroy();
        }
    });

    it('rejects unsupported texture copies before recording any commands', async function () {
        const multi = new Texture(device, { width: 1, height: 1, samples: 4, mipmaps: false, format: PIXELFORMAT_RGBA8 });
        const stencil = new Texture(device, { width: 1, height: 1, mipmaps: false, format: PIXELFORMAT_DEPTHSTENCIL });
        try {
            await source.read(0, 256, null, true);
            const encode = sinon.spy(device, 'getCommandEncoder');
            const target = new Uint8Array(4).fill(55);
            const read = texture => texture.impl.read(0, 0, 1, 1, { immediate: true, data: target }).catch(e => e);
            expect(await read(multi)).to.be.instanceOf(Error);
            expect(await read(stencil)).to.be.instanceOf(Error);
            expect(encode.called).to.be.false;
            expect([...target]).to.deep.equal([55, 55, 55, 55]);
        } finally {
            multi.destroy();
            stencil.destroy();
        }
    });

    it('rejects partial depth copies but allows full depth subresources', async function () {
        const check = async (format) => {
            const texture = new Texture(device, { width: 2, height: 2, format, mipmaps: false });
            try {
                await source.read(0, 256, null, true);
                const failed = await texture.read(0, 0, 1, 1, { immediate: true }).catch(e => e);
                expect(failed).to.be.instanceOf(RangeError);
                const result = await texture.read(0, 0, 2, 2, { immediate: true });
                expect(result.byteLength).to.equal(format === PIXELFORMAT_DEPTH16 ? 8 : 16);
            } finally {
                texture.destroy();
            }
        };
        await check(PIXELFORMAT_DEPTH);
        await check(PIXELFORMAT_DEPTH16);
    });

    it('truncates fractional texture origins before checking the right and bottom edges', async function () {
        const pixels = Uint8Array.from({ length: 16 }, (_, i) => i + 1);
        const texture = new Texture(device, { width: 2, height: 2, format: PIXELFORMAT_RGBA8, mipmaps: false, levels: [pixels] });
        try {
            texture.upload();
            const first = await texture.read(0.5, 0.25, 1, 1, { immediate: true });
            const last = await texture.read(1.25, 1.75, 1, 1, { immediate: true });
            expect(allocations()).to.equal(1);
            if (executesGpuWork) {
                expect([...first]).to.deep.equal([1, 2, 3, 4]);
                expect([...last]).to.deep.equal([13, 14, 15, 16]);
            }
        } finally {
            texture.destroy();
        }
    });

    it('can read the last array layer at a smaller mip level', async function () {
        const pixels = new Uint8Array([62, 61, 63, 255]);
        const texture = new Texture(device, {
            width: 2,
            height: 2,
            arrayLength: 2,
            format: PIXELFORMAT_RGBA8,
            numLevels: 2,
            levels: [[new Uint8Array(16), new Uint8Array(16)], [new Uint8Array(4), pixels]]
        });
        try {
            texture.upload();
            const result = await texture.read(0, 0, 1, 1, { mipLevel: 1, layer: 1, immediate: true });
            expect(result.byteLength).to.equal(4);
            if (executesGpuWork) {
                expect([...result]).to.deep.equal([...pixels]);
            }
        } finally {
            texture.destroy();
        }
    });

    it('keeps a valid deferred copy intact when a texture read in the same batch is invalid', async function () {
        const texture = new Texture(device, { width: 2, height: 2, format: PIXELFORMAT_RGBA8, mipmaps: false });
        try {
            source.write(0, new Uint32Array([42]));
            const pending = source.read(0, 4, new Uint32Array(1));
            const invalid = texture.read(0, 1, 1, 2).catch(e => e);
            device.submit();
            const [result, error] = await Promise.all([pending, invalid]);
            expect(error).to.be.instanceOf(RangeError);
            expect(allocations()).to.equal(1);
            if (executesGpuWork) {
                expect(result[0]).to.equal(42);
            }
        } finally {
            texture.destroy();
        }
    });

    it('does not submit a new encoder after the copy has already been submitted', async function () {
        const result = source.read(0, 4);
        device.submit();
        const version = device.submitVersion;
        device.getCommandEncoder();
        await result;
        expect(device.submitVersion).to.equal(version);
    });

    it('rejects only the reads belonging to a failed queue submission', async function () {
        source.write(0, new Uint32Array([111, 222]));
        await source.read(0, 4, null, true);

        // This command buffer is valid until its resource is destroyed. The queue rejects
        // the entire submission, even though the readback copies are themselves valid.
        const gpu = device.wgpu;
        const buffer = gpu.createBuffer({ size: 4, usage: GPUBufferUsage.COPY_DST });
        const encoder = gpu.createCommandEncoder();
        encoder.clearBuffer(buffer);
        device.addCommandBuffer(encoder.finish());
        buffer.destroy();

        const target = new Uint32Array([99]);
        const failed = Promise.allSettled([source.read(4, 4, target), source.read(0, 4)]);
        device.submit();
        const next = source.read(4, 4, new Uint32Array(1), true);
        const [results, valid] = await Promise.all([failed, next]);
        for (const result of results) {
            expect(result.status).to.equal('rejected');
            expect(result.reason.name).to.equal('OperationError');
        }
        expect(target[0]).to.equal(99);
        if (executesGpuWork) {
            expect(valid[0]).to.equal(222);
        }
    });

    it('rejects invalid storage reads without invalidating valid copies in the same batch', async function () {
        source.write(0, new Uint32Array([111, 222]));
        await source.read(0, 4, null, true);
        const pending = source.read(4, 4, new Uint32Array(1));
        const target = new Uint32Array([99]);
        const ranges = [[256, 4], [0, 260], [-4, 4], [0, -4], [2, 4], [0, 3], [NaN, 4], [0, Infinity]];
        const invalid = ranges.map(([offset, size]) => source.read(offset, size, target).catch(e => e));
        device.submit();
        const [result, ...errors] = await Promise.all([pending, ...invalid]);
        for (const error of errors) {
            expect(error).to.be.instanceOf(RangeError);
        }
        expect(target[0]).to.equal(99);
        expect(allocations()).to.equal(1);
        if (executesGpuWork) {
            expect(result[0]).to.equal(222);
        }
    });

    it('reads the remaining bytes when only an offset is specified', async function () {
        source.write(252, new Uint32Array([42]));
        const result = await source.read(252);
        expect(result.byteLength).to.equal(4);
        if (executesGpuWork) {
            expect(new Uint32Array(result.buffer)[0]).to.equal(42);
        }
    });

    it('rejects a buffer without COPY_SRC before borrowing a staging buffer', async function () {
        const writeOnly = new StorageBuffer(device, 4, BUFFERUSAGE_COPY_DST);
        try {
            await source.read(0, 4, null, true);
            const encode = sinon.spy(device, 'getCommandEncoder');
            const error = await device.readStorageBuffer(writeOnly.impl, 0, 4, null, true).catch(e => e);
            expect(error).to.be.instanceOf(Error);
            expect(encode.called).to.be.false;
        } finally {
            writeOnly.destroy();
        }
    });

    it('releases excess buffers without waiting for another frame', async function () {
        const reads = Array.from({ length: 5 }, () => source.read(0, 4));
        device.submit();
        await Promise.all(reads);
        expect(device._deferredDestroys).to.be.empty;
        await Promise.all(Array.from({ length: 5 }, () => source.read(0, 4, null, true)));
        expect(allocations()).to.equal(6);
    });

    it('does not cache large one-off reads', async function () {
        const size = 1024 * 1024 + 4;
        const large = new StorageBuffer(device, size, BUFFERUSAGE_COPY_SRC);
        await large.read(0, size, null, true);
        await large.read(0, size, null, true);
        expect(allocations()).to.equal(2);
        large.destroy();
    });

    it('does not reuse a buffer after a failed copy to the caller', async function () {
        const error = await source.read(0, 16, new Uint8Array(4), true).catch(e => e);
        expect(error).to.be.instanceOf(RangeError);
        await source.read(0, 16, null, true);
        expect(allocations()).to.equal(2);
    });

    it('rejects a pending deferred read on destruction without submitting it', async function () {
        const read = source.read(0, 4).catch(e => e);
        const version = device.submitVersion;
        source.destroy();
        source = null;
        device.destroy();
        const error = await read;
        expect(error.name).to.equal('AbortError');
        expect(device.submitVersion).to.equal(version);
        device = null;
    });
});
