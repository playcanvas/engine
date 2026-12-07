import { SHADERLANGUAGE_WGSL } from '../../../../platform/graphics/constants.js';
import cookieBlit2DPS from '../chunks/internal/frag/cookie-blit-2d.js';
import cookieBlitCubePS from '../chunks/internal/frag/cookie-blit-cube.js';
import cookieBlitVS from '../chunks/internal/vert/cookie-blit.js';
import clusteredLightPS from '../chunks/lit/frag/clusteredLight.js';
import clusteredLightCookiesPS from '../chunks/lit/frag/clusteredLightCookies.js';
import clusteredLightUtilsPS from '../chunks/lit/frag/clusteredLightUtils.js';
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
 * materials, clustered lighting and the rendering of light cookies.
 *
 * @type {ShaderChunkCollection}
 * @ignore
 */
export const lightChunksWGSL = {
    language: SHADERLANGUAGE_WGSL,
    chunks: {
        clusteredLightCookiesPS,
        clusteredLightPS,
        clusteredLightUtilsPS,
        cookieBlit2DPS,
        cookieBlitCubePS,
        cookieBlitVS,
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
