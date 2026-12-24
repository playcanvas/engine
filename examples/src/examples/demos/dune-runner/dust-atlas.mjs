// The pictures of puffs of dust.
//
// Each is a small cloud made of noise, seen through from the front by stepping along the way. It is stored lit
// from six sides - the right, the top and the front in one map, and the left, the bottom and the back in
// another - so a puff can be drawn as a flat card and still be lit from anywhere, also from behind, where the
// light comes through its thin edges. There are 16 of them, the last four of which are thrown sand, which is
// coarser and full of holes.

import { PIXELFORMAT_RGBA8 } from 'playcanvas';

import { bakeMap, createBakeShader, createMap } from './gpu-bake.mjs';
import { sandNoiseChunks } from './sand-noise.mjs';

/**
 * @import { GraphicsDevice, Texture } from 'playcanvas'
 */

/** The number of pictures across the maps, and the first one which is of thrown sand. */
export const DUST_CELLS = 4;
export const DUST_SAND = 12;

// the size of the maps, in texels
const SIZE = 1024;

const atlasGLSL = (/** @type {boolean} */ front) => /* glsl */ `
    ${sandNoiseChunks.glsl}

    float puffValue(vec3 p, uint seed) {
        ivec3 i = ivec3(floor(p));
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        uint z = seed + uint(i.z + 64) * 97u;
        vec4 a = vec4(sandHash(i.xy, z).x, sandHash(i.xy + ivec2(1, 0), z).x,
            sandHash(i.xy + ivec2(0, 1), z).x, sandHash(i.xy + ivec2(1, 1), z).x);
        z += 97u;
        vec4 b = vec4(sandHash(i.xy, z).x, sandHash(i.xy + ivec2(1, 0), z).x,
            sandHash(i.xy + ivec2(0, 1), z).x, sandHash(i.xy + ivec2(1, 1), z).x);
        vec4 c = mix(a, b, f.z);
        vec2 d = mix(c.xz, c.yw, f.x);
        return mix(d.x, d.y, f.y);
    }

    // how dense a puff is somewhere in it, from -1 to 1
    float puffDensity(vec3 p, uint seed, int octaves, float sand) {
        float r = length(p);
        if (r > 0.97) {
            return 0.0;
        }
        vec3 q = p * mix(1.7, 3.4, sand) + 20.0;
        float n = 0.0;
        float weight = 0.5;
        for (int i = 0; i < octaves; i++) {
            float v = puffValue(q, seed + uint(i) * 13u);
            n += weight * (i == 0 ? v : 1.0 - abs(v * 2.0 - 1.0));
            q = q * 2.07 + 3.1;
            weight *= 0.5;
        }
        n /= 1.0 - weight * 2.0;
        float body = 1.0 - smoothstep(0.1, 0.97, r);
        float cloud = clamp(body * 1.25 + (n - 0.5) * 2.1 - 0.42, 0.0, 1.0);
        float clods = clamp(body * 1.1 + (n - 0.5) * 3.6 - 0.62, 0.0, 1.0) * 1.8;
        return mix(cloud, clods, sand);
    }

    void main(void) {
        vec2 at = gl_FragCoord.xy / ${SIZE / DUST_CELLS}.0;
        ivec2 cell = ivec2(at);
        int index = cell.y * ${DUST_CELLS} + cell.x;
        float sand = index >= ${DUST_SAND} ? 1.0 : 0.0;
        uint seed = uint(index) * 1013u + 5u;
        vec2 xy = fract(at) * 2.0 - 1.0;

        float through = 1.0;
        vec3 light = vec3(0.0);
        float hollow = 0.0;
        float sum = 0.0;
        if (dot(xy, xy) < 0.95) {
            float reach = sqrt(1.0 - dot(xy, xy));
            for (int i = 0; i < 20; i++) {
                vec3 p = vec3(xy, reach * (1.0 - (float(i) + 0.5) / 10.0));
                float density = puffDensity(p, seed, 4, sand);
                if (density <= 0.0) {
                    continue;
                }
                float amount = 1.0 - exp(-density * reach * 0.1 * 7.0);
                vec3 depth = vec3(0.0);
                for (int j = 0; j < 4; j++) {
                    float far = 0.09 + float(j) * 0.17;
                    depth.x += puffDensity(p + vec3(${front ? '' : '-'}far, 0.0, 0.0), seed, 3, sand);
                    depth.y += puffDensity(p + vec3(0.0, ${front ? '' : '-'}far, 0.0), seed, 3, sand);
                    depth.z += puffDensity(p + vec3(0.0, 0.0, ${front ? '' : '-'}far), seed, 3, sand);
                }

                // light which bounces around in it reaches deeper than what comes straight through
                vec3 lit = exp(-depth * 0.17 * 5.0) * 0.75 + exp(-depth * 0.17 * 1.1) * 0.25;
                light += through * amount * lit;
                hollow += through * amount * puffValue(p * 5.0 + 9.0, seed + 71u);
                sum += through * amount;
                through *= 1.0 - amount;
            }
        }
        float alpha = 1.0 - through;
        light /= max(sum, 0.001);
        gl_FragColor = vec4(light, ${front ? 'alpha' : 'sum > 0.001 ? hollow / sum : 0.5'});
    }
`;

const atlasWGSL = (/** @type {boolean} */ front) => /* wgsl */ `
    ${sandNoiseChunks.wgsl}

    fn puffValue(p: vec3f, seed: u32) -> f32 {
        let i = vec3i(floor(p));
        var f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        let z = seed + u32(i.z + 64) * 97u;
        let a = vec4f(sandHash(i.xy, z).x, sandHash(i.xy + vec2i(1, 0), z).x,
            sandHash(i.xy + vec2i(0, 1), z).x, sandHash(i.xy + vec2i(1, 1), z).x);
        let y = z + 97u;
        let b = vec4f(sandHash(i.xy, y).x, sandHash(i.xy + vec2i(1, 0), y).x,
            sandHash(i.xy + vec2i(0, 1), y).x, sandHash(i.xy + vec2i(1, 1), y).x);
        let c = mix(a, b, f.z);
        let d = mix(c.xz, c.yw, f.x);
        return mix(d.x, d.y, f.y);
    }

    // how dense a puff is somewhere in it, from -1 to 1
    fn puffDensity(p: vec3f, seed: u32, octaves: i32, sand: f32) -> f32 {
        let r = length(p);
        if (r > 0.97) {
            return 0.0;
        }
        var q = p * mix(1.7, 3.4, sand) + 20.0;
        var n = 0.0;
        var weight = 0.5;
        for (var i = 0; i < octaves; i++) {
            let v = puffValue(q, seed + u32(i) * 13u);
            n += weight * select(1.0 - abs(v * 2.0 - 1.0), v, i == 0);
            q = q * 2.07 + 3.1;
            weight *= 0.5;
        }
        n /= 1.0 - weight * 2.0;
        let body = 1.0 - smoothstep(0.1, 0.97, r);
        let cloud = clamp(body * 1.25 + (n - 0.5) * 2.1 - 0.42, 0.0, 1.0);
        let clods = clamp(body * 1.1 + (n - 0.5) * 3.6 - 0.62, 0.0, 1.0) * 1.8;
        return mix(cloud, clods, sand);
    }

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let at = pcPosition.xy / ${SIZE / DUST_CELLS}.0;
        let cell = vec2i(at);
        let index = cell.y * ${DUST_CELLS} + cell.x;
        let sand = select(0.0, 1.0, index >= ${DUST_SAND});
        let seed = u32(index) * 1013u + 5u;
        let xy = fract(at) * 2.0 - 1.0;

        var through = 1.0;
        var light = vec3f(0.0);
        var hollow = 0.0;
        var sum = 0.0;
        if (dot(xy, xy) < 0.95) {
            let reach = sqrt(1.0 - dot(xy, xy));
            for (var i = 0; i < 20; i++) {
                let p = vec3f(xy, reach * (1.0 - (f32(i) + 0.5) / 10.0));
                let density = puffDensity(p, seed, 4, sand);
                if (density <= 0.0) {
                    continue;
                }
                let amount = 1.0 - exp(-density * reach * 0.1 * 7.0);
                var depth = vec3f(0.0);
                for (var j = 0; j < 4; j++) {
                    let far = 0.09 + f32(j) * 0.17;
                    depth.x += puffDensity(p + vec3f(${front ? '' : '-'}far, 0.0, 0.0), seed, 3, sand);
                    depth.y += puffDensity(p + vec3f(0.0, ${front ? '' : '-'}far, 0.0), seed, 3, sand);
                    depth.z += puffDensity(p + vec3f(0.0, 0.0, ${front ? '' : '-'}far), seed, 3, sand);
                }

                // light which bounces around in it reaches deeper than what comes straight through
                let lit = exp(-depth * 0.17 * 5.0) * 0.75 + exp(-depth * 0.17 * 1.1) * 0.25;
                light += through * amount * lit;
                hollow += through * amount * puffValue(p * 5.0 + 9.0, seed + 71u);
                sum += through * amount;
                through *= 1.0 - amount;
            }
        }
        let alpha = 1.0 - through;
        light /= max(sum, 0.001);
        output.color = vec4f(light, ${front ? 'alpha' : 'select(0.5, hollow / max(sum, 0.001), sum > 0.001)'});
        return output;
    }
`;

/**
 * Makes the pictures of the puffs.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @returns {{ front: Texture, back: Texture }} The maps. `front` has them lit from the right, the top and the
 * front, and how much they cover in alpha. `back` has them lit from the left, the bottom and the back, and a
 * noise in alpha, by which they are eaten away.
 */
export const createDustAtlas = (device) => {
    const bake = (/** @type {string} */ name, /** @type {boolean} */ front) => {
        const map = createMap(device, name, SIZE, PIXELFORMAT_RGBA8, { repeat: false, mipmaps: true });
        const shader = createBakeShader(device, name, atlasGLSL(front), atlasWGSL(front));
        bakeMap(device, map, shader);
        return map;
    };
    return { front: bake('DustFront', true), back: bake('DustBack', false) };
};
