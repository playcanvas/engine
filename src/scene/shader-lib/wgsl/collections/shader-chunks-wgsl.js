import { SHADERLANGUAGE_WGSL } from '../../../../platform/graphics/constants.js';
import bayerPS from '../chunks/common/frag/bayer.js';
import clipPlanesPS from '../chunks/common/frag/clipPlanes.js';
import decodePS from '../chunks/common/frag/decode.js';
import encodePS from '../chunks/common/frag/encode.js';
import envAtlasPS from '../chunks/common/frag/envAtlas.js';
import envAtlasSamplePS from '../chunks/common/frag/envAtlasSample.js';
import envProcPS from '../chunks/common/frag/envProc.js';
import flatNormalPS from '../chunks/common/frag/flat-normal.js';
import floatAsUintPS from '../chunks/common/frag/float-as-uint.js';
import sceneTexturesPS from '../chunks/common/frag/scene-textures.js';
import fogPS from '../chunks/common/frag/fog.js';
import fogMathPS from '../chunks/common/shared/fogMath.js';
import fullscreenQuadVS from '../chunks/common/vert/fullscreenQuad.js';
import gammaPS from '../chunks/common/frag/gamma.js';
import quadVS from '../chunks/common/vert/quad.js';
import indirectCoreCS from '../chunks/common/comp/indirect-core.js';
import immediateLinePS from '../chunks/internal/frag/immediateLine.js';
import immediateLineVS from '../chunks/internal/vert/immediateLine.js';
import linearizeDepthPS from '../chunks/common/frag/linearizeDepth.js';
import meshInstanceStorageVS from '../chunks/common/vert/meshInstanceStorage.js';
import morphPS from '../chunks/internal/morph/frag/morph.js';
import morphVS from '../chunks/internal/morph/vert/morph.js';
import normalCoreVS from '../chunks/common/vert/normalCore.js';
import opacityDitherPS from '../chunks/standard/frag/opacity-dither.js';
import outputTex2DPS from '../chunks/common/frag/outputTex2D.js';
import pickPS from '../chunks/common/frag/pick.js';
import reprojectPS from '../chunks/internal/frag/reproject.js';
import reprojectVS from '../chunks/internal/vert/reproject.js';
import skyToCubemapPS from '../chunks/internal/frag/skyToCubemap.js';
import reversibleTonemapPS from '../chunks/common/frag/reversibleTonemap.js';
import screenDepthPS from '../chunks/common/frag/screenDepth.js';
import skinBatchVS from '../chunks/common/vert/skinBatch.js';
import skinVS from '../chunks/common/vert/skin.js';
import sortIndirectArgsCS from '../chunks/common/comp/sort-indirect-args.js';
import sphericalPS from '../chunks/common/frag/spherical.js';
import tonemappingPS from '../chunks/common/frag/tonemapping/tonemapping.js';
import tonemappingAcesPS from '../chunks/common/frag/tonemapping/tonemappingAces.js';
import tonemappingAces2PS from '../chunks/common/frag/tonemapping/tonemappingAces2.js';
import tonemappingAgxPS from '../chunks/common/frag/tonemapping/tonemappingAgx.js';
import tonemappingFilmicPS from '../chunks/common/frag/tonemapping/tonemappingFilmic.js';
import tonemappingHejlPS from '../chunks/common/frag/tonemapping/tonemappingHejl.js';
import tonemappingLinearPS from '../chunks/common/frag/tonemapping/tonemappingLinear.js';
import tonemappingNeutralPS from '../chunks/common/frag/tonemapping/tonemappingNeutral.js';
import tonemappingNonePS from '../chunks/common/frag/tonemapping/tonemappingNone.js';
import transformVS from '../chunks/common/vert/transform.js';
import transformCoreVS from '../chunks/common/vert/transformCore.js';
import transformInstancingVS from '../chunks/common/vert/transformInstancing.js';

/**
 * @import { ShaderChunkCollection } from '../../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * Object containing all default WGSL shader chunks used by shader generators.
 *
 * @type {Record<string, string>}
 * @category Graphics
 * @ignore
 */
const shaderChunksWGSL = {
    bayerPS,
    clipPlanesPS,
    decodePS,
    encodePS,
    envAtlasPS,
    envAtlasSamplePS,
    envProcPS,
    flatNormalPS,
    floatAsUintPS,
    sceneTexturesPS,
    fogPS,
    fogMathPS,
    fullscreenQuadVS,
    gammaPS,
    quadVS,
    indirectCoreCS,
    immediateLinePS,
    immediateLineVS,
    linearizeDepthPS,
    meshInstanceStorageVS,
    morphPS,
    morphVS,
    normalCoreVS,
    opacityDitherPS,
    outputTex2DPS,
    pickPS,
    reprojectPS,
    reprojectVS,
    skyToCubemapPS,
    reversibleTonemapPS,
    screenDepthPS,
    skinBatchVS,
    skinVS,
    sortIndirectArgsCS,
    sphericalPS,
    tonemappingPS,
    tonemappingAcesPS,
    tonemappingAces2PS,
    tonemappingAgxPS,
    tonemappingFilmicPS,
    tonemappingHejlPS,
    tonemappingLinearPS,
    tonemappingNeutralPS,
    tonemappingNonePS,
    transformVS,
    transformCoreVS,
    transformInstancingVS
};

/**
 * The core shader chunks that `#chunks/shader` resolves to under the `playcanvas-webgpu` package
 * condition: WGSL only. Each target of `#chunks/shader` exports `shaderChunks`, so the module
 * that imports it does not depend on which one the bundler picked.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
const shaderChunks = [{
    language: SHADERLANGUAGE_WGSL,
    chunks: shaderChunksWGSL
}];

export { shaderChunksWGSL, shaderChunks };
