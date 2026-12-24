import { Mat4 } from '../../core/math/mat4.js';
import {
    UNIFORMTYPE_FLOAT, UNIFORMTYPE_MAT3, UNIFORMTYPE_MAT4, UNIFORMTYPE_VEC3
} from '../../platform/graphics/constants.js';
import { SKYTYPE_BOX } from '../constants.js';
import { MATERIAL_SKY_PREFIX } from '../sky/sky.js';

/**
 * @import { Environment } from '../sky/environment.js'
 * @import { Material } from './material.js'
 * @import { Scene } from '../scene.js'
 */

/**
 * Keeps the shader and the parameters of a material up to date with its own environment. The
 * parameters have a type, so they are stored with the other properties of the material and are not
 * sent for each draw, and change only when the material is updated.
 *
 * @ignore
 */
class MaterialEnvironmentUpdater {
    /**
     * The shader key of the environment the shaders of the material were built for, or null without
     * an environment.
     *
     * @type {string|null}
     * @private
     */
    _shaderKey = null;

    /**
     * The names of the parameters set on the material.
     *
     * @type {Set<string>}
     * @private
     */
    _names = new Set();

    /**
     * The names set by the previous update.
     *
     * @type {Set<string>}
     * @private
     */
    _previousNames = new Set();

    /** @private */
    _boxMatrix = new Mat4();

    /** @private */
    _boxCenter = new Float32Array(3);

    /**
     * @param {Material} material - The material.
     */
    constructor(material) {
        /** @private */
        this._material = material;
    }

    /**
     * Returns whether the shaders need to be rebuilt, as the environment needs different code than it
     * did when this was last called. The environment is not tracked, so this compares it.
     *
     * @param {Environment|null} environment - The environment of the material.
     * @returns {boolean} True if the shaders need to be rebuilt.
     */
    updateShaderKey(environment) {
        const shaderKey = environment?.shaderKey ?? null;
        const changed = this._shaderKey !== shaderKey;
        this._shaderKey = shaderKey;
        return changed;
    }

    /**
     * Sets the values of the environment as parameters of the material, and removes the ones it no
     * longer uses.
     *
     * @param {Environment|null} environment - The environment of the material.
     * @param {Scene} scene - The scene.
     */
    updateParameters(environment, scene) {
        const previous = this._names;
        this._names = this._previousNames;
        this._previousNames = previous;

        // the values are for the code of the shaders the key is of, without which none are needed
        if (environment?.shaderKey) {
            this.setParameter('material_environmentIntensity', scene.physicalUnits ? environment.luminance : environment.intensity, UNIFORMTYPE_FLOAT);
            this.setParameter('material_environmentRotation', environment.rotationMatrix.data, UNIFORMTYPE_MAT3);

            if (environment.projection === SKYTYPE_BOX) {
                environment.getBoxUniforms(this._boxMatrix, this._boxCenter);
                this.setParameter('material_environmentBoxMatrix', this._boxMatrix.data, UNIFORMTYPE_MAT4);
                this.setParameter('material_environmentBoxCenter', this._boxCenter, UNIFORMTYPE_VEC3);
            }

            environment.sky?.setParameters(this, MATERIAL_SKY_PREFIX);
        }

        previous.forEach((name) => {
            if (!this._names.has(name)) {
                this._material.deleteParameter(name);
            }
        });
        previous.clear();
    }

    /**
     * Receives a value, also from the sky.
     *
     * @param {string} name - The name of the parameter.
     * @param {any} value - The value.
     * @param {number} type - The type, one of UNIFORMTYPE_***.
     */
    setParameter(name, value, type) {
        this._names.add(name);
        this._material.setParameter(name, value, type);
    }
}

export { MaterialEnvironmentUpdater };
