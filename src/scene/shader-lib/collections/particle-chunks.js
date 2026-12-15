import { particleChunksGLSL } from '../glsl/collections/particle-chunks-glsl.js';
import { particleChunksWGSL } from '../wgsl/collections/particle-chunks-wgsl.js';

/**
 * @import { ShaderChunkCollection } from '../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The particle chunks that `#chunks/particle` resolves to when no language package condition is
 * set: both GLSL and WGSL, so that the particle system works on either device. A bundler that sets
 * `playcanvas-webgl` or `playcanvas-webgpu` resolves `#chunks/particle` to the collection of that
 * language instead, and the other language is left out of the bundle.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const particleChunks = [particleChunksGLSL, particleChunksWGSL];
