import { expect } from 'chai';
import sinon from 'sinon';

import {
    BUFFERUSAGE_COPY_DST, BUFFERUSAGE_COPY_SRC, BUFFERUSAGE_READ,
    PIXELFORMAT_DEPTH, PIXELFORMAT_DEPTH16, PIXELFORMAT_DEPTHSTENCIL, PIXELFORMAT_RGBA8
} from '../../../../src/platform/graphics/constants.js';
import { StorageBuffer } from '../../../../src/platform/graphics/storage-buffer.js';
import { Texture } from '../../../../src/platform/graphics/texture.js';
import { createGraphicsDevice, getTestDeviceType } from '../../../device.mjs';

// Dawn's null backend validates commands but does not execute the copies.
const executesGpuWork = !!process.env.PC_WEBGPU_BACKEND && process.env.PC_WEBGPU_BACKEND !== 'null';

describe('WebGPU readback staging buffers', function () {
    let device;
    let source;
    let createBufferSpy;

    beforeEach(function () {
        if (getTestDeviceType() !== 'webgpu') {
            this.skip();
        }
        device = createGraphicsDevice({ width: 8, height: 8 });
        source = new StorageBuffer(device, 256, BUFFERUSAGE_COPY_SRC | BUFFERUSAGE_COPY_DST);
        createBufferSpy = sinon.spy(device, 'createBufferImpl');
    });

    afterEach(function () {
        sinon.restore();
        source?.destroy();
        device?.destroy();
    });

    const allocations = () => createBufferSpy.withArgs(BUFFERUSAGE_READ | BUFFERUSAGE_COPY_DST).callCount;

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
            const encode = sinon.spy(device, 'getCommandEncoder');
            const target = new Uint8Array(4).fill(99);
            const error = await texture.read(1, 0, 1, 1, { immediate: true, data: target }).catch(e => e);
            expect(error).to.be.instanceOf(RangeError);
            expect(encode.called).to.be.false;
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

        // The readback scope must not hide the queue error from the debug build.
        const report = sinon.stub(console, 'error');
        const target = new Uint32Array([99]);
        const failed = Promise.allSettled([source.read(4, 4, target), source.read(0, 4)]);
        device.submit();
        const next = source.read(4, 4, new Uint32Array(1), true);
        const [results, valid] = await Promise.all([failed, next]);
        for (const result of results) {
            expect(result.status).to.equal('rejected');
            expect(result.reason.name).to.equal('OperationError');
        }
        expect(report.calledOnce).to.be.true;
        expect(report.firstCall.args[0]).to.include('WebGPU Command submission validation error');
        expect(target[0]).to.equal(99);
        if (executesGpuWork) {
            expect(valid[0]).to.equal(222);
        }
    });

    it('rejects both storage and texture reads on an invalid shared encoder', async function () {
        const pixels = new Uint8Array([6, 7, 8, 255]);
        const texture = new Texture(device, { width: 1, height: 1, format: PIXELFORMAT_RGBA8, mipmaps: false, levels: [pixels] });
        try {
            texture.upload();
            source.write(0, new Uint32Array([111, 222]));
            await source.read(0, 4, null, true);
            await texture.read(0, 0, 1, 1, { immediate: true });

            const word = new Uint32Array([99]);
            const color = new Uint8Array(4).fill(99);
            const report = sinon.stub(console, 'error');
            // WebGPU disallows using the same buffer as both source and destination.
            source.copy(source, 0, 4, 4);
            const failed = Promise.allSettled([source.read(4, 4, word), texture.read(0, 0, 1, 1, { data: color })]);
            device.submit();
            for (const result of await failed) {
                expect(result.status).to.equal('rejected');
                expect(result.reason.name).to.equal('OperationError');
            }
            expect(report.calledOnce).to.be.true;
            expect(word[0]).to.equal(99);
            expect([...color]).to.deep.equal([99, 99, 99, 99]);

            const next = await source.read(4, 4, word, true);
            const nextColor = await texture.read(0, 0, 1, 1, { data: color, immediate: true });
            if (executesGpuWork) {
                expect(next[0]).to.equal(222);
                expect([...nextColor]).to.deep.equal([...pixels]);
            }
        } finally {
            texture.destroy();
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
