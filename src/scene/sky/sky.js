/**
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 * @import { Material } from '../materials/material.js'
 */

/**
 * The number of blurred levels of the environment lighting atlas, above its sharp level 0. Each
 * level is filtered for a fixed roughness, whatever the size of the atlas.
 *
 * @ignore
 */
const ENVATLAS_LEVELS = 5;

/**
 * The base class of every sky: the content of the environment around the scene, which can be drawn
 * behind it and can light it. A sky holds content only, with no brightness and no rotation, which
 * belong to where it is used.
 *
 * A sky supplies the `skyPS` shader chunk in GLSL and WGSL, which defines
 * `vec3 skyRadiance(vec3 dir, float blur)`: the radiance arriving from the world direction `dir`,
 * blurred by `blur`, from 0 sharp to 1, before any processing such as the intensity. It declares
 * the uniforms its functions read, whose values the sky sets just before they are read.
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
     * Sets up a material to include the sky: its `skyPS` chunk in both languages, and any defines
     * of it. Called when the material is created and when {@link shaderKey} changes.
     *
     * @param {GraphicsDevice} device - The graphics device.
     * @param {Material} material - The material including the sky.
     */
    setupMaterial(device, material) {
    }

    /**
     * Sets the values of the uniforms of the sky on a material, just before it is drawn.
     *
     * @param {Material} material - The material including the sky.
     */
    setParameters(material) {
    }

    /**
     * Releases the resources the sky owns.
     */
    destroy() {
    }
}

export { Sky, ENVATLAS_LEVELS };
