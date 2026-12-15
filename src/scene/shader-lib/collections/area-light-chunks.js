import { areaLightChunksGLSL } from '../glsl/collections/area-light-chunks-glsl.js';
import { areaLightChunksWGSL } from '../wgsl/collections/area-light-chunks-wgsl.js';

/**
 * @import { ShaderChunkCollection } from '../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The area light chunks that `#chunks/area-light` resolves to when no platform package condition is
 * set: both GLSL and WGSL, so that they work on either device. A bundler that sets
 * `playcanvas-webgl` or `playcanvas-webgpu` resolves `#chunks/area-light` to the collection of that
 * language instead, and the other language is left out of the bundle.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const areaLightChunks = [areaLightChunksGLSL, areaLightChunksWGSL];
