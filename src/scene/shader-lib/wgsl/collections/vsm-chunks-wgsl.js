import { SHADERLANGUAGE_WGSL } from '../../../../platform/graphics/constants.js';
import shadowEVSMExponentPS from '../chunks/common/frag/shadow-evsm-exponent.js';
import blurVSMPS from '../chunks/lit/frag/blurVSM.js';
import shadowEVSMPS from '../chunks/lit/frag/lighting/shadowEVSM.js';

/**
 * @import { ShaderChunkCollection } from '../../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The WGSL shader chunks of VSM shadows of directional and spot lights: the moments the shadow
 * casters write, their blur, and their sampling by lit materials.
 *
 * @type {ShaderChunkCollection}
 * @ignore
 */
export const vsmChunksWGSL = {
    language: SHADERLANGUAGE_WGSL,
    chunks: {
        blurVSMPS,
        shadowEVSMExponentPS,
        shadowEVSMPS
    }
};

/**
 * The VSM shadow chunks that `#chunks/vsm` resolves to under the `playcanvas-webgpu` package
 * condition: WGSL only. Each target of `#chunks/vsm` exports `vsmChunks`, so the module that
 * imports it does not depend on which one the bundler picked.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const vsmChunks = [vsmChunksWGSL];
