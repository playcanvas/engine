/**
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 * @import { Texture } from '../../platform/graphics/texture.js'
 */

/**
 * The number of blurred levels of the environment lighting atlas, above its sharp level 0. Each
 * level is filtered for a fixed roughness, whatever the size of the atlas.
 *
 * @ignore
 */
const ENVATLAS_LEVELS = 5;

/**
 * The prefix the sky of the scene environment is included in the shaders of the materials with,
 * so the textures of an image sky are the scene_skybox and scene_envAtlas the renderer sets.
 *
 * @ignore
 */
const ENVIRONMENT_SKY_PREFIX = 'scene';

/**
 * The prefix the sky of the own environment of a material is included in its shaders with, whose
 * values the material sets as its parameters.
 *
 * @ignore
 */
const MATERIAL_SKY_PREFIX = 'material';

/** @type {Map<string, string|boolean>} */
const _noDefines = new Map();

/**
 * The base class of every sky: the content of the environment around the scene, which can light
 * the scene, see {@link Environment#sky}, and can be drawn behind it, see {@link Background#sky}. A
 * sky holds content only, with no brightness and no rotation, which belong to where it is used, so
 * the same sky can be used in both.
 *
 * - {@link ImageSky} is made of textures, such as those of a photographed environment.
 * - {@link ConstantSky} is one color.
 * - {@link HemisphereSky} is a vertical gradient between two colors.
 * - {@link ShSky} is ambient light stored as spherical harmonics.
 * - {@link SphereMapSky} is an image of a mirror ball, which only provides reflections.
 *
 * @hideconstructor
 * @category Graphics
 */
class Sky {
    // A sky supplies a shader chunk in GLSL and WGSL, which defines:
    //
    // - `vec3 skyRadiance(vec3 dir, float blur)`: the radiance arriving from the world direction
    // `dir`, blurred by `blur`, from 0 sharp to 1, used to draw the sky.
    // - with `SKY_LIGHTING` defined, when {@link providesAmbient}, `vec3 skyAmbient(vec3 normal,
    // vec3 worldPos)`: the ambient light arriving around the world normal `normal` at `worldPos`.
    // - with `SKY_LIGHTING` defined, when {@link providesReflections}, `vec3 skyReflection(vec3 dir,
    // float roughness, vec3 worldPos)`: the reflection in the world direction `dir` at the given
    // roughness, from 0 to 1, at `worldPos`.
    //
    // `SKY_LIGHTING_SOURCE` is defined when the radiance is rendered to generate environment lighting
    // from it, rather than drawn. A sky whose sun also lights the scene as a directional light leaves
    // the sun out then, as it would light the scene twice.
    //
    // The values are returned before any processing such as the intensity, and the directions are
    // already rotated by the user of the sky. The chunk declares the uniforms and textures its
    // functions read, each named with the `{SKY}` prefix, which the user of the sky defines, so a
    // sky can be included in several shaders under different names. The sky sets their values just
    // before they are read, through {@link setParameters} with the same prefix.
    //
    // A shader can include two skies, one providing the ambient light and the other the reflections.
    // The functions above are then renamed in one of them, so they are declared by the chunk itself,
    // not by a chunk it includes. Anything else it declares, and the defines it uses, need names no
    // other sky has.

    /**
     * Whether there is anything to draw at the moment. An image sky has nothing without textures.
     *
     * @type {boolean}
     * @ignore
     */
    get visible() {
        return true;
    }

    /**
     * Whether the sky lights the scene with ambient light.
     *
     * @type {boolean}
     * @ignore
     */
    get providesAmbient() {
        return false;
    }

    /**
     * Whether the ambient light depends on the normal of the surface. Without it, the sky also lights
     * meshes without normals, by materials which need them for nothing else.
     *
     * @type {boolean}
     * @ignore
     */
    get ambientUsesNormal() {
        return true;
    }

    /**
     * Whether the sky provides reflections.
     *
     * @type {boolean}
     * @ignore
     */
    get providesReflections() {
        return false;
    }

    /**
     * Whether the reflections have no detail, such as those of a single color. The own sky of a
     * material is then reflected only when the sky of the scene provides no reflections.
     *
     * @type {boolean}
     * @ignore
     */
    get fallbackReflections() {
        return false;
    }

    /**
     * The number of blurred levels of the environment lighting of the sky, see
     * {@link Background#setBlurLevel}.
     *
     * @type {number}
     * @ignore
     */
    get blurLevels() {
        return ENVATLAS_LEVELS;
    }

    /**
     * Identifies the shader of the sky: a change of it rebuilds the materials that include the sky.
     * Values of the sky that are uniforms do not change it.
     *
     * @type {string}
     * @ignore
     */
    get shaderKey() {
        return '';
    }

    /**
     * Returns the shader chunk of the sky.
     *
     * @param {GraphicsDevice} device - The graphics device.
     * @param {string} shaderLanguage - The language of the chunk, GLSL or WGSL.
     * @returns {string|undefined} The chunk, or undefined if the device has none in the language.
     * @ignore
     */
    getChunk(device, shaderLanguage) {
        return undefined;
    }

    /**
     * The defines the chunk of the sky is compiled with, which change only with {@link shaderKey}.
     *
     * @type {Map<string, string|boolean>}
     * @ignore
     */
    get defines() {
        return _noDefines;
    }

    /**
     * Sets the values of the uniforms and textures of the sky, just before they are read. Each has a
     * type, one of UNIFORMTYPE_***, so a material stores it in its uniform buffer or bind group.
     *
     * @param {{ setParameter: (name: string, value: any, type: number) => void }} target - Receives the values,
     * such as the material including the sky.
     * @param {string} prefix - The prefix the chunk of the sky is included with, see {@link Sky}.
     * @ignore
     */
    setParameters(target, prefix) {
    }

    /**
     * Returns the texture the sky displays at the given blur, or null if it displays none.
     *
     * @param {number} blur - The blur.
     * @returns {Texture|null} The texture.
     * @ignore
     */
    getDisplayedTexture(blur) {
        return null;
    }

    /**
     * Releases the resources the sky owns.
     *
     * @ignore
     */
    destroy() {
    }
}

export { Sky, ENVATLAS_LEVELS, ENVIRONMENT_SKY_PREFIX, MATERIAL_SKY_PREFIX };
