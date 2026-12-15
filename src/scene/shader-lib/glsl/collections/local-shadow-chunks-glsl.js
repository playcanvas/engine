import { SHADERLANGUAGE_GLSL } from '../../../../platform/graphics/constants.js';
import clusteredLightShadowsPS from '../chunks/lit/frag/clusteredLightShadows.js';
import shadowPCSSPS from '../chunks/lit/frag/lighting/shadowPCSS.js';

/**
 * @import { ShaderChunkCollection } from '../../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The GLSL shader chunks of the shadows of local (omni and spot) lights: the shadows of clustered lights, and the PCSS
 * shadows of non-clustered spot and omni lights.
 *
 * @type {ShaderChunkCollection}
 * @ignore
 */
export const localShadowChunksGLSL = {
    language: SHADERLANGUAGE_GLSL,
    chunks: {
        clusteredLightShadowsPS,
        shadowPCSSPS
    }
};

/**
 * The local shadow chunks that `#chunks/local-shadow` resolves to under the `playcanvas-webgl` package
 * condition: GLSL only. Each target of `#chunks/local-shadow` exports `localShadowChunks`, so the module that
 * imports it does not depend on which one the bundler picked.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const localShadowChunks = [localShadowChunksGLSL];
