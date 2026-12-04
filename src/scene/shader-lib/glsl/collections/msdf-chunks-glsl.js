import { SHADERLANGUAGE_GLSL } from '../../../../platform/graphics/constants.js';
import msdfPS from '../chunks/common/frag/msdf.js';
import msdfVS from '../chunks/common/vert/msdf.js';

/**
 * @import { ShaderChunkCollection } from '../../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The GLSL shader chunks of multi-channel signed distance field text: the unpacking of the text
 * attributes in the vertex shader, and the evaluation of the distance field in the fragment
 * shader, used by the text elements of MSDF fonts.
 *
 * @type {ShaderChunkCollection}
 * @ignore
 */
export const msdfChunksGLSL = {
    language: SHADERLANGUAGE_GLSL,
    chunks: {
        msdfPS,
        msdfVS
    }
};
