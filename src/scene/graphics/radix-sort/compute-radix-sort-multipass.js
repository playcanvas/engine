import { Debug, DebugHelper } from '../../../core/debug.js';
import { Vec2 } from '../../../core/math/vec2.js';
import { Compute } from '../../../platform/graphics/compute.js';
import { Shader } from '../../../platform/graphics/shader.js';
import { StorageBuffer } from '../../../platform/graphics/storage-buffer.js';
import { BindGroupFormat, BindStorageBufferFormat, BindUniformBufferFormat } from '../../../platform/graphics/bind-group-format.js';
import { UniformBufferFormat, UniformFormat } from '../../../platform/graphics/uniform-buffer-format.js';
import { BUFFERUSAGE_COPY_SRC, BUFFERUSAGE_COPY_DST, SHADERLANGUAGE_WGSL, SHADERSTAGE_COMPUTE, UNIFORMTYPE_UINT } from '../../../platform/graphics/constants.js';
import { PrefixSumKernel } from '../prefix-sum-kernel.js';
import { radixSort4bitSource } from '../../shader-lib/wgsl/chunks/radix-sort/compute-radix-sort-4bit.js';
import { radixSortReorderSource } from '../../shader-lib/wgsl/chunks/radix-sort/compute-radix-sort-reorder.js';
import { ComputeRadixSortBase } from './compute-radix-sort-base.js';

/**
 * @import { GraphicsDevice } from '../../../platform/graphics/graphics-device.js'
 */

// Workgroup / batching constants. The reorder shader processes ELEMENTS_PER_THREAD
// keys per thread to amortize shared-memory bitmask traffic.
const WORKGROUP_SIZE_X = 16;
const WORKGROUP_SIZE_Y = 16;
const THREADS_PER_WORKGROUP = WORKGROUP_SIZE_X * WORKGROUP_SIZE_Y; // 256
const ELEMENTS_PER_THREAD = 8;
const ELEMENTS_PER_WORKGROUP = THREADS_PER_WORKGROUP * ELEMENTS_PER_THREAD; // 2048

// 4-bit radix: 16 buckets per pass, 8 passes for 32-bit keys. Chosen as the
// portable fallback across all non-subgroup and non-NVIDIA devices after
// benchmarking wider radixes (6-bit, 8-bit shared, 8-bit subgroup variants)
// on Apple M1/M2/M4, NVIDIA, and Android Mali/IMG — 4-bit is the single
// most consistent winner or close-second in every target range.
const BITS_PER_PASS = 4;
const BUCKET_COUNT = 16; // 2 ** BITS_PER_PASS

/**
 * Portable multi-pass 4-bit radix sort implementation (16 buckets per pass). Provides
 * stable sorting of 32-bit unsigned integer keys and returns sorted indices or
 * caller-supplied values. WebGPU only.
 *
 * **Performance characteristics:**
 * - 4 passes for 16-bit keys, 8 passes for 32-bit keys
 * - Each pass processes 4 bits (16 buckets)
 * - Workgroup size: 16x16 = 256 threads, 8 elements per thread = 2048 elements/workgroup
 * - Works on every WebGPU device (no subgroup intrinsics required)
 *
 * **Algorithm (per pass):**
 * 1. **Histogram**: Each thread extracts 4-bit digits from its elements and
 *    contributes to a per-workgroup histogram using shared memory atomics.
 * 2. **Prefix Sum**: Hierarchical Blelloch scan on block histograms to compute
 *    global offsets for each (digit, workgroup) pair.
 * 3. **Ranked Scatter**: Re-reads keys in rounds, computes local ranks using
 *    per-digit 256-bit bitmasks and hardware popcount, then scatters using:
 *    `position = global_prefix[digit][workgroup] + cumulative_local_rank`
 *
 * Based on "Fast 4-way parallel radix sorting on GPUs" algorithm, implemented
 * following [WebGPU-Radix-Sort](https://github.com/kishimisu/WebGPU-Radix-Sort)
 * by kishimisu (MIT License).
 *
 * Selected as the portable fallback across all non-subgroup and non-NVIDIA
 * devices after benchmarking wider radixes (6-bit, 8-bit shared, 8-bit
 * subgroup variants, OneSweep) on Apple M1/M2/M4, NVIDIA, and Android Mali/
 * IMG — 4-bit is the single most consistent winner or close-second in every
 * target range.
 *
 * Not exported as a public class; always accessed through the
 * {@link ComputeRadixSort} facade with `kind: RADIX_SORT_PORTABLE` or
 * `RADIX_SORT_AUTO`.
 *
 * @category Graphics
 * @ignore
 */
class ComputeRadixSortMultipass extends ComputeRadixSortBase {
    /**
     * Number of workgroups actually dispatched for the current sort.
     * Derived from `elementCount` (not `capacity`) so that smaller sorts issue
     * fewer workgroups even when buffers are sized for a larger high-water
     * mark.
     */
    _workgroupCount = 0;

    /**
     * Allocated workgroup capacity (sizes `_blockSums`). Always `>= _workgroupCount`.
     */
    _allocatedWorkgroupCount = 0;

    /**
     * Block sums buffer (BUCKET_COUNT entries per workgroup).
     *
     * @type {StorageBuffer|null}
     */
    _blockSums = null;

    /**
     * Prefix sum kernel for block sums (hierarchical Blelloch scan).
     *
     * @type {PrefixSumKernel|null}
     */
    _prefixSumKernel = null;

    /**
     * Dispatch dimensions.
     */
    _dispatchSize = new Vec2(1, 1);

    /**
     * Cached bind group format for histogram shader.
     *
     * @type {BindGroupFormat|null}
     */
    _histogramBindGroupFormat = null;

    /**
     * Cached bind group format for reorder shader.
     *
     * @type {BindGroupFormat|null}
     */
    _reorderBindGroupFormat = null;

    /**
     * Uniform buffer format for runtime uniforms.
     *
     * @type {UniformBufferFormat|null}
     */
    _uniformBufferFormat = null;

    /**
     * Compute passes for the current sort configuration. Each entry contains {histogramCompute,
     * reorderCompute} for one pass, taken from {@link _computeCache}.
     *
     * @type {Array<{histogramCompute: Compute, reorderCompute: Compute}>}
     */
    _passes = [];

    /**
     * Every compute built so far, keyed by its shader variant (bit offset and first / last pass
     * mode). Kept until {@link destroy}, so switching between key bit counts or sort modes, for
     * example when the element count crosses a threshold, reuses the built shaders instead of
     * compiling them again.
     *
     * @type {Map<string, Compute>}
     */
    _computeCache = new Map();

    /**
     * @param {GraphicsDevice} device - The graphics device (must support compute).
     * @param {boolean} [indirect] - Whether this instance is for indirect dispatch only.
     */
    constructor(device, indirect = false) {
        super(device, indirect);
        // prepareIndirect: one slot, multipass reorder/histogram granularity.
        const info = this._indirectInfo;
        info[0] = 1;
        info[1] = ELEMENTS_PER_WORKGROUP;

        Debug.assert(device.supportsCompute, 'ComputeRadixSortMultipass requires compute shader support (WebGPU)');

        this._uniformBufferFormat = new UniformBufferFormat(device, [
            new UniformFormat('workgroupCount', UNIFORMTYPE_UINT),
            new UniformFormat('elementCount', UNIFORMTYPE_UINT)
        ]);

        const histogramEntries = [
            new BindStorageBufferFormat('input', SHADERSTAGE_COMPUTE, true),
            new BindStorageBufferFormat('block_sums', SHADERSTAGE_COMPUTE, false),
            new BindUniformBufferFormat('uniforms', SHADERSTAGE_COMPUTE)
        ];

        const reorderEntries = [
            new BindStorageBufferFormat('inputKeys', SHADERSTAGE_COMPUTE, true),
            new BindStorageBufferFormat('outputKeys', SHADERSTAGE_COMPUTE, false),
            new BindStorageBufferFormat('prefix_block_sum', SHADERSTAGE_COMPUTE, true),
            new BindStorageBufferFormat('inputValues', SHADERSTAGE_COMPUTE, true),
            new BindStorageBufferFormat('outputValues', SHADERSTAGE_COMPUTE, false),
            new BindUniformBufferFormat('uniforms', SHADERSTAGE_COMPUTE)
        ];

        if (indirect) {
            histogramEntries.push(new BindStorageBufferFormat('sortElementCount', SHADERSTAGE_COMPUTE, true));
            reorderEntries.push(new BindStorageBufferFormat('sortElementCount', SHADERSTAGE_COMPUTE, true));
        }

        this._histogramBindGroupFormat = new BindGroupFormat(device, histogramEntries);
        this._reorderBindGroupFormat = new BindGroupFormat(device, reorderEntries);
    }

    /**
     * Destroys the instance and releases all resources.
     */
    destroy() {
        this._destroyBuffers();

        for (const compute of this._computeCache.values()) {
            compute.destroy();
            compute.shader?.destroy();
        }
        this._computeCache.clear();
        this._passes.length = 0;

        this._histogramBindGroupFormat?.destroy();
        this._reorderBindGroupFormat?.destroy();

        this._histogramBindGroupFormat = null;
        this._reorderBindGroupFormat = null;
        this._uniformBufferFormat = null;

        super.destroy();
    }

    /**
     * Destroys internal buffers (not passes or bind group formats).
     *
     * @private
     */
    _destroyBuffers() {
        this._destroyPingPongBuffers();
        this._blockSums?.destroy();
        this._prefixSumKernel?.destroy();

        this._blockSums = null;
        this._prefixSumKernel = null;
        this._workgroupCount = 0;
        this._allocatedWorkgroupCount = 0;
    }

    /**
     * Radix width in bits. Always 4 for this implementation. Exposed so
     * callers can align key-bit counts to the radix boundary generically
     * across sort backends.
     *
     * @type {number}
     */
    get radixBits() {
        return BITS_PER_PASS;
    }

    /**
     * Selects the compute passes for all bit offsets, building the ones not used before.
     *
     * @param {number} numBits - Number of bits to sort.
     * @param {boolean} hasInitialValues - Whether pass 0 reads from caller-supplied initial values.
     * @param {boolean} skipLastPassKeyWrite - Whether the last pass skips writing keys.
     * @private
     */
    _createPasses(numBits, hasInitialValues, skipLastPassKeyWrite) {
        this._passes.length = 0;
        this._numBits = numBits;
        this._hasInitialValues = hasInitialValues;
        this._skipLastPassKeyWrite = skipLastPassKeyWrite;

        const numPasses = numBits / BITS_PER_PASS;
        const suffix = this._indirect ? '-Indirect' : '';

        for (let pass = 0; pass < numPasses; pass++) {
            const bitOffset = pass * BITS_PER_PASS;
            const isFirstPass = pass === 0 && !hasInitialValues;
            const isLastPass = skipLastPassKeyWrite && pass === numPasses - 1;

            const histogramCompute = this._getCompute(
                `RadixSort4bit-Histogram${suffix}-${bitOffset}`,
                radixSort4bitSource,
                bitOffset,
                false,
                false,
                this._histogramBindGroupFormat
            );

            const reorderCompute = this._getCompute(
                `RadixSort4bit-Reorder${suffix}-${bitOffset}`,
                radixSortReorderSource,
                bitOffset,
                isFirstPass,
                isLastPass,
                this._reorderBindGroupFormat
            );

            this._passes.push({ histogramCompute, reorderCompute });
        }
    }

    /**
     * Allocates or resizes internal buffers and creates passes if needed.
     *
     * @param {number} elementCount - Number of elements to sort.
     * @param {number} numBits - Number of bits to sort.
     * @param {boolean} hasInitialValues - Whether pass 0 reads caller-supplied initial values.
     * @param {boolean} skipLastPassKeyWrite - Whether the last pass skips writing keys.
     * @private
     */
    _allocateBuffers(elementCount, numBits, hasInitialValues, skipLastPassKeyWrite) {
        // Buffer sizing is driven by `capacity` (the high-water mark) to avoid
        // realloc churn when the workload shrinks. Dispatch and scan sizes
        // must track the CURRENT sort's elementCount - otherwise a 1M sort
        // following a 30M sort still dispatches 30M-worth of workgroups and
        // scans over a 30M block_sums array, doing mostly-no-op work but
        // still paying per-workgroup fixed costs.
        const effectiveCount = Math.max(elementCount, this.capacity);
        const allocWorkgroupCount = Math.ceil(effectiveCount / ELEMENTS_PER_WORKGROUP);
        const currentWorkgroupCount = Math.max(1, Math.ceil(elementCount / ELEMENTS_PER_WORKGROUP));

        // The ping-pong buffers hold exactly _allocatedElementCount entries, so any growth of the
        // effective count must reallocate, even within the same workgroup partition. Shrinking only
        // reallocates when a lowered capacity drops the workgroup count, which releases memory
        // without churning on frame-to-frame count changes.
        const buffersNeedRealloc = !this._keys0 ||
            effectiveCount > this._allocatedElementCount ||
            allocWorkgroupCount < this._allocatedWorkgroupCount;

        // Recreate passes when numBits, initial-values mode, or key-write mode changes
        const passesNeedRecreate = numBits !== this._numBits ||
            hasInitialValues !== this._hasInitialValues || skipLastPassKeyWrite !== this._skipLastPassKeyWrite;

        if (buffersNeedRealloc) {

            // Destroy old buffers
            this._destroyBuffers();

            // Store the new capacity
            this._allocatedWorkgroupCount = allocWorkgroupCount;
            this._capacity = effectiveCount;

            const blockSumSize = BUCKET_COUNT * allocWorkgroupCount * 4;

            this._allocatePingPongElementBuffers(effectiveCount);

            // Create block sums buffer (BUCKET_COUNT entries per workgroup)
            this._blockSums = new StorageBuffer(this.device, blockSumSize, BUFFERUSAGE_COPY_SRC | BUFFERUSAGE_COPY_DST);
            DebugHelper.setName(this._blockSums, 'ComputeRadixSortMultipass.blockSums');

            // Create prefix sum kernel (hierarchical Blelloch scan, exclusive).
            // The radix sort reorder shader requires an exclusive scan over
            // the block sums.
            this._prefixSumKernel = new PrefixSumKernel(this.device);
        }

        // Update current working size and dispatch dimensions (must be after
        // _destroyBuffers which resets _workgroupCount)
        this._workgroupCount = currentWorkgroupCount;
        Compute.calcDispatchSize(currentWorkgroupCount, this._dispatchSize, this.device.limits.maxComputeWorkgroupsPerDimension || 65535);

        // Resize prefix kernel to match the CURRENT scan size. The allocated
        // block_sums buffer is larger (sized for capacity), but the scan only
        // needs to operate over the compact range we'll actually populate.
        this._prefixSumKernel.resize(this._blockSums, BUCKET_COUNT * currentWorkgroupCount);

        if (passesNeedRecreate) {
            this._createPasses(numBits, hasInitialValues, skipLastPassKeyWrite);
        }
    }

    /**
     * Returns the compute for a shader variant from {@link _computeCache}, building it on first use.
     *
     * @param {string} name - Shader and compute name.
     * @param {string} source - Shader source.
     * @param {number} currentBit - Current bit offset for this pass.
     * @param {boolean} isFirstPass - Whether this is the first pass (uses GID for indices).
     * @param {boolean} isLastPass - Whether this is the last pass and can skip writing keys.
     * @param {BindGroupFormat} bindGroupFormat - Bind group format.
     * @returns {Compute} The compute.
     * @private
     */
    _getCompute(name, source, currentBit, isFirstPass, isLastPass, bindGroupFormat) {
        const key = `${name}-${isFirstPass ? 1 : 0}${isLastPass ? 1 : 0}`;
        let compute = this._computeCache.get(key);
        if (!compute) {
            const shader = this._createShader(name, source, currentBit, isFirstPass, isLastPass, bindGroupFormat);
            compute = new Compute(this.device, shader, name);
            this._computeCache.set(key, compute);
        }
        return compute;
    }

    /**
     * Creates a shader with constants embedded.
     *
     * @param {string} name - Shader name.
     * @param {string} source - Shader source.
     * @param {number} currentBit - Current bit offset for this pass.
     * @param {boolean} isFirstPass - Whether this is the first pass (uses GID for indices).
     * @param {boolean} isLastPass - Whether this is the last pass and can skip writing keys.
     * @param {BindGroupFormat} bindGroupFormat - Bind group format.
     * @returns {Shader} The created shader.
     * @private
     */
    _createShader(name, source, currentBit, isFirstPass, isLastPass, bindGroupFormat) {
        const cdefines = new Map();
        cdefines.set('{WORKGROUP_SIZE_X}', WORKGROUP_SIZE_X);
        cdefines.set('{WORKGROUP_SIZE_Y}', WORKGROUP_SIZE_Y);
        cdefines.set('{THREADS_PER_WORKGROUP}', THREADS_PER_WORKGROUP);
        cdefines.set('{ELEMENTS_PER_THREAD}', ELEMENTS_PER_THREAD);
        cdefines.set('{CURRENT_BIT}', currentBit);
        cdefines.set('{IS_FIRST_PASS}', isFirstPass ? 1 : 0);
        cdefines.set('{IS_LAST_PASS}', isLastPass ? 1 : 0);
        if (this._indirect) {
            cdefines.set('USE_INDIRECT_SORT', '');
        }

        return new Shader(this.device, {
            name: name,
            shaderLanguage: SHADERLANGUAGE_WGSL,
            cshader: source,
            cdefines: cdefines,
            computeBindGroupFormat: bindGroupFormat,
            computeUniformBufferFormats: { uniforms: this._uniformBufferFormat }
        });
    }

    /**
     * Executes the GPU radix sort using direct dispatch.
     *
     * @param {StorageBuffer} keysBuffer - Input storage buffer containing u32 keys.
     * @param {number} elementCount - Number of elements to sort.
     * @param {number} [numBits] - Number of bits to sort (must be multiple of 4). Defaults to 16.
     * @param {StorageBuffer} [initialValues] - Optional buffer of initial values for pass 0.
     * When provided, the sort produces output values derived from this buffer instead of
     * sequential indices. The buffer is only read, never modified.
     * @param {boolean} [skipLastPassKeyWrite] - When true, the last pass skips writing sorted
     * keys for a small performance gain. Only use when sorted keys are not needed after sorting.
     * @param {boolean} [destructiveKeys] - When true, the sort may overwrite `keysBuffer` after
     * the first pass reads it (saves one internal key buffer). The caller must not read
     * `keysBuffer` after the sort returns.
     * @returns {StorageBuffer} Storage buffer containing sorted indices (or values if
     * initialValues was provided).
     */
    sort(keysBuffer, elementCount, numBits = 16, initialValues, skipLastPassKeyWrite = false, destructiveKeys = false) {
        Debug.assert(numBits % BITS_PER_PASS === 0, `ComputeRadixSortMultipass.sort: numBits must be a multiple of ${BITS_PER_PASS}`);

        return this._execute(keysBuffer, elementCount, numBits, -1, null, initialValues, skipLastPassKeyWrite, destructiveKeys);
    }

    /**
     * Executes the GPU radix sort using indirect dispatch. Only sorts `visibleCount`
     * elements (GPU-written) instead of the full buffer, reducing sort cost proportionally.
     *
     * @param {StorageBuffer} keysBuffer - Input storage buffer containing u32 keys.
     * @param {number} maxElementCount - Maximum number of elements (buffer allocation size).
     * @param {number} numBits - Number of bits to sort (must be multiple of 4).
     * @param {number} sortSlotBase - Base slot index in the device's indirect dispatch buffer.
     * The multipass backend uses exactly 1 slot starting at this index (slotCount from
     * {@link prepareIndirect} is 1).
     * @param {StorageBuffer} sortElementCountBuffer - GPU-written buffer containing visible count.
     * @param {StorageBuffer} [initialValues] - Optional buffer of initial values for pass 0.
     * When provided, the sort produces output values derived from this buffer instead of
     * sequential indices. The buffer is only read, never modified.
     * @param {boolean} [skipLastPassKeyWrite] - When true, the last pass skips writing sorted
     * keys for a small performance gain. Only use when sorted keys are not needed after sorting.
     * @param {boolean} [destructiveKeys] - When true, the sort may overwrite `keysBuffer` after
     * the first pass reads it (saves one internal key buffer). The caller must not read
     * `keysBuffer` after the sort returns.
     * @returns {StorageBuffer} Storage buffer containing sorted values.
     */
    sortIndirect(keysBuffer, maxElementCount, numBits, sortSlotBase, sortElementCountBuffer, initialValues, skipLastPassKeyWrite = false, destructiveKeys = false) {
        Debug.assert(numBits % BITS_PER_PASS === 0, `ComputeRadixSortMultipass.sortIndirect: numBits must be a multiple of ${BITS_PER_PASS}`);

        return this._execute(keysBuffer, maxElementCount, numBits, sortSlotBase, sortElementCountBuffer, initialValues, skipLastPassKeyWrite, destructiveKeys);
    }

    /**
     * Shared execution logic for both direct and indirect radix sort.
     *
     * @param {StorageBuffer} keysBuffer - Input keys buffer.
     * @param {number} elementCount - Number of elements (or max elements for indirect).
     * @param {number} numBits - Number of bits to sort.
     * @param {number} sortSlotBase - Indirect dispatch slot index (-1 for direct).
     * @param {StorageBuffer|null} sortElementCountBuffer - GPU-written element count (null for direct).
     * @param {StorageBuffer} [initialValues] - Optional initial values buffer for pass 0.
     * @param {boolean} [skipLastPassKeyWrite] - When true, the last pass skips writing sorted
     * keys for a small performance gain. Only use when sorted keys are not needed after sorting.
     * @param {boolean} [destructiveKeys] - When true, borrow `keysBuffer` as the second ping-pong
     * key buffer (saves one N×4 allocation). The sort may overwrite `keysBuffer` after pass 0.
     * @returns {StorageBuffer} Storage buffer containing sorted values.
     * @private
     */
    _execute(keysBuffer, elementCount, numBits, sortSlotBase, sortElementCountBuffer, initialValues, skipLastPassKeyWrite = false, destructiveKeys = false) {
        this._elementCount = elementCount;
        const hasInitialValues = !!initialValues;

        this._setDestructiveKeys(destructiveKeys);

        // Allocate buffers and create passes if needed
        this._allocateBuffers(elementCount, numBits, hasInitialValues, skipLastPassKeyWrite);

        // When destructiveKeys, borrow keysBuffer as _keys1 (not owned; not destroyed on realloc).
        if (destructiveKeys) {
            this._keys1 = keysBuffer;
        }

        const device = this.device;
        const numPasses = numBits / BITS_PER_PASS;
        const suffix = this._indirect ? '-Indirect' : '';

        // When initial values are provided, pass 0 reads from that buffer (IS_FIRST_PASS=0).
        // Otherwise pass 0 uses GID as the value (IS_FIRST_PASS=1), ignoring currentValues.
        let currentKeys = keysBuffer;
        let currentValues = initialValues ?? this._values0;
        let nextKeys = this._keys0;
        let nextValues = this._values1;

        for (let pass = 0; pass < numPasses; pass++) {
            const { histogramCompute, reorderCompute } = this._passes[pass];
            const isLastPass = (pass === numPasses - 1);

            // For indirect sort, clear block sums before each pass using clear() which
            // encodes a clearBuffer command into the command encoder. This is critical:
            // write() uses queue.writeBuffer() which executes BEFORE the command buffer,
            // so all clears would happen before any dispatch. clear() executes in-order
            // within the command buffer, ensuring each pass sees zeroed inactive slots.
            if (this._indirect) {
                this._blockSums.clear();
            }

            // Phase 1: Compute per-workgroup histograms
            histogramCompute.setParameter('input', currentKeys);
            histogramCompute.setParameter('block_sums', this._blockSums);
            histogramCompute.setParameter('workgroupCount', this._workgroupCount);
            histogramCompute.setParameter('elementCount', elementCount);

            if (this._indirect) {
                histogramCompute.setParameter('sortElementCount', sortElementCountBuffer);
                histogramCompute.setupIndirectDispatch(sortSlotBase);
            } else {
                histogramCompute.setupDispatch(this._dispatchSize.x, this._dispatchSize.y, 1);
            }
            device.computeDispatch([histogramCompute], `RadixSort4bit-Histogram${suffix}`);

            // Phase 2: Prefix sum on block sums, dispatched once for each pass
            this._prefixSumKernel.dispatch(device, pass);

            // Phase 3: Ranked scatter - recompute local ranks in shared memory and scatter
            reorderCompute.setParameter('inputKeys', currentKeys);
            reorderCompute.setParameter('outputKeys', nextKeys);
            reorderCompute.setParameter('prefix_block_sum', this._blockSums);
            reorderCompute.setParameter('inputValues', currentValues);
            reorderCompute.setParameter('outputValues', nextValues);
            reorderCompute.setParameter('workgroupCount', this._workgroupCount);
            reorderCompute.setParameter('elementCount', elementCount);

            if (this._indirect) {
                reorderCompute.setParameter('sortElementCount', sortElementCountBuffer);
                reorderCompute.setupIndirectDispatch(sortSlotBase);
            } else {
                reorderCompute.setupDispatch(this._dispatchSize.x, this._dispatchSize.y, 1);
            }
            device.computeDispatch([reorderCompute], `RadixSort4bit-Reorder${suffix}`);

            // Swap buffers for next pass (skip on last pass - not needed).
            // Values mirror the keys ping-pong: after pass 0 the caller's
            // initialValues buffer is dropped from the rotation (it is read-only
            // per the API contract), so ping-pong continues between the two
            // internal value buffers. A plain swap would keep initialValues in the
            // rotation, leaving an even-pass-count result in it while sortedIndices
            // (parity over _values0/_values1) returns the wrong, never-written buffer.
            if (!isLastPass) {
                currentKeys = nextKeys;
                nextKeys = (currentKeys === this._keys0) ? this._keys1 : this._keys0;
                currentValues = nextValues;
                nextValues = (currentValues === this._values0) ? this._values1 : this._values0;
            }
        }

        return this.sortedIndices;
    }
}

export { ComputeRadixSortMultipass };
