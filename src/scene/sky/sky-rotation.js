import { Mat3 } from '../../core/math/mat3.js';
import { Mat4 } from '../../core/math/mat4.js';
import { Quat } from '../../core/math/quat.js';
import { Vec3 } from '../../core/math/vec3.js';

const _mat4 = new Mat4();

/**
 * The rotation of a sky where it is used, with the matrix the shaders apply it with.
 *
 * @ignore
 */
class SkyRotation {
    /**
     * The rotation, which can be changed in place.
     */
    value = new Quat();

    /**
     * The rotation the matrix was calculated from.
     *
     * @private
     */
    _matrixValue = new Quat();

    /** @private */
    _matrix = new Mat3();

    /**
     * The matrix turning a world direction into the space of the sky, as `dir * matrix`.
     *
     * @type {Mat3}
     */
    get matrix() {
        const { value, _matrixValue, _matrix } = this;
        if (!_matrixValue.equals(value)) {
            _matrixValue.copy(value);
            if (value.equals(Quat.IDENTITY)) {
                _matrix.setIdentity();
            } else {
                _matrix.invertMat4(_mat4.setTRS(Vec3.ZERO, value, Vec3.ONE));
            }
        }
        return _matrix;
    }
}

export { SkyRotation };
