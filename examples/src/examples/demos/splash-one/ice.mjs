// The drift ice of the Splash One demo - what breaks off the ice in the fjords, and off the glaciers, and
// gathers along the shores in winter.
//
// Most of it is flat - floes, from the size of a football pitch down to brash, and the shader of the water
// paints those, from a map of their shapes made here. What stands up out of the water are the icebergs. There
// are only a few shapes of them, but each one can be of any size and turned any way. On the water around it
// each one has its shadow, its reflection, and the turquoise glow of the ice below the surface.

import {
    ADDRESS_REPEAT,
    BLEND_MULTIPLICATIVE,
    BLEND_NORMAL,
    BUFFER_DYNAMIC,
    CULLFACE_BACK,
    CULLFACE_FRONT,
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
    SEMANTIC_NORMAL,
    SEMANTIC_POSITION,
    SHADERLANGUAGE_GLSL,
    SHADERLANGUAGE_WGSL,
    ShaderMaterial,
    StandardMaterial,
    TYPE_FLOAT32,
    Texture,
    Vec3,
    VertexBuffer,
    VertexFormat,
    math,
    platform
} from 'playcanvas';

import { applyAtmosphere, atmosphereChunks, cloudShadowChunks } from './atmosphere.mjs';
import { createNoise } from './landscape.mjs';
import { snowLightGLSL, snowLightWGSL } from './snow.mjs';

/**
 * @import { Color, GraphicsDevice, Layer } from 'playcanvas'
 * @import { Settlements } from './settlements.mjs'
 */

/**
 * The shape of an iceberg, about one meter from its middle to its edge.
 *
 * @typedef {object} BergShape
 * @property {(angle: number) => number} outline - How far it reaches at the waterline, in a direction.
 * @property {(x: number, z: number) => number} top - How high it is at a point.
 */

/**
 * An iceberg.
 *
 * @typedef {object} Berg
 * @property {number} x - The x coordinate.
 * @property {number} z - The z coordinate.
 * @property {number} radius - How far it reaches from its middle.
 * @property {number} yaw - How it is turned, in radians.
 * @property {number} tall - How much taller than its shape it is.
 * @property {number} tint - How blue its ice is, from 0 to 1.
 * @property {number} shape - Which shape it has.
 */

// how many floes there are along each side of the map of floes, and how far from the edge of a floe the map can
// tell, as a part of the size of a floe
export const FLOES = 12;
export const FLOE_DEPTH = 0.7;

const FLOE_MAP_SIZE = 512;

/** @type {Uint8Array|null} */
let floePixels = null;

/**
 * Works out the shapes of the floes - the cells around scattered points, some of which have grown together.
 *
 * @returns {Uint8Array} The map, with how far each point is from the edge of its floe in red, the number of the
 * floe, which decides how much ice there has to be for it to be there, in green, and how bright it is in blue.
 */
const createFloePixels = () => {
    const size = FLOE_MAP_SIZE;
    const count = FLOES;
    let state = 4711;
    const random = () => {
        state = (state * 9301 + 49297) % 233280;
        return state / 233280;
    };
    const points = [];
    for (let j = 0; j < count; j++) {
        for (let i = 0; i < count; i++) {
            points.push({
                x: i + 0.5 + (random() - 0.5) * 0.86,
                y: j + 0.5 + (random() - 0.5) * 0.86,
                floe: j * count + i
            });
        }
    }

    // some are one floe with the one beside or below them
    points.forEach((point, o) => {
        if (random() < 0.3) {
            const next =
                random() < 0.5 ? ((o + 1) % count === 0 ? o + 1 - count : o + 1) : (o + count) % (count * count);
            point.floe = points[next].floe;
        }
    });
    const numbers = points.map(() => random());
    const shades = points.map(() => random());

    const noise = createNoise(97);
    const pixels = new Uint8Array(size * size * 4);
    const near = new Float32Array(25 * 3);
    for (let y = 0, o = 0; y < size; y++) {
        for (let x = 0; x < size; x++, o += 4) {
            // the edges are not quite straight
            const u = (x + 0.5) / size;
            const v = (y + 0.5) / size;
            const px = u * count + noise(u * 48, v * 48, 48) * 0.07 + noise(u * 120, v * 120, 120) * 0.025;
            const py =
                v * count + noise(u * 48 + 7.3, v * 48 + 3.1, 48) * 0.07 + noise(u * 120 + 9.7, v * 120, 120) * 0.025;
            const ci = Math.floor(px);
            const cj = Math.floor(py);
            let nearest = 0;
            let least = Infinity;
            for (let j = -2, k = 0; j <= 2; j++) {
                for (let i = -2; i <= 2; i++, k += 3) {
                    const wi = (((ci + i) % count) + count) % count;
                    const wj = (((cj + j) % count) + count) % count;
                    const point = points[wj * count + wi];
                    const dx = point.x + ci + i - wi - px;
                    const dy = point.y + cj + j - wj - py;
                    near[k] = dx;
                    near[k + 1] = dy;
                    near[k + 2] = point.floe;
                    const d = dx * dx + dy * dy;
                    if (d < least) {
                        least = d;
                        nearest = k;
                    }
                }
            }
            const ax = near[nearest];
            const ay = near[nearest + 1];
            const floe = near[nearest + 2];
            let edge = FLOE_DEPTH;
            for (let k = 0; k < 75; k += 3) {
                if (near[k + 2] !== floe) {
                    const bx = near[k] - ax;
                    const by = near[k + 1] - ay;
                    edge = Math.min(edge, ((ax + near[k]) * bx + (ay + near[k + 1]) * by) / (2 * Math.hypot(bx, by)));
                }
            }
            pixels[o] = (Math.max(edge, 0) / FLOE_DEPTH) * 255;
            pixels[o + 1] = numbers[floe] * 255;
            pixels[o + 2] = shades[floe] * 255;
            pixels[o + 3] = 255;
        }
    }
    return pixels;
};

/**
 * Creates the map of the shapes of the floes, which tiles.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @returns {Texture} The texture.
 */
export const createFloeTexture = (device) => {
    // they are the same every winter
    floePixels ??= createFloePixels();
    const texture = new Texture(device, {
        name: 'IceFloes',
        width: FLOE_MAP_SIZE,
        height: FLOE_MAP_SIZE,
        format: PIXELFORMAT_RGBA8,
        mipmaps: true,
        minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
        magFilter: FILTER_LINEAR,
        addressU: ADDRESS_REPEAT,
        addressV: ADDRESS_REPEAT,
        anisotropy: 8,
        levels: [floePixels]
    });
    return texture;
};

// the shapes, and how many icebergs of each there are for one of the others
const TABLE = 0;
const WEDGE = 1;
const DOME = 2;
const PEAKS = 3;
const DOCK = 4;
const BLOCK = 5;
const SLAB = 6;
const KINDS = [TABLE, WEDGE, WEDGE, DOME, PEAKS, PEAKS, PEAKS, DOCK, BLOCK, BLOCK, SLAB];

// how far apart the icebergs are where there is the most ice, the smallest and the largest radius of one, and how
// far from the center of the map there are any
const BERG_SPACING = platform.mobile ? 120 : 84;
const SMALLEST = 4;
const LARGEST = 62;
const BERG_REACH = 7900;

// the size of the cells of the grid to look up which icebergs are at a place
const BERG_CELL = 160;

// how far the camera moves before what it sees of them is worked out again, how small they are when they have
// shrunk to nothing, as a part of their distance, and how near they are drawn in detail, and with what surrounds
// them on the water
const BERG_STEP = 20;
const BERG_SMALLEST = 0.0011;
const BERG_NEAR = 700;
const BERG_WATER = 3800;

/**
 * Makes up the shape of an iceberg.
 *
 * @param {number} kind - The kind of shape.
 * @param {() => number} random - The random numbers.
 * @returns {BergShape} The shape.
 */
const createBergShape = (kind, random) => {
    const noise = createNoise(Math.floor(random() * 10000));

    // broken off along straight lines, with a bite or two out of it
    const sides = [];
    const count = 7 + Math.floor(random() * 3);
    for (let k = 0; k < count; k++) {
        sides.push([((k + random() * 0.8) / count) * Math.PI * 2, 0.72 + random() * 0.24]);
    }
    const bites = [0, 1].map(() => [random() * Math.PI * 2, 0.08 + random() * 0.2, 0.18 + random() * 0.3]);
    const squash = kind === DOCK ? 0.62 : 0.66 + random() * 0.3;
    const outline = (/** @type {number} */ angle) => {
        let reach = 1.06;
        for (const [side, distance] of sides) {
            const c = Math.cos(angle - side);
            if (c > 0.05) {
                reach = Math.min(reach, distance / c);
            }
        }
        for (const [bite, depth, width] of bites) {
            const away = Math.atan2(Math.sin(angle - bite), Math.cos(angle - bite)) / width;
            reach -= depth * Math.exp(-away * away);
        }
        return reach / Math.hypot(Math.cos(angle), Math.sin(angle) / squash);
    };

    // flat faces, one leaning this way and the next one that way
    const planes = new Array(6)
        .fill(0)
        .map(() => [(random() - 0.5) * 1.3, (random() - 0.5) * 1.3, 0.75 + random() * 0.45]);
    const faces = (/** @type {number} */ x, /** @type {number} */ z) =>
        planes.reduce((low, [a, b, h]) => Math.min(low, a * x + b * z + h), 1);
    const spires = new Array(5)
        .fill(0)
        .map((_, k) => [
            (random() - 0.5) * 1.05,
            (random() - 0.5) * 0.9 * squash,
            k === 0 ? 1 : 0.35 + random() * 0.45,
            0.9 + random() * 1.1
        ]);
    const tilt = (random() - 0.5) * 0.3;

    // where the ice has cracked and crumbled, sharp ridges with gullies between them
    const crags = (/** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ depth) =>
        1 - depth * (Math.abs(noise(x * 1.9 + 3, z * 1.9)) * 1.25 + Math.abs(noise(x * 3.9, z * 3.9 + 9)) * 0.5);

    const shapes = {
        // the edge of an ice shelf, with cracks across it
        [TABLE]: (x, z) =>
            0.3 *
            (0.92 +
                tilt * x +
                noise(x * 2.3, z * 2.3) * 0.06 -
                Math.max(0, 0.12 - Math.abs(noise(x * 1.1 + 5, z * 1.1))) * 1.6) *
            crags(x, z, 0.12),
        // tipped over, with a cliff on one side
        [WEDGE]: (x, z) =>
            0.72 *
            (0.1 + 0.9 * math.smoothstep(-0.95, 0.72, x + noise(x * 1.7, z * 1.7) * 0.22)) *
            (0.7 + 0.3 * faces(x, z)) *
            crags(x, z, 0.5),
        // rolled over, and washed smooth
        [DOME]: (x, z) =>
            0.5 *
            Math.pow(Math.max(1 - Math.pow(Math.hypot(x, z / squash), 2.3), 0), 0.62) *
            (0.8 + noise(x * 1.5, z * 1.5) * 0.38) *
            crags(x, z, 0.14),
        // spires, with ridges between them
        [PEAKS]: (x, z) =>
            1.08 *
            Math.max(
                0.1 + 0.12 * faces(x, z),
                ...spires.map(([px, pz, h, s]) => h * (1 - Math.pow(Math.hypot(x - px, z - pz), 0.8) * s))
            ) *
            crags(x, z, 0.55),
        // two towers, with the sea washing in between them
        [DOCK]: (x, z) =>
            0.85 *
            Math.max(
                0.05,
                1 - Math.pow(Math.hypot(x + 0.62, z * 0.8) * 1.9, 2.2),
                0.72 - Math.pow(Math.hypot(x - 0.64, z * 0.7) * 1.7, 2)
            ) *
            crags(x, z, 0.5),
        [BLOCK]: (x, z) => 0.66 * Math.max(faces(x, z), 0.16) * crags(x, z, 0.42),
        // hardly out of the water
        [SLAB]: (x, z) =>
            0.13 * (0.8 + noise(x * 2, z * 2) * 0.35 + 0.8 * math.smoothstep(0.35, 0.8, noise(x * 1.2 + 3, z * 1.2)))
    };
    return { outline, top: shapes[kind] };
};

/**
 * Builds the triangles of an iceberg, from rings around its middle.
 *
 * @param {BergShape} shape - Its shape.
 * @param {boolean} detailed - Whether it is for up close.
 * @returns {{ positions: number[], normals: number[] }} Its triangles.
 */
const createBergTriangles = ({ outline, top }, detailed) => {
    // How far out each ring is, how much of the height there it reaches, and how many points it has - the outer ones
    // are the cliff, which the waves have undercut.
    const rings = detailed
        ? [
              [1, -1, 34],
              [0.985, 0.06, 34],
              [1, 0.3, 34],
              [0.97, 0.7, 34],
              [0.91, 1, 34],
              [0.78, 1, 28],
              [0.62, 1, 22],
              [0.45, 1, 16],
              [0.28, 1, 10],
              [0.12, 1, 5]
          ]
        : [
              [1, -1, 13],
              [0.99, 0.4, 13],
              [0.9, 1, 13],
              [0.55, 1, 8],
              [0.2, 1, 4]
          ];
    const jag = createNoise(11);
    const point = (ring, k) => {
        const [out, up, count] = rings[ring];
        const s = k % count;
        const cliff = ring < 5 || !detailed;

        // those on top are scattered, so nothing shows of the rings
        const angle =
            ((s + (cliff ? (ring % 2) * 0.35 : jag(s * 1.37 + 0.5, ring * 2.71) * 0.7)) / count) * Math.PI * 2;
        const moved = detailed && ring > 0 ? jag(s * 0.83, ring * 0.61) * (cliff ? 0.09 : 0.16) : 0;
        const reach = outline(angle) * (out + moved);
        const x = Math.cos(angle) * reach;
        const z = Math.sin(angle) * reach;
        const inner = out > 0.9 ? 0.9 / out : 1;
        return [x, up < 0 ? -0.05 : Math.max(top(x * inner, z * inner), 0.03) * up, z];
    };
    const triangles = [];
    for (let r = 0; r < rings.length - 1; r++) {
        // around both rings at once, a step along whichever of them is behind
        const outer = rings[r][2];
        const next = rings[r + 1][2];
        for (let i = 0, j = 0; i < outer || j < next;) {
            if (j === next || (i < outer && (i + 1) / outer <= (j + 1) / next)) {
                triangles.push([point(r, i), point(r + 1, j), point(r, i + 1)]);
                i++;
            } else {
                triangles.push([point(r, i), point(r + 1, j), point(r + 1, j + 1)]);
                j++;
            }
        }
    }
    const last = rings.length - 1;
    const middle = [0, Math.max(top(0, 0), 0.03), 0];
    for (let s = 0; s < rings[last][2]; s++) {
        triangles.push([point(last, s), middle, point(last, s + 1)]);
    }

    // smooth across the gentle edges, and sharp across the others
    const normals = triangles.map(([a, b, c]) => {
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    });
    const key = (/** @type {number[]} */ p) => p.map((value) => Math.round(value * 1e4)).join();
    /** @type {Map<string, number[]>} */
    const around = new Map();
    triangles.forEach((triangle, t) => triangle.forEach((p) => around.set(key(p), [...(around.get(key(p)) ?? []), t])));
    const result = { positions: [], normals: [] };
    triangles.forEach((triangle, t) => {
        const own = normals[t];
        const length = Math.hypot(...own);
        if (length < 1e-7) {
            return;
        }
        for (const p of triangle) {
            const sum = [0, 0, 0];
            for (const o of around.get(key(p)) ?? []) {
                const other = normals[o];
                const size = Math.hypot(...other);
                if (own[0] * other[0] + own[1] * other[1] + own[2] * other[2] > 0.93 * length * size) {
                    sum.forEach((_, c) => (sum[c] += other[c]));
                }
            }
            const size = Math.hypot(...sum) || 1;
            result.positions.push(...p);
            result.normals.push(...sum.map((value) => value / size));
        }
    });
    return result;
};

/**
 * Builds what shows of an iceberg below the water - a ring around it, which fades out. How much of it shows is in
 * the x of the normals.
 *
 * @param {BergShape} shape - Its shape.
 * @returns {{ positions: number[], normals: number[] }} Its triangles.
 */
const createGlowTriangles = ({ outline }) => {
    const segments = 26;
    const rings = [
        [0.86, 1],
        [1.02, 1],
        [1.12, 0.62],
        [1.24, 0.25],
        [1.4, 0]
    ];
    const noise = createNoise(23);
    const result = { positions: [], normals: [] };
    const add = (ring, segment) => {
        const s = segment % segments;
        const angle = (s / segments) * Math.PI * 2;
        const [out, amount] = rings[ring];
        const reach = outline(angle) * (1 + (out - 1) * (out > 1 ? 1 + noise(s * 0.5, 3) * 0.9 : 1));
        result.positions.push(Math.cos(angle) * reach, 0, Math.sin(angle) * reach);
        result.normals.push(amount, 1, 0);
    };
    for (let r = 0; r < rings.length - 1; r++) {
        for (let s = 0; s < segments; s++) {
            add(r, s);
            add(r, s + 1);
            add(r + 1, s + 1);
            add(r, s);
            add(r + 1, s + 1);
            add(r + 1, s);
        }
    }
    return result;
};

// Where an iceberg is, how large, and how it is turned, and then how tall it is, and how blue.
const instancingGLSL = /* glsl */ `
    attribute vec4 aBerg;
    attribute vec4 aBergMore;

    mat4 getModelMatrix() {
        float c = cos(aBerg.w) * aBerg.z;
        float s = sin(aBerg.w) * aBerg.z;
        return mat4(vec4(c, 0.0, s, 0.0), vec4(0.0, aBerg.z * aBergMore.x, 0.0, 0.0), vec4(-s, 0.0, c, 0.0), vec4(aBerg.x, 0.0, aBerg.y, 1.0));
    }
`;

const instancingWGSL = /* wgsl */ `
    attribute aBerg: vec4f;
    attribute aBergMore: vec4f;

    fn getModelMatrix() -> mat4x4f {
        let c = cos(aBerg.w) * aBerg.z;
        let s = sin(aBerg.w) * aBerg.z;
        return mat4x4f(vec4f(c, 0.0, s, 0.0), vec4f(0.0, aBerg.z * aBergMore.x, 0.0, 0.0), vec4f(-s, 0.0, c, 0.0), vec4f(aBerg.x, 0.0, aBerg.y, 1.0));
    }
`;

const tintGLSL = /* glsl */ `
    #ifdef VERTEX_COLOR
        vVertexColor = aBergMore;
    #endif
`;

const tintWGSL = /* wgsl */ `
    #ifdef VERTEX_COLOR
        output.vVertexColor = aBergMore;
    #endif
`;

// Snow lies on top, and the cliffs show the ice - in layers, one for each year it fell in, with the odd vein of
// clear blue where water has frozen in a crack. Along the water it is wet, and washed green.
const diffuseGLSL = /* glsl */ `
    uniform sampler2D iceNoiseMap;

    void getAlbedo() {
        vec3 q = vPositionW;
        vec3 N = normalize(vNormalW);
        vec4 broad = texture2D(iceNoiseMap, (q.xz + q.y * 0.7) / 142.0);
        vec4 fine = texture2D(iceNoiseMap, vec2(q.x + q.z, q.y * 1.6 + q.z * 0.3) / 34.0);
        vec4 layers = texture2D(iceNoiseMap, vec2((q.x + q.z) * 0.002, q.y * 0.0225 + (q.x - q.z) * 0.00175));
        float snow = smoothstep(0.38, 0.78, N.y + (broad.r - 0.5) * 0.5 + (fine.r - 0.5) * 0.3);
        float blue = clamp(vVertexColor.y + (broad.b - 0.5) * 0.9, 0.0, 1.0);
        vec3 ice = mix(vec3(0.64, 0.74, 0.8), vec3(0.32, 0.55, 0.74), blue);
        ice *= 0.74 + 0.36 * smoothstep(0.3, 0.7, layers.g * 0.65 + fine.g * 0.35);
        ice = mix(ice, vec3(0.1, 0.38, 0.55), smoothstep(0.66, 0.72, layers.a * 0.8 + fine.b * 0.2) * 0.55);
        vec3 color = mix(ice, vec3(0.74, 0.77, 0.81) * (0.9 + 0.2 * fine.a), snow);
        float wet = 1.0 - smoothstep(0.3, 1.9, q.y + (fine.a - 0.5) * 2.0);
        color = mix(color, vec3(0.15, 0.39, 0.48), wet * 0.75);
        snowTinted = snow_tint;
        dAlbedo = color * snow_tint;
    }
`;

const diffuseWGSL = /* wgsl */ `
    var iceNoiseMap: texture_2d<f32>;
    var iceNoiseMapSampler: sampler;

    fn getAlbedo() {
        let q = vPositionW;
        let N = normalize(vNormalW);
        let broad = textureSample(iceNoiseMap, iceNoiseMapSampler, (q.xz + q.y * 0.7) / 142.0);
        let fine = textureSample(iceNoiseMap, iceNoiseMapSampler, vec2f(q.x + q.z, q.y * 1.6 + q.z * 0.3) / 34.0);
        let layers = textureSample(iceNoiseMap, iceNoiseMapSampler, vec2f((q.x + q.z) * 0.002, q.y * 0.0225 + (q.x - q.z) * 0.00175));
        let snow = smoothstep(0.38, 0.78, N.y + (broad.r - 0.5) * 0.5 + (fine.r - 0.5) * 0.3);
        let blue = clamp(vVertexColor.y + (broad.b - 0.5) * 0.9, 0.0, 1.0);
        var ice = mix(vec3f(0.64, 0.74, 0.8), vec3f(0.32, 0.55, 0.74), vec3f(blue));
        ice = ice * (0.74 + 0.36 * smoothstep(0.3, 0.7, layers.g * 0.65 + fine.g * 0.35));
        ice = mix(ice, vec3f(0.1, 0.38, 0.55), vec3f(smoothstep(0.66, 0.72, layers.a * 0.8 + fine.b * 0.2) * 0.55));
        var color = mix(ice, vec3f(0.74, 0.77, 0.81) * (0.9 + 0.2 * fine.a), vec3f(snow));
        let wet = 1.0 - smoothstep(0.3, 1.9, q.y + (fine.a - 0.5) * 2.0);
        color = mix(color, vec3f(0.15, 0.39, 0.48), vec3f(wet * 0.75));
        snowTinted = uniform.snow_tint;
        dAlbedo = color * uniform.snow_tint;
    }
`;

// Snow and ice reflect the light of the sky back and forth, until little of its blue is left.
const ambientGLSL = /* glsl */ `
    vec3 modifyAmbient(vec3 ambient, vec3 worldNormal) {
        vec3 light = snowAmbient(ambient);
        return mix(light, vec3(dot(light, vec3(0.3, 0.6, 0.1))), 0.42 + 0.22 * snow_ambient.a) * vec3(1.45, 1.36, 1.3) * (0.72 + 0.28 * worldNormal.y);
    }

    float getReflectionOcclusion() {
        return 1.0;
    }
`;

const ambientWGSL = /* wgsl */ `
    fn modifyAmbient(ambient: vec3f, worldNormal: vec3f) -> vec3f {
        let light = snowAmbient(ambient);
        return mix(light, vec3f(dot(light, vec3f(0.3, 0.6, 0.1))), vec3f(0.42 + 0.22 * uniform.snow_ambient.a)) * vec3f(1.45, 1.36, 1.3) * (0.72 + 0.28 * worldNormal.y);
    }

    fn getReflectionOcclusion() -> f32 {
        return 1.0;
    }
`;

// What surrounds an iceberg on the water. The reflection is the iceberg upside down, each point of it moved along
// the view to where it shows on the water. The shadow is the iceberg flattened onto the water, along the light of
// the sun. The glow of the ice below the surface is flat to begin with.
const waterVertexGLSL = /* glsl */ `
    attribute vec3 vertex_position;
    attribute vec3 vertex_normal;
    attribute vec4 aBerg;
    attribute vec4 aBergMore;

    uniform mat4 matrix_viewProjection;
    uniform vec3 view_position;
    uniform sampler2D bergReliefMap;
    uniform vec2 bergLevel;
    uniform vec3 uSunDir;

    varying vec3 vWorldPos;
    varying vec3 vNormal;
    varying vec3 vPoint;
    varying float vLit;

    vec3 bergTurn(vec3 v) {
        float c = cos(aBerg.w);
        float s = sin(aBerg.w);
        return vec3(c * v.x - s * v.z, v.y, s * v.x + c * v.z);
    }

    void main(void) {
        vec3 world = bergTurn(vertex_position) * aBerg.z * vec3(1.0, aBergMore.x, 1.0) + vec3(aBerg.x, 0.0, aBerg.y);
        world.y = max(world.y, 0.0);
        vPoint = world;
        #ifdef BERG_GLOW
            vNormal = vertex_normal;
        #else
            vNormal = bergTurn(vertex_normal);
        #endif

        // how far the water is above the shadow of the mountains
        vec2 relief = textureLod(bergReliefMap, aBerg.xy * bergLevel.x + bergLevel.y, 0.0).xy;
        vLit = smoothstep(-10.0, 8.0, relief.y - relief.x);

        #ifdef BERG_SHADOW
            world -= uSunDir * (world.y / max(uSunDir.y, 0.12));
        #endif
        #ifdef BERG_REFLECTION
            world.xz = mix(view_position.xz, world.xz, view_position.y / (view_position.y + world.y));
        #endif
        world.y = 0.0;
        vWorldPos = world;

        // drawn a little closer than the water it is on
        vec3 toCamera = view_position - world;
        gl_Position = matrix_viewProjection * vec4(world + toCamera * min(0.002 + 0.3 / length(toCamera), 0.5), 1.0);
    }
`;

const waterFragmentGLSL = /* glsl */ `
    #include "gammaPS"

    ${atmosphereChunks.glsl}
    ${cloudShadowChunks.glsl}
    ${snowLightGLSL}

    uniform vec3 view_position;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform vec3 uSkyColor;

    // how rough the waves are, and what a shadow leaves of the light
    uniform float uRough;
    uniform vec3 uShadow;

    varying vec3 vWorldPos;
    varying vec3 vNormal;
    varying vec3 vPoint;
    varying float vLit;

    void main(void) {
        vec3 color = mix(vec3(1.0), uShadow, vLit * exp(-distance(view_position, vWorldPos) / 7000.0));
        float alpha = 1.0;
        vec3 sun = uSunColor * snow_tint * vLit * cloudShadow(vWorldPos);
        #ifdef BERG_GLOW
            color = vec3(0.022, 0.24, 0.26) * (uSkyColor * 0.85 + sun * max(uSunDir.y, 0.0) * 0.95);
            alpha = vNormal.x * vNormal.x * 0.8;
        #endif
        #ifdef BERG_REFLECTION
            vec3 N = normalize(vNormal);
            color = mix(vec3(0.5, 0.66, 0.74), vec3(0.74, 0.77, 0.81), smoothstep(0.35, 0.75, N.y)) * (snowAmbient(uSkyColor) * 1.2 + sun * max(dot(N, uSunDir), 0.0));

            // as much as the water reflects, the higher up the more the waves have broken it up
            float facing = max(normalize(view_position - vWorldPos).y, 0.0);
            float sigma = sqrt(uRough);
            alpha = (0.02 + 0.98 * pow(1.0 - facing, 5.0 * exp(-2.69 * sigma)) / (1.0 + 22.7 * uRough * sigma * 22.7)) * exp(-vPoint.y * (0.025 + uRough * 9.0));
        #endif
        #ifndef BERG_SHADOW
            color = gammaCorrectOutput(atmosphereApply(color, view_position, vWorldPos, 1.0));
        #endif
        gl_FragColor = vec4(color, alpha);
    }
`;

const waterVertexWGSL = /* wgsl */ `
    attribute vertex_position: vec3f;
    attribute vertex_normal: vec3f;
    attribute aBerg: vec4f;
    attribute aBergMore: vec4f;

    uniform matrix_viewProjection: mat4x4f;
    uniform view_position: vec3f;
    var bergReliefMap: texture_2d<f32>;
    var bergReliefMapSampler: sampler;
    uniform bergLevel: vec2f;
    uniform uSunDir: vec3f;

    varying vWorldPos: vec3f;
    varying vNormal: vec3f;
    varying vPoint: vec3f;
    varying vLit: f32;

    fn bergTurn(v: vec3f, angle: f32) -> vec3f {
        let c = cos(angle);
        let s = sin(angle);
        return vec3f(c * v.x - s * v.z, v.y, s * v.x + c * v.z);
    }

    @vertex
    fn vertexMain(input: VertexInput) -> VertexOutput {
        var output: VertexOutput;
        let berg: vec4f = input.aBerg;
        let more: vec4f = input.aBergMore;
        let normal: vec3f = input.vertex_normal;
        var world = bergTurn(input.vertex_position, berg.w) * berg.z * vec3f(1.0, more.x, 1.0) + vec3f(berg.x, 0.0, berg.y);
        world.y = max(world.y, 0.0);
        output.vPoint = world;
        #ifdef BERG_GLOW
            output.vNormal = normal;
        #else
            output.vNormal = bergTurn(normal, berg.w);
        #endif

        // how far the water is above the shadow of the mountains
        let relief = textureSampleLevel(bergReliefMap, bergReliefMapSampler, berg.xy * uniform.bergLevel.x + uniform.bergLevel.y, 0.0).xy;
        output.vLit = smoothstep(-10.0, 8.0, relief.y - relief.x);

        #ifdef BERG_SHADOW
            world = world - uniform.uSunDir * (world.y / max(uniform.uSunDir.y, 0.12));
        #endif
        #ifdef BERG_REFLECTION
            let shown = mix(uniform.view_position.xz, world.xz, vec2f(uniform.view_position.y / (uniform.view_position.y + world.y)));
            world = vec3f(shown.x, 0.0, shown.y);
        #endif
        world.y = 0.0;
        output.vWorldPos = world;

        // drawn a little closer than the water it is on
        let toCamera = uniform.view_position - world;
        output.position = uniform.matrix_viewProjection * vec4f(world + toCamera * min(0.002 + 0.3 / length(toCamera), 0.5), 1.0);
        return output;
    }
`;

const waterFragmentWGSL = /* wgsl */ `
    #include "gammaPS"

    ${atmosphereChunks.wgsl}
    ${cloudShadowChunks.wgsl}
    ${snowLightWGSL}

    uniform view_position: vec3f;
    uniform uSunDir: vec3f;
    uniform uSunColor: vec3f;
    uniform uSkyColor: vec3f;

    // how rough the waves are, and what a shadow leaves of the light
    uniform uRough: f32;
    uniform uShadow: vec3f;

    varying vWorldPos: vec3f;
    varying vNormal: vec3f;
    varying vPoint: vec3f;
    varying vLit: f32;

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        var color = mix(vec3f(1.0), uniform.uShadow, vec3f(input.vLit * exp(-distance(uniform.view_position, input.vWorldPos) / 7000.0)));
        var alpha = 1.0;
        let sun = uniform.uSunColor * uniform.snow_tint * input.vLit * cloudShadow(input.vWorldPos);
        #ifdef BERG_GLOW
            color = vec3f(0.022, 0.24, 0.26) * (uniform.uSkyColor * 0.85 + sun * max(uniform.uSunDir.y, 0.0) * 0.95);
            alpha = input.vNormal.x * input.vNormal.x * 0.8;
        #endif
        #ifdef BERG_REFLECTION
            let N = normalize(input.vNormal);
            color = mix(vec3f(0.5, 0.66, 0.74), vec3f(0.74, 0.77, 0.81), vec3f(smoothstep(0.35, 0.75, N.y))) * (snowAmbient(uniform.uSkyColor) * 1.2 + sun * max(dot(N, uniform.uSunDir), 0.0));

            // as much as the water reflects, the higher up the more the waves have broken it up
            let facing = max(normalize(uniform.view_position - input.vWorldPos).y, 0.0);
            let sigma = sqrt(uniform.uRough);
            alpha = (0.02 + 0.98 * pow(1.0 - facing, 5.0 * exp(-2.69 * sigma)) / (1.0 + 22.7 * uniform.uRough * sigma * 22.7)) * exp(-input.vPoint.y * (0.025 + uniform.uRough * 9.0));
        #endif
        #ifndef BERG_SHADOW
            color = gammaCorrectOutput(atmosphereApply(color, uniform.view_position, input.vWorldPos, 1.0));
        #endif
        output.color = vec4f(color, alpha);
        return output;
    }
`;

const _sunDir = new Float32Array(3);
const _sunColor = new Float32Array(3);
const _skyColor = new Float32Array(3);
const _shadow = new Float32Array(3);

export class Icebergs {
    /** @type {Berg[]} */
    bergs = [];

    /**
     * The icebergs at a place, by the cells of a grid.
     *
     * @type {Map<number, Berg[]>}
     * @private
     */
    _cells = new Map();

    /**
     * Sets the icebergs adrift, where there is ice on the water.
     *
     * @param {GraphicsDevice} device - The graphics device.
     * @param {object} options - The options.
     * @param {number} options.seed - The seed.
     * @param {Layer} options.layer - The layer to draw them in.
     * @param {Layer} options.waterLayer - The layer the water is drawn in.
     * @param {{ relief: Texture, transform: number[], heightAt: (x: number, z: number) => number }} options.level - The
     * finest level of the terrain.
     * @param {Settlements} options.settlements - The settlements, which they keep clear of.
     * @param {(x: number, z: number) => number} options.driftAt - How much ice there is at a point.
     * @param {Texture} options.noise - The noise of the terrain.
     * @param {(material: StandardMaterial) => void} options.applyShade - Has the mountains shade a material.
     */
    constructor(device, { seed, layer, waterLayer, level, settlements, driftAt, noise, applyShade }) {
        this.layer = layer;
        this.waterLayer = waterLayer;
        let state = (seed * 7919 + 1009) % 233280;
        const random = () => {
            state = (state * 9301 + 49297) % 233280;
            return state / 233280;
        };
        this.shapes = KINDS.map((kind) => createBergShape(kind, random));
        this._scatter(random, level, settlements, driftAt);

        const material = new StandardMaterial();
        applyAtmosphere(material);
        applyShade(material);
        material.diffuseVertexColor = true;
        material.setAttribute('aBerg', SEMANTIC_ATTR12);
        material.setAttribute('aBergMore', SEMANTIC_ATTR13);
        const glsl = material.getShaderChunks(SHADERLANGUAGE_GLSL);
        glsl.set('transformInstancingVS', instancingGLSL);
        glsl.set('litUserMainEndVS', tintGLSL);
        glsl.set('diffusePS', diffuseGLSL);
        glsl.set('ambientModifierPS', ambientGLSL);
        const wgsl = material.getShaderChunks(SHADERLANGUAGE_WGSL);
        wgsl.set('transformInstancingVS', instancingWGSL);
        wgsl.set('litUserMainEndVS', tintWGSL);
        wgsl.set('diffusePS', diffuseWGSL);
        wgsl.set('ambientModifierPS', ambientWGSL);
        material.setParameter('iceNoiseMap', noise);
        material.update();
        this.material = material;

        // in the order they are drawn in, over the water
        this.waterMaterials = [
            ['BERG_GLOW', CULLFACE_NONE],
            ['BERG_SHADOW', CULLFACE_BACK],
            ['BERG_REFLECTION', CULLFACE_FRONT]
        ].map(([define, cull]) => {
            const over = new ShaderMaterial({
                uniqueName: `SplashOneIcebergs-${define}`,
                vertexGLSL: waterVertexGLSL,
                fragmentGLSL: waterFragmentGLSL,
                vertexWGSL: waterVertexWGSL,
                fragmentWGSL: waterFragmentWGSL,
                attributes: {
                    vertex_position: SEMANTIC_POSITION,
                    vertex_normal: SEMANTIC_NORMAL,
                    aBerg: SEMANTIC_ATTR12,
                    aBergMore: SEMANTIC_ATTR13
                }
            });
            over.setDefine(/** @type {string} */ (define), true);
            over.cull = /** @type {number} */ (cull);
            over.blendType = define === 'BERG_SHADOW' ? BLEND_MULTIPLICATIVE : BLEND_NORMAL;
            over.depthWrite = false;
            over.setParameter('bergReliefMap', level.relief);
            over.setParameter('bergLevel', level.transform);
            over.setParameter('uRough', 0.01);
            over.update();
            return over;
        });
        this._createMeshInstances(device);
    }

    destroy() {
        this.layer.removeMeshInstances(this._solid);
        this.waterLayer.removeMeshInstances(this._flat);
        [...this._solid, ...this._flat].forEach((meshInstance) => meshInstance.destroy());
        this._groups.forEach(({ lists }) => lists.forEach(({ buffer }) => buffer.destroy()));
        this.material.destroy();
        this.waterMaterials.forEach((material) => material.destroy());
    }

    /**
     * Scatters the icebergs - a few large ones, with what has broken off them around them, and many small ones.
     *
     * @param {() => number} random - The random numbers.
     * @param {{ heightAt: (x: number, z: number) => number }} level - The finest level of the terrain.
     * @param {Settlements} settlements - The settlements.
     * @param {(x: number, z: number) => number} driftAt - How much ice there is at a point.
     * @private
     */
    _scatter(random, level, settlements, driftAt) {
        const put = (x, z, wanted) => {
            // most of an iceberg is under water, so the large ones run aground further out
            const depth = -level.heightAt(x, z);
            const radius = Math.min(wanted, depth * 2.2);
            if (radius < SMALLEST * 0.5 || this.isNear(x, z, radius * 1.05)) {
                return null;
            }
            const plot = { x, z, yaw: 0, length: radius * 2, width: radius * 2 };
            if (!settlements.isFree(plot, 14) || !settlements.clearOfRoads(plot, 14)) {
                return null;
            }

            // only the large ones have spires, the others have long lost them
            let shape = Math.floor(random() * KINDS.length);
            if (radius < 11 && (KINDS[shape] === PEAKS || KINDS[shape] === DOCK)) {
                shape = KINDS.indexOf(random() < 0.5 ? DOME : SLAB);
            }
            const berg = {
                x,
                z,
                radius,
                yaw: random() * Math.PI * 2,
                tall: 0.75 + random() * 0.55,
                tint: random() * random(),
                shape
            };
            this.bergs.push(berg);
            const cell = Math.floor(z / BERG_CELL) * 4096 + Math.floor(x / BERG_CELL);
            const others = this._cells.get(cell);
            if (others) {
                others.push(berg);
            } else {
                this._cells.set(cell, [berg]);
            }
            return berg;
        };
        for (let gz = -BERG_REACH; gz < BERG_REACH; gz += BERG_SPACING) {
            for (let gx = -BERG_REACH; gx < BERG_REACH; gx += BERG_SPACING) {
                const x = gx + random() * BERG_SPACING;
                const z = gz + random() * BERG_SPACING;
                const chance = random();
                const size = SMALLEST * Math.pow(Math.max(1 - random(), 1e-3), -0.72);
                const drift = driftAt(x, z);
                if (drift < 0.03 || chance > math.smoothstep(0.02, 0.8, drift) * 0.75) {
                    continue;
                }
                const berg = put(x, z, Math.min(size, LARGEST));
                if (berg && berg.radius > 15) {
                    const bits = 2 + Math.floor(random() * 6);
                    for (let k = 0; k < bits; k++) {
                        const angle = random() * Math.PI * 2;
                        const away = berg.radius * (1.2 + random() * 1.3);
                        put(
                            x + Math.cos(angle) * away,
                            z + Math.sin(angle) * away,
                            2 + random() * random() * berg.radius * 0.3
                        );
                    }
                }
            }
        }
    }

    /**
     * Creates what they are drawn with. All those of a shape are drawn at once, the near ones in more detail.
     *
     * @param {GraphicsDevice} device - The graphics device.
     * @private
     */
    _createMeshInstances(device) {
        const format = new VertexFormat(device, [
            { semantic: SEMANTIC_ATTR12, components: 4, type: TYPE_FLOAT32 },
            { semantic: SEMANTIC_ATTR13, components: 4, type: TYPE_FLOAT32 }
        ]);
        const node = new GraphNode('Icebergs');
        const createMesh = ({ positions, normals }) => {
            const mesh = new Mesh(device);
            mesh.setPositions(positions);
            mesh.setNormals(normals);
            mesh.setColors32(new Array((positions.length / 3) * 4).fill(255));
            mesh.update(PRIMITIVE_TRIANGLES);
            return mesh;
        };

        /** @type {MeshInstance[]} */
        this._solid = [];
        /** @type {MeshInstance[]} */
        this._flat = [];
        this._groups = this.shapes.map((shape, k) => {
            const bergs = this.bergs.filter((berg) => berg.shape === k);
            const near = createMesh(createBergTriangles(shape, true));
            const far = createMesh(createBergTriangles(shape, false));
            const glow = createMesh(createGlowTriangles(shape));
            const list = (/** @type {MeshInstance[]} */ meshInstances) => {
                const buffer = new VertexBuffer(device, format, Math.max(bergs.length, 1), { usage: BUFFER_DYNAMIC });
                meshInstances.forEach((meshInstance) => {
                    meshInstance.castShadows = false;
                    meshInstance.cull = false;
                    meshInstance.visible = false;
                    meshInstance.setInstancing(buffer);
                });
                return {
                    buffer,
                    data: new Float32Array(/** @type {ArrayBuffer} */ (buffer.lock())),
                    count: 0,
                    meshInstances
                };
            };
            const solid = [near, far].map((mesh) => new MeshInstance(mesh, this.material, node));
            const flat = [glow, far, far].map((mesh, i) => {
                const meshInstance = new MeshInstance(mesh, this.waterMaterials[i], node);
                meshInstance.drawOrder = 0.2 + i * 0.1;
                return meshInstance;
            });
            this._solid.push(...solid);
            this._flat.push(...flat);
            return { bergs, lists: [list([solid[0]]), list([solid[1]]), list(flat)] };
        });
        this.layer.addMeshInstances(this._solid);
        this.waterLayer.addMeshInstances(this._flat);
    }

    /**
     * Whether there is an iceberg near a point.
     *
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @param {number} gap - How near.
     * @returns {boolean} Whether there is.
     */
    isNear(x, z, gap) {
        return this._find(x, z, gap) !== null;
    }

    /**
     * How high the ice is at a point.
     *
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @returns {number} The height, or zero where there is no iceberg.
     */
    heightAt(x, z) {
        const berg = this._find(x, z, 0);
        if (!berg) {
            return 0;
        }
        const dx = (x - berg.x) / berg.radius;
        const dz = (z - berg.z) / berg.radius;
        const c = Math.cos(berg.yaw);
        const s = Math.sin(berg.yaw);
        const u = c * dx + s * dz;
        const v = c * dz - s * dx;
        const { outline, top } = this.shapes[berg.shape];
        return Math.hypot(u, v) > outline(Math.atan2(v, u)) ? 0 : Math.max(top(u, v), 0.03) * berg.radius * berg.tall;
    }

    /**
     * Finds an iceberg near a point.
     *
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @param {number} gap - How near.
     * @returns {Berg|null} The iceberg, or null if there is none.
     * @private
     */
    _find(x, z, gap) {
        const reach = LARGEST * 1.06 + gap;
        for (let j = Math.floor((z - reach) / BERG_CELL); j <= Math.floor((z + reach) / BERG_CELL); j++) {
            for (let i = Math.floor((x - reach) / BERG_CELL); i <= Math.floor((x + reach) / BERG_CELL); i++) {
                const cell = this._cells.get(j * 4096 + i);
                if (cell) {
                    for (const berg of cell) {
                        if (Math.hypot(berg.x - x, berg.z - z) < berg.radius * 1.06 + gap) {
                            return berg;
                        }
                    }
                }
            }
        }
        return null;
    }

    /**
     * Sorts out which icebergs to draw, and how.
     *
     * @param {Vec3} eye - The position of the camera.
     */
    update(eye) {
        if (this._eye && this._eye.distance(eye) < BERG_STEP) {
            return;
        }
        this._eye = (this._eye ?? new Vec3()).copy(eye);
        for (const { bergs, lists } of this._groups) {
            const counts = [0, 0, 0];
            for (const { x, z, radius, yaw, tall, tint } of bergs) {
                const away = Math.hypot(x - eye.x, eye.y, z - eye.z);
                const grown = math.smoothstep(BERG_SMALLEST, BERG_SMALLEST * 1.7, radius / away);
                if (grown === 0) {
                    continue;
                }
                const put = (/** @type {number} */ k) => {
                    const { data } = lists[k];
                    const o = counts[k]++ * 8;
                    data[o] = x;
                    data[o + 1] = z;
                    data[o + 2] = radius * grown;
                    data[o + 3] = yaw;
                    data[o + 4] = tall;
                    data[o + 5] = tint;
                };
                put(away < BERG_NEAR + radius * 14 ? 0 : 1);
                if (away < BERG_WATER) {
                    put(2);
                }
            }
            lists.forEach(({ buffer, meshInstances }, k) => {
                meshInstances.forEach((meshInstance) => {
                    meshInstance.visible = counts[k] > 0;
                    meshInstance.instancingCount = counts[k];
                });
                if (counts[k] > 0) {
                    buffer.unlock();
                }
            });
        }
    }

    /**
     * Sets how rough the water around them is.
     *
     * @param {number} speed - The speed of the wind, in meters per second.
     */
    setWind(speed) {
        this.waterMaterials[2].setParameter('uRough', 0.0016 + 0.009 * math.clamp(speed / 7, 0.15, 1));
    }

    /**
     * Sets the light on the water around them.
     *
     * @param {Vec3} sunDir - The direction towards the sun.
     * @param {Color} sunColor - The color of the sunlight, scaled by its intensity.
     * @param {Color} skyColor - The light coming from the sky.
     * @param {{ sun: Color, sky: Color }} snowLight - The same two on snow.
     */
    setLighting(sunDir, sunColor, skyColor, { sun, sky }) {
        _sunDir.set([sunDir.x, sunDir.y, sunDir.z]);
        _sunColor.set([sunColor.r, sunColor.g, sunColor.b]);
        _skyColor.set([skyColor.r, skyColor.g, skyColor.b]);

        // the part of the light on level ice that comes from the sky
        const up = Math.max(sunDir.y, 0);
        const amount = 0.85 * math.smoothstep(0.02, 0.1, sunDir.y);
        const left = (/** @type {number} */ direct, /** @type {number} */ rest) =>
            1 - (amount * direct * up) / Math.max(direct * up + rest * 1.4, 1e-4);
        _shadow.set([left(sun.r, sky.r), left(sun.g, sky.g), left(sun.b, sky.b)]);
        for (const material of this.waterMaterials) {
            material.setParameter('uSunDir', _sunDir);
            material.setParameter('uSunColor', _sunColor);
            material.setParameter('uSkyColor', _skyColor);
            material.setParameter('uShadow', _shadow);
        }
    }
}
