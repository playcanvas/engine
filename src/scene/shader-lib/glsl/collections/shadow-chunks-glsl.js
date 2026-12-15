import { SHADERLANGUAGE_GLSL } from '../../../../platform/graphics/constants.js';
import litShadowMainPS from '../chunks/lit/frag/pass-shadow/litShadowMain.js';
import shadowCasterPS from '../chunks/common/frag/shadow-caster.js';
import shadowPCF1PS from '../chunks/lit/frag/lighting/shadowPCF1.js';
import shadowPCF3PS from '../chunks/lit/frag/lighting/shadowPCF3.js';
import shadowPCF5PS from '../chunks/lit/frag/lighting/shadowPCF5.js';

/**
 * @import { ShaderChunkCollection } from '../../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The GLSL shader chunks shared by the shadows of all light types: the shadow pass, shadow
 * casters, and the PCF sampling of shadow maps by lit materials.
 *
 * The PCF chunks are shared rather than owned by the PCF shadow features, as every shadow type
 * can end up sampled with PCF: a light defaults to PCF3 shadows, and PCSS and VSM shadows fall
 * back to PCF3 on a device that cannot render or filter the float textures they need.
 *
 * @type {ShaderChunkCollection}
 * @ignore
 */
export const shadowChunksGLSL = {
    language: SHADERLANGUAGE_GLSL,
    chunks: {
        litShadowMainPS,
        shadowCasterPS,
        shadowPCF1PS,
        shadowPCF3PS,
        shadowPCF5PS
    }
};

/**
 * The shadow chunks that `#chunks/shadow` resolves to under the `playcanvas-webgl` package
 * condition: GLSL only. Each target of `#chunks/shadow` exports `shadowChunks`, so the module that
 * imports it does not depend on which one the bundler picked.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const shadowChunks = [shadowChunksGLSL];
