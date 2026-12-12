import { expect } from 'chai';

import { Vec3 } from '../../../src/core/math/vec3.js';
import { Ray } from '../../../src/core/shape/ray.js';
import { Tri } from '../../../src/core/shape/tri.js';

describe('Tri', function () {

    describe('#intersectsRay', function () {

        it('hits a triangle in front of the ray and writes the point', function () {
            const tri = new Tri(new Vec3(0, 0, 0), new Vec3(1, 0, 0), new Vec3(0, 1, 0));
            const ray = new Ray(new Vec3(0.25, 0.25, 5), new Vec3(0, 0, -1));
            const point = new Vec3();
            expect(tri.intersectsRay(ray, point)).to.equal(true);
            expect(point.x).to.be.closeTo(0.25, 1e-12);
            expect(point.y).to.be.closeTo(0.25, 1e-12);
            expect(point.z).to.be.closeTo(0, 1e-12);
        });

        it('misses a ray outside the triangle, parallel to it or pointing away', function () {
            const tri = new Tri(new Vec3(0, 0, 0), new Vec3(1, 0, 0), new Vec3(0, 1, 0));
            expect(tri.intersectsRay(new Ray(new Vec3(0.75, 0.75, 5), new Vec3(0, 0, -1)))).to.equal(false);
            expect(tri.intersectsRay(new Ray(new Vec3(-1, 0.25, 0), new Vec3(1, 0, 0)))).to.equal(false);
            expect(tri.intersectsRay(new Ray(new Vec3(0.25, 0.25, 5), new Vec3(0, 0, 1)))).to.equal(false);
        });

        it('hits a small triangle', function () {
            // edges of 1e-4 give a determinant of 1e-8, below the parallel threshold of 1e-6
            const size = 1e-4;
            const tri = new Tri(new Vec3(0, 0, 0), new Vec3(size, 0, 0), new Vec3(0, size, 0));
            const ray = new Ray(new Vec3(size / 4, size / 4, 1), new Vec3(0, 0, -1));
            const point = new Vec3();
            expect(tri.intersectsRay(ray, point)).to.equal(true);
            expect(point.x).to.be.closeTo(size / 4, 1e-15);
            expect(point.y).to.be.closeTo(size / 4, 1e-15);
            expect(point.z).to.be.closeTo(0, 1e-15);
        });

        it('still misses a ray parallel to a small triangle', function () {
            const size = 1e-4;
            const tri = new Tri(new Vec3(0, 0, 0), new Vec3(size, 0, 0), new Vec3(0, size, 0));
            expect(tri.intersectsRay(new Ray(new Vec3(-1, size / 4, 0), new Vec3(1, 0, 0)))).to.equal(false);
        });

    });

});
