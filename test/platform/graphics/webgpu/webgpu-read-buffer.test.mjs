import { expect } from 'chai';
import sinon from 'sinon';

import { BUFFERUSAGE_COPY_DST, BUFFERUSAGE_COPY_SRC } from '../../../../src/platform/graphics/constants.js';
import { StorageBuffer } from '../../../../src/platform/graphics/storage-buffer.js';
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
});

describe('WebGPU readback staging buffers', function () {
    let device;
    let source;

    beforeEach(function () {
        if (getTestDeviceType() !== 'webgpu') {
            this.skip();
        }
        device = createGraphicsDevice({ width: 8, height: 8 });
        source = new StorageBuffer(device, 256, BUFFERUSAGE_COPY_SRC | BUFFERUSAGE_COPY_DST);
    });

    afterEach(function () {
        sinon.restore();
        source?.destroy();
        device?.destroy();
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
        if (executesGpuWork) {
            expect([a[0], b[0]]).to.deep.equal([222, 111]);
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
