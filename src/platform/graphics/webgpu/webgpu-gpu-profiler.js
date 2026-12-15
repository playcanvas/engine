import { GpuProfiler } from '../gpu-profiler.js';
import { WebgpuQuerySet } from './webgpu-query-set.js';

class WebgpuGpuProfiler extends GpuProfiler {
    device;

    /** @type {number} */
    frameGPUMarkerSlot;

    constructor(device) {
        super();
        this.device = device;

        this.maxCount = 1024;

        this.createQuerySet();
    }

    /**
     * Creates the timestamp queries of the passes, on devices that support them.
     *
     * @private
     */
    createQuerySet() {
        const device = this.device;
        this.timestampQueriesSet = device.supportsTimestampQuery ? new WebgpuQuerySet(device, true, 2 * this.maxCount) : null;
    }

    /**
     * Called when the device is lost. The queries belong to the lost device, which releases them.
     */
    loseContext() {
        super.loseContext();
        this.timestampQueriesSet = null;
    }

    /**
     * Called when the device is restored. The profiler keeps its enabled state, and creates its
     * queries on the new device.
     */
    restoreContext() {
        this.createQuerySet();
    }

    destroy() {
        this.invalidateTimings();
        this.timestampQueriesSet?.destroy();
        this.timestampQueriesSet = null;
    }

    frameStart() {
        this.processEnableRequest();
    }

    frameEnd() {
        if (this._enabled) {
            // schedule command buffer where timestamps are copied to CPU
            this.timestampQueriesSet?.resolve(this.slotCount * 2);
        }
    }

    request() {
        if (this._enabled) {
            // request results
            const renderVersion = this.device.renderVersion;
            this.timestampQueriesSet?.request(this.slotCount, renderVersion).then((results) => {
                // no results are returned when the device is lost
                if (results) {
                    this.report(results.renderVersion, results.timings, results.frameTime);
                }
            });

            super.request(renderVersion);
        }
    }
}

export { WebgpuGpuProfiler };
