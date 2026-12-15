import { directionalShadowChunksGLSL } from '../glsl/collections/directional-shadow-chunks-glsl.js';
import { directionalShadowChunksWGSL } from '../wgsl/collections/directional-shadow-chunks-wgsl.js';

/**
 * @import { ShaderChunkCollection } from '../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The directional shadow chunks that `#chunks/directional-shadow` resolves to when no platform package condition is
 * set: both GLSL and WGSL, so that they work on either device. A bundler that sets
 * `playcanvas-webgl` or `playcanvas-webgpu` resolves `#chunks/directional-shadow` to the collection of that
 * language instead, and the other language is left out of the bundle.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const directionalShadowChunks = [directionalShadowChunksGLSL, directionalShadowChunksWGSL];
