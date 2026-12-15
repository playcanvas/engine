import { localShadowChunksGLSL } from '../glsl/collections/local-shadow-chunks-glsl.js';
import { localShadowChunksWGSL } from '../wgsl/collections/local-shadow-chunks-wgsl.js';

/**
 * @import { ShaderChunkCollection } from '../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The local shadow chunks that `#chunks/local-shadow` resolves to when no platform package condition is
 * set: both GLSL and WGSL, so that they work on either device. A bundler that sets
 * `playcanvas-webgl` or `playcanvas-webgpu` resolves `#chunks/local-shadow` to the collection of that
 * language instead, and the other language is left out of the bundle.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const localShadowChunks = [localShadowChunksGLSL, localShadowChunksWGSL];
