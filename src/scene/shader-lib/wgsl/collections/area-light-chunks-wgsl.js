import { SHADERLANGUAGE_WGSL } from '../../../../platform/graphics/constants.js';
import clusteredLightAreaPS from '../chunks/lit/frag/clusteredLightArea.js';
import ltcPS from '../chunks/lit/frag/ltc.js';

/**
 * @import { ShaderChunkCollection } from '../../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The WGSL shader chunks of area lights: the linearly transformed cosines evaluation of the area
 * light shapes, and its use by clustered lighting.
 *
 * @type {ShaderChunkCollection}
 * @ignore
 */
export const areaLightChunksWGSL = {
    language: SHADERLANGUAGE_WGSL,
    chunks: {
        clusteredLightAreaPS,
        ltcPS
    }
};

/**
 * The area light chunks that `#chunks/area-light` resolves to under the `playcanvas-webgpu` package
 * condition: WGSL only. Each target of `#chunks/area-light` exports `areaLightChunks`, so the module that
 * imports it does not depend on which one the bundler picked.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const areaLightChunks = [areaLightChunksWGSL];
