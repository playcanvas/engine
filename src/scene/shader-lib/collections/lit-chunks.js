import { litChunksGLSL } from '../glsl/collections/lit-chunks-glsl.js';
import { litChunksWGSL } from '../wgsl/collections/lit-chunks-wgsl.js';

/**
 * @import { ShaderChunkCollection } from '../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The lit chunks that `#chunks/lit` resolves to when no platform package condition is set: both
 * GLSL and WGSL, so that they work on either device. A bundler that sets `playcanvas-webgl` or
 * `playcanvas-webgpu` resolves `#chunks/lit` to the collection of that language instead, and the
 * other language is left out of the bundle.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const litChunks = [litChunksGLSL, litChunksWGSL];
