import { shadowChunksGLSL } from '../glsl/collections/shadow-chunks-glsl.js';
import { shadowChunksWGSL } from '../wgsl/collections/shadow-chunks-wgsl.js';

/**
 * @import { ShaderChunkCollection } from '../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The shadow chunks that `#chunks/shadow` resolves to when no platform package condition is
 * set: both GLSL and WGSL, so that they work on either device. A bundler that sets
 * `playcanvas-webgl` or `playcanvas-webgpu` resolves `#chunks/shadow` to the collection of that
 * language instead, and the other language is left out of the bundle.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const shadowChunks = [shadowChunksGLSL, shadowChunksWGSL];
