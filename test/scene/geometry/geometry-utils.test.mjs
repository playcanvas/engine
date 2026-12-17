import { expect } from 'chai';

import { Mat4 } from '../../../src/core/math/mat4.js';
import { Quat } from '../../../src/core/math/quat.js';
import { Vec3 } from '../../../src/core/math/vec3.js';
import { BoxGeometry } from '../../../src/scene/geometry/box-geometry.js';
import { calculateNormals, calculateTangents, GeometryUtils } from '../../../src/scene/geometry/geometry-utils.js';
import { Geometry } from '../../../src/scene/geometry/geometry.js';
import { SphereGeometry } from '../../../src/scene/geometry/sphere-geometry.js';

// a single triangle in the XY plane, facing +Z
const POSITIONS = [
    0, 0, 0,
    1, 0, 0,
    0, 1, 0
];
const UVS = [
    0, 0,
    1, 0,
    0, 1
];
const INDICES = [0, 1, 2];

const rotation = new Quat().setFromEulerAngles(23, -41, 67);

// one matrix for each kind of transform: rigid, non-uniform scale, a mirror (one negative scale),
// two mirrors (which cancel out) and a shear
const MATRICES = {
    'a rotation and translation': new Mat4().setTRS(new Vec3(1, 2, 3), rotation, Vec3.ONE),
    'a non-uniform scale': new Mat4().setTRS(new Vec3(1, 2, 3), rotation, new Vec3(0.16, 0.045, 0.11)),
    'a mirror': new Mat4().setTRS(new Vec3(-1, 0, 2), rotation, new Vec3(-2, 0.5, 1.5)),
    'two mirrors': new Mat4().setTRS(Vec3.ZERO, rotation, new Vec3(-2, -0.5, 1.5)),
    'a shear': new Mat4().set([1, 0.4, 0, 0, 0.3, 1, 0.2, 0, 0, 0, 1, 0, 0, 0, 0, 1])
};

// the largest difference between the elements of two arrays of the same length
const maxDifference = (a, b) => {
    expect(a.length).to.equal(b.length);
    let max = 0;
    for (let i = 0; i < a.length; i++) {
        max = Math.max(max, Math.abs(a[i] - b[i]));
    }
    return max;
};

// the w components of an array of tangents
const tangentSigns = tangents => Array.from(tangents).filter((_, i) => i % 4 === 3);

// the largest dot product between a vertex's normal and its tangent, which is 0 when every tangent
// lies in the surface
const maxNormalTangentDot = (geometry) => {
    const { normals, tangents } = geometry;
    let max = 0;
    for (let i = 0; i < normals.length / 3; i++) {
        const dot = normals[i * 3] * tangents[i * 4] +
            normals[i * 3 + 1] * tangents[i * 4 + 1] +
            normals[i * 3 + 2] * tangents[i * 4 + 2];
        max = Math.max(max, Math.abs(dot));
    }
    return max;
};

describe('calculateNormals', function () {

    it('generates normals from arrays', function () {
        const normals = calculateNormals(POSITIONS, INDICES);

        expect(Array.isArray(normals)).to.be.true;
        expect(normals).to.deep.equal([
            0, 0, 1,
            0, 0, 1,
            0, 0, 1
        ]);
    });

    it('generates the same normals from typed arrays', function () {
        const normals = calculateNormals(new Float32Array(POSITIONS), new Uint16Array(INDICES));

        expect(normals).to.deep.equal(calculateNormals(POSITIONS, INDICES));
    });

    it('generates a zero normal for a vertex not used by any triangle', function () {
        const normals = calculateNormals([...POSITIONS, 5, 5, 5], INDICES);

        expect(normals).to.deep.equal([
            0, 0, 1,
            0, 0, 1,
            0, 0, 1,
            0, 0, 0
        ]);
    });

    it('generates a zero normal for a vertex used only by degenerate triangles', function () {
        // vertex 3 sits on vertex 0, and the only triangle using it has zero area
        const normals = calculateNormals([...POSITIONS, 0, 0, 0], [...INDICES, 3, 1, 0]);

        expect(normals.slice(9)).to.deep.equal([0, 0, 0]);
        expect(normals.slice(0, 9)).to.deep.equal([
            0, 0, 1,
            0, 0, 1,
            0, 0, 1
        ]);
    });
});

describe('calculateTangents', function () {

    it('generates tangents from arrays', function () {
        const normals = calculateNormals(POSITIONS, INDICES);
        const tangents = calculateTangents(POSITIONS, normals, UVS, INDICES);

        expect(Array.isArray(tangents)).to.be.true;
        expect(tangents).to.deep.equal([
            1, 0, 0, 1,
            1, 0, 0, 1,
            1, 0, 0, 1
        ]);
    });

    it('generates the same tangents from typed arrays', function () {
        const normals = calculateNormals(POSITIONS, INDICES);
        const tangents = calculateTangents(
            new Float32Array(POSITIONS),
            new Float32Array(normals),
            new Float32Array(UVS),
            new Uint16Array(INDICES)
        );

        expect(tangents).to.deep.equal(calculateTangents(POSITIONS, normals, UVS, INDICES));
    });
});

describe('GeometryUtils', function () {

    describe('.transform()', function () {

        it('returns the geometry', function () {
            const geometry = new BoxGeometry();

            expect(GeometryUtils.transform(geometry, new Mat4())).to.equal(geometry);
        });

        it('leaves a geometry unchanged for the identity matrix', function () {
            const geometry = new SphereGeometry({ calculateTangents: true });
            const positions = geometry.positions.slice();
            const normals = geometry.normals.slice();
            const tangents = geometry.tangents.slice();
            const indices = geometry.indices.slice();

            GeometryUtils.transform(geometry, new Mat4());

            expect(maxDifference(geometry.positions, positions)).to.be.below(1e-12);
            expect(maxDifference(geometry.normals, normals)).to.be.below(1e-12);
            expect(maxDifference(geometry.tangents, tangents)).to.be.below(1e-12);
            expect(geometry.indices).to.deep.equal(indices);
        });

        it('transforms positions as points', function () {
            const matrix = MATRICES['a non-uniform scale'];
            const geometry = new SphereGeometry();
            const expected = [];
            const p = new Vec3();
            for (let i = 0; i < geometry.positions.length; i += 3) {
                matrix.transformPoint(p.set(geometry.positions[i], geometry.positions[i + 1], geometry.positions[i + 2]), p);
                expected.push(p.x, p.y, p.z);
            }

            GeometryUtils.transform(geometry, matrix);

            expect(maxDifference(geometry.positions, expected)).to.be.below(1e-12);
        });

        it('transforms only the streams a geometry has', function () {
            const geometry = new Geometry();
            geometry.positions = [1, 2, 3];

            GeometryUtils.transform(geometry, new Mat4().setTranslate(1, 0, 0));

            expect(geometry.positions).to.deep.equal([2, 2, 3]);
            expect(geometry.normals).to.be.undefined;
            expect(geometry.tangents).to.be.undefined;
        });

        for (const [name, matrix] of Object.entries(MATRICES)) {

            describe(`with ${name}`, function () {

                // a box's faces are flat, so recalculating normals and tangents from the transformed
                // box must give the transformed ones. This checks the normal transform, the winding of
                // the triangles and the sign of the tangents together.

                it('gives a box the normals calculated from its transformed triangles', function () {
                    const box = GeometryUtils.transform(new BoxGeometry({ halfExtents: new Vec3(0.3, 0.7, 1.1) }), matrix);

                    expect(maxDifference(box.normals, calculateNormals(box.positions, box.indices))).to.be.below(1e-9);
                });

                it('gives a box the tangents calculated from its transformed triangles', function () {
                    const box = GeometryUtils.transform(new BoxGeometry({ halfExtents: new Vec3(0.3, 0.7, 1.1), calculateTangents: true }), matrix);
                    const tangents = calculateTangents(box.positions, box.normals, box.uvs, box.indices);

                    // calculateTangents sums in single precision
                    expect(maxDifference(box.tangents, tangents)).to.be.below(1e-6);
                    expect(tangentSigns(box.tangents)).to.deep.equal(tangentSigns(tangents));
                });

                it('keeps the tangents of a sphere in its surface', function () {
                    const sphere = GeometryUtils.transform(new SphereGeometry({ calculateTangents: true }), matrix);

                    expect(maxNormalTangentDot(sphere)).to.be.below(1e-9);
                });
            });
        }

        it('gives an ellipsoid the normals of its surface', function () {
            // the matrix holds single precision values
            const [a, b, c] = [0.16, 0.045, 0.11].map(Math.fround);
            const sphere = GeometryUtils.transform(new SphereGeometry({ radius: 1 }), new Mat4().setScale(a, b, c));

            // the normal of an ellipsoid at (x, y, z) points along (x / a², y / b², z / c²)
            const expected = [];
            const n = new Vec3();
            for (let i = 0; i < sphere.positions.length; i += 3) {
                n.set(sphere.positions[i] / (a * a), sphere.positions[i + 1] / (b * b), sphere.positions[i + 2] / (c * c)).normalize();
                expected.push(n.x, n.y, n.z);
            }

            expect(maxDifference(sphere.normals, expected)).to.be.below(1e-9);
        });

        it('reverses the winding of indexed triangles when the matrix mirrors', function () {
            const geometry = new BoxGeometry();
            const expected = [];
            for (let i = 0; i < geometry.indices.length; i += 3) {
                expected.push(geometry.indices[i], geometry.indices[i + 2], geometry.indices[i + 1]);
            }

            GeometryUtils.transform(geometry, new Mat4().setScale(-1, 1, 1));

            expect(geometry.indices).to.deep.equal(expected);
        });

        it('negates the w of tangents only when the matrix mirrors', function () {
            const mirrored = new SphereGeometry({ calculateTangents: true });
            const signs = tangentSigns(mirrored.tangents);
            GeometryUtils.transform(mirrored, new Mat4().setScale(1, 1, -1));

            const doubleMirrored = new SphereGeometry({ calculateTangents: true });
            GeometryUtils.transform(doubleMirrored, new Mat4().setScale(1, -1, -1));

            expect(tangentSigns(mirrored.tangents)).to.deep.equal(signs.map(w => -w));
            expect(tangentSigns(doubleMirrored.tangents)).to.deep.equal(signs);
        });

        it('keeps the normals of faces a zero scale flattens, and zeroes those of faces it collapses', function () {
            const box = new BoxGeometry({ calculateTangents: true });
            const normals = box.normals.slice();

            // flattened onto the YZ plane, the ±X faces become a square facing both ways, and the
            // other faces become lines, which face no way
            GeometryUtils.transform(box, new Mat4().setScale(0, 1, 1));

            expect(box.positions.some(Number.isNaN)).to.be.false;
            expect(box.normals.some(Number.isNaN)).to.be.false;
            expect(box.tangents.some(Number.isNaN)).to.be.false;

            const expected = normals.map((n, i) => (i % 3 === 0 ? n : 0));
            expect(maxDifference(box.normals, expected)).to.equal(0);
        });

        it('swaps the vertices of triangles without indices when the matrix mirrors', function () {
            // two triangles facing +Z
            const geometry = new Geometry();
            geometry.positions = [
                0, 0, 0, 1, 0, 0, 0, 1, 0,
                0, 0, 1, 1, 0, 1, 0, 1, 1
            ];
            geometry.normals = [
                0, 0, 1, 0, 0, 1, 0, 0, 1,
                0, 0, 1, 0, 0, 1, 0, 0, 1
            ];
            geometry.colors = [
                255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255,
                255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255
            ];
            geometry.uvs = [
                0, 0, 1, 0, 0, 1,
                0, 0, 1, 0, 0, 1
            ];
            // shared with uvs, as on a sphere, so it must be swapped only once
            geometry.uvs1 = geometry.uvs;

            GeometryUtils.transform(geometry, new Mat4().setScale(-1, 1, 1));

            expect(maxDifference(geometry.positions, [
                0, 0, 0, 0, 1, 0, -1, 0, 0,
                0, 0, 1, 0, 1, 1, -1, 0, 1
            ])).to.equal(0);
            expect(maxDifference(geometry.normals, [
                0, 0, 1, 0, 0, 1, 0, 0, 1,
                0, 0, 1, 0, 0, 1, 0, 0, 1
            ])).to.equal(0);
            expect(geometry.colors).to.deep.equal([
                255, 0, 0, 255, 0, 0, 255, 255, 0, 255, 0, 255,
                255, 0, 0, 255, 0, 0, 255, 255, 0, 255, 0, 255
            ]);
            expect(geometry.uvs).to.deep.equal([
                0, 0, 0, 1, 1, 0,
                0, 0, 0, 1, 1, 0
            ]);
            expect(geometry.uvs1).to.equal(geometry.uvs);
        });

        it('transforms typed arrays in place', function () {
            const geometry = new Geometry();
            const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
            const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
            const indices = new Uint16Array([0, 1, 2]);
            geometry.positions = positions;
            geometry.normals = normals;
            geometry.indices = indices;

            GeometryUtils.transform(geometry, new Mat4().setScale(-2, 1, 1));

            expect(geometry.positions).to.equal(positions);
            expect(geometry.normals).to.equal(normals);
            expect(geometry.indices).to.equal(indices);
            expect(maxDifference(positions, [0, 0, 0, -2, 0, 0, 0, 1, 0])).to.equal(0);
            expect(maxDifference(normals, [0, 0, 1, 0, 0, 1, 0, 0, 1])).to.equal(0);
            expect(Array.from(indices)).to.deep.equal([0, 2, 1]);
        });
    });
});
