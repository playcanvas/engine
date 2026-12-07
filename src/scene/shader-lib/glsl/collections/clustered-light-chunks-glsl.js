import { SHADERLANGUAGE_GLSL } from '../../../../platform/graphics/constants.js';
import cookieBlit2DPS from '../chunks/internal/frag/cookie-blit-2d.js';
import cookieBlitCubePS from '../chunks/internal/frag/cookie-blit-cube.js';
import cookieBlitVS from '../chunks/internal/vert/cookie-blit.js';
import clusteredLightPS from '../chunks/lit/frag/clusteredLight.js';
import clusteredLightCookiesPS from '../chunks/lit/frag/clusteredLightCookies.js';
import clusteredLightUtilsPS from '../chunks/lit/frag/clusteredLightUtils.js';

/**
 * @import { ShaderChunkCollection } from '../../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The GLSL shader chunks of clustered lighting: the evaluation of clustered omni and spot lights
 * by lit materials, and the rendering of their cookies to the cookie atlas.
 *
 * @type {ShaderChunkCollection}
 * @ignore
 */
export const clusteredLightChunksGLSL = {
    language: SHADERLANGUAGE_GLSL,
    chunks: {
        clusteredLightCookiesPS,
        clusteredLightPS,
        clusteredLightUtilsPS,
        cookieBlit2DPS,
        cookieBlitCubePS,
        cookieBlitVS
    }
};
