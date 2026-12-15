import { msdfChunksGLSL } from '../glsl/collections/msdf-chunks-glsl.js';
import { msdfChunksWGSL } from '../wgsl/collections/msdf-chunks-wgsl.js';

/**
 * @import { ShaderChunkCollection } from '../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The MSDF text chunks that `#chunks/msdf` resolves to when no platform package condition is
 * set: both GLSL and WGSL, so that they work on either device. A bundler that sets
 * `playcanvas-webgl` or `playcanvas-webgpu` resolves `#chunks/msdf` to the collection of that
 * language instead, and the other language is left out of the bundle.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const msdfChunks = [msdfChunksGLSL, msdfChunksWGSL];
