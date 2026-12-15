import { clusteredLightChunksGLSL } from '../glsl/collections/clustered-light-chunks-glsl.js';
import { clusteredLightChunksWGSL } from '../wgsl/collections/clustered-light-chunks-wgsl.js';

/**
 * @import { ShaderChunkCollection } from '../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The clustered light chunks that `#chunks/clustered-light` resolves to when no platform package condition is
 * set: both GLSL and WGSL, so that they work on either device. A bundler that sets
 * `playcanvas-webgl` or `playcanvas-webgpu` resolves `#chunks/clustered-light` to the collection of that
 * language instead, and the other language is left out of the bundle.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const clusteredLightChunks = [clusteredLightChunksGLSL, clusteredLightChunksWGSL];
