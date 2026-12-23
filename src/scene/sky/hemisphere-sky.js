import { Color } from '../../core/math/color.js';
import { SHADERLANGUAGE_WGSL } from '../../platform/graphics/constants.js';
import glslHemisphereSky from '#glsl/scene/sky/glsl/hemisphere-sky.js';
import wgslHemisphereSky from '#wgsl/scene/sky/wgsl/hemisphere-sky.js';
import { Sky } from './sky.js';

/**
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 */

const _linear = new Color();

/**
 * A sky of a vertical gradient between two colors, such as the blue of the sky and the brown of the
 * ground. It lights the surfaces facing up with one and those facing down with the other, and is
 * reflected as the gradient. It needs no texture.
 *
 * @category Graphics
 * @example
 * // light the scene from a blue sky above and a brown ground below, and draw it as well
 * const sky = new HemisphereSky({
 *     up: new Color(0.5, 0.7, 1),
 *     down: new Color(0.35, 0.25, 0.2)
 * });
 * app.scene.environment.sky = sky;
 * app.scene.background.sky = sky;
 */
class HemisphereSky extends Sky {
    /**
     * The color straight up, in sRGB space, as the colors of the lights. Can be changed at any
     * time, also in place. Defaults to white.
     */
    up = new Color(1, 1, 1);

    /**
     * The color straight down, in sRGB space. Can be changed at any time, also in place. Defaults
     * to black.
     */
    down = new Color(0, 0, 0);

    /** @private */
    _upValue = new Float32Array(3);

    /** @private */
    _downValue = new Float32Array(3);

    /**
     * Creates a new HemisphereSky.
     *
     * @param {object} [options] - The colors of the sky, which are copied.
     * @param {Color} [options.up] - The color straight up, see {@link HemisphereSky#up}. Defaults
     * to white.
     * @param {Color} [options.down] - The color straight down, see {@link HemisphereSky#down}.
     * Defaults to black.
     */
    constructor({ up, down } = {}) {
        super();
        if (up) {
            this.up.copy(up);
        }
        if (down) {
            this.down.copy(down);
        }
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
    get providesBlur() {
        return true;
    }

    /** @ignore */
    get shaderKey() {
        return 'hemisphere';
    }

    /**
     * @param {GraphicsDevice} device - The graphics device.
     * @param {string} shaderLanguage - The language of the chunk, GLSL or WGSL.
     * @returns {string} The chunk.
     * @ignore
     */
    getChunk(device, shaderLanguage) {
        return shaderLanguage === SHADERLANGUAGE_WGSL ? wgslHemisphereSky : glslHemisphereSky;
    }

    /**
     * @param {{ setParameter: (name: string, value: any) => void }} target - Receives the values.
     * @param {string} prefix - The prefix the chunk is included with.
     * @ignore
     */
    setParameters(target, prefix) {
        target.setParameter(`${prefix}_hemisphereUp`, _linear.linear(this.up).toArray(this._upValue, 0, false));
        target.setParameter(`${prefix}_hemisphereDown`, _linear.linear(this.down).toArray(this._downValue, 0, false));
    }
}

export { HemisphereSky };
