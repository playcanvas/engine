import { math } from '../../../core/math/math.js';
import { BUFFERUSAGE_READ, BUFFERUSAGE_COPY_DST } from '../constants.js';

/**
 * @import { WebgpuBuffer } from './webgpu-buffer.js'
 */

/**
 * @typedef {object} ReadbackBatch
 * @property {WebgpuReadback} owner - Owner of the copies in this submission.
 * @property {Map<number, WebgpuBuffer[]>} pool - Pool belonging to this device generation.
 * @property {Promise<GPUError|Error|null>|null} validation - Set once the batch is submitted.
 */

// Four idle buffers per power-of-two size through 1 MiB retain less than 8 MiB per device.
const MAX_BUFFER_SIZE = 1024 * 1024;
const MAX_BUFFERS_PER_SIZE = 4;

// Only this module can borrow buffers. Callers receive independent CPU data.
const acquire = (device, pool, size) => {
    if (size >= 4 && size <= MAX_BUFFER_SIZE) {
        size = math.nextPowerOfTwo(size);
        const buffers = pool.get(size);
        if (buffers?.length) {
            return buffers.pop();
        }
        if (!buffers) {
            pool.set(size, []);
        }
    }

    const buffer = device.createBufferImpl(BUFFERUSAGE_READ | BUFFERUSAGE_COPY_DST);
    buffer.allocate(device, size);
    return buffer;
};

/**
 * Owns staging buffers and tracks the submission of each batch of readback copies.
 * @ignore
 */
class WebgpuReadback {
    /** @type {Map<number, WebgpuBuffer[]>|null} */
    _pool = null;

    /** @type {ReadbackBatch|null} */
    _batch = null;

    constructor(device) {
        /** @private */
        this._device = device;
    }

    destroy() {
        this._batch = null;
        if (this._pool) {
            for (const buffers of this._pool.values()) {
                for (const buffer of buffers) {
                    buffer.destroy(this._device);
                }
            }
            // In-flight reads keep the old pool identity across device restoration.
            this._pool = null;
        }
    }

    /**
     * Scope only submissions containing reads. An invalid command elsewhere in the batch
     * can leave the staging buffer mappable even though none of the copies ran.
     *
     * @param {GPUCommandBuffer[]} commands - The commands to submit.
     * @returns {Promise<GPUError|Error|null>|null} The validation result, or null for batches without reads.
     */
    submit(commands) {
        const gpu = this._device.wgpu;
        const batch = this._batch;
        if (!batch) {
            gpu.queue.submit(commands);
            return null;
        }

        this._batch = null;
        gpu.pushErrorScope('validation');
        let submitted = false;
        try {
            gpu.queue.submit(commands);
            submitted = true;
        } finally {
            // Observe rejections immediately, even if every map in this batch also fails.
            const validation = gpu.popErrorScope().catch(error => error);
            if (submitted) {
                batch.validation = validation;
            }
        }
        return batch.validation;
    }

    /**
     * Record a storage or texture copy. The staging buffer is exclusive to this read until unmap.
     *
     * @template {ArrayBufferView|null} T
     * @param {GPUBuffer|GPUTexelCopyTextureInfo} source - Source buffer or texture region.
     * @param {number} size - Byte count including any row padding.
     * @param {T} data - Optional storage read destination.
     * @param {boolean} immediate - Submit now instead of batching until the end of the frame.
     * @param {number} offset - Source byte offset for a buffer copy.
     * @param {GPUExtent3DDict} [extent] - Extent of a texture copy.
     * @param {number} [bytesPerRow] - Padded row stride of a texture copy.
     * @returns {Promise<T extends ArrayBufferView ? T : Uint8Array>} The copied data.
     */
    read(source, size, data, immediate, offset, extent, bytesPerRow) {
        const device = this._device;
        const encoder = device.getCommandEncoder();
        const pool = this._pool ??= new Map();
        const staging = acquire(device, pool, size);
        const buffer = staging.buffer;
        let recorded = false;
        try {
            if (extent) {
                encoder.copyTextureToBuffer(source, { buffer, bytesPerRow, rowsPerImage: extent.height }, extent);
            } else {
                encoder.copyBufferToBuffer(source, offset, buffer, 0, size);
            }
            recorded = true;
        } finally {
            if (!recorded) {
                buffer.destroy();
            }
        }

        const batch = this._batch ??= { owner: this, pool, validation: null };
        return WebgpuReadback.map(device, staging, size, data, immediate, batch);
    }

    /**
     * Only the original device generation can submit or recycle these buffers.
     * @private
     */
    static isCurrent(batch, gpu, device) {
        return (!batch || batch.owner._pool === batch.pool) && gpu === device.wgpu && !device.isContextLost?.();
    }

    // Legacy direct reads own their staging buffer and have no recorded batch or pool.
    static async map(device, staging, size, data, immediate, batch = /** @type {ReadbackBatch|null} */ (null)) {
        const gpu = device.wgpu;
        const pool = batch?.pool;
        const buffer = staging.buffer;
        let copied = false;
        try {
            if (immediate) {
                device.submit();
            } else {
                // Give frameEnd a chance to submit all pending copies together.
                await new Promise((resolve) => {
                    setTimeout(resolve);
                });
                if (!WebgpuReadback.isCurrent(batch, gpu, device)) {
                    throw new DOMException('Device lost during readback', 'AbortError');
                }
                if (batch && batch.owner._batch === batch) {
                    device.submit();
                }
            }

            // Let mapping overlap validation. Preserve the native mapping error on cancellation.
            await buffer.mapAsync(GPUMapMode.READ, 0, size);
            if (batch && !batch.validation) {
                throw new DOMException('Readback was not submitted', 'OperationError');
            }
            const error = batch && await batch.validation;
            // Device loss can detach a successful mapping while queue validation is pending,
            // even before the device's loss notification reaches the engine.
            if (batch && (!WebgpuReadback.isCurrent(batch, gpu, device) || buffer.mapState === 'unmapped')) {
                throw new DOMException('Device lost during readback', 'AbortError');
            }
            if (error) {
                throw new DOMException(error.message, 'OperationError');
            }

            data ??= new Uint8Array(size);
            const srcType = data.constructor;
            data.set(new srcType(buffer.getMappedRange(0, size)));
            copied = true;
            return data;
        } finally {
            buffer.unmap();
            if (!pool) {
                staging.destroy(device);
            } else {
                const buffers = pool.get(buffer.size);
                const current = WebgpuReadback.isCurrent(batch, gpu, device);
                if (copied && current && buffers && buffers.length < MAX_BUFFERS_PER_SIZE) {
                    buffers.push(staging);
                } else {
                    // No further submissions are needed to release an exclusive readback.
                    buffer.destroy();
                }
            }
        }
    }
}

export { WebgpuReadback };
