import { Mat3 } from '../../core/math/mat3.js';
import { Quat } from '../../core/math/quat.js';
import { setSkyRotationMatrix } from './sky-rotation.js';

/**
 * @import { ImageSky } from './image-sky.js'
 */

/**
 * The environment lighting: the sky that lights the materials with its ambient light and
 * reflections, with its brightness and rotation. The scene has one at {@link Scene#environment}.
 *
 * It only lights, and draws nothing.
 *
 * @category Graphics
 * @example
 * // light the scene from a prefiltered environment, half as bright and turned by 90 degrees
 * const { environment } = app.scene;
 * environment.sky = new ImageSky({ envLighting: envLightingAsset.resource });
 * environment.intensity = 0.5;
 * environment.rotation = new Quat().setFromEulerAngles(0, 90, 0);
 */
class Environment {
    /**
     * The sky the scene is lit by. With null, the default, there is no environment lighting, and
     * the materials are lit by {@link Scene#ambientLight} instead.
     *
     * @type {ImageSky|null}
     */
    sky = null;

    /**
     * The brightness of the lighting. Defaults to 1. Unused if {@link Scene#physicalUnits} is true.
     */
    intensity = 1;

    /**
     * The brightness of the lighting in lux (lm/m^2), used instead of {@link intensity} when
     * {@link Scene#physicalUnits} is true. Defaults to 20000, a sunny day, which suits the default
     * aperture, shutter and sensitivity of a camera.
     */
    luminance = 20000;

    /** @private */
    _rotation = new Quat();

    /**
     * The rotation the matrix was calculated from.
     *
     * @private
     */
    _matrixRotation = new Quat();

    /** @private */
    _rotationMatrix = new Mat3();

    /**
     * Sets the rotation of the lighting. Defaults to {@link Quat.IDENTITY}.
     *
     * @type {Quat}
     */
    set rotation(value) {
        this._rotation.copy(value);
    }

    /**
     * Gets the rotation of the lighting.
     *
     * @type {Quat}
     */
    get rotation() {
        return this._rotation;
    }

    /**
     * The matrix of the rotation the shaders apply, see {@link setSkyRotationMatrix}.
     *
     * @type {Mat3}
     * @ignore
     */
    get rotationMatrix() {
        // compared here rather than in the setter, as the rotation can be changed in place
        if (!this._matrixRotation.equals(this._rotation)) {
            this._matrixRotation.copy(this._rotation);
            setSkyRotationMatrix(this._rotation, this._rotationMatrix);
        }
        return this._rotationMatrix;
    }
}

export { Environment };
