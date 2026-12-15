import { SHADERLANGUAGE_WGSL } from '../../../../platform/graphics/constants.js';
import falloffInvSquaredPS from '../chunks/lit/frag/falloffInvSquared.js';
import falloffLinearPS from '../chunks/lit/frag/falloffLinear.js';
import lightDiffuseLambertPS from '../chunks/lit/frag/lightDiffuseLambert.js';
import lightDirPointPS from '../chunks/lit/frag/lightDirPoint.js';
import lightSpecularAnisoGGXPS from '../chunks/lit/frag/lightSpecularAnisoGGX.js';
import lightSpecularBlinnPS from '../chunks/lit/frag/lightSpecularBlinn.js';
import lightSpecularGGXPS from '../chunks/lit/frag/lightSpecularGGX.js';
import lightDeclarationPS from '../chunks/lit/frag/lighting/lightDeclaration.js';
import lightEvaluationPS from '../chunks/lit/frag/lighting/lightEvaluation.js';
import lightFunctionLightPS from '../chunks/lit/frag/lighting/lightFunctionLight.js';
import lightFunctionShadowPS from '../chunks/lit/frag/lighting/lightFunctionShadow.js';
import spotPS from '../chunks/lit/frag/spot.js';
// import cookiePS from '../chunks/lit/frag/cookie.js';

/**
 * @import { ShaderChunkCollection } from '../../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The WGSL shader chunks of lights: the evaluation of directional, omni and spot lights by lit
 * materials, without clustering.
 *
 * @type {ShaderChunkCollection}
 * @ignore
 */
export const lightChunksWGSL = {
    language: SHADERLANGUAGE_WGSL,
    chunks: {
        falloffInvSquaredPS,
        falloffLinearPS,
        lightDeclarationPS,
        lightDiffuseLambertPS,
        lightDirPointPS,
        lightEvaluationPS,
        lightFunctionLightPS,
        lightFunctionShadowPS,
        lightSpecularAnisoGGXPS,
        lightSpecularBlinnPS,
        lightSpecularGGXPS,
        spotPS
        // cookiePS
    }
};

/**
 * The light chunks that `#chunks/light` resolves to under the `playcanvas-webgpu` package
 * condition: WGSL only. Each target of `#chunks/light` exports `lightChunks`, so the module that
 * imports it does not depend on which one the bundler picked.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const lightChunks = [lightChunksWGSL];
