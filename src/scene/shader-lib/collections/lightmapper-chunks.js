import { lightmapperChunksGLSL } from '../glsl/collections/lightmapper-chunks-glsl.js';
import { lightmapperChunksWGSL } from '../wgsl/collections/lightmapper-chunks-wgsl.js';

/**
 * @import { ShaderChunkCollection } from '../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The lightmapper chunks that `#chunks/lightmapper` resolves to when no platform package condition is
 * set: both GLSL and WGSL, so that they work on either device. A bundler that sets
 * `playcanvas-webgl` or `playcanvas-webgpu` resolves `#chunks/lightmapper` to the collection of that
 * language instead, and the other language is left out of the bundle.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const lightmapperChunks = [lightmapperChunksGLSL, lightmapperChunksWGSL];
