import { Mesh, Vec3 } from 'playcanvas';

/**
 * @import { GraphicsDevice } from 'playcanvas'
 */

const UP = new Vec3(0, 1, 0);

/**
 * Accumulates triangles into flat arrays and builds a mesh from them.
 */
class MeshBuilder {
    positions = [];

    normals = [];

    indices = [];

    addVertex(p, n) {
        this.positions.push(p.x, p.y, p.z);
        this.normals.push(n.x, n.y, n.z);
        return this.positions.length / 3 - 1;
    }

    // connects the last two vertices to the two before them with a quad
    addQuad() {
        const v0 = this.positions.length / 3 - 2;
        const a = v0 - 2;
        this.indices.push(a, a + 1, v0, a + 1, v0 + 1, v0);
    }

    build(device) {
        const mesh = new Mesh(device);
        mesh.setPositions(this.positions);
        mesh.setNormals(this.normals);
        mesh.setIndices(this.indices);
        mesh.update();
        return mesh;
    }
}

/**
 * Generates palm trees with thin leaflets, which cast detailed shadows.
 */
class PalmTreeGenerator {
    /**
     * @param {GraphicsDevice} device - The graphics device.
     * @param {number} seed - The seed of the random numbers, so the trees are the same on each run.
     */
    constructor(device, seed) {
        this.device = device;
        this.seed = seed;
    }

    random() {
        this.seed = (this.seed * 16807) % 2147483647;
        return (this.seed - 1) / 2147483646;
    }

    range(min, max) {
        return min + (max - min) * this.random();
    }

    /**
     * Adds one frond: a drooping rachis with two rows of narrow leaflets, raised into a V.
     *
     * @param {MeshBuilder} mb - The builder.
     * @param {number} yaw - The direction of the frond around the crown, in radians.
     * @param {number} pitch - The initial upward angle of the frond, in radians.
     * @param {number} length - The rachis length.
     */
    addFrond(mb, yaw, pitch, length) {
        const rachisSteps = 48;
        const droop = this.range(1.2, 1.8);
        const dirH = new Vec3(Math.cos(yaw), 0, Math.sin(yaw));

        // rachis points and tangents
        const points = [];
        const tangents = [];
        const p = new Vec3();
        const step = length / rachisSteps;
        for (let i = 0; i <= rachisSteps; i++) {
            const s = i / rachisSteps;
            const a = pitch - droop * s * s;
            const t = dirH.clone().mulScalar(Math.cos(a));
            t.y = Math.sin(a);
            points.push(p.clone());
            tangents.push(t);
            p.add(t.clone().mulScalar(step));
        }

        // leaflets on both sides of the rachis
        const leafSegments = 4;
        for (let i = 2; i < rachisSteps; i++) {
            const s = i / rachisSteps;
            const T = tangents[i];
            const maxLen = 0.95 * Math.pow(Math.sin(Math.PI * Math.min(1, s * 1.1)), 0.6) * (length / 4);
            const width = 0.05 + 0.03 * (1 - s);

            for (const side of [-1, 1]) {
                const S = new Vec3().cross(T, UP).normalize().mulScalar(side);
                const N = new Vec3().cross(S, T).normalize().mulScalar(side);

                // sideways and forward along the rachis, raised into a V
                const forward = this.range(0.5, 0.7);
                const raise = this.range(0.25, 0.45);
                const D = S.clone().add(T.clone().mulScalar(forward)).add(N.clone().mulScalar(raise)).normalize();
                const len = maxLen * this.range(0.85, 1.1);
                const leafDroop = this.range(0.6, 1.0);

                const c = points[i].clone();
                for (let k = 0; k <= leafSegments; k++) {
                    const u = k / leafSegments;

                    // narrow at the base and pointed at the tip, drooping towards the tip
                    const halfWidth = width * Math.sin(Math.PI * Math.min(0.95, 0.15 + u * 0.85));
                    const dir = D.clone();
                    dir.y -= leafDroop * u;
                    dir.normalize();
                    const W = T.clone()
                        .sub(dir.clone().mulScalar(dir.dot(T)))
                        .normalize();
                    const n = new Vec3().cross(W, dir).normalize();
                    mb.addVertex(c.clone().add(W.clone().mulScalar(halfWidth)), n);
                    mb.addVertex(c.clone().sub(W.clone().mulScalar(halfWidth)), n);
                    if (k > 0) {
                        mb.addQuad();
                    }
                    c.add(dir.mulScalar(len / leafSegments));
                }
            }
        }

        // a thin ribbon along the rachis, so the stem casts a shadow too
        for (let i = 0; i <= rachisSteps; i++) {
            const S = new Vec3()
                .cross(tangents[i], UP)
                .normalize()
                .mulScalar(0.03 * (1 - (0.7 * i) / rachisSteps));
            const n = new Vec3().cross(S, tangents[i]).normalize();
            mb.addVertex(points[i].clone().add(S), n);
            mb.addVertex(points[i].clone().sub(S), n);
            if (i > 0) {
                mb.addQuad();
            }
        }
    }

    /**
     * Builds a slightly curved, tapered trunk.
     *
     * @param {number} height - The height of the trunk.
     * @param {number} leanX - The offset of the top along the x-axis.
     * @param {number} leanZ - The offset of the top along the z-axis.
     * @returns {{ mesh: Mesh, top: Vec3 }} The mesh and the position of the top of the trunk.
     */
    buildTrunk(height, leanX, leanZ) {
        const mb = new MeshBuilder();
        const rings = 24;
        const sides = 10;
        const center = (t) => new Vec3(leanX * t * t, height * t, leanZ * t * t);
        for (let r = 0; r <= rings; r++) {
            const t = r / rings;
            const c = center(t);
            const radius = 0.22 * (1 - 0.35 * t) * (1 + 0.06 * Math.sin(r * 2.7));
            for (let s = 0; s <= sides; s++) {
                const a = (s / sides) * Math.PI * 2;
                const n = new Vec3(Math.cos(a), 0, Math.sin(a));
                mb.addVertex(c.clone().add(n.clone().mulScalar(radius)), n);
                if (r > 0 && s > 0) {
                    const i0 = r * (sides + 1) + s;
                    const i1 = i0 - 1;
                    const i2 = i0 - (sides + 1);
                    const i3 = i2 - 1;
                    mb.indices.push(i3, i1, i2, i1, i0, i2);
                }
            }
        }
        return { mesh: mb.build(this.device), top: center(1) };
    }

    /**
     * Builds a palm tree: a trunk, and a crown of fronds placed at the top of the trunk.
     *
     * @returns {{ trunk: Mesh, crown: Mesh, top: Vec3 }} The meshes, and the position of the top
     * of the trunk, where the crown belongs.
     */
    build() {
        const { mesh: trunk, top } = this.buildTrunk(this.range(4.5, 7), this.range(0.5, 1.8), this.range(-0.4, 0.4));

        const mb = new MeshBuilder();
        const frondCount = 13 + Math.floor(this.range(0, 5));
        for (let i = 0; i < frondCount; i++) {
            const yaw = (i / frondCount) * Math.PI * 2 + this.range(-0.2, 0.2);
            const pitch = i % 3 === 0 ? this.range(0.7, 1.0) : this.range(0.1, 0.5);
            this.addFrond(mb, yaw, pitch, this.range(3.2, 4.2));
        }

        return { trunk, crown: mb.build(this.device), top };
    }
}

export { PalmTreeGenerator };
