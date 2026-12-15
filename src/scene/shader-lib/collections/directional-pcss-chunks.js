import { directionalPcssChunksGLSL } from '../glsl/collections/directional-pcss-chunks-glsl.js';
import { directionalPcssChunksWGSL } from '../wgsl/collections/directional-pcss-chunks-wgsl.js';

/**
 * @import { ShaderChunkCollection } from '../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The directional PCSS shadow chunks that `#chunks/directional-pcss` resolves to when no platform package condition is
 * set: both GLSL and WGSL, so that they work on either device. A bundler that sets
 * `playcanvas-webgl` or `playcanvas-webgpu` resolves `#chunks/directional-pcss` to the collection of that
 * language instead, and the other language is left out of the bundle.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const directionalPcssChunks = [directionalPcssChunksGLSL, directionalPcssChunksWGSL];
