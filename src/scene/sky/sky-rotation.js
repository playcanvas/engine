import { Mat4 } from '../../core/math/mat4.js';
import { Quat } from '../../core/math/quat.js';
import { Vec3 } from '../../core/math/vec3.js';

/**
 * @import { Mat3 } from '../../core/math/mat3.js'
 */

const _mat4 = new Mat4();

/**
 * Calculates the matrix the shaders turn a world direction into the space of a rotated sky with,
 * as `dir * matrix`.
 *
 * @param {Quat} rotation - The rotation of the sky.
 * @param {Mat3} matrix - Receives the matrix.
 */
const setSkyRotationMatrix = (rotation, matrix) => {
    if (rotation.equals(Quat.IDENTITY)) {
        matrix.setIdentity();
    } else {
        matrix.invertMat4(_mat4.setTRS(Vec3.ZERO, rotation, Vec3.ONE));
    }
};

export { setSkyRotationMatrix };
