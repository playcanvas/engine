import { Vec2 } from '../../core/math/vec2.js';
import { Vec3 } from '../../core/math/vec3.js';

/**
 * @import { Mat4 } from '../../core/math/mat4.js'
 * @import { Geometry } from './geometry.js'
 */

/**
 * Generates normal information from the specified positions and triangle indices.
 *
 * @param {ArrayLike<number>} positions - An array of 3-dimensional vertex positions.
 * @param {ArrayLike<number>} indices - An array of triangle indices.
 * @returns {number[]} An array of 3-dimensional vertex normals.
 * @example
 * const normals = calculateNormals(positions, indices);
 * @category Graphics
 */
const calculateNormals = (positions, indices) => {
    const triangleCount = indices.length / 3;
    const vertexCount   = positions.length / 3;
    const p1 = new Vec3();
    const p2 = new Vec3();
    const p3 = new Vec3();
    const p1p2 = new Vec3();
    const p1p3 = new Vec3();
    const faceNormal = new Vec3();

    const normals = [];

    // Initialize the normal array to zero
    for (let i = 0; i < positions.length; i++) {
        normals[i] = 0;
    }

    // Accumulate face normals for each vertex
    for (let i = 0; i < triangleCount; i++) {
        const i1 = indices[i * 3];
        const i2 = indices[i * 3 + 1];
        const i3 = indices[i * 3 + 2];

        p1.set(positions[i1 * 3], positions[i1 * 3 + 1], positions[i1 * 3 + 2]);
        p2.set(positions[i2 * 3], positions[i2 * 3 + 1], positions[i2 * 3 + 2]);
        p3.set(positions[i3 * 3], positions[i3 * 3 + 1], positions[i3 * 3 + 2]);

        p1p2.sub2(p2, p1);
        p1p3.sub2(p3, p1);
        faceNormal.cross(p1p2, p1p3).normalize();

        normals[i1 * 3]     += faceNormal.x;
        normals[i1 * 3 + 1] += faceNormal.y;
        normals[i1 * 3 + 2] += faceNormal.z;
        normals[i2 * 3]     += faceNormal.x;
        normals[i2 * 3 + 1] += faceNormal.y;
        normals[i2 * 3 + 2] += faceNormal.z;
        normals[i3 * 3]     += faceNormal.x;
        normals[i3 * 3 + 1] += faceNormal.y;
        normals[i3 * 3 + 2] += faceNormal.z;
    }

    // Normalize all normals
    for (let i = 0; i < vertexCount; i++) {
        const nx = normals[i * 3];
        const ny = normals[i * 3 + 1];
        const nz = normals[i * 3 + 2];
        const lenSq = nx * nx + ny * ny + nz * nz;

        // the sum is zero for a vertex used only by degenerate triangles, or by no triangle - keep
        // a zero normal instead of dividing by zero, which would give NaN
        const invLen = lenSq > 0 ? 1 / Math.sqrt(lenSq) : 0;
        normals[i * 3] *= invLen;
        normals[i * 3 + 1] *= invLen;
        normals[i * 3 + 2] *= invLen;
    }

    return normals;
};

/**
 * Generates tangent information from the specified positions, normals, texture coordinates and
 * triangle indices.
 *
 * @param {ArrayLike<number>} positions - An array of 3-dimensional vertex positions.
 * @param {ArrayLike<number>} normals - An array of 3-dimensional vertex normals.
 * @param {ArrayLike<number>} uvs - An array of 2-dimensional vertex texture coordinates.
 * @param {ArrayLike<number>} indices - An array of triangle indices.
 * @returns {number[]} An array of 3-dimensional vertex tangents.
 * @example
 * const tangents = calculateTangents(positions, normals, uvs, indices);
 * @category Graphics
 */
const calculateTangents = (positions, normals, uvs, indices) => {
    // Lengyel's Method
    // http://web.archive.org/web/20180620024439/http://www.terathon.com/code/tangent.html
    const triangleCount = indices.length / 3;
    const vertexCount   = positions.length / 3;
    const v1   = new Vec3();
    const v2   = new Vec3();
    const v3   = new Vec3();
    const w1   = new Vec2();
    const w2   = new Vec2();
    const w3   = new Vec2();
    const sdir = new Vec3();
    const tdir = new Vec3();
    const tan1 = new Float32Array(vertexCount * 3);
    const tan2 = new Float32Array(vertexCount * 3);

    const tangents = [];

    for (let i = 0; i < triangleCount; i++) {
        const i1 = indices[i * 3];
        const i2 = indices[i * 3 + 1];
        const i3 = indices[i * 3 + 2];

        v1.set(positions[i1 * 3], positions[i1 * 3 + 1], positions[i1 * 3 + 2]);
        v2.set(positions[i2 * 3], positions[i2 * 3 + 1], positions[i2 * 3 + 2]);
        v3.set(positions[i3 * 3], positions[i3 * 3 + 1], positions[i3 * 3 + 2]);

        w1.set(uvs[i1 * 2], uvs[i1 * 2 + 1]);
        w2.set(uvs[i2 * 2], uvs[i2 * 2 + 1]);
        w3.set(uvs[i3 * 2], uvs[i3 * 2 + 1]);

        const x1 = v2.x - v1.x;
        const x2 = v3.x - v1.x;
        const y1 = v2.y - v1.y;
        const y2 = v3.y - v1.y;
        const z1 = v2.z - v1.z;
        const z2 = v3.z - v1.z;

        const s1 = w2.x - w1.x;
        const s2 = w3.x - w1.x;
        const t1 = w2.y - w1.y;
        const t2 = w3.y - w1.y;

        const area = s1 * t2 - s2 * t1;

        // Area can be 0 for degenerate triangles or bad uv coordinates
        if (area === 0) {
            // Fallback to default values
            sdir.set(0, 1, 0);
            tdir.set(1, 0, 0);
        } else {
            const r = 1 / area;
            sdir.set((t2 * x1 - t1 * x2) * r,
                (t2 * y1 - t1 * y2) * r,
                (t2 * z1 - t1 * z2) * r);
            tdir.set((s1 * x2 - s2 * x1) * r,
                (s1 * y2 - s2 * y1) * r,
                (s1 * z2 - s2 * z1) * r);
        }

        tan1[i1 * 3 + 0] += sdir.x;
        tan1[i1 * 3 + 1] += sdir.y;
        tan1[i1 * 3 + 2] += sdir.z;
        tan1[i2 * 3 + 0] += sdir.x;
        tan1[i2 * 3 + 1] += sdir.y;
        tan1[i2 * 3 + 2] += sdir.z;
        tan1[i3 * 3 + 0] += sdir.x;
        tan1[i3 * 3 + 1] += sdir.y;
        tan1[i3 * 3 + 2] += sdir.z;

        tan2[i1 * 3 + 0] += tdir.x;
        tan2[i1 * 3 + 1] += tdir.y;
        tan2[i1 * 3 + 2] += tdir.z;
        tan2[i2 * 3 + 0] += tdir.x;
        tan2[i2 * 3 + 1] += tdir.y;
        tan2[i2 * 3 + 2] += tdir.z;
        tan2[i3 * 3 + 0] += tdir.x;
        tan2[i3 * 3 + 1] += tdir.y;
        tan2[i3 * 3 + 2] += tdir.z;
    }

    const t1 = new Vec3();
    const t2 = new Vec3();
    const n = new Vec3();
    const temp = new Vec3();

    for (let i = 0; i < vertexCount; i++) {
        n.set(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]);
        t1.set(tan1[i * 3], tan1[i * 3 + 1], tan1[i * 3 + 2]);
        t2.set(tan2[i * 3], tan2[i * 3 + 1], tan2[i * 3 + 2]);

        // Gram-Schmidt orthogonalize
        const ndott = n.dot(t1);
        temp.copy(n).mulScalar(ndott);
        temp.sub2(t1, temp).normalize();

        tangents[i * 4]     = temp.x;
        tangents[i * 4 + 1] = temp.y;
        tangents[i * 4 + 2] = temp.z;

        // Calculate handedness
        temp.cross(n, t1);
        tangents[i * 4 + 3] = (temp.dot(t2) < 0.0) ? -1.0 : 1.0;
    }

    return tangents;
};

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

// Every application loads this module, because Geometry imports the functions above, but bundlers
// drop this class from an application that does not use it. That holds only while nothing every
// application loads calls its methods, and while it creates no objects in static fields or at
// module scope, which bundlers keep. test/bundles/treeshake.test.mjs checks that an application
// does not retain the class or its helpers.

/**
 * Utility class for processing a {@link Geometry}, such as transforming it, before a {@link Mesh}
 * is created from it with {@link Mesh.fromGeometry}.
 *
 * @category Graphics
 */
class GeometryUtils {
    /**
     * Transforms a geometry in place by a matrix. Positions are transformed as points. Normals
     * are transformed by the inverse transpose of the matrix, so they stay perpendicular to the
     * surface under non-uniform scale, and tangents are transformed as directions. Both are
     * renormalized. Colors, texture coordinates, blend indices and blend weights keep their values.
     *
     * If the matrix mirrors the geometry (its determinant is negative), the winding of every
     * triangle is reversed, so faces still point outwards, and the w component of every tangent is
     * negated, so normal maps keep their handedness. Triangles are reversed by reordering their
     * indices or, in a geometry without indices, their vertices.
     *
     * @template {Geometry} T
     * @param {T} geometry - The geometry to transform.
     * @param {Mat4} matrix - The affine transform to apply.
     * @returns {T} The geometry, transformed in place.
     * @example
     * // Squash a sphere into an ellipsoid, turn it 45 degrees about Y and move it up by 1
     * const rotation = new Quat().setFromEulerAngles(0, 45, 0);
     * const matrix = new Mat4().setTRS(new Vec3(0, 1, 0), rotation, new Vec3(0.16, 0.045, 0.11));
     * const geometry = GeometryUtils.transform(new SphereGeometry({ radius: 1 }), matrix);
     * const mesh = Mesh.fromGeometry(app.graphicsDevice, geometry);
     */
    static transform(geometry, matrix) {
        const x = matrix.getX(new Vec3());
        const y = matrix.getY(new Vec3());
        const z = matrix.getZ(new Vec3());

        // Normals are transformed by the cofactor matrix, which is the inverse transpose scaled by
        // the determinant. Its columns are cross products of the matrix's axes, so unlike the
        // inverse it exists for a singular matrix, such as one with a zero scale, and a shape
        // flattened by one gets the normals of the flat shape.
        const cx = new Vec3().cross(y, z);
        const cy = new Vec3().cross(z, x);
        const cz = new Vec3().cross(x, y);

        // a matrix that mirrors has a negative determinant, which would turn the normals inwards
        const mirror = x.dot(cx) < 0;
        if (mirror) {
            cx.mulScalar(-1);
            cy.mulScalar(-1);
            cz.mulScalar(-1);
        }

        // the streams are written in place
        const positions = /** @type {number[]|undefined} */ (geometry.positions);
        const normals = /** @type {number[]|undefined} */ (geometry.normals);
        const tangents = /** @type {number[]|undefined} */ (geometry.tangents);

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
            const indices = geometry.indices;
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
                swap(geometry.colors, 4);
                swap(geometry.uvs, 2);
                swap(geometry.uvs1, 2);
                swap(geometry.blendIndices, 4);
                swap(geometry.blendWeights, 4);
                swap(tangents, 4);
            }
        }

        return geometry;
    }
}

export { calculateNormals, calculateTangents, GeometryUtils };
