import { SHADERLANGUAGE_WGSL } from '../../../../platform/graphics/constants.js';
import ambientPS from '../chunks/lit/frag/ambient.js';
import ambientModifierPS from '../chunks/lit/frag/ambientModifier.js';
import aoDiffuseOccPS from '../chunks/lit/frag/aoDiffuseOcc.js';
import aoSpecOccPS from '../chunks/lit/frag/aoSpecOcc.js';
import basePS from '../chunks/lit/frag/base.js';
import baseNineSlicedPS from '../chunks/lit/frag/baseNineSliced.js';
import baseNineSlicedTiledPS from '../chunks/lit/frag/baseNineSlicedTiled.js';
import combinePS from '../chunks/lit/frag/combine.js';
import cubeMapProjectPS from '../chunks/lit/frag/cubeMapProject.js';
import cubeMapRotatePS from '../chunks/lit/frag/cubeMapRotate.js';
import debugOutputPS from '../chunks/lit/frag/debug-output.js';
import debugProcessFrontendPS from '../chunks/lit/frag/debug-process-frontend.js';
import endPS from '../chunks/lit/frag/end.js';
import fresnelPS from '../chunks/lit/frag/fresnel.js';
import iridescenceDiffractionPS from '../chunks/lit/frag/iridescenceDiffraction.js';
import lightingPS from '../chunks/lit/frag/lighting/lighting.js';
import lightmapAddPS from '../chunks/lit/frag/lightmapAdd.js';
import lightSheenPS from '../chunks/lit/frag/lightSheen.js';
import litForwardBackendPS from '../chunks/lit/frag/pass-forward/litForwardBackend.js';
import litForwardDeclarationPS from '../chunks/lit/frag/pass-forward/litForwardDeclaration.js';
import litForwardMainPS from '../chunks/lit/frag/pass-forward/litForwardMain.js';
import litForwardPostCodePS from '../chunks/lit/frag/pass-forward/litForwardPostCode.js';
import litForwardPreCodePS from '../chunks/lit/frag/pass-forward/litForwardPreCode.js';
import litMainPS from '../chunks/lit/frag/litMain.js';
import litMainVS from '../chunks/lit/vert/litMain.js';
import litOtherMainPS from '../chunks/lit/frag/pass-other/litOtherMain.js';
import litShaderArgsPS from '../chunks/standard/frag/litShaderArgs.js';
import litShaderCorePS from '../chunks/standard/frag/litShaderCore.js';
import metalnessModulatePS from '../chunks/lit/frag/metalnessModulate.js';
import normalVS from '../chunks/lit/vert/normal.js';
import outlineDeclarationPS from '../chunks/lit/frag/outline-declaration.js';
import outlineOutputPS from '../chunks/lit/frag/outline-output.js';
import outputPS from '../chunks/lit/frag/output.js';
import outputAlphaPS from '../chunks/lit/frag/outputAlpha.js';
import reflDirPS from '../chunks/lit/frag/reflDir.js';
import reflDirAnisoPS from '../chunks/lit/frag/reflDirAniso.js';
import reflectionCCPS from '../chunks/lit/frag/reflectionCC.js';
import reflectionCubePS from '../chunks/lit/frag/reflectionCube.js';
import reflectionEnvHQPS from '../chunks/lit/frag/reflectionEnvHQ.js';
import reflectionEnvPS from '../chunks/lit/frag/reflectionEnv.js';
import reflectionSkyPS from '../chunks/lit/frag/reflectionSky.js';
import imageSkyPS from '../chunks/skybox/frag/imageSky.js';
import reflectionPlanarPS from '../chunks/lit/frag/reflectionPlanar.js';
import reflectionSpherePS from '../chunks/lit/frag/reflectionSphere.js';
import reflectionSheenPS from '../chunks/lit/frag/reflectionSheen.js';
import refractionCubePS from '../chunks/lit/frag/refractionCube.js';
import refractionDynamicPS from '../chunks/lit/frag/refractionDynamic.js';
import startNineSlicedPS from '../chunks/lit/frag/startNineSliced.js';
import startNineSlicedTiledPS from '../chunks/lit/frag/startNineSlicedTiled.js';
import TBNPS from '../chunks/lit/frag/TBN.js';
import twoSidedLightingPS from '../chunks/lit/frag/twoSidedLighting.js';
import uv0VS from '../chunks/lit/vert/uv0.js';
import uv1VS from '../chunks/lit/vert/uv1.js';
import uvSetAttributeVS from '../chunks/lit/vert/uvSetAttribute.js';
import uvSetVS from '../chunks/lit/vert/uvSet.js';
import uvSetVaryingVS from '../chunks/lit/vert/uvSetVarying.js';
import uvTransformVS from '../chunks/lit/vert/uvTransform.js';
import uvTransformUniformsPS from '../chunks/lit/vert/uvTransformUniforms.js';
import viewDirPS from '../chunks/lit/frag/viewDir.js';

/**
 * @import { ShaderChunkCollection } from '../../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The WGSL shader chunks of the lit back end shared by {@link LitMaterial} and {@link StandardMaterial}: the lit shader, its outputs, ambient, environment and reflection lighting, and the hooks for user code.
 *
 * @type {ShaderChunkCollection}
 * @ignore
 */
export const litChunksWGSL = {
    language: SHADERLANGUAGE_WGSL,
    chunks: {
        ambientPS,
        ambientModifierPS,
        aoDiffuseOccPS,
        aoSpecOccPS,
        basePS,
        baseNineSlicedPS,
        baseNineSlicedTiledPS,
        combinePS,
        cubeMapProjectPS,
        cubeMapRotatePS,
        debugOutputPS,
        debugProcessFrontendPS,
        endPS,
        fresnelPS,
        iridescenceDiffractionPS,
        lightingPS,
        lightmapAddPS,
        lightSheenPS,
        litForwardBackendPS,
        litForwardDeclarationPS,
        litForwardMainPS,
        litForwardPostCodePS,
        litForwardPreCodePS,
        litMainPS,
        litShaderArgsPS,
        litShaderCorePS,
        litMainVS,
        litOtherMainPS,
        metalnessModulatePS,
        normalVS,
        outlineDeclarationPS,
        outlineOutputPS,
        outputPS,
        outputAlphaPS,
        reflDirPS,
        reflDirAnisoPS,
        reflectionCCPS,
        reflectionCubePS,
        reflectionEnvHQPS,
        reflectionEnvPS,
        reflectionSkyPS,
        imageSkyPS,
        reflectionPlanarPS,
        reflectionSpherePS,
        reflectionSheenPS,
        refractionCubePS,
        refractionDynamicPS,
        startNineSlicedPS,
        startNineSlicedTiledPS,
        TBNPS,
        twoSidedLightingPS,
        uv0VS,
        uv1VS,
        uvSetAttributeVS,
        uvSetVS,
        uvSetVaryingVS,
        uvTransformVS,
        uvTransformUniformsPS,
        viewDirPS,
        litUserDeclarationPS: '',  // empty chunk allowing user to add custom code
        litUserDeclarationVS: '',  // empty chunk allowing user to add custom code
        litUserCodePS: '',  // empty chunk allowing user to add custom code
        litUserCodeVS: '',  // empty chunk allowing user to add custom code
        litUserMainStartPS: '',  // empty chunk allowing user to add custom code
        litUserMainStartVS: '',  // empty chunk allowing user to add custom code
        litUserMainEndPS: '',  // empty chunk allowing user to add custom code
        litUserMainEndVS: ''  // empty chunk allowing user to add custom code
    }
};

/**
 * The lit chunks that `#chunks/lit` resolves to under the `playcanvas-webgpu` package condition:
 * WGSL only. Each target of `#chunks/lit` exports `litChunks`, so the module that imports it
 * does not depend on which one the bundler picked.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const litChunks = [litChunksWGSL];
