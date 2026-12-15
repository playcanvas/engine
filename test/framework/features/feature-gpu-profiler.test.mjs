import { expect } from 'chai';

import { MiniStats } from '../../../src/extras/mini-stats/mini-stats.js';
import { FEATURE_GPU_PROFILER } from '../../../src/framework/features/constants.js';
import { featureAll } from '../../../src/framework/features/feature-all.js';
import { featureGpuProfiler } from '../../../src/framework/features/feature-gpu-profiler.js';
import { createGpuProfiler } from '../../../src/platform/graphics/device-gpu-profiler.js';
import { WebglGpuProfiler } from '../../../src/platform/graphics/webgl/webgl-gpu-profiler.js';
import { WebgpuGpuProfiler } from '../../../src/platform/graphics/webgpu/webgpu-gpu-profiler.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { installFeatures } from '../../../src/scene/features/install-features.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

// a device of each platform, enough to create its profiler, without the queries the profilers
// use where the device supports them
const webgpuDevice = () => ({ isWebGPU: true, supportsTimestampQuery: false, features: new Set(), featureNames: new Set(), gpuProfiler: null });
const webglDevice = () => ({ isWebGL2: true, extDisjointTimerQuery: null, features: new Set(), featureNames: new Set(), gpuProfiler: null });

describe('GPU profiler feature', function () {

    let app;

    beforeEach(function () {
        jsdomSetup();
    });

    afterEach(function () {
        app?.destroy();
        app = null;
        jsdomTeardown();
    });

    it('is part of featureAll', function () {
        expect(featureAll.requires).to.include(featureGpuProfiler);
    });

    it('leaves the device without a profiler when not listed', function () {
        app = createApp({ appOptions: { features: [] } });

        expect(hasFeature(app.graphicsDevice, FEATURE_GPU_PROFILER)).to.equal(false);
        expect(app.graphicsDevice.gpuProfiler).to.equal(null);
        expect(app.stats.gpu.size).to.equal(0);
        expect(app.stats.gpuFrameTime).to.equal(undefined);

        // frames render without it
        app.start();
        app.tick(0);
        app.tick(16);
    });

    it('creates the profiler of the device it is installed on', function () {
        for (const [device, type] of [[webgpuDevice(), WebgpuGpuProfiler], [webglDevice(), WebglGpuProfiler]]) {
            installFeatures({ graphicsDevice: device }, [featureGpuProfiler]);
            expect(device.gpuProfiler).to.be.an.instanceof(type);
            device.gpuProfiler.destroy();
        }
    });

    it('creates no profiler on a device without one, such as the null device', function () {
        expect(createGpuProfiler({})).to.equal(null);

        app = createApp({ appOptions: { features: [featureGpuProfiler] } });
        expect(hasFeature(app.graphicsDevice, FEATURE_GPU_PROFILER)).to.equal(true);
        if (!app.graphicsDevice.isWebGPU) {
            expect(app.graphicsDevice.gpuProfiler).to.equal(null);
        }
    });

    it('shares one profiler between the applications on a device, keeping its state', function () {
        const device = webgpuDevice();
        installFeatures({ graphicsDevice: device }, [featureGpuProfiler]);
        const profiler = device.gpuProfiler;
        profiler.enabled = true;

        installFeatures({ graphicsDevice: device }, [featureGpuProfiler]);
        expect(device.gpuProfiler).to.equal(profiler);
        expect(device.gpuProfiler.enabled).to.equal(true);
        profiler.destroy();
    });

    it('reads the pass timings of a profiler created after the application stats', function () {
        app = createApp({ appOptions: { features: [] } });
        const stats = app.stats;
        expect(stats.gpu.size).to.equal(0);

        const profiler = createGpuProfiler(webgpuDevice());
        app.graphicsDevice.gpuProfiler = profiler;
        expect(stats.gpu).to.equal(profiler.passTimings);
        app.graphicsDevice.gpuProfiler = null;
        profiler.destroy();
    });

    it('is installed by MiniStats for its GPU graph', function () {
        app = createApp({ appOptions: { features: [] } });
        expect(hasFeature(app.graphicsDevice, FEATURE_GPU_PROFILER)).to.equal(false);

        const stats = new MiniStats(app);
        expect(hasFeature(app.graphicsDevice, FEATURE_GPU_PROFILER)).to.equal(true);
        stats.destroy();
    });
});
