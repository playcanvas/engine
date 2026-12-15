import { SHADERLANGUAGE_WGSL } from '../../../../platform/graphics/constants.js';
import shadowCascadesPS from '../chunks/lit/frag/lighting/shadowCascades.js';
import shadowPCFVogelPS from '../chunks/lit/frag/lighting/shadowPCFVogel.js';

/**
 * @import { ShaderChunkCollection } from '../../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The WGSL shader chunks of the shadows of directional lights.
 *
 * @type {ShaderChunkCollection}
 * @ignore
 */
export const directionalShadowChunksWGSL = {
    language: SHADERLANGUAGE_WGSL,
    chunks: {
        shadowCascadesPS,
        shadowPCFVogelPS
    }
};

/**
 * The directional shadow chunks that `#chunks/directional-shadow` resolves to under the `playcanvas-webgpu` package
 * condition: WGSL only. Each target of `#chunks/directional-shadow` exports `directionalShadowChunks`, so the module that
 * imports it does not depend on which one the bundler picked.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const directionalShadowChunks = [directionalShadowChunksWGSL];
