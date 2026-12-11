import { Debug } from '../../core/debug.js';
import { PIXELFORMAT_RGB565, PIXELFORMAT_RGBA4 } from '../../platform/graphics/constants.js';
import { WASMMODULE_BASIS } from '../constants.js';
import { WasmModule } from '../wasm-module.js';
import { BasisWorker } from './basis-worker.js';

/**
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 */

// get the list of the device's supported compression formats
const getCompressionFormats = (device) => {
    return {
        astc: !!device.extCompressedTextureASTC,
        atc: !!device.extCompressedTextureATC,
        dxt: !!device.extCompressedTextureS3TC,
        etc1: !!device.extCompressedTextureETC1,
        etc2: !!device.extCompressedTextureETC,
        pvr: !!device.extCompressedTexturePVRTC
    };
};

// the url of a worker running the transcoder script, followed by the worker code
const createWorkerUrl = (source) => {
    const code = [
        '/* basis */',
        source,
        '',
        `(${BasisWorker.toString()})()\n\n`
    ].join('\n');
    return URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
};

// queue of transcode jobs and clients ready to run them
class BasisQueue {
    constructor() {
        this.callbacks = {};
        this.queue = [];
        this.clients = [];
    }

    enqueueJob(url, data, callback, options) {
        // requests for the same URL share a transcode only when their options match, as those
        // include the capabilities of the device, which select the output format
        const key = `${url}|${JSON.stringify(options)}`;

        if (this.callbacks.hasOwnProperty(key)) {
            // duplicate request
            this.callbacks[key].push(callback);
        } else {
            // new request
            this.callbacks[key] = [callback];

            const job = {
                key: key,
                url: url,
                data: data,
                options: options
            };

            if (this.clients.length > 0) {
                this.clients.shift().run(job);
            } else {
                this.queue.push(job);
            }
        }
    }

    enqueueClient(client) {
        if (this.queue.length > 0) {
            client.run(this.queue.shift());
        } else {
            this.clients.push(client);
        }
    }

    // fail the jobs waiting for a client
    fail(err) {
        const jobs = this.queue;
        this.queue = [];
        for (const job of jobs) {
            this.handleResponse(job.key, err, null);
        }
    }

    handleResponse(key, err, data) {
        const callback = this.callbacks[key];

        if (err) {
            for (let i = 0; i < callback.length; ++i) {
                (callback[i])(err);
            }
        } else {
            // (re)create typed array from the returned array buffers. cubemap levels are
            // arrays of six face buffers, all other levels are a single image buffer.
            const TypedArray = (data.format === PIXELFORMAT_RGB565 || data.format === PIXELFORMAT_RGBA4) ?
                Uint16Array : Uint8Array;
            data.levels = data.levels.map((level) => {
                return Array.isArray(level) ?
                    level.map(face => new TypedArray(face)) :
                    new TypedArray(level);
            });

            for (let i = 0; i < callback.length; ++i) {
                (callback[i])(null, data);
            }
        }
        delete this.callbacks[key];
    }
}

// client interface to a basis transcoder instance running on a web worker
class BasisClient {
    constructor(queue, config, eager) {
        this.queue = queue;
        this.worker = new Worker(config.workerUrl);
        this.worker.addEventListener('message', (message) => {
            const data = message.data;
            this.queue.handleResponse(data.key, data.err, data.data);
            if (!this.eager) {
                this.queue.enqueueClient(this);
            }
        });

        // a worker whose init message fails is terminated, as the caller never gets the client
        try {
            this.worker.postMessage({ type: 'init', config: config });
        } catch (err) {
            this.worker.terminate();
            throw err;
        }

        // an eager client will enqueue itself while a job is running. a
        // non-eager client will only enqueue itself once the current job
        // has finished running.
        this.eager = eager;
    }

    run(job) {
        const transfer = [];
        if (job.data instanceof ArrayBuffer) {
            transfer.push(job.data);
        }
        this.worker.postMessage({
            type: 'transcode',
            key: job.key,
            url: job.url,
            format: job.format,
            data: job.data,
            options: job.options
        }, transfer);
        if (this.eager) {
            this.queue.enqueueClient(this);
        }
    }
}

// defaults
const defaultNumWorkers = 1;
const defaultRgbPriority = ['etc2', 'etc1', 'astc', 'dxt', 'pvr', 'atc'];
const defaultRgbaPriority = ['astc', 'dxt', 'etc2', 'pvr', 'atc'];

// global state
const queue = new BasisQueue();

// whether the transcoder is loading, or its workers are running
let started = false;

// load the transcoder configured with WasmModule, and start its workers, which take the queued
// jobs. When the transcoder fails to load or its workers fail to start, the waiting jobs fail, and
// the next transcode tries again
const startWorkers = () => {
    started = true;
    WasmModule.getInstance(WASMMODULE_BASIS, ({ source, module }) => {
        const config = WasmModule.getConfig(WASMMODULE_BASIS) ?? {};
        const numWorkers = Math.max(1, Math.min(16, config.numWorkers || defaultNumWorkers));
        const eagerWorkers = numWorkers === 1 || (config.eagerWorkers ?? true);

        // a worker can fail to start, for example when a content security policy blocks blob urls,
        // which fails the jobs rather than leaving them waiting. The clients take jobs only once
        // all of them have started
        const clients = [];
        let workerUrl = null;
        try {
            workerUrl = createWorkerUrl(source);
            const clientConfig = {
                workerUrl: workerUrl,
                module: module,
                rgbPriority: config.rgbPriority ?? defaultRgbPriority,
                rgbaPriority: config.rgbaPriority ?? defaultRgbaPriority
            };
            for (let i = 0; i < numWorkers; ++i) {
                clients.push(new BasisClient(queue, clientConfig, eagerWorkers));
            }
        } catch (err) {
            clients.forEach(client => client.worker.terminate());
            if (workerUrl) {
                URL.revokeObjectURL(workerUrl);
            }
            started = false;
            queue.fail(`Failed to start the Basis transcoder workers: ${err?.message ?? err}`);
            return;
        }
        clients.forEach(client => queue.enqueueClient(client));
    }, (err) => {
        started = false;
        queue.fail(`Failed to load the Basis transcoder: ${err}`);
    });
};

/**
 * Enqueue a blob of basis data for transcoding. The first call loads the transcoder configured
 * with {@link WasmModule}, unless it has already been loaded.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @param {string} url - URL of the basis file.
 * @param {object} data - The file data to transcode.
 * @param {Function} callback - Callback function to receive transcode result.
 * @param {object} [options] - Options structure
 * @param {boolean} [options.isGGGR] - Indicates this is a GGGR swizzled texture. Under some
 * circumstances the texture will be unswizzled during transcoding.
 * @param {boolean} [options.isKTX2] - Indicates the image is KTX2 format. Otherwise
 * basis format is assumed.
 * @param {boolean} [options.isCubemap] - Indicates the image contains six cubemap faces. Only
 * supported for KTX2 files.
 * @returns {boolean} True if the transcoder is configured. Otherwise the data is not transcoded,
 * and the callback is not called.
 * @ignore
 */
function basisTranscode(device, url, data, callback, options) {
    if (!started && !WasmModule.getConfig(WASMMODULE_BASIS)) {
        return false;
    }

    // the capabilities of the device the texture is transcoded for, collected for each job, as
    // textures can be loaded for multiple devices, for example WebGPU and WebGL
    const deviceDetails = {
        formats: getCompressionFormats(device),

        // WebGPU has no 16-bit uncompressed formats, and requires the dimensions of compressed
        // textures to be multiples of the block size, unless it supports unaligned ones
        webgpu: device.isWebGPU,
        unalignedCompression: !!device.extCompressedTextureUnaligned
    };

    queue.enqueueJob(url, data, callback, {
        deviceDetails: deviceDetails,
        isGGGR: !!options?.isGGGR,
        isKTX2: !!options?.isKTX2,
        isCubemap: !!options?.isCubemap
    });

    // started once the job is queued, so that a load failing straight away fails the job
    if (!started) {
        startWorkers();
    }

    return true;
}

/**
 * Configures the Basis transcoder with {@link WasmModule}, merging the config into the one it has,
 * such as the urls of an Editor project, and loads it, unless the config sets lazyInit.
 *
 * @param {object} [config] - The Basis transcoder configuration, as {@link WasmModule.setConfig}
 * takes it, and lazyInit.
 * @deprecated Use WasmModule.setConfig(WASMMODULE_BASIS, config) instead, and
 * WasmModule.getInstance(WASMMODULE_BASIS, callback) to load the transcoder before it is first
 * needed.
 * @ignore
 */
function basisInitialize(config) {
    Debug.deprecated('basisInitialize is deprecated. Configure the Basis transcoder with WasmModule.setConfig(WASMMODULE_BASIS, config), which takes all of its options, and call WasmModule.getInstance(WASMMODULE_BASIS, callback) to load it before it is first needed.');
    if (config) {
        const { lazyInit, ...options } = config;
        WasmModule.setConfig(WASMMODULE_BASIS, { ...WasmModule.getConfig(WASMMODULE_BASIS), ...options });
        if (lazyInit) {
            return;
        }
    }

    // load it now, once the config has a url, which an Editor project can set later
    const loaded = WasmModule.getConfig(WASMMODULE_BASIS);
    if (loaded?.glueUrl || loaded?.fallbackUrl) {
        WasmModule.getInstance(WASMMODULE_BASIS, () => {}, () => {});
    }
}

export {
    basisInitialize,
    basisTranscode
};
