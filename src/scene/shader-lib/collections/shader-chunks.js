import { shaderChunks as shaderChunksGlsl } from '../glsl/collections/shader-chunks-glsl.js';
import { shaderChunks as shaderChunksWgsl } from '../wgsl/collections/shader-chunks-wgsl.js';

/**
 * @import { ShaderChunkCollection } from '../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The core shader chunks that `#chunks/shader` resolves to when no platform package condition is
 * set: both GLSL and WGSL, so that the application works on either device. A bundler that sets
 * `playcanvas-webgl` or `playcanvas-webgpu` resolves `#chunks/shader` to the collection of that
 * language instead, and the other language is left out of the bundle.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const shaderChunks = [...shaderChunksGlsl, ...shaderChunksWgsl];
