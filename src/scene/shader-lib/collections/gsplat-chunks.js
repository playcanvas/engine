import { gsplatChunks as gsplatChunksGlsl } from '../glsl/collections/gsplat-chunks-glsl.js';
import { gsplatChunks as gsplatChunksWgsl } from '../wgsl/collections/gsplat-chunks-wgsl.js';

/**
 * @import { ShaderChunkCollection } from '../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The Gaussian splat chunks that `#chunks/gsplat` resolves to when no platform package condition
 * is set: both GLSL and WGSL, so that they work on either device. A bundler that sets
 * `playcanvas-webgl` or `playcanvas-webgpu` resolves `#chunks/gsplat` to the collection of that
 * language instead, and the other language is left out of the bundle.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const gsplatChunks = [...gsplatChunksGlsl, ...gsplatChunksWgsl];
