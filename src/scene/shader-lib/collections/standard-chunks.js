import { standardChunksGLSL } from '../glsl/collections/standard-chunks-glsl.js';
import { standardChunksWGSL } from '../wgsl/collections/standard-chunks-wgsl.js';

/**
 * @import { ShaderChunkCollection } from '../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The standard chunks that `#chunks/standard` resolves to when no platform package condition is set: both
 * GLSL and WGSL, so that they work on either device. A bundler that sets `playcanvas-webgl` or
 * `playcanvas-webgpu` resolves `#chunks/standard` to the collection of that language instead, and the
 * other language is left out of the bundle.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const standardChunks = [standardChunksGLSL, standardChunksWGSL];
