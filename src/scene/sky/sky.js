/**
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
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
 * The base class of every sky: the content of the environment around the scene, which can be drawn
 * behind it and can light it. A sky holds content only, with no brightness and no rotation, which
 * belong to where it is used.
 *
 * A sky supplies a shader chunk in GLSL and WGSL, which defines:
 *
 * - `vec3 skyRadiance(vec3 dir, float blur)`: the radiance arriving from the world direction
 * `dir`, blurred by `blur`, from 0 sharp to 1, used to draw the sky.
 * - with `SKY_LIGHTING` defined, when {@link providesAmbient}, `vec3 skyAmbient(vec3 normal,
 * vec3 worldPos)`: the ambient light arriving around the world normal `normal` at `worldPos`.
 * - with `SKY_LIGHTING` defined, when {@link providesReflections}, `vec3 skyReflection(vec3 dir,
 * float roughness, vec3 worldPos)`: the reflection in the world direction `dir` at the given
 * roughness, from 0 to 1, at `worldPos`.
 *
 * `SKY_LIGHTING_SOURCE` is defined when the radiance is rendered to generate environment lighting
 * from it, rather than drawn. A sky whose sun also lights the scene as a directional light leaves
 * the sun out then, as it would light the scene twice.
 *
 * The values are returned before any processing such as the intensity, and the directions are
 * already rotated by the user of the sky. The chunk declares the uniforms and textures its
 * functions read, each named with the `{SKY}` prefix, which the user of the sky defines, so a
 * sky can be included in several shaders under different names. The sky sets their values just
 * before they are read, through {@link setParameters} with the same prefix.
 *
 * @ignore
 */
class Sky {
    /**
     * Whether the sky lights the scene with ambient light.
     *
     * @type {boolean}
     */
    get providesAmbient() {
        return false;
    }

    /**
     * Whether the sky provides reflections.
     *
     * @type {boolean}
     */
    get providesReflections() {
        return false;
    }

    /**
     * Whether `skyRadiance` handles the blur itself.
     *
     * @type {boolean}
     */
    get providesBlur() {
        return false;
    }

    /**
     * The roughness levels of the environment lighting of the sky, so that a blur of a whole number
     * of levels can be given as `level / blurLevels`.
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
     */
    getChunk(device, shaderLanguage) {
        return undefined;
    }

    /**
     * The defines the chunk of the sky is compiled with, which change only with {@link shaderKey}.
     *
     * @type {Map<string, string|boolean>}
     */
    get defines() {
        return _noDefines;
    }

    /**
     * Sets the values of the uniforms and textures of the sky, just before they are read.
     *
     * @param {{ setParameter: (name: string, value: any) => void }} target - Receives the values,
     * such as the material including the sky.
     * @param {string} prefix - The prefix the chunk of the sky is included with, see {@link Sky}.
     */
    setParameters(target, prefix) {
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
