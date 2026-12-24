// The puffs of smoke of the Splash One demo.
//
// Each of them is a little cloud, carved out of the volume of noise and traced through once while the demo
// loads. What is kept of it is a picture of how dense it is, and of how bright it is when lit from each of six
// sides - from the right, the left, above, below, the front, and through it from behind. Whichever way a puff
// is turned, blending those by the direction of the sun lights it as the lump it was, with the shadows of its
// own billows on it, for the price of two texture samples.

import {
    ADDRESS_CLAMP_TO_EDGE,
    FILTER_LINEAR,
    FILTER_LINEAR_MIPMAP_LINEAR,
    PIXELFORMAT_RGBA8,
    RenderTarget,
    SEMANTIC_POSITION,
    ShaderUtils,
    Texture,
    Vec4,
    drawQuadWithShader,
    platform
} from 'playcanvas';

/**
 * @import { GraphicsDevice } from 'playcanvas'
 */

/** How many pictures there are along each side of the atlas. */
export const ATLAS_CELLS = 4;

// the pictures of the atlas - round puffs up to this one, then two flames, wisps, and a chunk of debris
export const FRAME_PUFFS = 11;
export const FRAME_FLAMES = 12;
export const FRAME_WISPS = 14;
export const FRAME_DEBRIS = 15;

const smokeGLSL = /* glsl */ `
    uniform mediump sampler3D uVolumeNoise;

    // which of the two pictures to draw
    uniform float uSide;
    varying vec2 uv0;

    vec3 smokeRandom(float n) {
        return fract(sin(vec3(n * 12.9898 + 1.7, n * 78.233 + 4.1, n * 37.719 + 9.2)) * 43758.5453);
    }

    // how far inside of the puff a point is
    float smokeInside(vec3 p, float frame, out vec2 lumps) {
        vec3 seed = smokeRandom(frame + 1.0);
        float inside;
        if (frame > ${FRAME_WISPS}.5) {
            // a jagged chunk
            vec3 q = abs(p.xyz + p.yzx * 0.35);
            lumps = vec2(0.5);
            return 0.5 - max(q.x * 1.1, max(q.y * 0.9, q.z)) + (texture(uVolumeNoise, seed + p * 0.16).g - 0.5) * 0.5;
        }
        lumps = vec2(texture(uVolumeNoise, seed + p * 0.19).g, texture(uVolumeNoise, seed.yzx + p * 0.31).b);
        if (frame > ${FRAME_WISPS - 1}.5) {
            // thin shreds of vapor
            float wisps = texture(uVolumeNoise, seed + p * vec3(0.12, 0.3, 0.2)).a;
            return (wisps - 0.62) * 0.7 - max(length(p * vec3(1.0, 1.7, 1.7)) - 0.55, 0.0) * 1.6;
        }
        if (frame > ${FRAME_PUFFS}.5) {
            // a flame, wide at the bottom and torn at its tip
            float bend = (texture(uVolumeNoise, seed + vec3(p.y * 0.2, 0.0, 0.0)).r - 0.5) * 0.9;
            float width = mix(0.44, -0.12, smoothstep(-0.6, 0.86, p.y));
            inside = width - length(vec2(p.x + bend * (p.y + 0.8) * 0.6, p.z)) - smoothstep(-0.55, -0.9, p.y) * 0.4;
            return inside + (lumps.x - 0.5) * 0.62 + (lumps.y - 0.5) * 0.36;
        }

        // a few round lumps grown together
        inside = 0.5 - length(p);
        for (int k = 0; k < 6; k++) {
            vec3 r = smokeRandom(frame * 7.0 + float(k) + 20.0);
            vec3 c = normalize(r - 0.5) * (0.34 + 0.2 * r.y);
            float lump = 0.2 + 0.16 * r.z - length(p - c);
            float h = clamp(0.5 + (inside - lump) / 0.16, 0.0, 1.0);
            inside = mix(lump, inside, h) + 0.08 * h * (1.0 - h);
        }
        return inside + (lumps.x - 0.5) * 0.72 + (lumps.y - 0.5) * 0.42;
    }

    float smokeDensity(vec3 p, float frame, out vec2 lumps, out float inside) {
        inside = smokeInside(p, frame, lumps);
        float soft = frame > ${FRAME_WISPS}.5 ? 0.02 : (frame > ${FRAME_WISPS - 1}.5 ? 0.9 : 0.42);
        return smoothstep(0.0, soft, inside) * (1.0 - smoothstep(0.8, 0.97, length(p.xy)));
    }

    // how much light comes through to a point from a direction
    float smokeLight(vec3 p, vec3 dir, float frame, float start) {
        float depth = 0.0;
        float last = 0.0;
        vec2 lumps;
        float inside;
        for (int k = 0; k < 4; k++) {
            float at = start * 0.05 + 0.055 * pow(2.1, float(k));
            depth += smokeDensity(p + dir * at, frame, lumps, inside) * (at - last);
            last = at;
        }
        return exp(-depth * 7.5) * 0.82 + exp(-depth * 1.6) * 0.18;
    }

    void main(void) {
        vec2 cell = floor(uv0 * ${ATLAS_CELLS}.0);
        float frame = cell.y * ${ATLAS_CELLS}.0 + cell.x;
        vec2 q = fract(uv0 * ${ATLAS_CELLS}.0) * 2.0 - 1.0;
        float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

        const int STEPS = 22;
        vec3 light = vec3(0.0);
        float extra = 0.0;
        float through = 1.0;
        for (int i = 0; i < STEPS; i++) {
            vec3 p = vec3(q, 1.0 - (float(i) + jitter) * 2.0 / float(STEPS));
            vec2 lumps;
            float inside;
            float density = smokeDensity(p, frame, lumps, inside);
            if (density > 0.01) {
                float cover = through * (1.0 - exp(-density * 8.0 * 2.0 / float(STEPS)));
                if (uSide < 0.5) {
                    light += cover * vec3(smokeLight(p, vec3(1.0, 0.0, 0.0), frame, jitter), smokeLight(p, vec3(-1.0, 0.0, 0.0), frame, jitter), smokeLight(p, vec3(0.0, 1.0, 0.0), frame, jitter));
                } else {
                    light += cover * vec3(smokeLight(p, vec3(0.0, -1.0, 0.0), frame, jitter), smokeLight(p, vec3(0.0, 0.0, 1.0), frame, jitter), smokeLight(p, vec3(0.0, 0.0, -1.0), frame, jitter));

                    // it is hottest deep inside, which shows between its billows
                    extra += cover * clamp(0.5 + (0.5 - lumps.x) * 1.5 + (0.5 - lumps.y) * 0.9 + (inside - 0.2) * 0.8, 0.0, 1.0);
                }
                through -= cover;
            }
        }
        float alpha = 1.0 - through;
        light = alpha > 0.002 ? light / alpha : vec3(1.0);
        extra = alpha > 0.002 ? extra / alpha : 0.5;
        gl_FragColor = vec4(light, uSide < 0.5 ? smoothstep(0.0, 0.97, alpha) : extra);
    }
`;

const smokeWGSL = /* wgsl */ `
    var uVolumeNoise: texture_3d<f32>;
    var uVolumeNoiseSampler: sampler;

    // which of the two pictures to draw
    uniform uSide: f32;
    varying uv0: vec2f;

    fn smokeNoise(p: vec3f) -> vec4f {
        return textureSampleLevel(uVolumeNoise, uVolumeNoiseSampler, p, 0.0);
    }

    fn smokeRandom(n: f32) -> vec3f {
        return fract(sin(vec3f(n * 12.9898 + 1.7, n * 78.233 + 4.1, n * 37.719 + 9.2)) * 43758.5453);
    }

    // how far inside of the puff a point is, and the lumps it is made of there
    fn smokeInside(p: vec3f, frame: f32) -> vec3f {
        let seed = smokeRandom(frame + 1.0);
        if (frame > ${FRAME_WISPS}.5) {
            // a jagged chunk
            let q = abs(p.xyz + p.yzx * 0.35);
            return vec3f(0.5 - max(q.x * 1.1, max(q.y * 0.9, q.z)) + (smokeNoise(seed + p * 0.16).g - 0.5) * 0.5, 0.5, 0.5);
        }
        let lumps = vec2f(smokeNoise(seed + p * 0.19).g, smokeNoise(seed.yzx + p * 0.31).b);
        if (frame > ${FRAME_WISPS - 1}.5) {
            // thin shreds of vapor
            let wisps = smokeNoise(seed + p * vec3f(0.12, 0.3, 0.2)).a;
            return vec3f((wisps - 0.62) * 0.7 - max(length(p * vec3f(1.0, 1.7, 1.7)) - 0.55, 0.0) * 1.6, lumps);
        }
        if (frame > ${FRAME_PUFFS}.5) {
            // a flame, wide at the bottom and torn at its tip
            let bend = (smokeNoise(seed + vec3f(p.y * 0.2, 0.0, 0.0)).r - 0.5) * 0.9;
            let width = mix(0.44, -0.12, smoothstep(-0.6, 0.86, p.y));
            let flame = width - length(vec2f(p.x + bend * (p.y + 0.8) * 0.6, p.z)) - (1.0 - smoothstep(-0.9, -0.55, p.y)) * 0.4;
            return vec3f(flame + (lumps.x - 0.5) * 0.62 + (lumps.y - 0.5) * 0.36, lumps);
        }

        // a few round lumps grown together
        var inside = 0.5 - length(p);
        for (var k = 0; k < 6; k++) {
            let r = smokeRandom(frame * 7.0 + f32(k) + 20.0);
            let c = normalize(r - 0.5) * (0.34 + 0.2 * r.y);
            let lump = 0.2 + 0.16 * r.z - length(p - c);
            let h = clamp(0.5 + (inside - lump) / 0.16, 0.0, 1.0);
            inside = mix(lump, inside, h) + 0.08 * h * (1.0 - h);
        }
        return vec3f(inside + (lumps.x - 0.5) * 0.72 + (lumps.y - 0.5) * 0.42, lumps);
    }

    fn smokeDensity(p: vec3f, inside: f32, frame: f32) -> f32 {
        let soft = select(select(0.42, 0.9, frame > ${FRAME_WISPS - 1}.5), 0.02, frame > ${FRAME_WISPS}.5);
        return smoothstep(0.0, soft, inside) * (1.0 - smoothstep(0.8, 0.97, length(p.xy)));
    }

    // how much light comes through to a point from a direction
    fn smokeLight(p: vec3f, dir: vec3f, frame: f32, start: f32) -> f32 {
        var depth = 0.0;
        var last = 0.0;
        for (var k = 0; k < 4; k++) {
            let at = start * 0.05 + 0.055 * pow(2.1, f32(k));
            let q = p + dir * at;
            depth += smokeDensity(q, smokeInside(q, frame).x, frame) * (at - last);
            last = at;
        }
        return exp(-depth * 7.5) * 0.82 + exp(-depth * 1.6) * 0.18;
    }

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let cell = floor(input.uv0 * ${ATLAS_CELLS}.0);
        let frame = cell.y * ${ATLAS_CELLS}.0 + cell.x;
        let q = fract(input.uv0 * ${ATLAS_CELLS}.0) * 2.0 - 1.0;
        let jitter = fract(52.9829189 * fract(dot(pcPosition.xy, vec2f(0.06711056, 0.00583715))));

        const STEPS: i32 = 22;
        var light = vec3f(0.0);
        var extra = 0.0;
        var through = 1.0;
        for (var i = 0; i < STEPS; i++) {
            let p = vec3f(q, 1.0 - (f32(i) + jitter) * 2.0 / f32(STEPS));
            let inside = smokeInside(p, frame);
            let density = smokeDensity(p, inside.x, frame);
            if (density > 0.01) {
                let cover = through * (1.0 - exp(-density * 8.0 * 2.0 / f32(STEPS)));
                if (uniform.uSide < 0.5) {
                    light += cover * vec3f(smokeLight(p, vec3f(1.0, 0.0, 0.0), frame, jitter), smokeLight(p, vec3f(-1.0, 0.0, 0.0), frame, jitter), smokeLight(p, vec3f(0.0, 1.0, 0.0), frame, jitter));
                } else {
                    light += cover * vec3f(smokeLight(p, vec3f(0.0, -1.0, 0.0), frame, jitter), smokeLight(p, vec3f(0.0, 0.0, 1.0), frame, jitter), smokeLight(p, vec3f(0.0, 0.0, -1.0), frame, jitter));

                    // it is hottest deep inside, which shows between its billows
                    extra += cover * clamp(0.5 + (0.5 - inside.y) * 1.5 + (0.5 - inside.z) * 0.9 + (inside.x - 0.2) * 0.8, 0.0, 1.0);
                }
                through -= cover;
            }
        }
        let alpha = 1.0 - through;
        light = select(vec3f(1.0), light / max(alpha, 0.0001), alpha > 0.002);
        extra = select(0.5, extra / max(alpha, 0.0001), alpha > 0.002);
        output.color = vec4f(light, select(extra, smoothstep(0.0, 0.97, alpha), uniform.uSide < 0.5));
        return output;
    }
`;

const _rect = new Vec4();

/**
 * Creates the pictures of the puffs. The first texture has how bright they are lit from the right, the left and
 * above, with how dense they are in its alpha. The second one has them lit from below, from the front and from
 * behind, with how hot they are in its alpha.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @param {Texture} noise - The volume of noise.
 * @returns {Texture[]} The two textures.
 */
export const createSmokeAtlas = (device, noise) => {
    const size = platform.mobile ? 512 : 1024;
    const shader = ShaderUtils.createShader(device, {
        uniqueName: 'SplashOneSmokeAtlas',
        attributes: { aPosition: SEMANTIC_POSITION },
        vertexChunk: 'quadVS',
        fragmentGLSL: smokeGLSL,
        fragmentWGSL: smokeWGSL
    });
    device.scope.resolve('uVolumeNoise').setValue(noise);
    return [0, 1].map((side) => {
        const texture = new Texture(device, {
            name: `SmokeAtlas${side}`,
            width: size,
            height: size,
            format: PIXELFORMAT_RGBA8,
            mipmaps: true,
            minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
            magFilter: FILTER_LINEAR,
            addressU: ADDRESS_CLAMP_TO_EDGE,
            addressV: ADDRESS_CLAMP_TO_EDGE
        });
        const target = new RenderTarget({ colorBuffer: texture, depth: false, mipLevel: 0 });
        device.scope.resolve('uSide').setValue(side);

        // one cell after another, as a graphics card does not like to be busy with a single draw for long
        const cell = size / ATLAS_CELLS;
        for (let k = 0; k < ATLAS_CELLS * ATLAS_CELLS; k++) {
            _rect.set((k % ATLAS_CELLS) * cell, Math.floor(k / ATLAS_CELLS) * cell, cell, cell);
            drawQuadWithShader(device, target, shader, new Vec4(0, 0, size, size), _rect, 'SmokeAtlas');
        }
        target.destroy();
        texture.generateMipmaps();
        return texture;
    });
};
