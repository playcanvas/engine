// The trees of the Splash One demo.
//
// The ground shader paints the crowns of the woods, with their shadows, and from high up nothing more is
// needed. Closer to the ground they give themselves away, as nothing in them stands up. So around the
// camera, every one of the painted crowns gets a tree growing out of it - a birch, or a spruce.
//
// There is no list of trees. A crown is where the hash of a cell of a grid says so, for as long as the
// ground there suits it, and the same sums are done here as in the shader (see getAlbedo in
// terrain-surface.mjs), so the two always agree. It is done for one patch of the grid after another, as the
// camera gets near them. Towards the edge of their range the trees shrink into the crowns under them,
// and nobody sees them go.

import {
    ADDRESS_CLAMP_TO_EDGE,
    BoundingBox,
    CULLFACE_NONE,
    FILTER_LINEAR,
    FILTER_LINEAR_MIPMAP_LINEAR,
    GraphNode,
    Mesh,
    MeshInstance,
    PIXELFORMAT_RGBA8,
    PRIMITIVE_TRIANGLES,
    SEMANTIC_ATTR12,
    SEMANTIC_ATTR13,
    SHADERLANGUAGE_GLSL,
    SHADERLANGUAGE_WGSL,
    StandardMaterial,
    TYPE_FLOAT32,
    TYPE_UINT8,
    Texture,
    Vec3,
    VertexBuffer,
    VertexFormat,
    math,
    platform
} from 'playcanvas';

import { applyAtmosphere } from './atmosphere.mjs';
import { groundNoiseAt } from './ground-noise.mjs';
import { SEASON_AUTUMN, SEASON_WINTER } from './seasons.mjs';
import { ROAD_REACH, TREE_RANGE } from './terrain-surface.mjs';

/**
 * @import { GraphicsDevice, Layer } from 'playcanvas'
 * @import { Tree } from './buildings.mjs'
 * @import { Rivers } from './rivers.mjs'
 * @import { Plot } from './villages.mjs'
 */

/**
 * The shape of a tree, one meter tall.
 *
 * @typedef {object} TreeShape
 * @property {number[]} positions - The positions of its vertices.
 * @property {number[]} normals - Their normals.
 * @property {number[]} shades - How bright each of them is.
 * @property {number[]} uvs - Their texture coordinates.
 * @property {number[]} indices - Its triangles.
 */

/**
 * What the ground is like, for the trees to know where to grow.
 *
 * @typedef {object} TreeGround
 * @property {{ size: number, extent: number, transform: number[], relief: Texture, surfacePixels: Uint8Array, heightAt: (x: number, z: number) => number }} level -
 * The finest level of the terrain.
 * @property {Uint8Array} noise - The pixels of the noise texture.
 * @property {Uint8Array} map - The pixels of the map of the settlements.
 * @property {Rivers} rivers - The rivers.
 * @property {{ trees: Tree[], isFree: (plot: Plot, gap: number) => boolean }} settlements - The settlements, with the
 * trees in the gardens, which do not follow the grid.
 * @property {string} season - The season, one of the SEASON_ constants. The birches turn in autumn, and are bare in
 * winter, with snow on the spruces.
 */

/**
 * A patch of trees.
 *
 * @typedef {object} Patch
 * @property {number} x - The x coordinate of its center.
 * @property {number} z - The z coordinate of its center.
 * @property {{ buffer: VertexBuffer, meshInstance: MeshInstance, conifer: boolean }[]} trees - Its birches and spruces.
 */

// the size of a cell of the grid of the crowns, in meters, and how many of them there are along the sides of
// a patch
const CELL = 7;
const PATCH_CELLS = 32;
const PATCH_SIZE = CELL * PATCH_CELLS;

// how far away the trees are drawn in full detail
const NEAR_RANGE = platform.mobile ? 70 : 420;

// how long the trees can take to grow each frame, in milliseconds, and how long when there are none yet
const BUDGET = 3;
const START_BUDGET = 14;

// where in the texture of the leaves the clump of leaves, the branch, and a solid patch are
const LEAVES = [0, 0];
const BRANCH = [0.5, 0];
const SOLID = [0.25, 0.75];

// and in winter the birch as a whole, seen from the side in place of the leaves, and from above
const TWIGS = [0.5, 0.5];

// how much of a texel has to be covered for it to be drawn
const ALPHA_TEST = 0.4;

/**
 * Adds the smaller levels of a texture of thin twigs. They would fade away in those, so each quarter of a level
 * gets as much more opaque as it takes for as much of it to be drawn as of the largest one.
 *
 * @param {Uint8Array[]} levels - The levels, with only the largest one in it.
 * @param {number} size - The size of the largest level.
 */
const addThinLevels = (levels, size) => {
    const drawn = (
        /** @type {Uint8Array} */ pixels,
        /** @type {number} */ width,
        /** @type {number} */ quarter,
        /** @type {number} */ scale
    ) => {
        const half = width / 2;
        const from = (quarter >> 1) * half * width + (quarter & 1) * half;
        let sum = 0;
        for (let j = 0; j < half; j++) {
            for (let i = 0; i < half; i++) {
                sum += pixels[(from + j * width + i) * 4 + 3] * scale > ALPHA_TEST * 255 ? 1 : 0;
            }
        }
        return sum / (half * half);
    };
    const wanted = [0, 1, 2, 3].map((quarter) => drawn(levels[0], size, quarter, 1));
    let above = levels[0];
    for (let width = size / 2; width >= 1; width /= 2) {
        const pixels = new Uint8Array(width * width * 4);
        for (let j = 0, o = 0; j < width; j++) {
            for (let i = 0; i < width; i++) {
                const at = (j * width * 2 + i) * 8;
                for (let c = 0; c < 4; c++, o++) {
                    pixels[o] =
                        (above[at + c] +
                            above[at + 4 + c] +
                            above[at + width * 8 + c] +
                            above[at + width * 8 + 4 + c]) /
                        4;
                }
            }
        }
        above = pixels;
        const level = pixels.slice();
        const quarters = width > 1 ? 4 : 0;
        for (let quarter = 0; quarter < quarters; quarter++) {
            let scale = 1;
            while (scale < 6 && drawn(pixels, width, quarter, scale) < wanted[quarter]) {
                scale += 0.1;
            }
            const half = width / 2;
            for (let j = 0; j < half; j++) {
                for (let i = 0; i < half; i++) {
                    const o = (((quarter >> 1) * half + j) * width + (quarter & 1) * half + i) * 4 + 3;
                    level[o] = Math.min(level[o] * scale, 255);
                }
            }
        }
        levels.push(level);
    }
};

/**
 * Paints the texture of the leaves - a clump of birch leaves, and a branch of a spruce, with a solid patch
 * under them for everything else. How bright they are is in its color, and their outline in its alpha.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @param {boolean} winter - Whether the birches are bare, painted whole in place of their leaves.
 * @returns {Texture} The texture.
 */
const createLeafTexture = (device, winter) => {
    const size = 256;
    const half = size / 2;
    const canvas = document.createElement('canvas');

    // the twigs need more of it than the leaves do
    const resolution = winter ? 512 : 256;
    canvas.width = resolution;
    canvas.height = resolution;
    const context = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d', { willReadFrequently: true }));
    context.scale(resolution / size, resolution / size);
    let state = 7;
    const random = () => {
        state = (state * 9301 + 49297) % 233280;
        return state / 233280;
    };
    const gray = (/** @type {number} */ value) => `rgb(${value},${value},${value})`;

    // a branch without leaves, bending upwards or hanging down as it gets thinner, with others coming off it
    const grow = (
        /** @type {number} */ x,
        /** @type {number} */ y,
        /** @type {number} */ angle,
        /** @type {number} */ length,
        /** @type {number} */ width,
        /** @type {number} */ bend,
        /** @type {number} */ forks
    ) => {
        const steps = Math.max(Math.round(length / 4), 2);
        for (let k = 0; k < steps; k++) {
            const t = k / steps;
            const nx = x + Math.cos(angle) * (length / steps);
            const ny = y + Math.sin(angle) * (length / steps);
            context.strokeStyle = gray(
                Math.round(math.lerp(95, 215, math.clamp((width - 0.8) / 2, 0, 1)) + random() * 35)
            );
            context.lineWidth = Math.max(width * (1 - t * 0.7), 0.75);
            context.beginPath();
            context.moveTo(x, y);
            context.lineTo(nx, ny);
            context.stroke();
            x = nx;
            y = ny;
            angle += bend / steps + (random() - 0.5) * 0.22;
            if (forks > 0 && t > 0.12) {
                const side = (k % 2) * 2 - 1;
                grow(
                    x,
                    y,
                    angle + side * (0.5 + random() * 0.45),
                    length * (0.62 - t * 0.38) * (0.7 + random() * 0.5),
                    width * 0.5,
                    -side * 0.25 + bend * 0.5,
                    forks - 1
                );
            }
        }
    };
    if (winter) {
        context.lineCap = 'round';
        context.save();
        context.beginPath();
        context.rect(0, 0, half, half);
        context.clip();
        grow(half / 2, half, -Math.PI / 2, 26, 3.4, 0, 0);
        for (let k = 0; k < 13; k++) {
            const t = k / 12;
            const side = (k % 2) * 2 - 1;
            grow(
                half / 2,
                half - 30 - t * 66,
                -Math.PI / 2 + side * (0.85 - t * 0.5 + random() * 0.2),
                (46 - t * 26) * (0.75 + random() * 0.4),
                1.6 - t * 0.6,
                -side * 0.3,
                k % 3 === 0 ? 2 : 1
            );
        }
        grow(half / 2, half - 24, -Math.PI / 2, 96, 3, 0, 1);
        context.restore();
        context.save();
        context.beginPath();
        context.rect(half, half, half, half);
        context.clip();
        for (let k = 0; k < 9; k++) {
            grow(
                half * 1.5,
                half * 1.5,
                (k / 9) * Math.PI * 2 + random() * 0.4,
                48 * (0.75 + random() * 0.35),
                1.5,
                0,
                k % 2 === 0 ? 2 : 1
            );
        }
        context.restore();
    }

    // the leaves of the birch, the ones on top lighter, in a ragged clump
    for (let k = 0; k < (winter ? 0 : 190); k++) {
        const a = random() * Math.PI * 2;
        const r = Math.sqrt(random()) * half * (0.36 + 0.09 * Math.sin(a * 5) + 0.05 * Math.sin(a * 3 + 1));
        context.save();
        context.translate(half / 2 + Math.cos(a) * r, half / 2 + Math.sin(a) * r);
        context.rotate(random() * Math.PI);
        context.fillStyle = gray(Math.round(105 + (k / 190) * 100 + random() * 50));
        context.beginPath();
        context.ellipse(0, 0, 7.5, 4.4, 0, 0, Math.PI * 2);
        context.fill();
        context.restore();
    }

    // the branch, with its twigs hanging to both sides of it, longest near the trunk, which is at the left
    context.lineCap = 'round';
    for (let k = 0; k < 40; k++) {
        const t = k / 40;
        const x = half + 2 + t * (half - 12);
        const length = (half / 2 - 5) * (1 - t) ** 0.7 * (0.75 + random() * 0.3) + 4;
        for (const side of [1, -1]) {
            context.strokeStyle = gray(Math.round(110 + random() * 120));
            context.lineWidth = 3.4;
            context.beginPath();
            context.moveTo(x, half / 2);
            context.quadraticCurveTo(
                x + length * 0.4,
                half / 2 + side * length * 0.5,
                x + length * 0.5,
                half / 2 + side * length
            );
            context.stroke();
        }
    }
    context.strokeStyle = gray(120);
    context.lineWidth = 4;
    context.beginPath();
    context.moveTo(half, half / 2);
    context.lineTo(size - 8, half / 2);
    context.stroke();

    context.fillStyle = gray(200);
    context.fillRect(0, half, winter ? half : size, half);

    // what is between the leaves is as bright as they are, so no dark fringe blends into their edges
    const { data } = context.getImageData(0, 0, resolution, resolution);
    for (let o = 0; o < data.length; o += 4) {
        if (data[o + 3] < 16) {
            data.fill(150, o, o + 3);
        }
    }
    const levels = [new Uint8Array(data)];
    if (winter) {
        addThinLevels(levels, resolution);
    }
    const texture = new Texture(device, {
        name: 'Leaves',
        width: resolution,
        height: resolution,
        format: PIXELFORMAT_RGBA8,
        mipmaps: true,
        minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
        magFilter: FILTER_LINEAR,
        addressU: ADDRESS_CLAMP_TO_EDGE,
        addressV: ADDRESS_CLAMP_TO_EDGE,
        anisotropy: 4,
        levels
    });
    return texture;
};

/**
 * Creates the shape of a tree. Up close it is made of flat clumps of leaves, or branches, all around a dark
 * core. From further away it is a few solid shapes.
 *
 * @param {boolean} conifer - Whether it is a spruce, rather than a birch.
 * @param {boolean} detailed - Whether it is seen up close.
 * @param {boolean} [solid] - Whether to leave out the loose clumps of leaves around it.
 * @param {boolean} [bare] - Whether it has no leaves, so there is nothing solid inside of the crown.
 * @returns {TreeShape} The shape.
 */
export const createTreeShape = (conifer, detailed, solid = false, bare = false) => {
    /** @type {TreeShape} */
    const shape = { positions: [], normals: [], shades: [], uvs: [], indices: [] };
    let state = 4321;
    const random = () => {
        state = (state * 9301 + 49297) % 233280;
        return state / 233280;
    };
    const add = (x, y, z, nx, ny, nz, shade, uv = SOLID) => {
        const scale = 1 / Math.max(Math.hypot(nx, ny, nz), 1e-6);
        shape.positions.push(x, y, z);
        shape.normals.push(nx * scale, ny * scale, nz * scale);
        shape.shades.push(shade);
        shape.uvs.push(uv[0], uv[1]);
        return shape.shades.length - 1;
    };

    // a flat piece around a point, along two directions, all of it facing the light the same way
    const card = (center, u, v, normal, shade, /** @type {number[]} */ [s, t]) => {
        const corner = (a, b) =>
            add(
                center[0] + u[0] * a + v[0] * b,
                center[1] + u[1] * a + v[1] * b,
                center[2] + u[2] * a + v[2] * b,
                normal[0],
                normal[1],
                normal[2],
                shade,
                [s + (a * 0.5 + 0.5) * 0.5, t + (b * 0.5 + 0.5) * 0.5]
            );
        const a = corner(-1, -1);
        const b = corner(1, -1);
        const c = corner(1, 1);
        const d = corner(-1, 1);
        shape.indices.push(a, b, c, a, c, d);
    };

    // a cone, or skirt, ragged at its lower edge
    const cone = (low, high, radius, sides, turn, ragged, bottom, top) => {
        const ring = [];
        for (let i = 0; i < sides; i++) {
            const a = ((i + turn) / sides) * Math.PI * 2;
            const r = radius * (1 - ragged * random());
            ring.push(
                add(Math.cos(a) * r, low + (radius - r) * 0.3, Math.sin(a) * r, Math.cos(a), 0.5, Math.sin(a), bottom)
            );
        }
        for (let i = 0; i < sides; i++) {
            const a = ((i + 0.5 + turn) / sides) * Math.PI * 2;
            const tip = add(Math.cos(a) * 0.01, high, Math.sin(a) * 0.01, Math.cos(a), 0.6, Math.sin(a), top);
            shape.indices.push(ring[(i + 1) % sides], ring[i], tip);
        }
    };

    if (conifer) {
        if (!detailed) {
            cone(0.05, 0.62, 0.21, 7, 0, 0.35, 0.8, 0.6);
            cone(0.33, 0.85, 0.145, 6, 0.4, 0.35, 0.95, 0.75);
            cone(0.6, 1, 0.085, 5, 0.2, 0.3, 1.1, 1.15);
            return shape;
        }
        cone(0.04, 0.97, 0.11, 6, 0, 0.2, 0.28, 0.5);
        const tiers = 11;
        for (let k = 0; k < tiers; k++) {
            const t = k / (tiers - 1);
            const reach = 0.235 * (1 - t) ** 0.8 + 0.035;
            const y = 0.12 + t * 0.8;
            const count = Math.round(7 - t * 3);
            for (let i = 0; i < count; i++) {
                const a = ((i + k * 0.38 + random() * 0.3) / count) * Math.PI * 2;
                const long = reach * (0.8 + random() * 0.35) * 0.5;
                const out = [Math.cos(a), Math.sin(a)];

                // they hang down, the lower ones the most
                const droop = 0.75 - t * 0.25;
                const wide = long * 0.95 + 0.012;
                card(
                    [out[0] * long, y - long * droop * 0.7, out[1] * long],
                    [out[0] * long, -long * droop, out[1] * long],
                    [-out[1] * wide, 0, out[0] * wide],
                    [out[0] * 0.8, 0.75, out[1] * 0.8],
                    (0.75 + t * 0.4) * (0.85 + random() * 0.3),
                    BRANCH
                );
            }
        }
        cone(0.88, 1, 0.025, 4, 0, 0, 1, 1.2);
        return shape;
    }

    // a ball pushed out of shape
    const golden = (1 + Math.sqrt(5)) / 2;
    const corners = [
        [-1, golden, 0],
        [1, golden, 0],
        [-1, -golden, 0],
        [1, -golden, 0],
        [0, -1, golden],
        [0, 1, golden],
        [0, -1, -golden],
        [0, 1, -golden],
        [golden, 0, -1],
        [golden, 0, 1],
        [-golden, 0, -1],
        [-golden, 0, 1]
    ];
    const faces = [
        [0, 11, 5],
        [0, 5, 1],
        [0, 1, 7],
        [0, 7, 10],
        [0, 10, 11],
        [1, 5, 9],
        [5, 11, 4],
        [11, 10, 2],
        [10, 7, 6],
        [7, 1, 8],
        [3, 9, 4],
        [3, 4, 2],
        [3, 2, 6],
        [3, 6, 8],
        [3, 8, 9],
        [4, 9, 5],
        [2, 4, 11],
        [6, 2, 10],
        [8, 6, 7],
        [9, 8, 1]
    ];
    const ball = (cx, cy, cz, rx, ry, shadow, light) => {
        const base = shape.shades.length;
        const scale = 1 / Math.hypot(1, golden);
        for (const [x, y, z] of corners.map((corner) => corner.map((value) => value * scale))) {
            const r = 0.78 + random() * 0.44;
            const height = cy + y * ry * r;
            add(
                cx + x * rx * r,
                height,
                cz + z * rx * r,
                x,
                y * 0.9 + 0.25,
                z,
                math.lerp(shadow, light, math.smoothstep(0.2, 0.95, height)) * (0.6 + r * 0.4)
            );
        }
        for (const [a, b, c] of faces) {
            shape.indices.push(base + a, base + b, base + c);
        }
    };
    if (bare) {
        // its picture from the side, on a few cards standing across each other, and from above, on one or two
        const sides = detailed ? 4 : 3;
        for (let k = 0; k < sides; k++) {
            const a = (k / sides) * Math.PI;
            card(
                [0, 0.5, 0],
                [Math.cos(a) * 0.4, 0, Math.sin(a) * 0.4],
                [0, -0.5, 0],
                [Math.sin(a) * 0.4, 1, -Math.cos(a) * 0.4],
                0.85 + k * 0.08,
                LEAVES
            );
        }
        card([0, 0.52, 0], [0.33, 0.04, 0], [0, 0, 0.33], [0, 1, 0], 0.7, TWIGS);
        if (detailed) {
            card([0, 0.74, 0], [0.2, -0.03, 0.2], [-0.2, 0, 0.2], [0, 1, 0], 0.95, TWIGS);
        }
        return shape;
    }
    if (!detailed) {
        ball(0, 0.55, 0, 0.21, 0.32, 0.35, 1);
        if (solid) {
            return shape;
        }
    }

    // the crown, narrower towards the top, its leaves darker inside of it and below
    if (detailed) {
        ball(0, 0.56, 0, 0.17, 0.3, 0.2, 0.4);
    }
    const clumps = detailed ? 58 : 13;
    for (let k = 0; k < clumps; k++) {
        const up = 1 - ((k + 0.5) / clumps) * 1.86;
        const a = k * 2.39996;
        const flat = Math.sqrt(Math.max(1 - up * up, 0));
        const depth = 0.72 + random() * 0.38;
        const dir = [Math.cos(a) * flat, up, Math.sin(a) * flat];
        const wide = 0.265 - up * 0.075 + 0.045 * Math.sin(a * 2 + up * 5);
        const center = [dir[0] * wide * depth, 0.6 + up * 0.36 * depth, dir[2] * wide * depth];

        // tilted away from the surface of the crown, each its own way
        const tilt = () => (random() - 0.5) * 1.3;
        const normal = [dir[0] + tilt(), dir[1] * 0.8 + 0.2 + tilt(), dir[2] + tilt()];
        const n = 1 / Math.max(Math.hypot(...normal), 1e-3);
        const axis = normal.map((value) => value * n);
        const other = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
        const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
        const side = cross(other, axis);
        const m = 1 / Math.hypot(...side);
        const size = (detailed ? 0.13 : 0.2) + random() * 0.05;
        const u = side.map((value) => value * m * size);
        const v = cross(axis, side).map((value) => value * m * size);
        const shade =
            (0.55 + 0.65 * math.smoothstep(0.2, 0.95, center[1])) *
            (0.45 + (depth - 0.72) * 1.7) *
            (0.85 + random() * 0.3);
        card(center, u, v, [dir[0], dir[1] * 0.9 + 0.3, dir[2]], shade, LEAVES);
    }
    if (!detailed) {
        return shape;
    }

    // the pale trunk
    const sides = 5;
    for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        const b = ((k + 1) / sides) * Math.PI * 2;
        const at = (angle, y, r) =>
            add(Math.cos(angle) * r, y, Math.sin(angle) * r, Math.cos(angle), 0, Math.sin(angle), 1.9);
        const p = at(b, 0, 0.018);
        const q = at(a, 0, 0.018);
        const r = at(a, 0.5, 0.01);
        const t = at(b, 0.5, 0.01);
        shape.indices.push(p, q, r, p, r, t);
    }
    return shape;
};

// Where a tree stands and how tall it is, and its color. It is turned by where it is, and shrinks towards
// the edge of the range.
const instancingGLSL = /* glsl */ `
    attribute vec4 aTree;
    attribute vec4 aTreeColor;
    uniform vec4 treeEye;

    mat4 getModelMatrix() {
        float away = distance(treeEye.xyz, aTree.xyz);
        float height = max(aTree.w * (1.0 - smoothstep(treeEye.w * 0.65, treeEye.w, away)), 0.01);
        float turn = aTree.x * 1.73 + aTree.z * 2.41;
        float wide = height * (0.9 + 0.2 * fract(turn * 3.7));
        float c = cos(turn) * wide;
        float s = sin(turn) * wide;
        return mat4(vec4(c, 0.0, s, 0.0), vec4(0.0, height, 0.0, 0.0), vec4(-s, 0.0, c, 0.0), vec4(aTree.xyz, 1.0));
    }
`;

const instancingWGSL = /* wgsl */ `
    attribute aTree: vec4f;
    attribute aTreeColor: vec4f;
    uniform treeEye: vec4f;

    fn getModelMatrix() -> mat4x4f {
        let away = distance(uniform.treeEye.xyz, aTree.xyz);
        let height = max(aTree.w * (1.0 - smoothstep(uniform.treeEye.w * 0.65, uniform.treeEye.w, away)), 0.01);
        let turn = aTree.x * 1.73 + aTree.z * 2.41;
        let wide = height * (0.9 + 0.2 * fract(turn * 3.7));
        let c = cos(turn) * wide;
        let s = sin(turn) * wide;
        return mat4x4f(vec4f(c, 0.0, s, 0.0), vec4f(0.0, height, 0.0, 0.0), vec4f(-s, 0.0, c, 0.0), vec4f(aTree.xyz, 1.0));
    }
`;

// The colors are squared, as the forest is dark, and a byte has little to tell dark colors apart with. The
// trunk, the brightest part of the shape, is pale whatever the color of the leaves. The alpha is how much snow
// there is on the tree.
const colorGLSL = /* glsl */ `
    #ifdef VERTEX_COLOR
        vVertexColor = vec4(vertex_color.rgb * 2.0 * mix(aTreeColor.rgb * aTreeColor.rgb, vec3(0.085, 0.08, 0.072), step(0.9, vertex_color.r)), aTreeColor.a);
    #endif
`;

const colorWGSL = /* wgsl */ `
    #ifdef VERTEX_COLOR
        output.vVertexColor = vec4f(vertex_color.rgb * 2.0 * mix(aTreeColor.rgb * aTreeColor.rgb, vec3f(0.085, 0.08, 0.072), step(0.9, vertex_color.r)), aTreeColor.a);
    #endif
`;

// The clumps of leaves of the solid shapes come from the noise of the ground, from the three sides of the tree.
const diffuseGLSL = /* glsl */ `
    uniform sampler2D treeNoiseMap;

    void getAlbedo() {
        vec3 w = abs(normalize(vNormalW)) + 0.001;
        w /= w.x + w.y + w.z;
        vec3 q = vPositionW / 26.0;
        float leaves = texture2D(treeNoiseMap, q.zy).r * w.x + texture2D(treeNoiseMap, q.xz).r * w.y + texture2D(treeNoiseMap, q.xy).r * w.z;
        float light = texture2D({STD_DIFFUSE_TEXTURE_NAME}, {STD_DIFFUSE_TEXTURE_UV}).r;
        dAlbedo = vVertexColor.rgb * light * 1.27 * (0.35 + 1.3 * smoothstep(0.2, 0.8, leaves));
        #ifdef WINTER
            dAlbedo = mix(dAlbedo, vec3(0.62, 0.66, 0.72), vVertexColor.a * smoothstep(0.2, 0.75, normalize(vNormalW).y) * smoothstep(0.35, 0.65, leaves * 0.6 + light * 0.45)) * snow_tint;
            snowTinted = snow_tint;
        #endif
    }
`;

const diffuseWGSL = /* wgsl */ `
    var treeNoiseMap: texture_2d<f32>;
    var treeNoiseMapSampler: sampler;

    fn getAlbedo() {
        var w = abs(normalize(vNormalW)) + 0.001;
        w = w / (w.x + w.y + w.z);
        let q = vPositionW / 26.0;
        let leaves = textureSample(treeNoiseMap, treeNoiseMapSampler, q.zy).r * w.x +
                     textureSample(treeNoiseMap, treeNoiseMapSampler, q.xz).r * w.y +
                     textureSample(treeNoiseMap, treeNoiseMapSampler, q.xy).r * w.z;
        let light = textureSample({STD_DIFFUSE_TEXTURE_NAME}, {STD_DIFFUSE_TEXTURE_NAME}Sampler, {STD_DIFFUSE_TEXTURE_UV}).r;
        dAlbedo = vVertexColor.rgb * light * 1.27 * (0.35 + 1.3 * smoothstep(0.2, 0.8, leaves));
        #ifdef WINTER
            dAlbedo = mix(dAlbedo, vec3f(0.62, 0.66, 0.72), vec3f(vVertexColor.a * smoothstep(0.2, 0.75, normalize(vNormalW).y) * smoothstep(0.35, 0.65, leaves * 0.6 + light * 0.45))) * uniform.snow_tint;
            snowTinted = uniform.snow_tint;
        #endif
    }
`;

// what the leaves of the autumn turn from and to, and between which tones - the same as terrainTurned of the ground shader
const TURNED = [
    { color: [0.1, 0.1, 0.02], from: -1, to: 0 },
    { color: [0.29, 0.142, 0.015], from: 0.02, to: 0.34 },
    { color: [0.29, 0.092, 0.011], from: 0.38, to: 0.66 },
    { color: [0.17, 0.036, 0.012], from: 0.74, to: 1 }
];

/**
 * The color of a birch in autumn.
 *
 * @param {number} tone - How far it has turned, from 0 to 1.
 * @returns {number[]} The color.
 */
const turnedColor = (tone) => {
    const color = [0, 0, 0];
    for (const step of TURNED) {
        const mix = math.smoothstep(step.from, step.to, tone);
        for (let c = 0; c < 3; c++) {
            color[c] = math.lerp(color[c], step.color[c], mix);
        }
    }
    return color;
};

const fround = Math.fround;
const fract = (/** @type {number} */ v) => v - Math.floor(v);

/**
 * The same as terrainHash4 of the ground shader, in the precision of the graphics card.
 *
 * @param {number} x - The x of the cell.
 * @param {number} y - The y of the cell.
 * @param {number[]} out - The four values.
 */
const hash4 = (x, y, out) => {
    let a = fround(fract(fround(x * fround(0.1031))));
    let b = fround(fract(fround(y * fround(0.103))));
    let c = fround(fract(fround(x * fround(0.0973))));
    let d = fround(fract(fround(y * fround(0.1099))));
    const k = fround(33.33);
    const sum = fround(
        fround(fround(a * fround(d + k)) + fround(b * fround(c + k))) +
            fround(fround(c * fround(a + k)) + fround(d * fround(b + k)))
    );
    a = fround(a + sum);
    b = fround(b + sum);
    c = fround(c + sum);
    d = fround(d + sum);
    out[0] = fract(fround(fround(a + b) * c));
    out[1] = fract(fround(fround(a + c) * b));
    out[2] = fract(fround(fround(b + c) * d));
    out[3] = fract(fround(fround(c + d) * a));
};

const _hash = [0, 0, 0, 0];
const _kind = [0, 0, 0, 0];
const _eye = new Float32Array(4);

export class Trees {
    /** @type {Map<string, Patch>} */
    patches = new Map();

    /**
     * @param {GraphicsDevice} device - The graphics device.
     * @param {Layer} layer - The layer to draw them in.
     * @param {TreeGround} ground - The ground they grow on.
     * @param {Texture} noiseTexture - The noise texture.
     * @param {(material: StandardMaterial) => void} applyShade - Has the mountains shade a material.
     */
    constructor(device, layer, ground, noiseTexture, applyShade) {
        this.device = device;
        this.layer = layer;
        this.ground = ground;
        this.node = new GraphNode('Trees');
        this.format = new VertexFormat(device, [
            { semantic: SEMANTIC_ATTR12, components: 4, type: TYPE_FLOAT32 },
            { semantic: SEMANTIC_ATTR13, components: 4, type: TYPE_UINT8, normalize: true }
        ]);

        const material = new StandardMaterial();
        applyAtmosphere(material);
        applyShade(material);
        this.winter = ground.season === SEASON_WINTER;
        this.leaves = createLeafTexture(device, this.winter);
        material.diffuseMap = this.leaves;
        material.diffuseVertexColor = true;
        material.opacityMap = this.leaves;
        material.opacityMapChannel = 'a';
        material.alphaTest = ALPHA_TEST;
        material.cull = CULLFACE_NONE;
        material.setAttribute('aTree', SEMANTIC_ATTR12);
        material.setAttribute('aTreeColor', SEMANTIC_ATTR13);
        const glsl = material.getShaderChunks(SHADERLANGUAGE_GLSL);
        glsl.set('transformInstancingVS', instancingGLSL);
        glsl.set('litUserMainEndVS', colorGLSL);
        glsl.set('diffusePS', diffuseGLSL);
        const wgsl = material.getShaderChunks(SHADERLANGUAGE_WGSL);
        wgsl.set('transformInstancingVS', instancingWGSL);
        wgsl.set('litUserMainEndVS', colorWGSL);
        wgsl.set('diffusePS', diffuseWGSL);
        material.setParameter('treeNoiseMap', noiseTexture);
        material.setParameter('treeEye', _eye);
        material.update();
        this.material = material;

        // by kind, near and far
        this.meshes = [false, true].map((conifer) =>
            [true, false].map((detailed) => this._createMesh(createTreeShape(conifer, detailed, false, this.winter)))
        );
        this.meshes.flat().forEach((mesh) => mesh.incRefCount());

        // the trees in the gardens, by the patch they are in
        /** @type {Map<string, Tree[]>} */
        this.planted = new Map();
        for (const tree of ground.settlements.trees) {
            const key = `${Math.floor(tree.x / PATCH_SIZE)},${Math.floor(tree.z / PATCH_SIZE)}`;
            this.planted.set(key, [...(this.planted.get(key) ?? []), tree]);
        }
    }

    destroy() {
        this.patches.forEach((patch) => this._remove(patch));
        this.patches.clear();
        this.meshes.flat().forEach((mesh) => mesh.destroy());
        this.material.destroy();
        this.leaves.destroy();
    }

    /**
     * Creates the mesh of a tree.
     *
     * @param {TreeShape} shape - Its shape.
     * @returns {Mesh} The mesh.
     * @private
     */
    _createMesh({ positions, normals, shades, uvs, indices }) {
        const mesh = new Mesh(this.device);
        mesh.setPositions(positions);
        mesh.setNormals(normals);

        // half as bright, as some of the shades are above one
        mesh.setColors32(shades.flatMap((shade) => [...new Array(3).fill(math.clamp(shade * 0.5 * 255, 0, 255)), 255]));
        mesh.setUvs(0, uvs);
        mesh.setIndices(indices);
        mesh.update(PRIMITIVE_TRIANGLES);
        return mesh;
    }

    /**
     * The noise of the ground, for one of its channels.
     *
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @param {number} scale - The scale.
     * @param {number} channel - The channel.
     * @returns {number} The noise.
     * @private
     */
    _noise(x, z, scale, channel) {
        return groundNoiseAt(this.ground.noise, x, z, scale, channel);
    }

    /**
     * How dense the forest is at a point - the same as in the ground shader, cheapest things first.
     *
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @param {number} y - The height of the ground.
     * @returns {number} The density, from 0 to 1.
     * @private
     */
    _density(x, z, y) {
        const { level, rivers, map, settlements } = this.ground;

        // they end where the level does, past which it does not know how high the ground is
        const inside = 1 - math.smoothstep(0.95, 0.985, Math.max(Math.abs(x), Math.abs(z)) / level.extent);
        const height = math.smoothstep(5, 13, y) * inside;
        if (height === 0 || y > 410) {
            return 0;
        }

        // the maps, between their pixels
        const { size, transform, surfacePixels } = level;
        const u = math.clamp((x * transform[0] + transform[1]) * size - 0.5, 0, size - 1.001);
        const v = math.clamp((z * transform[0] + transform[1]) * size - 0.5, 0, size - 1.001);
        const i = Math.floor(u);
        const j = Math.floor(v);
        const at = (/** @type {Uint8Array} */ pixels, /** @type {number} */ channel) => {
            const o = (j * size + i) * 4 + channel;
            const a = math.lerp(pixels[o], pixels[o + 4], u - i);
            const b = math.lerp(pixels[o + size * 4], pixels[o + size * 4 + 4], u - i);
            return math.lerp(a, b, v - j) / 255;
        };
        const nx = at(surfacePixels, 0) * 2 - 1;
        const nz = at(surfacePixels, 1) * 2 - 1;
        const lean = nx * nx + nz * nz;
        const slope = Math.sqrt(lean / Math.max(1 - lean, 0.01));
        if (slope > 1.3) {
            return 0;
        }
        const ridge = at(surfacePixels, 2) * 2 - 1;
        const broadR = this._noise(x, z, 830, 0);
        const macroB = this._noise(x, z, 4100, 2);
        const shelter = broadR * 0.45 + macroB * 0.4 + 0.075 - ridge * 0.5;
        if (shelter < 0.12) {
            return 0;
        }
        const river = rivers.at(x, z);
        const riverside = river ? 1 - math.smoothstep(12, 44, Math.hypot(river.x, river.z)) : 0;
        const mediumR = this._noise(x, z, 131, 0);
        const fineA = this._noise(x, z, 27, 3);
        let forest =
            height *
            math.smoothstep(0.53, 0.66, shelter + (mediumR - 0.5) * 0.5 + (fineA - 0.5) * 0.25 + riverside * 0.07);
        if (forest < 0.2) {
            return 0;
        }
        forest *= 1 - math.smoothstep(0.75, 1.05, slope + (this._noise(x, z, 131, 2) - 0.5) * 0.5);
        forest *= 1 - math.smoothstep(170, 330, y + (this._noise(x, z, 830, 2) - 0.5) * 160);
        if (river) {
            forest *= math.smoothstep(2, 6, river.edge);
        }
        if (forest < 0.2) {
            return 0;
        }

        const built = at(map, 3);
        if (built > 0) {
            forest *=
                1 -
                math.smoothstep(0.12, 0.42, built + (this._noise(x, z, 830, 1) - 0.5) * 0.35) *
                    (1 - math.smoothstep(0.16, 0.36, slope)) *
                    math.smoothstep(2.5, 5, y);
            if (forest > 0.2 && !settlements.isFree({ x, z, yaw: 0, length: 3, width: 3 }, 1.5)) {
                return 0;
            }
        }
        if (at(map, 2) < 0.9) {
            const wayX = (at(map, 0) * 2 - 1) * ROAD_REACH;
            const wayZ = (at(map, 1) * 2 - 1) * ROAD_REACH;
            forest *= math.smoothstep(5, 9, Math.hypot(wayX, wayZ));
        }
        return forest;
    }

    /**
     * Grows the trees of a patch.
     *
     * @param {number} px - Which one it is, along x.
     * @param {number} pz - Which one it is, along z.
     * @returns {Patch} The patch.
     * @private
     */
    _grow(px, pz) {
        const { ground, device, layer, winter } = this;
        const autumn = ground.season === SEASON_AUTUMN;
        const kinds = [[], []];
        let low = Infinity;
        let high = -Infinity;
        const put = (conifer, x, y, z, height, light, shade, yellow, turn) => {
            const tint = conifer ? [0.62, 0.78, 0.95] : yellow ? [1.35, 1.18, 0.8] : [1.1, 1.05, 0.9];
            let base = [0.018 + light * 0.028, 0.034 + light * 0.04, 0.012 + light * 0.008].map(
                (value, c) => value * tint[c]
            );
            if (winter && !conifer) {
                base = [0.09, 0.076, 0.068].map((value) => value * (0.7 + light * 0.6));
            } else if (autumn && !conifer) {
                base = turnedColor(0.5 + (light - 0.5) * 2.4 + (turn - 0.5) * 0.6);
            }
            const color = base.map((value) => Math.sqrt(value * shade) * 255);
            const snow = winter ? (conifer ? 0.17 : 0.06) : 0;
            kinds[conifer ? 1 : 0].push([x, y - 0.4, z, height, ...color, snow * 255]);
            low = Math.min(low, y);
            high = Math.max(high, y + height);
        };
        for (let j = 0; j < PATCH_CELLS; j++) {
            for (let i = 0; i < PATCH_CELLS; i++) {
                const cx = px * PATCH_CELLS + i;
                const cz = pz * PATCH_CELLS + j;
                hash4(cx, cz, _hash);
                const x = (cx + 0.15 + _hash[0] * 0.7) * CELL;
                const z = (cz + 0.15 + _hash[1] * 0.7) * CELL;
                const y = ground.level.heightAt(x, z);
                if (_hash[3] >= this._density(x, z, y) * 1.4 - 0.3) {
                    continue;
                }
                hash4(cx + 0.5, cz + 0.5, _kind);

                // the spruces stand together
                const conifer =
                    _kind[1] <
                    0.06 +
                        0.8 *
                            math.smoothstep(
                                0.5,
                                0.68,
                                this._noise(x, z, 830, 3) * 0.7 + this._noise(x, z, 131, 3) * 0.3
                            );
                const radius = (0.42 + 0.3 * fract(_hash[2] * 13)) * CELL;
                const height = radius * (conifer ? 3.5 : 2.6) * (0.75 + _kind[2] * 0.5);

                // the color the crown is painted in
                const light = this._noise(x, z, 131, 1) * 0.5 + this._noise(x, z, 27, 2) * 0.5;
                put(conifer, x, y, z, height, light, (0.7 + 0.6 * _kind[0]) * 1.25, _kind[1] > 0.85, _kind[3]);
            }
        }
        for (const { x, z, height, conifer, tint } of this.planted.get(`${px},${pz}`) ?? []) {
            put(conifer, x, ground.level.heightAt(x, z), z, height, tint, 1.3, tint > 0.7, fract(tint * 7));
        }

        const patch = { x: (px + 0.5) * PATCH_SIZE, z: (pz + 0.5) * PATCH_SIZE, trees: [] };
        kinds.forEach((list, kind) => {
            if (list.length === 0) {
                return;
            }
            const data = new ArrayBuffer(list.length * 20);
            const floats = new Float32Array(data);
            const bytes = new Uint8Array(data);
            list.forEach((tree, k) => {
                floats.set(tree.slice(0, 4), k * 5);
                bytes.set(tree.slice(4), k * 20 + 16);
            });
            const buffer = new VertexBuffer(device, this.format, list.length, { data });
            const meshInstance = new MeshInstance(this.meshes[kind][1], this.material, this.node);
            meshInstance.castShadows = false;

            // before the ground, which then only has to be shaded where no tree covers it
            meshInstance.drawBucket = 180;
            meshInstance.setInstancing(buffer, true);
            meshInstance.setCustomAabb(
                new BoundingBox(
                    new Vec3(patch.x, (low + high) / 2, patch.z),
                    new Vec3(PATCH_SIZE / 2 + 5, (high - low) / 2 + 2, PATCH_SIZE / 2 + 5)
                )
            );
            layer.addMeshInstances([meshInstance]);
            patch.trees.push({ buffer, meshInstance, conifer: kind === 1 });
        });
        return patch;
    }

    /**
     * Removes the trees of a patch.
     *
     * @param {Patch} patch - The patch.
     * @private
     */
    _remove(patch) {
        for (const { buffer, meshInstance } of patch.trees) {
            this.layer.removeMeshInstances([meshInstance]);
            meshInstance.destroy();
            buffer.destroy();
        }
    }

    /**
     * Grows the trees the camera is getting close to, and removes the ones it has left behind.
     *
     * @param {Vec3} eye - The position of the camera.
     */
    update(eye) {
        _eye[0] = eye.x;
        _eye[1] = eye.y;
        _eye[2] = eye.z;
        _eye[3] = TREE_RANGE;
        this.material.setParameter('treeEye', _eye);

        // how far they reach along the ground
        const above = eye.y - Math.max(this.ground.level.heightAt(eye.x, eye.z), 0);
        const reach = Math.sqrt(Math.max(TREE_RANGE * TREE_RANGE - above * above, 0));
        const half = PATCH_SIZE * 0.71;
        for (const [key, patch] of this.patches) {
            const away = Math.hypot(patch.x - eye.x, patch.z - eye.z);
            if (away > TREE_RANGE + PATCH_SIZE * 2) {
                this._remove(patch);
                this.patches.delete(key);
                continue;
            }
            const near = Math.hypot(Math.max(away - half, 0), above) < NEAR_RANGE;
            for (const { meshInstance, conifer } of patch.trees) {
                const mesh = this.meshes[conifer ? 1 : 0][near ? 0 : 1];
                if (meshInstance.mesh !== mesh) {
                    meshInstance.mesh = mesh;
                }
                meshInstance.visible = away - half < reach;
            }
        }
        if (reach === 0) {
            return;
        }

        // the nearest ones that are missing first
        const missing = [];
        const cx = Math.floor(eye.x / PATCH_SIZE);
        const cz = Math.floor(eye.z / PATCH_SIZE);
        const around = Math.ceil((reach + half) / PATCH_SIZE);
        for (let j = cz - around; j <= cz + around; j++) {
            for (let i = cx - around; i <= cx + around; i++) {
                const away = Math.hypot((i + 0.5) * PATCH_SIZE - eye.x, (j + 0.5) * PATCH_SIZE - eye.z);
                if (away - half < reach && !this.patches.has(`${i},${j}`)) {
                    missing.push({ i, j, away });
                }
            }
        }
        missing.sort((a, b) => a.away - b.away);
        const start = performance.now();
        for (const { i, j } of missing) {
            this.patches.set(`${i},${j}`, this._grow(i, j));
            if (performance.now() - start > (missing.length > 30 ? START_BUDGET : BUDGET)) {
                break;
            }
        }
    }
}
