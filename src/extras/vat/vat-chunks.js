import glslVatCoreVS from '#glsl/extras/vat/glsl/vat-core-vs.js';
import glslVatNormalCoreVS from '#glsl/extras/vat/glsl/vat-normal-core-vs.js';
import glslVatTransformCoreVS from '#glsl/extras/vat/glsl/vat-transform-core-vs.js';
import wgslVatCoreVS from '#wgsl/extras/vat/wgsl/vat-core-vs.js';
import wgslVatNormalCoreVS from '#wgsl/extras/vat/wgsl/vat-normal-core-vs.js';
import wgslVatTransformCoreVS from '#wgsl/extras/vat/wgsl/vat-transform-core-vs.js';
import { SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL } from '../../platform/graphics/constants.js';

/**
 * @import { ShaderChunkCollection } from '../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The VAT shader chunks, added to the device by {@link setupVatMaterial}. Under a platform package
 * condition the sources of the other shading language resolve to empty strings, which that
 * platform never reads, so only one language is bundled.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const vatChunks = [{
    language: SHADERLANGUAGE_GLSL,
    chunks: {
        vatCoreVS: glslVatCoreVS,
        vatTransformCoreVS: glslVatTransformCoreVS,
        vatNormalCoreVS: glslVatNormalCoreVS
    }
}, {
    language: SHADERLANGUAGE_WGSL,
    chunks: {
        vatCoreVS: wgslVatCoreVS,
        vatTransformCoreVS: wgslVatTransformCoreVS,
        vatNormalCoreVS: wgslVatNormalCoreVS
    }
}];
