// A volume of noise for the Splash One demo, which its smoke and its clouds are carved out of.
//
// It is made on the graphics card while the demo loads, one slice of the volume after another, and repeats
// in every direction.

import {
    ADDRESS_REPEAT,
    FILTER_LINEAR,
    FILTER_LINEAR_MIPMAP_LINEAR,
    PIXELFORMAT_RGBA8,
    RenderTarget,
    SEMANTIC_POSITION,
    ShaderUtils,
    Texture,
    drawQuadWithShader,
    platform
} from 'playcanvas';

/**
 * @import { GraphicsDevice } from 'playcanvas'
 */

const noiseGLSL = /* glsl */ `
    uniform float uSlice;
    varying vec2 uv0;

    uvec3 noiseScramble(uvec3 v) {
        v = v * 1664525u + 1013904223u;
        v.x += v.y * v.z;
        v.y += v.z * v.x;
        v.z += v.x * v.y;
        v ^= v >> 16u;
        v.x += v.y * v.z;
        v.y += v.z * v.x;
        v.z += v.x * v.y;
        return v;
    }

    vec3 noiseRandom(ivec3 cell, int period) {
        ivec3 wrapped = (cell % period + period) % period;
        return vec3(noiseScramble(uvec3(wrapped) + uint(period) * 57u) >> 8u) / 16777215.0;
    }

    // one in the middle of each cell, falling off towards the next - so it is made of round lumps
    float noiseLumps(vec3 uvw, int period) {
        vec3 p = uvw * float(period);
        ivec3 base = ivec3(floor(p));
        vec3 f = fract(p);
        float near = 4.0;
        for (int k = -1; k <= 1; k++) {
            for (int j = -1; j <= 1; j++) {
                for (int i = -1; i <= 1; i++) {
                    ivec3 o = ivec3(i, j, k);
                    vec3 d = vec3(o) + noiseRandom(base + o, period) - f;
                    near = min(near, dot(d, d));
                }
            }
        }
        return clamp(1.0 - sqrt(near), 0.0, 1.0);
    }

    float noiseCorner(ivec3 base, ivec3 o, vec3 f, int period) {
        return dot(noiseRandom(base + o, period) * 2.0 - 1.0, f - vec3(o));
    }

    float noiseSmooth(vec3 uvw, int period) {
        vec3 p = uvw * float(period);
        ivec3 b = ivec3(floor(p));
        vec3 f = fract(p);
        vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        float x00 = mix(noiseCorner(b, ivec3(0, 0, 0), f, period), noiseCorner(b, ivec3(1, 0, 0), f, period), u.x);
        float x10 = mix(noiseCorner(b, ivec3(0, 1, 0), f, period), noiseCorner(b, ivec3(1, 1, 0), f, period), u.x);
        float x01 = mix(noiseCorner(b, ivec3(0, 0, 1), f, period), noiseCorner(b, ivec3(1, 0, 1), f, period), u.x);
        float x11 = mix(noiseCorner(b, ivec3(0, 1, 1), f, period), noiseCorner(b, ivec3(1, 1, 1), f, period), u.x);
        return mix(mix(x00, x10, u.y), mix(x01, x11, u.y), u.z);
    }

    void main(void) {
        vec3 p = vec3(uv0, uSlice);
        float smooth_ = noiseSmooth(p, 4) * 0.55 + noiseSmooth(p, 8) * 0.28 + noiseSmooth(p, 16) * 0.14 + noiseSmooth(p, 32) * 0.07;
        float large = noiseLumps(p, 4) * 0.6 + noiseLumps(p, 8) * 0.27 + noiseLumps(p, 16) * 0.13;
        float small = noiseLumps(p + 0.37, 11) * 0.58 + noiseLumps(p + 0.37, 22) * 0.29 + noiseLumps(p + 0.37, 40) * 0.13;
        float wisps = 1.0 - abs(noiseSmooth(p + 0.61, 5) * 0.6 + noiseSmooth(p + 0.61, 11) * 0.3 + noiseSmooth(p + 0.61, 23) * 0.16) * 3.2;
        gl_FragColor = clamp(vec4(smooth_ * 1.1 + 0.5, large * 1.25, small * 1.25, wisps), 0.0, 1.0);
    }
`;

const noiseWGSL = /* wgsl */ `
    uniform uSlice: f32;
    varying uv0: vec2f;

    fn noiseScramble(seed: vec3u) -> vec3u {
        var v = seed * 1664525u + 1013904223u;
        v.x += v.y * v.z;
        v.y += v.z * v.x;
        v.z += v.x * v.y;
        v = v ^ (v >> vec3u(16u));
        v.x += v.y * v.z;
        v.y += v.z * v.x;
        v.z += v.x * v.y;
        return v;
    }

    fn noiseRandom(cell: vec3i, period: i32) -> vec3f {
        let wrapped = (cell % period + period) % period;
        return vec3f(noiseScramble(vec3u(wrapped) + u32(period) * 57u) >> vec3u(8u)) / 16777215.0;
    }

    // one in the middle of each cell, falling off towards the next - so it is made of round lumps
    fn noiseLumps(uvw: vec3f, period: i32) -> f32 {
        let p = uvw * f32(period);
        let base = vec3i(floor(p));
        let f = fract(p);
        var near = 4.0;
        for (var k = -1; k <= 1; k++) {
            for (var j = -1; j <= 1; j++) {
                for (var i = -1; i <= 1; i++) {
                    let o = vec3i(i, j, k);
                    let d = vec3f(o) + noiseRandom(base + o, period) - f;
                    near = min(near, dot(d, d));
                }
            }
        }
        return clamp(1.0 - sqrt(near), 0.0, 1.0);
    }

    fn noiseCorner(base: vec3i, o: vec3i, f: vec3f, period: i32) -> f32 {
        return dot(noiseRandom(base + o, period) * 2.0 - 1.0, f - vec3f(o));
    }

    fn noiseSmooth(uvw: vec3f, period: i32) -> f32 {
        let p = uvw * f32(period);
        let b = vec3i(floor(p));
        let f = fract(p);
        let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        let x00 = mix(noiseCorner(b, vec3i(0, 0, 0), f, period), noiseCorner(b, vec3i(1, 0, 0), f, period), u.x);
        let x10 = mix(noiseCorner(b, vec3i(0, 1, 0), f, period), noiseCorner(b, vec3i(1, 1, 0), f, period), u.x);
        let x01 = mix(noiseCorner(b, vec3i(0, 0, 1), f, period), noiseCorner(b, vec3i(1, 0, 1), f, period), u.x);
        let x11 = mix(noiseCorner(b, vec3i(0, 1, 1), f, period), noiseCorner(b, vec3i(1, 1, 1), f, period), u.x);
        return mix(mix(x00, x10, u.y), mix(x01, x11, u.y), u.z);
    }

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let p = vec3f(input.uv0, uniform.uSlice);
        let smooth_ = noiseSmooth(p, 4) * 0.55 + noiseSmooth(p, 8) * 0.28 + noiseSmooth(p, 16) * 0.14 + noiseSmooth(p, 32) * 0.07;
        let large = noiseLumps(p, 4) * 0.6 + noiseLumps(p, 8) * 0.27 + noiseLumps(p, 16) * 0.13;
        let small = noiseLumps(p + 0.37, 11) * 0.58 + noiseLumps(p + 0.37, 22) * 0.29 + noiseLumps(p + 0.37, 40) * 0.13;
        let wisps = 1.0 - abs(noiseSmooth(p + 0.61, 5) * 0.6 + noiseSmooth(p + 0.61, 11) * 0.3 + noiseSmooth(p + 0.61, 23) * 0.16) * 3.2;
        output.color = clamp(vec4f(smooth_ * 1.1 + 0.5, large * 1.25, small * 1.25, wisps), vec4f(0.0), vec4f(1.0));
        return output;
    }
`;

/**
 * Creates a render target for each slice of a volume, to render it one after another.
 *
 * @param {Texture} volume - The volume.
 * @returns {RenderTarget[]} The render targets, which leave the mip levels alone.
 */
export const createSliceTargets = (volume) => {
    const targets = [];
    for (let slice = 0; slice < volume.depth; slice++) {
        targets.push(
            new RenderTarget({ name: `${volume.name}${slice}`, colorBuffer: volume, slice, depth: false, mipLevel: 0 })
        );
    }
    return targets;
};

/**
 * Creates the volume of noise. It has smooth noise in red, lumps like those of a cauliflower in green, smaller
 * ones in blue, and thin wisps in alpha.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @returns {Texture} The volume.
 */
export const createVolumeNoise = (device) => {
    const size = platform.mobile ? 64 : 128;
    const volume = new Texture(device, {
        name: 'VolumeNoise',
        width: size,
        height: size,
        depth: size,
        volume: true,
        format: PIXELFORMAT_RGBA8,
        mipmaps: true,
        minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
        magFilter: FILTER_LINEAR,
        addressU: ADDRESS_REPEAT,
        addressV: ADDRESS_REPEAT,
        addressW: ADDRESS_REPEAT
    });
    const shader = ShaderUtils.createShader(device, {
        uniqueName: 'SplashOneVolumeNoise',
        attributes: { aPosition: SEMANTIC_POSITION },
        vertexChunk: 'quadVS',
        fragmentGLSL: noiseGLSL,
        fragmentWGSL: noiseWGSL
    });
    const slice = device.scope.resolve('uSlice');
    createSliceTargets(volume).forEach((target, index) => {
        slice.setValue((index + 0.5) / size);
        drawQuadWithShader(device, target, shader, undefined, undefined, 'VolumeNoise');
        target.destroy();
    });
    volume.generateMipmaps();
    return volume;
};
