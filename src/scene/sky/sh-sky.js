import { Debug } from '../../core/debug.js';
import { SHADERLANGUAGE_WGSL, UNIFORMTYPE_VEC3 } from '../../platform/graphics/constants.js';
import glslShSky from '#glsl/scene/sky/glsl/sh-sky.js';
import wgslShSky from '#wgsl/scene/sky/wgsl/sh-sky.js';
import { Sky } from './sky.js';

/**
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 */

/**
 * A sky of spherical harmonics, a compact form of the ambient light of an environment: 9 colors
 * instead of a texture. It is reflected, and drawn, as a soft sky without detail.
 *
 * As the environment of a material, it changes the ambient light only, and the material reflects the
 * scene, unless the scene provides no reflections.
 *
 * The light arriving at a surface with the world space normal `(x, y, z)` is:
 *
 * ```
 * c0 + c1 * x + c2 * y + c3 * z + c4 * x * z + c5 * z * y + c6 * y * x +
 * c7 * (3 * z * z - 1) + c8 * (x * x - y * y)
 * ```
 *
 * where `c0` to `c8` are the coefficients, colors in linear space, with the constant factors of the
 * harmonics and the integration over the hemisphere included.
 *
 * @category Graphics
 * @example
 * // light the scene using coefficients baked from an environment, 9 times r, g, b
 * app.scene.environment.sky = new ShSky(coefficients);
 */
class ShSky extends Sky {
    /**
     * The 27 values of the 9 coefficients, as r, g, b of each. Can be changed at any time, also in
     * place.
     *
     * @type {Float32Array}
     */
    coefficients;

    /**
     * Creates a new ShSky.
     *
     * @param {ArrayLike<number>} coefficients - The 27 values of the 9 coefficients, as r, g, b of
     * each, copied to {@link ShSky#coefficients}.
     */
    constructor(coefficients) {
        super();
        Debug.assert(coefficients?.length === 27, 'ShSky: 27 values are required, r, g, b of 9 coefficients', coefficients);
        this.coefficients = new Float32Array(coefficients);
    }

    /** @ignore */
    get providesAmbient() {
        return true;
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
        return 'sh';
    }

    /**
     * @param {GraphicsDevice} device - The graphics device.
     * @param {string} shaderLanguage - The language of the chunk, GLSL or WGSL.
     * @returns {string} The chunk.
     * @ignore
     */
    getChunk(device, shaderLanguage) {
        return shaderLanguage === SHADERLANGUAGE_WGSL ? wgslShSky : glslShSky;
    }

    /**
     * @param {{ setParameter: (name: string, value: any, type: number) => void }} target - Receives the values.
     * @param {string} prefix - The prefix the chunk is included with.
     * @ignore
     */
    setParameters(target, prefix) {
        target.setParameter(`${prefix}_sh[0]`, this.coefficients, UNIFORMTYPE_VEC3);
    }
}

export { ShSky };
