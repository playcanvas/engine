import { SHADERLANGUAGE_WGSL } from '../../../../platform/graphics/constants.js';
import bakeDirLmEndPS from '../chunks/lightmapper/frag/bakeDirLmEnd.js';
import bakeLmEndPS from '../chunks/lightmapper/frag/bakeLmEnd.js';
import bilateralDeNoisePS from '../chunks/lightmapper/frag/bilateralDeNoise.js';
import dilatePS from '../chunks/lightmapper/frag/dilate.js';

/**
 * @import { ShaderChunkCollection } from '../../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The WGSL shader chunks of the lightmapper: the end of the lit shaders baking lightmaps, and the
 * dilate and denoise filters of baked lightmaps.
 *
 * @type {ShaderChunkCollection}
 * @ignore
 */
export const lightmapperChunksWGSL = {
    language: SHADERLANGUAGE_WGSL,
    chunks: {
        bakeDirLmEndPS,
        bakeLmEndPS,
        bilateralDeNoisePS,
        dilatePS
    }
};
