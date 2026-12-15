import { featureCoreChunks, featureCoreChunksWebgl, featureCoreChunksWebgpu } from '../scene/features/feature-core-chunks.js';
import { AppOptionsBase } from './app-options-base.js';

// The AppOptions of each entry point, which extend the options shared by every entry point with the
// core shader chunks of the devices the entry point supports. The AppOptions of the
// 'playcanvas/webgl' and 'playcanvas/webgpu' entry points, exported by them as AppOptions, do not
// extend the AppOptions of the root entry point, whose core shader chunks follow the platform
// package condition.

/**
 * AppOptions holds configuration settings utilized in the creation of an {@link AppBase} instance.
 * It allows functionality to be included or excluded from the AppBase instance.
 *
 * @category Framework
 */
class AppOptions extends AppOptionsBase {
    /**
     * The core shader chunks, of the platform of the package condition the engine is bundled
     * with, or of both devices without one.
     *
     * @ignore
     */
    platformFeatures = [featureCoreChunks];
}

/**
 * {@link AppOptions} of the 'playcanvas/webgl' entry point, with the core shader chunks of WebGL
 * only.
 *
 * @ignore
 */
class AppOptionsWebgl extends AppOptionsBase {
    platformFeatures = [featureCoreChunksWebgl];
}

/**
 * {@link AppOptions} of the 'playcanvas/webgpu' entry point, with the core shader chunks of WebGPU
 * only.
 *
 * @ignore
 */
class AppOptionsWebgpu extends AppOptionsBase {
    platformFeatures = [featureCoreChunksWebgpu];
}

export { AppOptions, AppOptionsWebgl, AppOptionsWebgpu };
