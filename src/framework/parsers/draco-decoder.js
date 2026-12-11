import { Debug } from '../../core/debug.js';
import { platform } from '../../core/platform.js';
import { WASMMODULE_DRACO } from '../constants.js';
import { WasmModule } from '../wasm-module.js';
import { DracoWorker } from './draco-worker.js';

// JobQueue keeps track of a set of web workers and enqueues jobs
// on them. To keep workload as balanced as possible (but also keep
// workers busy) workers have a maximum of 2 jobs assigned at any
// one time.
class JobQueue {
    constructor() {
        // list of workers with: [[0 jobs], [1 job], [2 jobs]]
        this.workers = [[], [], []];
        this.jobId = 0;
        this.jobQueue = [];
        this.jobCallbacks = new Map();
        this.run = (worker, job) => {
            worker.postMessage({
                type: 'decodeMesh',
                jobId: job.jobId,
                buffer: job.buffer
            }, [job.buffer]);
        };
    }

    // initialize the queue with worker instances
    init(workers) {
        workers.forEach((worker) => {
            const messageHandler = (message) => {
                // browser/web workers deliver a MessageEvent (data on `.data`); Node
                // worker_threads `message` events deliver the posted value directly.
                const data = message.data ?? message;
                const callback = this.jobCallbacks.get(data.jobId);
                if (callback) {
                    callback(data.error, {
                        indices: data.indices,
                        vertices: data.vertices,
                        attributes: data.attributes,
                        stride: data.stride
                    });
                }
                this.jobCallbacks.delete(data.jobId);

                if (this.jobQueue.length > 0) {
                    const job = this.jobQueue.shift();
                    this.run(worker, job);
                } else {
                    const index2 = this.workers[2].indexOf(worker);
                    if (index2 !== -1) {
                        this.workers[2].splice(index2, 1);
                        this.workers[1].push(worker);
                    } else {
                        const index1 = this.workers[1].indexOf(worker);
                        if (index1 !== -1) {
                            this.workers[1].splice(index1, 1);
                            this.workers[0].push(worker);
                        } else {
                            // logical error
                            Debug.error('logical error');
                        }
                    }
                }
            };

            if (platform.environment === 'node') {
                worker.on('message', messageHandler);
            } else {
                worker.addEventListener('message', messageHandler);
            }
        });

        // assign workers to the first queue
        this.workers[0] = workers;

        // run queued up jobs
        while (this.jobQueue.length && (this.workers[0].length || this.workers[1].length)) {
            const job = this.jobQueue.shift();
            if (this.workers[0].length > 0) {
                const worker = this.workers[0].shift();
                this.workers[1].push(worker);
                this.run(worker, job);
            } else {
                const worker = this.workers[1].shift();
                this.workers[2].push(worker);
                this.run(worker, job);
            }
        }
    }

    // mark the queue as failed: notify pending jobs and fail any future ones
    fail(error) {
        this.error = error;
        this.jobQueue.length = 0;
        const callbacks = this.jobCallbacks;
        this.jobCallbacks = new Map();
        callbacks.forEach(callback => callback(error));
    }

    enqueueJob(buffer, callback) {
        if (this.error) {
            callback(this.error);
            return;
        }

        const job = {
            jobId: this.jobId++,
            buffer: buffer
        };
        this.jobCallbacks.set(job.jobId, callback);

        if (this.workers[0].length > 0) {
            const worker = this.workers[0].shift();
            this.workers[1].push(worker);
            this.run(worker, job);
        } else if (this.workers[1].length > 0) {
            const worker = this.workers[1].shift();
            this.workers[2].push(worker);
            this.run(worker, job);
        } else {
            this.jobQueue.push(job);
        }
    }
}

const defaultNumWorkers = 1;

// the queue of the decode jobs and the workers, created by the first decode
let jobQueue = null;

// load the decoder configured with WasmModule, and start the workers of the queue. When the decoder
// fails to load or its workers fail to start, the waiting jobs fail, and the next decode tries again
const startWorkers = (queue) => {
    const fail = (message) => {
        if (jobQueue === queue) {
            jobQueue = null;
        }
        queue.fail(new Error(message));
    };

    WasmModule.getInstance(WASMMODULE_DRACO, ({ source, module }) => {
        const config = WasmModule.getConfig(WASMMODULE_DRACO) ?? {};

        // Node uses worker_threads (no Blob/URL.createObjectURL), passing the worker source as
        // an eval string; the browser builds a blob URL and spawns a web worker from it.
        const isNode = platform.environment === 'node';

        // build worker source
        const workerPort = isNode ? 'require("node:worker_threads").parentPort' : 'self';
        const code = [
            '/* draco */',
            source,
            '/* worker */',
            `(\n${DracoWorker.toString()}\n)(${workerPort})\n\n`
        ].join('\n');
        const numWorkers = Math.max(1, Math.min(16, config.numWorkers || defaultNumWorkers));

        // create worker instances. A worker can fail to start, for example when a content security
        // policy blocks blob urls, which fails the jobs rather than leaving them waiting
        const workers = [];
        let workerUrl = null;
        try {
            workerUrl = isNode ? null : URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
            for (let i = 0; i < numWorkers; ++i) {
                const worker = isNode ? new Worker(code, { eval: true }) : new Worker(workerUrl);
                workers.push(worker);
                worker.postMessage({
                    type: 'init',
                    module: module
                });
            }
        } catch (err) {
            workers.forEach(worker => worker.terminate());
            if (workerUrl) {
                URL.revokeObjectURL(workerUrl);
            }
            fail(`Failed to start the Draco decoder workers: ${err?.message ?? err}`);
            return;
        }
        queue.init(workers);
    }, (err) => {
        fail(`Failed to load the Draco decoder: ${err}`);
    });
};

/**
 * Enqueue a buffer for decoding. The first call loads the decoder configured with
 * {@link WasmModule}, using {@link WASMMODULE_DRACO}, unless it has already been loaded.
 *
 * @param {ArrayBuffer} buffer - The draco data to decode.
 * @param {Function} callback - Callback function to receive decoded result.
 * @returns {boolean} True if the decoder is configured. Otherwise the data is not decoded, and the
 * callback is not called.
 */
const dracoDecode = (buffer, callback) => {
    if (jobQueue) {
        jobQueue.enqueueJob(buffer, callback);
    } else {
        if (!WasmModule.getConfig(WASMMODULE_DRACO)) {
            return false;
        }

        // started once the job is queued, so that a load failing straight away fails the job
        const queue = new JobQueue();
        jobQueue = queue;
        queue.enqueueJob(buffer, callback);
        startWorkers(queue);
    }
    return true;
};

/**
 * Configures the Draco decoder with {@link WasmModule}, merging the config into the one it has,
 * such as the urls of an Editor project, and loads it, unless the config sets lazyInit.
 *
 * @param {object} [config] - The Draco decoder configuration, as {@link WasmModule.setConfig}
 * takes it, with jsUrl for glueUrl, and lazyInit.
 * @deprecated Use WasmModule.setConfig(WASMMODULE_DRACO, config) instead, giving the glue script
 * as glueUrl, and WasmModule.getInstance(WASMMODULE_DRACO, callback) to load the decoder before it
 * is first needed.
 * @ignore
 */
const dracoInitialize = (config) => {
    Debug.deprecated('dracoInitialize is deprecated. Configure the Draco decoder with WasmModule.setConfig(WASMMODULE_DRACO, config), naming the glue script glueUrl rather than jsUrl, and call WasmModule.getInstance(WASMMODULE_DRACO, callback) to load it before it is first needed.');
    if (config) {
        const { jsUrl, lazyInit, ...options } = config;
        if (jsUrl !== undefined && options.glueUrl === undefined) {
            options.glueUrl = jsUrl;
        }
        WasmModule.setConfig(WASMMODULE_DRACO, { ...WasmModule.getConfig(WASMMODULE_DRACO), ...options });
        if (lazyInit) {
            return;
        }
    }

    // load it now, once the config has a url, which an Editor project can set later
    const loaded = WasmModule.getConfig(WASMMODULE_DRACO);
    if (loaded?.glueUrl || loaded?.fallbackUrl) {
        WasmModule.getInstance(WASMMODULE_DRACO, () => {}, () => {});
    }
};

export {
    dracoInitialize,
    dracoDecode
};
