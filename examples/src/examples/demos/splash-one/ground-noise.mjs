// The noise of the ground of the Splash One demo - what decides where there are woods, meadows and bare rock.
//
// Seen from straight above, over kilometers of land, any order there is in it shows as rows and columns. The
// usual noise, interpolated between the corners of a grid, has plenty of that. So this one is a sum of waves
// instead, which run in all directions alike, and the ground lays it down twice, with one of the two turned by
// about half of a right angle, so that the squares it repeats in do not line up either.
//
// The shader of the ground and the trees that stand on it both work out where the woods are, so all there is
// to know about the noise is in here.

import {
    ADDRESS_REPEAT,
    FILTER_LINEAR,
    FILTER_LINEAR_MIPMAP_LINEAR,
    PIXELFORMAT_RGBA8,
    Texture,
    math
} from 'playcanvas';

/**
 * @import { GraphicsDevice } from 'playcanvas'
 */

// the number of pixels along each side of the texture, a power of two
const SIZE = 256;

// How many of the longest of the strong waves fit across the texture, and the shortest waves there are. More
// of the long ones make the texture repeat less often for patches of the same size.
const LONGEST = 4.5;
const SHORTEST = SIZE * 0.42;

// the standard deviation of the noise, around a half
const SPREAD = 0.152;

// The two copies, by how far they are turned, in radians, and how large they are for a scale of one. Quarter turns
// make no difference to a square, so it is what is left of the angle after those that has to differ.
const TURN_A = 0.5;
const TURN_B = 1.24;
const SCALE_A = 1.58;
const SCALE_B = 2.54;
const SHIFT_B = 0.37;

const cosA = Math.cos(TURN_A);
const sinA = Math.sin(TURN_A);
const cosB = Math.cos(TURN_B);
const sinB = Math.sin(TURN_B);

/**
 * Turns the strengths of waves into their sum, in place, along one row or column of a square.
 *
 * @param {Float32Array} re - The real parts.
 * @param {Float32Array} im - The imaginary parts.
 * @param {number} start - The index of the first one.
 * @param {number} stride - How far apart they are.
 */
const sumWaves = (re, im, start, stride) => {
    // the fast Fourier transform starts from the order of the reversed bits of the indices
    for (let i = 1, j = 0; i < SIZE; i++) {
        let bit = SIZE >> 1;
        for (; j & bit; bit >>= 1) {
            j ^= bit;
        }
        j ^= bit;
        if (i < j) {
            const a = start + i * stride;
            const b = start + j * stride;
            const x = re[a];
            const y = im[a];
            re[a] = re[b];
            im[a] = im[b];
            re[b] = x;
            im[b] = y;
        }
    }

    for (let length = 2; length <= SIZE; length *= 2) {
        const half = length / 2;
        for (let k = 0; k < half; k++) {
            const c = Math.cos((Math.PI * k) / half);
            const s = Math.sin((Math.PI * k) / half);
            for (let i = k; i < SIZE; i += length) {
                const a = start + i * stride;
                const b = a + half * stride;
                const x = re[b] * c - im[b] * s;
                const y = re[b] * s + im[b] * c;
                re[b] = re[a] - x;
                im[b] = im[a] - y;
                re[a] += x;
                im[a] += y;
            }
        }
    }
};

/**
 * Creates the texture of the noise, which repeats, and has a different noise in each of its channels.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @param {number} seed - The seed.
 * @returns {{ texture: Texture, pixels: Uint8Array }} The texture, and its pixels.
 */
export const createGroundNoise = (device, seed) => {
    let state = (seed * 7919 + 13) | 0;
    const random = () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    const count = SIZE * SIZE;
    const pixels = new Uint8Array(count * 4);
    const re = new Float32Array(count);
    const im = new Float32Array(count);

    // the real and the imaginary parts of a sum of random waves are two noises that have nothing in common
    for (let channel = 0; channel < 4; channel += 2) {
        for (let y = 0; y < SIZE; y++) {
            for (let x = 0; x < SIZE; x++) {
                const waves = Math.hypot(x < SIZE / 2 ? x : x - SIZE, y < SIZE / 2 ? y : y - SIZE);
                const o = y * SIZE + x;
                re[o] = 0;
                im[o] = 0;
                if (waves > 0 && waves < SHORTEST) {
                    // waves half as long are half as strong, over all of the directions there are of them
                    const r = waves / LONGEST;
                    const strength = (r < 1 ? r * r : 1 / (r * r)) * Math.sqrt(-2 * Math.log(1 - random()));
                    const phase = random() * Math.PI * 2;
                    re[o] = strength * Math.cos(phase);
                    im[o] = strength * Math.sin(phase);
                }
            }
        }
        for (let i = 0; i < SIZE; i++) {
            sumWaves(re, im, i * SIZE, 1);
        }
        for (let i = 0; i < SIZE; i++) {
            sumWaves(re, im, i, SIZE);
        }

        [re, im].forEach((values, part) => {
            let sum = 0;
            for (let i = 0; i < count; i++) {
                sum += values[i] * values[i];
            }
            const gain = SPREAD / Math.sqrt(sum / count);
            for (let i = 0; i < count; i++) {
                pixels[i * 4 + channel + part] = math.clamp(Math.round((values[i] * gain + 0.5) * 255), 0, 255);
            }
        });
    }

    const texture = new Texture(device, {
        name: 'GroundNoise',
        width: SIZE,
        height: SIZE,
        format: PIXELFORMAT_RGBA8,
        mipmaps: true,
        minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
        magFilter: FILTER_LINEAR,
        addressU: ADDRESS_REPEAT,
        addressV: ADDRESS_REPEAT,
        anisotropy: 8,
        levels: [pixels]
    });
    return { texture, pixels };
};

/**
 * Reads one channel of the texture, between its pixels.
 *
 * @param {Uint8Array} pixels - The pixels.
 * @param {number} u - The first texture coordinate.
 * @param {number} v - The second texture coordinate.
 * @param {number} channel - The channel.
 * @returns {number} The value, from 0 to 1.
 */
const samplePixels = (pixels, u, v, channel) => {
    const s = u * SIZE - 0.5;
    const t = v * SIZE - 0.5;
    const i = Math.floor(s);
    const j = Math.floor(t);
    const x0 = i & (SIZE - 1);
    const x1 = (i + 1) & (SIZE - 1);
    const y0 = (j & (SIZE - 1)) * SIZE;
    const y1 = ((j + 1) & (SIZE - 1)) * SIZE;
    const a = math.lerp(pixels[(y0 + x0) * 4 + channel], pixels[(y0 + x1) * 4 + channel], s - i);
    const b = math.lerp(pixels[(y1 + x0) * 4 + channel], pixels[(y1 + x1) * 4 + channel], s - i);
    return math.lerp(a, b, t - j) / 255;
};

/**
 * The same as terrainNoise of {@link groundNoiseChunks}, for one of its channels.
 *
 * @param {Uint8Array} pixels - The pixels of the noise.
 * @param {number} x - The x coordinate.
 * @param {number} z - The z coordinate.
 * @param {number} scale - The scale.
 * @param {number} channel - The channel.
 * @returns {number} The noise, from 0 to 1.
 */
export const groundNoiseAt = (pixels, x, z, scale, channel) => {
    const a = 1 / (scale * SCALE_A);
    const b = 1 / (scale * SCALE_B);
    const n =
        samplePixels(pixels, (cosA * x - sinA * z) * a, (sinA * x + cosA * z) * a, channel) +
        samplePixels(pixels, (cosB * x - sinB * z) * b + SHIFT_B, (sinB * x + cosB * z) * b + SHIFT_B, channel);
    return math.clamp((n - 1) * Math.SQRT1_2 + 0.5, 0, 1);
};

const turnA = [cosA, sinA, -sinA, cosA].map((v) => v.toFixed(6)).join(', ');
const turnB = [cosB, sinB, -sinB, cosB].map((v) => v.toFixed(6)).join(', ');

const noiseGLSL = /* glsl */ `
    // The noise map at a scale, as the sum of two copies of it, turned apart and of different sizes, so it
    // never repeats in a grid. The sum is stretched back out to the spread of a single sample. It takes the
    // derivatives of the point, so it can be sampled in a branch.
    vec4 terrainNoise(vec2 p, vec2 dx, vec2 dy, float scale) {
        mat2 ta = mat2(${turnA}) * (1.0 / (scale * ${SCALE_A}));
        mat2 tb = mat2(${turnB}) * (1.0 / (scale * ${SCALE_B}));
        vec4 n = textureGrad(terrainNoiseMap, ta * p, ta * dx, ta * dy) +
                 textureGrad(terrainNoiseMap, tb * p + ${SHIFT_B}, tb * dx, tb * dy);
        return clamp((n - 1.0) * 0.7071 + 0.5, 0.0, 1.0);
    }

    // terrainNoise at the mip level of a pixel's footprint on the ground, for the points which have no
    // derivatives of their own
    vec4 terrainNoiseLod(vec2 p, float scale, float footprint) {
        float sa = scale * ${SCALE_A};
        float sb = scale * ${SCALE_B};
        vec2 a = mat2(${turnA}) * p / sa;
        vec2 b = mat2(${turnB}) * p / sb + ${SHIFT_B};
        vec4 n = texture2DLod(terrainNoiseMap, a, log2(max(footprint * ${SIZE}.0 / sa, 1.0))) +
                 texture2DLod(terrainNoiseMap, b, log2(max(footprint * ${SIZE}.0 / sb, 1.0)));
        return clamp((n - 1.0) * 0.7071 + 0.5, 0.0, 1.0);
    }
`;

const noiseWGSL = /* wgsl */ `
    // The noise map at a scale, as the sum of two copies of it, turned apart and of different sizes, so it
    // never repeats in a grid. The sum is stretched back out to the spread of a single sample. It takes the
    // derivatives of the point, so it can be sampled in a branch.
    fn terrainNoise(p: vec2f, dx: vec2f, dy: vec2f, scale: f32) -> vec4f {
        let ta = mat2x2f(${turnA}) * (1.0 / (scale * ${SCALE_A}));
        let tb = mat2x2f(${turnB}) * (1.0 / (scale * ${SCALE_B}));
        let n = textureSampleGrad(terrainNoiseMap, terrainNoiseMapSampler, ta * p, ta * dx, ta * dy) +
                textureSampleGrad(terrainNoiseMap, terrainNoiseMapSampler, tb * p + ${SHIFT_B}, tb * dx, tb * dy);
        return clamp((n - 1.0) * 0.7071 + 0.5, vec4f(0.0), vec4f(1.0));
    }

    // terrainNoise at the mip level of a pixel's footprint on the ground, for the points which have no
    // derivatives of their own
    fn terrainNoiseLod(p: vec2f, scale: f32, footprint: f32) -> vec4f {
        let sa = scale * ${SCALE_A};
        let sb = scale * ${SCALE_B};
        let a = mat2x2f(${turnA}) * p / sa;
        let b = mat2x2f(${turnB}) * p / sb + ${SHIFT_B};
        let n = textureSampleLevel(terrainNoiseMap, terrainNoiseMapSampler, a, log2(max(footprint * ${SIZE}.0 / sa, 1.0))) +
                textureSampleLevel(terrainNoiseMap, terrainNoiseMapSampler, b, log2(max(footprint * ${SIZE}.0 / sb, 1.0)));
        return clamp((n - 1.0) * 0.7071 + 0.5, vec4f(0.0), vec4f(1.0));
    }
`;

/**
 * The noise in the shader of the ground, which has the texture as `terrainNoiseMap`.
 */
export const groundNoiseChunks = {
    glsl: noiseGLSL,
    wgsl: noiseWGSL
};
