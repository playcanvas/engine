import { expect } from 'chai';
import sinon from 'sinon';

import { BUFFERUSAGE_COPY_SRC } from '../../../../src/platform/graphics/constants.js';
import { WebgpuBuffer } from '../../../../src/platform/graphics/webgpu/webgpu-buffer.js';
import { WebgpuGraphicsDevice } from '../../../../src/platform/graphics/webgpu/webgpu-graphics-device.js';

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
        device.createBufferImpl = sinon.stub();
        device.createBufferImpl.onFirstCall().returns({ buffer: pending, allocate() {} });
        device.getCommandEncoder = () => ({ copyBufferToBuffer() {} });
        const read = device.readStorageBuffer({ buffer: { size: 4, usage: BUFFERUSAGE_COPY_SRC } }, 0, 4, null, true);
        device.destroyDeviceResources();
        await read;
        expect(pending.unmap.calledBefore(pending.destroy)).to.be.true;
        expect(pending.destroy.calledOnce).to.be.true;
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
