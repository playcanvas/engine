import { Debug } from '../../core/debug.js';
import { Vec3 } from '../../core/math/vec3.js';
import { calculateNormals, calculateTangents } from './geometry-utils.js';

/**
 * @import { Mat4 } from '../../core/math/mat4.js'
 */

// the axes of the matrix given to Geometry#transform, and the columns of its cofactor matrix
const axisX = new Vec3();
const axisY = new Vec3();
const axisZ = new Vec3();
const cofactorX = new Vec3();
const cofactorY = new Vec3();
const cofactorZ = new Vec3();

/**
 * Multiplies the 3-component vector at the start of each element of an array, in place, by a 3x3
 * matrix given as its columns, and normalizes it. A vector the matrix collapses to zero stays zero.
 *
 * @param {number[]} data - The array of elements.
 * @param {number} stride - The number of components in each element.
 * @param {Vec3} x - The first column of the matrix.
 * @param {Vec3} y - The second column of the matrix.
 * @param {Vec3} z - The third column of the matrix.
 */
const transformDirections = (data, stride, x, y, z) => {
    const xx = x.x;
    const xy = x.y;
    const xz = x.z;
    const yx = y.x;
    const yy = y.y;
    const yz = y.z;
    const zx = z.x;
    const zy = z.y;
    const zz = z.z;

    for (let i = 0; i < data.length; i += stride) {
        const vx = data[i];
        const vy = data[i + 1];
        const vz = data[i + 2];

        const tx = vx * xx + vy * yx + vz * zx;
        const ty = vx * xy + vy * yy + vz * zy;
        const tz = vx * xz + vy * yz + vz * zz;

        // keep a zero vector instead of dividing by zero, which would give NaN
        const lenSq = tx * tx + ty * ty + tz * tz;
        const invLen = lenSq > 0 ? 1 / Math.sqrt(lenSq) : 0;

        data[i] = tx * invLen;
        data[i + 1] = ty * invLen;
        data[i + 2] = tz * invLen;
    }
};

/**
 * Swaps the second and third vertex of each triangle in the per-vertex data of a geometry without
 * indices, where each triangle is three consecutive vertices.
 *
 * @param {number[]} data - The per-vertex data.
 * @param {number} size - The number of components per vertex.
 */
const swapTriangleVertices = (data, size) => {
    const triangleSize = size * 3;
    for (let first = 0; first + triangleSize <= data.length; first += triangleSize) {
        for (let i = first + size; i < first + 2 * size; i++) {
            const tmp = data[i];
            data[i] = data[i + size];
            data[i + size] = tmp;
        }
    }
};

/**
 * The Geometry class serves as a container for storing geometric information. It encapsulates data
 * such as positions, normals, colors, and indices.
 *
 * @category Graphics
 */
class Geometry {
    /**
     * Positions.
     *
     * @type {ArrayLike<number>|undefined}
     */
    positions;

    /**
     * Normals.
     *
     * @type {ArrayLike<number>|undefined}
     */
    normals;

    /**
     * Colors.
     *
     * @type {ArrayLike<number>|undefined}
     */
    colors;

    /**
     * UVs.
     *
     * @type {ArrayLike<number>|undefined}
     */
    uvs;

    /**
     * Additional Uvs.
     *
     * @type {ArrayLike<number>|undefined}
     */
    uvs1;

    /**
     * Blend indices.
     *
     * @type {ArrayLike<number>|undefined}
     */
    blendIndices;

    /**
     * Blend weights.
     *
     * @type {ArrayLike<number>|undefined}
     */
    blendWeights;

    /**
     * Tangents.
     *
     * @type {ArrayLike<number>|undefined}
     */
    tangents;

    /**
     * Indices.
     *
     * @type {number[]|Uint8Array|Uint16Array|Uint32Array|undefined}
     */
    indices;

    /**
     * Generates normal information from the positions and triangle indices.
     */
    calculateNormals() {
        Debug.assert(this.positions, 'Geometry must have positions set');
        Debug.assert(this.indices, 'Geometry must have indices set');
        this.normals = calculateNormals(this.positions, this.indices);
    }

    /**
     * Generates tangent information from the positions, normals, texture coordinates and triangle
     * indices.
     */
    calculateTangents() {
        Debug.assert(this.positions, 'Geometry must have positions set');
        Debug.assert(this.normals, 'Geometry must have normals set');
        Debug.assert(this.uvs, 'Geometry must have uvs set');
        Debug.assert(this.indices, 'Geometry must have indices set');
        this.tangents = calculateTangents(this.positions, this.normals, this.uvs, this.indices);
    }

    /**
     * Transforms the geometry in place by a matrix. Positions are transformed as points. Normals
     * are transformed by the inverse transpose of the matrix, so they stay perpendicular to the
     * surface under non-uniform scale, and tangents are transformed as directions. Both are
     * renormalized. Colors, texture coordinates, blend indices and blend weights keep their values.
     *
     * If the matrix mirrors the geometry (its determinant is negative), the winding of every
     * triangle is reversed, so faces still point outwards, and the w component of every tangent is
     * negated, so normal maps keep their handedness. Triangles are reversed by reordering their
     * indices or, in a geometry without indices, their vertices.
     *
     * @param {Mat4} matrix - The affine transform to apply.
     * @returns {this} Self for chaining.
     * @example
     * // Squash a sphere into an ellipsoid, turn it 45 degrees about Y and move it up by 1
     * const rotation = new Quat().setFromEulerAngles(0, 45, 0);
     * const matrix = new Mat4().setTRS(new Vec3(0, 1, 0), rotation, new Vec3(0.16, 0.045, 0.11));
     * const geometry = new SphereGeometry({ radius: 1 }).transform(matrix);
     * const mesh = Mesh.fromGeometry(app.graphicsDevice, geometry);
     */
    transform(matrix) {
        const x = matrix.getX(axisX);
        const y = matrix.getY(axisY);
        const z = matrix.getZ(axisZ);

        // Normals are transformed by the cofactor matrix, which is the inverse transpose scaled by
        // the determinant. Its columns are cross products of the matrix's axes, so unlike the
        // inverse it exists for a singular matrix, such as one with a zero scale, and a shape
        // flattened by one gets the normals of the flat shape.
        const cx = cofactorX.cross(y, z);
        const cy = cofactorY.cross(z, x);
        const cz = cofactorZ.cross(x, y);

        // a matrix that mirrors has a negative determinant, which would turn the normals inwards
        const mirror = x.dot(cx) < 0;
        if (mirror) {
            cx.mulScalar(-1);
            cy.mulScalar(-1);
            cz.mulScalar(-1);
        }

        // the streams are written in place
        const positions = /** @type {number[]|undefined} */ (this.positions);
        const normals = /** @type {number[]|undefined} */ (this.normals);
        const tangents = /** @type {number[]|undefined} */ (this.tangents);

        if (positions) {
            const m = matrix.data;
            const m0 = m[0];
            const m1 = m[1];
            const m2 = m[2];
            const m4 = m[4];
            const m5 = m[5];
            const m6 = m[6];
            const m8 = m[8];
            const m9 = m[9];
            const m10 = m[10];
            const m12 = m[12];
            const m13 = m[13];
            const m14 = m[14];

            for (let i = 0; i < positions.length; i += 3) {
                const px = positions[i];
                const py = positions[i + 1];
                const pz = positions[i + 2];

                positions[i] = px * m0 + py * m4 + pz * m8 + m12;
                positions[i + 1] = px * m1 + py * m5 + pz * m9 + m13;
                positions[i + 2] = px * m2 + py * m6 + pz * m10 + m14;
            }
        }

        if (normals) {
            transformDirections(normals, 3, cx, cy, cz);
        }

        if (tangents) {
            transformDirections(tangents, 4, x, y, z);

            // the bitangent is rebuilt as the cross product of the normal and the tangent, which
            // flips under a mirror, and w makes up for it
            if (mirror) {
                for (let i = 3; i < tangents.length; i += 4) {
                    tangents[i] = -tangents[i];
                }
            }
        }

        // a mirror turns every triangle inside out
        if (mirror) {
            const indices = this.indices;
            if (indices) {
                for (let i = 0; i + 2 < indices.length; i += 3) {
                    const tmp = indices[i + 1];
                    indices[i + 1] = indices[i + 2];
                    indices[i + 2] = tmp;
                }
            } else {
                // Each triangle is three consecutive vertices, so swap two of them in every stream.
                // Some geometries share one array between streams (a sphere's uvs1 is its uvs), and
                // swapping that array twice would undo the swap.
                const swapped = [];
                const swap = (data, size) => {
                    if (data && !swapped.includes(data)) {
                        swapTriangleVertices(data, size);
                        swapped.push(data);
                    }
                };
                swap(positions, 3);
                swap(normals, 3);
                swap(this.colors, 4);
                swap(this.uvs, 2);
                swap(this.uvs1, 2);
                swap(this.blendIndices, 4);
                swap(this.blendWeights, 4);
                swap(tangents, 4);
            }
        }

        return this;
    }
}

export { Geometry };
