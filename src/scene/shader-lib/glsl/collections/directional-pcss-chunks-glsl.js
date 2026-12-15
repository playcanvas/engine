import { SHADERLANGUAGE_GLSL } from '../../../../platform/graphics/constants.js';
import shadowSoftPS from '../chunks/lit/frag/lighting/shadowSoft.js';

/**
 * @import { ShaderChunkCollection } from '../../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The GLSL shader chunks of PCSS soft shadows of directional lights.
 *
 * @type {ShaderChunkCollection}
 * @ignore
 */
export const directionalPcssChunksGLSL = {
    language: SHADERLANGUAGE_GLSL,
    chunks: {
        shadowSoftPS
    }
};

/**
 * The directional PCSS shadow chunks that `#chunks/directional-pcss` resolves to under the `playcanvas-webgl` package
 * condition: GLSL only. Each target of `#chunks/directional-pcss` exports `directionalPcssChunks`, so the module that
 * imports it does not depend on which one the bundler picked.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const directionalPcssChunks = [directionalPcssChunksGLSL];
