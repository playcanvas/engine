import { Debug } from '../../core/debug.js';
import { LitShaderOptions } from '../shader-lib/programs/lit-shader-options.js';

/**
 * The standard material options define a set of options used to control the shader frontend shader
 * generation, such as textures, tints and multipliers.
 *
 * @category Graphics
 */
class StandardMaterialOptions {
    /**
     * The set of defines used to generate the shader.
     *
     * @type {Map<string, string>}
     */
    defines = new Map();

    /** @ignore */
    useDualSourceBlending = false;

    /**
     * If UV1 (second set of texture coordinates) is required in the shader. Will be declared as
     * "vUv1" and passed to the fragment shader.
     */
    forceUv1 = false;

    /**
     * Defines if {@link StandardMaterial#metalness} constant should affect metalness value.
     */
    metalnessTint = false;

    /**
     * Defines if {@link StandardMaterial#roughness} constant should affect roughness value.
     */
    roughnessTint = false;

    emissiveEncoding = 'linear';

    lightMapEncoding = 'linear';

    /**
     * True if the lightmap comes from the mesh instance rather than from the material, and so is
     * sampled from the mesh instance's own texture slot. See {@link Lightmapper}.
     */
    useInstanceLightMap = false;

    vertexColorGamma = false;

    /**
     * If normal map contains X in RGB, Y in Alpha, and Z must be reconstructed.
     */
    packedNormal = false;

    /**
     * If normal detail map contains X in RGB, Y in Alpha, and Z must be reconstructed.
     */
    normalDetailPackedNormal = false;

    /**
     * If normal clear coat map contains X in RGB, Y in Alpha, and Z must be reconstructed.
     */
    clearCoatPackedNormal = false;

    /**
     * Invert the roughness map and vertex colors, which hold gloss.
     */
    roughnessInvert = false;

    /**
     * Invert the sheen roughness map and vertex colors, which hold gloss.
     */
    sheenRoughnessInvert = false;

    /**
     * Invert the clearcoat roughness map and vertex colors, which hold gloss.
     */
    clearCoatRoughnessInvert = false;

    /**
     * True to include AO variables even if AO is not used, which allows SSAO to be used in the lit shader.
     */
    useAO = false;

    /**
     * Storage for the options for lit the shader and material.
     *
     * @type {LitShaderOptions}
     */
    litOptions = new LitShaderOptions();

    // program-library assumes material options has a pass property
    get pass() {
        return this.litOptions.pass;
    }
}

export { StandardMaterialOptions };

function _defineDeprecatedOption(name, newName) {
    if (name !== 'pass') {
        Object.defineProperty(StandardMaterialOptions.prototype, name, {
            get: function () {
                Debug.deprecated(`Getting StandardMaterialOptions#${name} is deprecated. Use StandardMaterialOptions#litOptions.${newName || name} instead.`);
                return this.litOptions[newName || name];
            },
            set: function (value) {
                Debug.deprecated(`Setting StandardMaterialOptions#${name} is deprecated. Use StandardMaterialOptions#litOptions.${newName || name} instead.`);
                this.litOptions[newName || name] = value;
            }
        });
    }
}
_defineDeprecatedOption('refraction', 'useRefraction');

const tempOptions = new LitShaderOptions();
const litOptionProperties = Object.getOwnPropertyNames(tempOptions);
for (const litOption in litOptionProperties) {
    _defineDeprecatedOption(litOptionProperties[litOption]);
}
