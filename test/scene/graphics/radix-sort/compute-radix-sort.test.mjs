import { expect } from 'chai';
import { restore, spy } from 'sinon';

import { Debug } from '../../../../src/core/debug.js';
import { NullGraphicsDevice } from '../../../../src/platform/graphics/null/null-graphics-device.js';
import { StorageBuffer } from '../../../../src/platform/graphics/storage-buffer.js';
import { RADIX_SORT_ONESWEEP, RADIX_SORT_PORTABLE } from '../../../../src/scene/constants.js';
import { ComputeRadixSort } from '../../../../src/scene/graphics/radix-sort/compute-radix-sort.js';
import { GSplatProjector } from '../../../../src/scene/gsplat-unified/gsplat-projector.js';

// The Null device has no compute or storage buffer backend; stub just enough for the sorters to
// build their pipelines and allocate buffers. Dispatches are no-ops, so only allocation behavior
// is observable here.
const createDevice = () => {
    const device = new NullGraphicsDevice({ width: 16, height: 16 });
    device.supportsCompute = true;
    device.supportsSubgroups = true;
    device.minSubgroupSize = 32;
    device.maxSubgroupSize = 32;
    device.gpuAdapter = { info: { vendor: 'nvidia' } };
    device.limits = { maxComputeWorkgroupsPerDimension: 65535 };
    device.createBufferImpl = () => ({ allocate() {}, destroy() {}, clear() {}, loseContext() {}, restoreContext() {} });
    device.createComputeImpl = () => ({ destroy() {} });
    return device;
};

const backends = [
    { name: 'portable', kind: RADIX_SORT_PORTABLE, partition: 2048 },
    { name: 'OneSweep', kind: RADIX_SORT_ONESWEEP, partition: 3840 }
];

describe('ComputeRadixSort', function () {

    describe('#sort (portable) shader reuse', function () {

        /** @type {NullGraphicsDevice} */
        let device;

        /** @type {ComputeRadixSort} */
        let sorter;

        const count = 1000;

        const radixShaders = () => device.shaders.filter(shader => shader.name.startsWith('RadixSort'));

        const sort = (numBits, initialValues, skipLastPassKeyWrite = false) => {
            const keys = new StorageBuffer(device, count * 4);
            sorter.sort(keys, count, numBits, initialValues, skipLastPassKeyWrite);
            keys.destroy();
        };

        beforeEach(function () {
            device = createDevice();
            sorter = new ComputeRadixSort(device, { kind: RADIX_SORT_PORTABLE });
        });

        afterEach(function () {
            sorter.destroy();
            device.destroy();
        });

        it('builds no shaders when returning to a bit count used before', function () {
            sort(16);
            sort(20);
            const shaders = radixShaders();
            sort(16);
            sort(20);
            sort(16);
            expect(radixShaders()).to.deep.equal(shaders);
        });

        it('builds a histogram and a reorder shader for each pass of the bit count', function () {
            sort(16);
            expect(radixShaders().length).to.equal(8);
            // the 20 bit sort shares the first four passes with the 16 bit sort
            sort(20);
            expect(radixShaders().length).to.equal(10);
        });

        it('builds separate shaders for each sort mode, and reuses them when the mode returns', function () {
            const initialValues = new StorageBuffer(device, count * 4);
            sort(16);
            const indexShaders = radixShaders().length;
            sort(16, initialValues);
            // pass 0 reads the initial values instead of generating indices
            expect(radixShaders().length).to.equal(indexShaders + 1);
            sort(16, initialValues, true);
            // the last pass skips writing keys
            expect(radixShaders().length).to.equal(indexShaders + 2);
            const shaders = radixShaders();
            sort(16);
            sort(16, initialValues);
            sort(16, initialValues, true);
            expect(radixShaders()).to.deep.equal(shaders);
            initialValues.destroy();
        });

        it('destroys the shaders of every bit count and mode used when destroyed', function () {
            const initialValues = new StorageBuffer(device, count * 4);
            sort(20);
            sort(16, initialValues, true);
            sort(16);
            sorter.destroy();
            expect(radixShaders().length).to.equal(0);
            initialValues.destroy();
        });
    });

    backends.forEach(({ name, kind, partition }) => {

        describe(`#sort (${name}) buffer allocation`, function () {

            /** @type {NullGraphicsDevice} */
            let device;

            /** @type {ComputeRadixSort} */
            let sorter;

            const sort = (count) => {
                const keys = new StorageBuffer(device, Math.ceil(count / 4) * 16);
                sorter.sort(keys, count, 16);
                keys.destroy();
            };

            beforeEach(function () {
                device = createDevice();
                sorter = new ComputeRadixSort(device, { kind });
            });

            afterEach(function () {
                sorter.destroy();
                device.destroy();
            });

            it('sizes the result buffers to the element count', function () {
                const count = partition + 256;
                sort(count);
                expect(sorter.sortedIndices.byteSize).to.equal(count * 4);
                expect(sorter.sortedKeys.byteSize).to.equal(count * 4);
                expect(sorter.capacity).to.equal(count);
            });

            it('grows the buffers when the count grows within the same partition', function () {
                const count = partition + 256;
                sort(count);
                sort(count + 256);
                expect(sorter.sortedIndices.byteSize).to.equal((count + 256) * 4);
                expect(sorter.sortedKeys.byteSize).to.equal((count + 256) * 4);
                expect(sorter.capacity).to.equal(count + 256);
            });

            it('keeps the buffers when the count shrinks', function () {
                const count = partition + 256;
                sort(count);
                const indices = sorter.sortedIndices;
                sort(count - 1);
                expect(sorter.sortedIndices).to.equal(indices);
                expect(sorter.capacity).to.equal(count);
            });

            it('releases the result buffers when capacity is raised above the allocation', function () {
                const count = partition + 256;
                sort(count);
                sorter.capacity = count + 1;
                expect(sorter.sortedIndices).to.equal(null);
                expect(sorter.sortedKeys).to.equal(null);
                sort(count);
                expect(sorter.sortedIndices.byteSize).to.equal((count + 1) * 4);
            });

            it('keeps the result buffers when capacity is lowered, and shrinks at the next sort', function () {
                const count = partition * 2 + 256;
                sort(count);
                const indices = sorter.sortedIndices;
                sorter.capacity = partition;
                expect(sorter.sortedIndices).to.equal(indices);
                sort(partition);
                expect(sorter.sortedIndices.byteSize).to.equal(partition * 4);
            });
        });

        describe(`#sort (${name}) destructiveKeys`, function () {

            /** @type {NullGraphicsDevice} */
            let device;

            /** @type {ComputeRadixSort} */
            let sorter;

            const count = 1000;

            beforeEach(function () {
                device = createDevice();
                sorter = new ComputeRadixSort(device, { kind });
            });

            afterEach(function () {
                sorter.destroy();
                device.destroy();
            });

            it('keeps the borrowed keys buffer when switching off destructiveKeys', function () {
                const keys = new StorageBuffer(device, count * 4);
                sorter.sort(keys, count, 16, undefined, false, true);
                sorter.sort(new StorageBuffer(device, count * 4), count, 16);
                expect(device.buffers.has(keys)).to.equal(true);
            });

            it('releases the owned keys buffer when switching to destructiveKeys', function () {
                const keys = new StorageBuffer(device, count * 4);
                sorter.sort(keys, count, 16);
                // an even pass count leaves the sorted keys in the second, sorter-owned key buffer
                const ownedKeys = sorter.sortedKeys;
                sorter.sort(keys, count, 16, undefined, false, true);
                expect(device.buffers.has(ownedKeys)).to.equal(false);
                expect(sorter.sortedKeys).to.equal(keys);
            });
        });
    });

    describe('#sort (OneSweep) keys buffer size', function () {

        /** @type {NullGraphicsDevice} */
        let device;

        /** @type {ComputeRadixSort} */
        let sorter;

        const failedAsserts = () => Debug.assert.getCalls().filter(call => !call.args[0]).map(call => call.args[1]);

        const sortBytes = (byteSize, count) => {
            const keys = new StorageBuffer(device, byteSize);
            sorter.sort(keys, count, 16);
            keys.destroy();
        };

        beforeEach(function () {
            device = createDevice();
            sorter = new ComputeRadixSort(device, { kind: RADIX_SORT_ONESWEEP });
            spy(Debug, 'assert');
        });

        afterEach(function () {
            restore();
            sorter.destroy();
            device.destroy();
        });

        it('accepts buffers of whole vec4s, including a single vec4 for fewer than 4 keys', function () {
            sortBytes(16, 1);
            sortBytes(16, 3);
            sortBytes(32, 5);
            sortBytes(16000, 3999);
            expect(failedAsserts()).to.deep.equal([]);
        });

        it('rejects a buffer below 16 bytes, which fails WebGPU binding validation', function () {
            sortBytes(4, 1);
            expect(failedAsserts()).to.have.lengthOf(1);
        });

        it('rejects a buffer that is not a multiple of 16 bytes, whose tail vec4 is out of bounds', function () {
            sortBytes(20, 5);
            expect(failedAsserts()).to.have.lengthOf(1);
        });
    });

    // OneSweep reads the sort keys as array<vec4<u32>>, so GSplatProjector must size sortKeys to
    // whole vec4s. The Null device has no storage buffer backend: stub it and run `_ensureCapacity`
    // on a minimal projector.
    describe('GSplatProjector sortKeys', function () {

        /** @type {NullGraphicsDevice} */
        let device;

        /** @type {any} */
        let projector;

        const sortKeysBytes = (capacity) => {
            projector._allocatedCacheCount = 0;
            projector._ensureCapacity(capacity);
            return projector.sortKeys.byteSize;
        };

        beforeEach(function () {
            device = createDevice();
            projector = Object.create(GSplatProjector.prototype);
            Object.assign(projector, { device, _userCacheWords: 0, _allocatedCacheCount: 0, _allocatedCacheStride: 0 });
        });

        afterEach(function () {
            projector.projCache?.destroy();
            projector.sortKeys?.destroy();
            device.destroy();
        });

        it('is at least one vec4 when the capacity is below 4', function () {
            expect(sortKeysBytes(1)).to.equal(16);
            expect(sortKeysBytes(3)).to.equal(16);
        });

        it('rounds a capacity that is not a multiple of 4 up to whole vec4s', function () {
            for (const [capacity, bytes] of [[4, 16], [5, 32], [7, 32], [8, 32], [1001, 4016]]) {
                expect(sortKeysBytes(capacity), `capacity ${capacity}`).to.equal(bytes);
            }
        });

        it('holds one key per splat for every small capacity', function () {
            for (let capacity = 1; capacity <= 64; capacity++) {
                const bytes = sortKeysBytes(capacity);
                expect(bytes % 16).to.equal(0);
                expect(bytes).to.be.at.least(capacity * 4);
            }
        });
    });
});
