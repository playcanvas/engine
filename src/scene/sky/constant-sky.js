import { Color } from '../../core/math/color.js';
import { SHADERLANGUAGE_WGSL, UNIFORMTYPE_VEC3 } from '../../platform/graphics/constants.js';
import glslConstantSky from '#glsl/scene/sky/glsl/constant-sky.js';
import wgslConstantSky from '#wgsl/scene/sky/wgsl/constant-sky.js';
import { Sky } from './sky.js';

/**
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 */

const _linear = new Color();

/**
 * A sky of one color in all directions. It lights the scene with a flat ambient light, and is
 * reflected as that color. It needs no texture.
 *
 * As the environment of a material, it changes the ambient light only, and the material reflects the
 * scene, unless the scene provides no reflections.
 *
 * @category Graphics
 * @example
 * // light the scene evenly from all directions, without drawing a sky
 * app.scene.environment.sky = new ConstantSky(new Color(0.3, 0.3, 0.35));
 */
class ConstantSky extends Sky {
    /**
     * The color of the sky, in sRGB space, as the colors of the lights. Can be changed at any time,
     * also in place. Defaults to white. For a sky brighter than 1, use the intensity of
     * {@link Scene#environment} or {@link Scene#background}.
     */
    color = new Color(1, 1, 1);

    /** @private */
    _value = new Float32Array(3);

    /**
     * Creates a new ConstantSky.
     *
     * @param {Color} [color] - The color of the sky, copied to {@link ConstantSky#color}.
     * Defaults to white.
     */
    constructor(color) {
        super();
        if (color) {
            this.color.copy(color);
        }
    }

    /** @ignore */
    get providesAmbient() {
        return true;
    }

    /** @ignore */
    get ambientUsesNormal() {
        return false;
    }

    /** @ignore */
    get providesReflections() {
        return true;
    }

    /** @ignore */
    get fallbackReflections() {
        return true;
    }

    /** @ignore */
    get shaderKey() {
        return 'constant';
    }

    /**
     * @param {GraphicsDevice} device - The graphics device.
     * @param {string} shaderLanguage - The language of the chunk, GLSL or WGSL.
     * @returns {string} The chunk.
     * @ignore
     */
    getChunk(device, shaderLanguage) {
        return shaderLanguage === SHADERLANGUAGE_WGSL ? wgslConstantSky : glslConstantSky;
    }

    /**
     * @param {{ setParameter: (name: string, value: any, type: number) => void }} target - Receives the values.
     * @param {string} prefix - The prefix the chunk is included with.
     * @ignore
     */
    setParameters(target, prefix) {
        target.setParameter(`${prefix}_constant`, _linear.linear(this.color).toArray(this._value, 0, false), UNIFORMTYPE_VEC3);
    }
}

export { ConstantSky };
