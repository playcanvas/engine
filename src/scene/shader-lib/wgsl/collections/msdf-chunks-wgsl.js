import { SHADERLANGUAGE_WGSL } from '../../../../platform/graphics/constants.js';
import msdfPS from '../chunks/common/frag/msdf.js';
import msdfVS from '../chunks/common/vert/msdf.js';

/**
 * @import { ShaderChunkCollection } from '../../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The WGSL shader chunks of multi-channel signed distance field text: the unpacking of the text
 * attributes in the vertex shader, and the evaluation of the distance field in the fragment
 * shader, used by the text elements of MSDF fonts.
 *
 * @type {ShaderChunkCollection}
 * @ignore
 */
export const msdfChunksWGSL = {
    language: SHADERLANGUAGE_WGSL,
    chunks: {
        msdfPS,
        msdfVS
    }
};

/**
 * The MSDF text chunks that `#chunks/msdf` resolves to under the `playcanvas-webgpu` package
 * condition: WGSL only. Each target of `#chunks/msdf` exports `msdfChunks`, so the module that
 * imports it does not depend on which one the bundler picked.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const msdfChunks = [msdfChunksWGSL];
