import { SHADERLANGUAGE_WGSL } from '../../../../platform/graphics/constants.js';
import alphaTestPS from '../chunks/standard/frag/alphaTest.js';
import anisotropyPS from '../chunks/standard/frag/anisotropy.js';
import aoPS from '../chunks/standard/frag/ao.js';
import clearCoatPS from '../chunks/standard/frag/clearCoat.js';
import clearCoatRoughnessPS from '../chunks/standard/frag/clearCoatRoughness.js';
import clearCoatNormalPS from '../chunks/standard/frag/clearCoatNormal.js';
import detailModesPS from '../chunks/standard/frag/detailModes.js';
import diffusePS from '../chunks/standard/frag/diffuse.js';
import diffuseTransmissionPS from '../chunks/standard/frag/diffuseTransmission.js';
import diffuseTransmissionColorPS from '../chunks/standard/frag/diffuseTransmissionColor.js';
import emissivePS from '../chunks/standard/frag/emissive.js';
import roughnessPS from '../chunks/standard/frag/roughness.js';
import iridescencePS from '../chunks/standard/frag/iridescence.js';
import iridescenceThicknessPS from '../chunks/standard/frag/iridescenceThickness.js';
import iorPS from '../chunks/standard/frag/ior.js';
import lightmapPS from '../chunks/standard/frag/lightmap.js';
import metalnessPS from '../chunks/standard/frag/metalness.js';
import normalMapPS from '../chunks/standard/frag/normalMap.js';
import opacityPS from '../chunks/standard/frag/opacity.js';
import sheenPS from '../chunks/standard/frag/sheen.js';
import sheenRoughnessPS from '../chunks/standard/frag/sheenRoughness.js';
import parallaxPS from '../chunks/standard/frag/parallax.js';
import specularPS from '../chunks/standard/frag/specular.js';
import specularityFactorPS from '../chunks/standard/frag/specularityFactor.js';
import stdDeclarationPS from '../chunks/standard/frag/stdDeclaration.js';
import stdFrontEndPS from '../chunks/standard/frag/stdFrontEnd.js';
import thicknessPS from '../chunks/standard/frag/thickness.js';
import transmissionPS from '../chunks/standard/frag/transmission.js';

/**
 * @import { ShaderChunkCollection } from '../../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The WGSL shader chunks of the front end of {@link StandardMaterial}: its texture and parameter inputs and the material extensions.
 *
 * @type {ShaderChunkCollection}
 * @ignore
 */
export const standardChunksWGSL = {
    language: SHADERLANGUAGE_WGSL,
    chunks: {
        alphaTestPS,
        anisotropyPS,
        aoPS,
        clearCoatPS,
        clearCoatRoughnessPS,
        clearCoatNormalPS,
        detailModesPS,
        diffusePS,
        diffuseTransmissionPS,
        diffuseTransmissionColorPS,
        emissivePS,
        roughnessPS,
        iridescencePS,
        iridescenceThicknessPS,
        iorPS,
        lightmapPS,
        metalnessPS,
        normalMapPS,
        opacityPS,
        sheenPS,
        sheenRoughnessPS,
        parallaxPS,
        specularPS,
        specularityFactorPS,
        stdDeclarationPS,
        stdFrontEndPS,
        thicknessPS,
        transmissionPS
    }
};

/**
 * The standard chunks that `#chunks/standard` resolves to under the `playcanvas-webgpu` package condition:
 * WGSL only. Each target of `#chunks/standard` exports `standardChunks`, so the module that imports it
 * does not depend on which one the bundler picked.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const standardChunks = [standardChunksWGSL];
