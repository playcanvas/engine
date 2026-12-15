import { SHADERLANGUAGE_WGSL } from '../../../../platform/graphics/constants.js';
import clusteredLightShadowsPS from '../chunks/lit/frag/clusteredLightShadows.js';

/**
 * @import { ShaderChunkCollection } from '../../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The WGSL shader chunks of the shadows of local (omni and spot) lights: the shadows of clustered lights.
 *
 * @type {ShaderChunkCollection}
 * @ignore
 */
export const localShadowChunksWGSL = {
    language: SHADERLANGUAGE_WGSL,
    chunks: {
        clusteredLightShadowsPS
    }
};

/**
 * The local shadow chunks that `#chunks/local-shadow` resolves to under the `playcanvas-webgpu` package
 * condition: WGSL only. Each target of `#chunks/local-shadow` exports `localShadowChunks`, so the module that
 * imports it does not depend on which one the bundler picked.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const localShadowChunks = [localShadowChunksWGSL];
