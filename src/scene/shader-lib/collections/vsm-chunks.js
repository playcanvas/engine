import { vsmChunksGLSL } from '../glsl/collections/vsm-chunks-glsl.js';
import { vsmChunksWGSL } from '../wgsl/collections/vsm-chunks-wgsl.js';

/**
 * @import { ShaderChunkCollection } from '../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The VSM shadow chunks that `#chunks/vsm` resolves to when no platform package condition is
 * set: both GLSL and WGSL, so that they work on either device. A bundler that sets
 * `playcanvas-webgl` or `playcanvas-webgpu` resolves `#chunks/vsm` to the collection of that
 * language instead, and the other language is left out of the bundle.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const vsmChunks = [vsmChunksGLSL, vsmChunksWGSL];
