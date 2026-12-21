import { SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL } from '../../platform/graphics/constants.js';
import { addMaterialChunks } from '../../scene/shader-lib/add-material-chunks.js';
import { VAT_BLEND_DEFINE, vatInstanceAttributes } from './constants.js';
import { vatChunks } from './vat-chunks.js';

/**
 * @import { Material } from '../../scene/materials/material.js'
 * @import { VatResource } from './vat-resource.js'
 */

// the engine chunks the VAT replaces on a material, the same in both shading languages, as they only
// include the VAT chunks registered on the device
const chunkOverrides = {
    transformCoreVS: '#include "vatTransformCoreVS"',
    normalCoreVS: '#include "vatNormalCoreVS"',

    // stops the engine from binding its own instance_line1..4 attributes, which the VAT instance
    // layout replaces - the chunk itself is never included, as the transformCoreVS override above
    // supersedes it
    transformInstancingVS: ''
};

/**
 * Prepares a material to render a VAT (Vertex Animation Texture) character of the given resource.
 * This works for a {@link StandardMaterial}, and for a {@link ShaderMaterial} whose vertex shader
 * includes the `transformCoreVS` and `normalCoreVS` chunks and lists
 * {@link VatRenderer.instanceAttributes} in its `attributes`. {@link VatRenderer} calls this on the
 * material it is given, so it is only needed directly to render the resource some other way.
 *
 * @param {Material} material - The material to set up.
 * @param {VatResource} resource - The resource the material renders.
 * @param {object} [options] - Options.
 * @param {boolean} [options.blending] - Whether the per instance frame blends two animations,
 * matching {@link VatRenderer} created with `blending`. Defaults to false.
 * @category Graphics
 */
function setupVatMaterial(material, resource, options = {}) {

    // the chunks the overrides include, added once per device
    addMaterialChunks(resource.device, vatChunks);

    for (const language of [SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL]) {
        const chunks = material.getShaderChunks(language);
        for (const [name, code] of Object.entries(chunkOverrides)) {
            chunks.set(name, code);
        }
    }

    // the per instance attributes - a ShaderMaterial declares them in its shader description instead
    const standard = /** @type {any} */ (material);
    if (typeof standard.setAttribute === 'function') {
        for (const [name, semantic] of Object.entries(vatInstanceAttributes)) {
            standard.setAttribute(name, semantic);
        }
    }

    material.setDefine(VAT_BLEND_DEFINE, !!options.blending);

    material.setParameter('vatMap', resource.vatTexture);

    // the range the 16bit position channels are dequantized over
    const min = resource.bounds.getMin();
    const size = resource.bounds.halfExtents;
    material.setParameter('vatBoundsMin', [min.x, min.y, min.z]);
    material.setParameter('vatBoundsScale', [
        (size.x * 2) / 65535,
        (size.y * 2) / 65535,
        (size.z * 2) / 65535
    ]);

    // the layout of the texture, used to wrap the flat texel index into coordinates
    material.setParameter('vatFrameCount', resource.frameCount);
    material.setParameter('vatTextureShift', Math.log2(resource.vatTexture.width));

    material.update();
}

export { setupVatMaterial };
