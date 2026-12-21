import { backgroundChunksGLSL } from '../glsl/collections/background-chunks-glsl.js';
import { backgroundChunksWGSL } from '../wgsl/collections/background-chunks-wgsl.js';

/**
 * @import { ShaderChunkCollection } from '../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The background chunks that `#chunks/background` resolves to when no platform package condition
 * is set: both GLSL and WGSL, so that they work on either device. A bundler that sets
 * `playcanvas-webgl` or `playcanvas-webgpu` resolves `#chunks/background` to the collection of
 * that language instead, and the other language is left out of the bundle.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const backgroundChunks = [backgroundChunksGLSL, backgroundChunksWGSL];
