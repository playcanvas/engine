// A desert of dunes, as a height field which repeats for ever.
//
// The shape of the dunes is worked out on the graphics card as the scene loads. Rows of dunes lie across the
// wind, drawn by a phasor noise, so their crests wander, fork and run out. Each has a long, gentle windward
// slope and a lee as steep as dry sand can lie, with smaller dunes riding on its back. The sand is then let
// go, and slides until nothing is steeper than that, which leaves the knife edged crests. The heights are
// read back, so the physics drives over exactly what is drawn. A second, finer map holds the bumps.
//
// The same maps know where the sun is. For every spot, one more map holds the height up to which the dunes
// around it keep the sun away, which shades not only the ground, but the dust, the haze and anything else
// above it as well, with a shadow whose edge gets softer the further it falls.
//
// Everything is available on the graphics card through `duneFieldChunks`, whose textures and uniforms are set
// for all shaders, and on the CPU through the methods of `DuneField`.

import { PIXELFORMAT_R32F, PIXELFORMAT_RG16F, PIXELFORMAT_RG32F, PIXELFORMAT_RGBA16F, Vec3, math } from 'playcanvas';

import { bakeMap, bakeSteps, createBakeShader, createMap } from './gpu-bake.mjs';
import { sandNoiseChunks } from './sand-noise.mjs';

/**
 * @import { GraphicsDevice, Texture } from 'playcanvas'
 */

// how wide the desert is before it repeats, in meters, and how many heights there are across it
const TILE = 3072;
const SIZE = 2048;
const CELL = TILE / SIZE;

// the same for the map of the bumps
const DETAIL_TILE = 256;
const DETAIL_SIZE = 1024;
const DETAIL_CELL = DETAIL_TILE / DETAIL_SIZE;

// the slope dry sand slides at, as the tangent of its angle
const REPOSE = 0.63;
const SLIDE_STEPS = 90;

// the first step of the search for what is in front of the sun, which doubles every time, in meters
const SHADOW_STEP = 2;
const SHADOW_STEPS = 10;

// the cells the lowest and the highest ground are known for, in meters
const BOUNDS_CELL = 48;
const BOUNDS_SIZE = TILE / BOUNDS_CELL;

// --------------------------------------------------------------------------------------------
// the shaders the maps are worked out by

const duneGLSL = /* glsl */ `
    ${sandNoiseChunks.glsl}
    uniform float uSeed;

    // the profile of a dune, blown from the left. slip: how much of its length the lee takes up
    float duneProfile(float t, float slip) {
        float s = min(t / (1.0 - slip), 1.0);
        float windward = mix(s, s * s * (3.0 - 2.0 * s), 0.62);
        return min(windward, (1.0 - t) / slip);
    }

    void main(void) {
        vec2 uv = gl_FragCoord.xy / ${SIZE}.0;
        uint seed = uint(uSeed);

        // the ground the dunes lie on
        float broad = sandFbm(uv * 3.0, 3, 3, seed + 1u);
        float height = broad * 20.0;

        // the big dunes
        vec2 warp = vec2(sandNoise(uv * 9.0, 9, seed + 2u), sandNoise(uv * 9.0, 9, seed + 3u)) * 0.007;
        vec2 wave = sandWaves((uv + warp) * 10.0, 10, vec2(13.0, 2.0), 0.36, 0.2, seed + 4u);
        float patches = sandFbm(uv * 7.0, 7, 2, seed + 5u);
        float size = smoothstep(0.12, 0.72, length(wave)) * mix(0.42, 1.2, smoothstep(-0.45, 0.5, patches));
        float dune = 23.0 * size;
        float slip = clamp(dune / ${REPOSE} / ${(TILE / 13.15).toFixed(3)}, 0.04, 0.4);
        float phase = sandPhase(wave);
        height += dune * duneProfile(phase, slip);

        // the smaller ones on their backs, none of them on the lee
        float back = smoothstep(0.02, 0.2, phase) * (1.0 - smoothstep(0.78 - slip, 0.97 - slip, phase));
        back = mix(1.0, back, smoothstep(0.1, 0.4, size));
        wave = sandWaves((uv + warp * 0.6) * 46.0, 46, vec2(59.0, 13.0), 0.42, 0.2, seed + 6u);
        size = smoothstep(0.1, 0.7, length(wave)) * smoothstep(-0.35, 0.45, sandFbm(uv * 23.0, 23, 2, seed + 7u)) * back;
        dune = 2.5 * size;
        slip = clamp(dune / ${REPOSE} / ${(TILE / 60.4).toFixed(3)}, 0.05, 0.4);
        height += dune * duneProfile(sandPhase(wave), slip);

        // and long low swells in between
        height += sandNoise(uv * 128.0, 128, seed + 8u) * 0.35 * back;
        gl_FragColor = vec4(height, 0.0, 0.0, 1.0);
    }
`;

const duneWGSL = /* wgsl */ `
    ${sandNoiseChunks.wgsl}
    uniform uSeed: f32;

    // the profile of a dune, blown from the left. slip: how much of its length the lee takes up
    fn duneProfile(t: f32, slip: f32) -> f32 {
        let s = min(t / (1.0 - slip), 1.0);
        let windward = mix(s, s * s * (3.0 - 2.0 * s), 0.62);
        return min(windward, (1.0 - t) / slip);
    }

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let uv = pcPosition.xy / ${SIZE}.0;
        let seed = u32(uniform.uSeed);

        // the ground the dunes lie on
        let broad = sandFbm(uv * 3.0, 3, 3, seed + 1u);
        var height = broad * 20.0;

        // the big dunes
        let warp = vec2f(sandNoise(uv * 9.0, 9, seed + 2u), sandNoise(uv * 9.0, 9, seed + 3u)) * 0.007;
        var wave = sandWaves((uv + warp) * 10.0, 10, vec2f(13.0, 2.0), 0.36, 0.2, seed + 4u);
        let patches = sandFbm(uv * 7.0, 7, 2, seed + 5u);
        var size = smoothstep(0.12, 0.72, length(wave)) * mix(0.42, 1.2, smoothstep(-0.45, 0.5, patches));
        var dune = 23.0 * size;
        var slip = clamp(dune / ${REPOSE} / ${(TILE / 13.15).toFixed(3)}, 0.04, 0.4);
        let phase = sandPhase(wave);
        height += dune * duneProfile(phase, slip);

        // the smaller ones on their backs, none of them on the lee
        var back = smoothstep(0.02, 0.2, phase) * (1.0 - smoothstep(0.78 - slip, 0.97 - slip, phase));
        back = mix(1.0, back, smoothstep(0.1, 0.4, size));
        wave = sandWaves((uv + warp * 0.6) * 46.0, 46, vec2f(59.0, 13.0), 0.42, 0.2, seed + 6u);
        size = smoothstep(0.1, 0.7, length(wave)) * smoothstep(-0.35, 0.45, sandFbm(uv * 23.0, 23, 2, seed + 7u)) * back;
        dune = 2.5 * size;
        slip = clamp(dune / ${REPOSE} / ${(TILE / 60.4).toFixed(3)}, 0.05, 0.4);
        height += dune * duneProfile(sandPhase(wave), slip);

        // and long low swells in between
        height += sandNoise(uv * 128.0, 128, seed + 8u) * 0.35 * back;
        output.color = vec4f(height, 0.0, 0.0, 1.0);
        return output;
    }
`;

// sand slides from each texel to those around it which are too far below it
const slideGLSL = /* glsl */ `
    uniform highp sampler2D uSource;

    void main(void) {
        ivec2 at = ivec2(gl_FragCoord.xy);
        float height = texelFetch(uSource, at, 0).r;
        float moved = 0.0;
        for (int j = -1; j <= 1; j++) {
            for (int i = -1; i <= 1; i++) {
                if (i != 0 || j != 0) {
                    float other = texelFetch(uSource, (at + ivec2(i, j) + ${SIZE}) % ${SIZE}, 0).r - height;
                    float most = ${(REPOSE * CELL).toFixed(4)} * length(vec2(i, j));
                    moved += sign(other) * max(abs(other) - most, 0.0);
                }
            }
        }
        gl_FragColor = vec4(height + moved * 0.11, 0.0, 0.0, 1.0);
    }
`;

const slideWGSL = /* wgsl */ `
    var uSource: texture_2d<uff>;

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let at = vec2i(pcPosition.xy);
        let height = textureLoad(uSource, at, 0).r;
        var moved = 0.0;
        for (var j = -1; j <= 1; j++) {
            for (var i = -1; i <= 1; i++) {
                if (i != 0 || j != 0) {
                    let other = textureLoad(uSource, (at + vec2i(i, j) + ${SIZE}) % ${SIZE}, 0).r - height;
                    let most = ${(REPOSE * CELL).toFixed(4)} * length(vec2f(f32(i), f32(j)));
                    moved += sign(other) * max(abs(other) - most, 0.0);
                }
            }
        }
        output.color = vec4f(height + moved * 0.11, 0.0, 0.0, 1.0);
        return output;
    }
`;

// the bumps - rows of low, wide ripples of coarse sand, and hummocks
const detailGLSL = /* glsl */ `
    ${sandNoiseChunks.glsl}

    void main(void) {
        vec2 uv = gl_FragCoord.xy / ${DETAIL_SIZE}.0;
        vec2 warp = vec2(sandNoise(uv * 14.0, 14, 21u), sandNoise(uv * 14.0, 14, 22u)) * 0.006;
        vec2 wave = sandWaves((uv + warp) * 44.0, 44, vec2(84.0, 11.0), 0.4, 0.16, 23u);
        float phase = sandPhase(wave);
        float ridge = phase < 0.66 ? smoothstep(0.0, 0.66, phase) : 1.0 - smoothstep(0.66, 1.0, phase);
        float patches = smoothstep(-0.3, 0.5, sandFbm(uv * 9.0, 9, 2, 24u));
        float height = ridge * 0.075 * patches * smoothstep(0.1, 0.6, length(wave));
        height += sandNoise(uv * 21.0, 21, 25u) * 0.11 + sandNoise(uv * 57.0, 57, 26u) * 0.035;
        gl_FragColor = vec4(height, 0.0, 0.0, 1.0);
    }
`;

const detailWGSL = /* wgsl */ `
    ${sandNoiseChunks.wgsl}

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let uv = pcPosition.xy / ${DETAIL_SIZE}.0;
        let warp = vec2f(sandNoise(uv * 14.0, 14, 21u), sandNoise(uv * 14.0, 14, 22u)) * 0.006;
        let wave = sandWaves((uv + warp) * 44.0, 44, vec2f(84.0, 11.0), 0.4, 0.16, 23u);
        let phase = sandPhase(wave);
        let ridge = select(1.0 - smoothstep(0.66, 1.0, phase), smoothstep(0.0, 0.66, phase), phase < 0.66);
        let patches = smoothstep(-0.3, 0.5, sandFbm(uv * 9.0, 9, 2, 24u));
        var height = ridge * 0.075 * patches * smoothstep(0.1, 0.6, length(wave));
        height += sandNoise(uv * 21.0, 21, 25u) * 0.11 + sandNoise(uv * 57.0, 57, 26u) * 0.035;
        output.color = vec4f(height, 0.0, 0.0, 1.0);
        return output;
    }
`;

// the slope of a map of heights along x and z, with the height
const slopeGLSL = /* glsl */ `
    uniform highp sampler2D uSource;
    uniform float uCell;

    void main(void) {
        ivec2 size = textureSize(uSource, 0);
        ivec2 at = ivec2(gl_FragCoord.xy);
        float left = texelFetch(uSource, (at + ivec2(size.x - 1, 0)) % size, 0).r;
        float right = texelFetch(uSource, (at + ivec2(1, 0)) % size, 0).r;
        float back = texelFetch(uSource, (at + ivec2(0, size.y - 1)) % size, 0).r;
        float front = texelFetch(uSource, (at + ivec2(0, 1)) % size, 0).r;
        gl_FragColor = vec4(vec2(right - left, front - back) / (2.0 * uCell), texelFetch(uSource, at, 0).r, 1.0);
    }
`;

const slopeWGSL = /* wgsl */ `
    var uSource: texture_2d<uff>;
    uniform uCell: f32;

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let size = vec2i(textureDimensions(uSource, 0));
        let at = vec2i(pcPosition.xy);
        let left = textureLoad(uSource, (at + vec2i(size.x - 1, 0)) % size, 0).r;
        let right = textureLoad(uSource, (at + vec2i(1, 0)) % size, 0).r;
        let back = textureLoad(uSource, (at + vec2i(0, size.y - 1)) % size, 0).r;
        let front = textureLoad(uSource, (at + vec2i(0, 1)) % size, 0).r;
        output.color = vec4f(vec2f(right - left, front - back) / (2.0 * uniform.uCell), textureLoad(uSource, at, 0).r, 1.0);
        return output;
    }
`;

// the slope of the dunes, how open they are to the sky, and how far they stick out from the ground around
// them, which is what tells a crest from a hollow
const surfaceGLSL = /* glsl */ `
    uniform highp sampler2D uSource;

    float at(ivec2 texel) {
        return texelFetch(uSource, (texel + ${SIZE}) % ${SIZE}, 0).r;
    }

    void main(void) {
        ivec2 p = ivec2(gl_FragCoord.xy);
        float height = at(p);
        vec2 slope = vec2(at(p + ivec2(1, 0)) - at(p - ivec2(1, 0)), at(p + ivec2(0, 1)) - at(p - ivec2(0, 1)));
        float open = 0.0;
        float around = 0.0;
        for (int k = 0; k < 12; k++) {
            float angle = float(k) * 0.5235988;
            vec2 dir = vec2(cos(angle), sin(angle));
            float horizon = 0.0;
            float reach = 1.5;
            for (int i = 0; i < 9; i++) {
                float other = at(p + ivec2(round(dir * reach)));
                horizon = max(horizon, (other - height) / (reach * ${CELL}));
                around += i == 3 ? other : 0.0;
                reach *= 1.7;
            }
            float up = horizon / sqrt(1.0 + horizon * horizon);
            open += 1.0 - up * up;
        }
        gl_FragColor = vec4(slope / ${(CELL * 2).toFixed(4)}, open / 12.0, height - around / 12.0);
    }
`;

const surfaceWGSL = /* wgsl */ `
    var uSource: texture_2d<uff>;

    fn at(texel: vec2i) -> f32 {
        return textureLoad(uSource, (texel + ${SIZE}) % ${SIZE}, 0).r;
    }

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let p = vec2i(pcPosition.xy);
        let height = at(p);
        let slope = vec2f(at(p + vec2i(1, 0)) - at(p - vec2i(1, 0)), at(p + vec2i(0, 1)) - at(p - vec2i(0, 1)));
        var open = 0.0;
        var around = 0.0;
        for (var k = 0; k < 12; k++) {
            let angle = f32(k) * 0.5235988;
            let dir = vec2f(cos(angle), sin(angle));
            var horizon = 0.0;
            var reach = 1.5;
            for (var i = 0; i < 9; i++) {
                let other = at(p + vec2i(round(dir * reach)));
                horizon = max(horizon, (other - height) / (reach * ${CELL}));
                around += select(0.0, other, i == 3);
                reach *= 1.7;
            }
            let up = horizon / sqrt(1.0 + horizon * horizon);
            open += 1.0 - up * up;
        }
        output.color = vec4f(slope / ${(CELL * 2).toFixed(4)}, open / 12.0, height - around / 12.0);
        return output;
    }
`;

// The height the shadow of the ground reaches up to, and how far away what casts it is. It starts as the
// shadow of the ground a step towards the sun, and in every pass takes in the shadow of all that has been
// found so far around a spot twice as far away.
const shadowGLSL = /* glsl */ `
    uniform highp sampler2D uSource;

    // xy: the way to the sun along the ground, in meters - z: how much lower the shadow is there, and w: one
    // for the first step, from the heights
    uniform vec4 uStep;

    vec2 at(ivec2 texel) {
        return texelFetch(uSource, (texel + ${SIZE * 4}) % ${SIZE}, 0).rg;
    }

    vec2 between(vec2 texel) {
        ivec2 i = ivec2(floor(texel));
        vec2 f = fract(texel);
        return mix(mix(at(i), at(i + ivec2(1, 0)), f.x), mix(at(i + ivec2(0, 1)), at(i + ivec2(1, 1)), f.x), f.y);
    }

    void main(void) {
        vec2 here = floor(gl_FragCoord.xy);
        vec2 found = between(here + uStep.xy / ${CELL});
        float reach = length(uStep.xy);
        if (uStep.w > 0.5) {
            gl_FragColor = vec4(found.x - uStep.z, reach, 0.0, 1.0);
        } else {
            vec2 near = at(ivec2(here));
            vec2 far = vec2(found.x - uStep.z, found.y + reach);
            gl_FragColor = vec4(far.x > near.x ? far : near, 0.0, 1.0);
        }
    }
`;

const shadowWGSL = /* wgsl */ `
    var uSource: texture_2d<uff>;

    // xy: the way to the sun along the ground, in meters - z: how much lower the shadow is there, and w: one
    // for the first step, from the heights
    uniform uStep: vec4f;

    fn at(texel: vec2i) -> vec2f {
        return textureLoad(uSource, (texel + ${SIZE * 4}) % ${SIZE}, 0).rg;
    }

    fn between(texel: vec2f) -> vec2f {
        let i = vec2i(floor(texel));
        let f = fract(texel);
        return mix(mix(at(i), at(i + vec2i(1, 0)), f.x), mix(at(i + vec2i(0, 1)), at(i + vec2i(1, 1)), f.x), f.y);
    }

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let here = floor(pcPosition.xy);
        let found = between(here + uniform.uStep.xy / ${CELL});
        let reach = length(uniform.uStep.xy);
        if (uniform.uStep.w > 0.5) {
            output.color = vec4f(found.x - uniform.uStep.z, reach, 0.0, 1.0);
        } else {
            let near = at(vec2i(here));
            let far = vec2f(found.x - uniform.uStep.z, found.y + reach);
            output.color = vec4f(select(near, far, far.x > near.x), 0.0, 1.0);
        }
        return output;
    }
`;

// a copy, a little blurred
const softenGLSL = /* glsl */ `
    uniform highp sampler2D uSource;

    void main(void) {
        ivec2 at = ivec2(gl_FragCoord.xy);
        vec4 sum = vec4(0.0);
        for (int j = -1; j <= 1; j++) {
            for (int i = -1; i <= 1; i++) {
                float weight = float((2 - abs(i)) * (2 - abs(j))) / 16.0;
                sum += texelFetch(uSource, (at + ivec2(i, j) + ${SIZE}) % ${SIZE}, 0) * weight;
            }
        }
        gl_FragColor = sum;
    }
`;

const softenWGSL = /* wgsl */ `
    var uSource: texture_2d<uff>;

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let at = vec2i(pcPosition.xy);
        var sum = vec4f(0.0);
        for (var j = -1; j <= 1; j++) {
            for (var i = -1; i <= 1; i++) {
                let weight = f32((2 - abs(i)) * (2 - abs(j))) / 16.0;
                sum += textureLoad(uSource, (at + vec2i(i, j) + ${SIZE}) % ${SIZE}, 0) * weight;
            }
        }
        output.color = sum;
        return output;
    }
`;

// --------------------------------------------------------------------------------------------
// the desert, for other shaders

const fieldGLSL = /* glsl */ `
    uniform highp sampler2D duneHeightMap;
    uniform highp sampler2D duneDetailMap;
    uniform highp sampler2D duneShadowMap;

    // the weights of a cubic filter which is smooth, but keeps the crests sharp
    vec4 duneCubic(float t) {
        float s = 1.0 - t;
        vec2 near = vec2(t, s);
        vec2 far = vec2(1.0 + t, 1.0 + s);
        vec2 a = ((7.0 * near - 12.0) * near * near + 5.3333333) / 6.0;
        vec2 b = (((-2.3333333 * far + 12.0) * far - 20.0) * far + 10.6666667) / 6.0;
        return vec4(b.x, a.x, a.y, b.y);
    }

    // the height of the dunes, without the bumps
    float duneShape(vec2 p) {
        vec2 texel = p / ${CELL} - 0.5;
        ivec2 i = ivec2(floor(texel));
        vec2 f = texel - floor(texel);
        vec4 wx = duneCubic(f.x);
        vec4 wy = duneCubic(f.y);
        float height = 0.0;
        for (int y = 0; y < 4; y++) {
            vec4 row;
            for (int x = 0; x < 4; x++) {
                ivec2 at = ((i + ivec2(x - 1, y - 1)) % ${SIZE} + ${SIZE}) % ${SIZE};
                row[x] = texelFetch(duneHeightMap, at, 0).r;
            }
            height += dot(row, wx) * wy[y];
        }
        return height;
    }

    // the same for less work, a little rougher
    float duneShapeFast(vec2 p) {
        vec2 texel = p / ${CELL} - 0.5;
        vec2 f = texel - floor(texel);
        ivec2 a = (ivec2(floor(texel)) % ${SIZE} + ${SIZE}) % ${SIZE};
        ivec2 b = (a + 1) % ${SIZE};
        vec2 near = vec2(texelFetch(duneHeightMap, a, 0).r, texelFetch(duneHeightMap, ivec2(b.x, a.y), 0).r);
        vec2 far = vec2(texelFetch(duneHeightMap, ivec2(a.x, b.y), 0).r, texelFetch(duneHeightMap, b, 0).r);
        vec2 height = mix(near, far, f.y);
        return mix(height.x, height.y, f.x);
    }

    // the height of the ground
    float duneHeight(vec2 p) {
        return duneShape(p) + textureLod(duneDetailMap, p / ${DETAIL_TILE}.0, 0.0).b;
    }

    // how much of the sun gets past the dunes to a place
    float duneSun(vec3 p) {
        vec2 shadow = textureLod(duneShadowMap, p.xz / ${TILE}.0, 0.0).rg;
        float soft = 0.06 + shadow.y * 0.009;
        return smoothstep(-soft, soft, p.y - shadow.x);
    }
`;

const fieldWGSL = /* wgsl */ `
    var duneHeightMap: texture_2d<uff>;
    var duneDetailMap: texture_2d<f32>;
    var duneDetailMapSampler: sampler;
    var duneShadowMap: texture_2d<f32>;
    var duneShadowMapSampler: sampler;

    // the weights of a cubic filter which is smooth, but keeps the crests sharp
    fn duneCubic(t: f32) -> vec4f {
        let s = 1.0 - t;
        let near = vec2f(t, s);
        let far = vec2f(1.0 + t, 1.0 + s);
        let a = ((7.0 * near - 12.0) * near * near + 5.3333333) / 6.0;
        let b = (((-2.3333333 * far + 12.0) * far - 20.0) * far + 10.6666667) / 6.0;
        return vec4f(b.x, a.x, a.y, b.y);
    }

    // the height of the dunes, without the bumps
    fn duneShape(p: vec2f) -> f32 {
        let texel = p / ${CELL} - 0.5;
        let i = vec2i(floor(texel));
        let f = texel - floor(texel);
        let wx = duneCubic(f.x);
        let wy = duneCubic(f.y);
        var height = 0.0;
        for (var y = 0; y < 4; y++) {
            var row: vec4f;
            for (var x = 0; x < 4; x++) {
                let at = ((i + vec2i(x - 1, y - 1)) % ${SIZE} + ${SIZE}) % ${SIZE};
                row[x] = textureLoad(duneHeightMap, at, 0).r;
            }
            height += dot(row, wx) * wy[y];
        }
        return height;
    }

    // the same for less work, a little rougher
    fn duneShapeFast(p: vec2f) -> f32 {
        let texel = p / ${CELL} - 0.5;
        let f = texel - floor(texel);
        let a = (vec2i(floor(texel)) % ${SIZE} + ${SIZE}) % ${SIZE};
        let b = (a + 1) % ${SIZE};
        let near = vec2f(textureLoad(duneHeightMap, a, 0).r, textureLoad(duneHeightMap, vec2i(b.x, a.y), 0).r);
        let far = vec2f(textureLoad(duneHeightMap, vec2i(a.x, b.y), 0).r, textureLoad(duneHeightMap, b, 0).r);
        let height = mix(near, far, f.y);
        return mix(height.x, height.y, f.x);
    }

    // the height of the ground
    fn duneHeight(p: vec2f) -> f32 {
        return duneShape(p) + textureSampleLevel(duneDetailMap, duneDetailMapSampler, p / ${DETAIL_TILE}.0, 0.0).b;
    }

    // how much of the sun gets past the dunes to a place
    fn duneSun(p: vec3f) -> f32 {
        let shadow = textureSampleLevel(duneShadowMap, duneShadowMapSampler, p.xz / ${TILE}.0, 0.0).rg;
        let soft = 0.06 + shadow.y * 0.009;
        return smoothstep(-soft, soft, p.y - shadow.x);
    }
`;

/**
 * The desert in the shaders: `duneHeight` is the height of the ground at an x and a z, `duneShape` the same
 * without the small bumps, and `duneSun` how much of the sun a position in the world gets.
 */
export const duneFieldChunks = { glsl: fieldGLSL, wgsl: fieldWGSL };

/**
 * The weights of the cubic filter of the shaders.
 *
 * @param {number} t - How far between the middle two samples it is.
 * @param {Float64Array} out - Receives the four weights.
 */
const cubicWeights = (t, out) => {
    const s = 1 - t;
    out[0] = (((-7 / 3) * (1 + t) + 12) * (1 + t) * (1 + t) - 20 * (1 + t) + 32 / 3) / 6;
    out[1] = ((7 * t - 12) * t * t + 16 / 3) / 6;
    out[2] = ((7 * s - 12) * s * s + 16 / 3) / 6;
    out[3] = (((-7 / 3) * (1 + s) + 12) * (1 + s) * (1 + s) - 20 * (1 + s) + 32 / 3) / 6;
};

const _wx = new Float64Array(4);
const _wz = new Float64Array(4);
const _step = new Float32Array(4);

/**
 * The desert.
 */
export class DuneField {
    /** How wide the desert is before it repeats, in meters. */
    tile = TILE;

    /** How wide the map of the bumps is before it repeats, in meters. */
    detailTile = DETAIL_TILE;

    /** The direction towards the sun. */
    sunDirection = new Vec3(0, 1, 0);

    /**
     * Works out a desert, see {@link DuneField.create}.
     *
     * @param {GraphicsDevice} device - The graphics device.
     * @param {number} seed - Which one, a whole number.
     */
    constructor(device, seed) {
        this.device = device;

        const dune = createBakeShader(device, 'DuneShape', duneGLSL, duneWGSL);
        const slide = createBakeShader(device, 'DuneSlide', slideGLSL, slideWGSL);
        const slope = createBakeShader(device, 'DuneSlope', slopeGLSL, slopeWGSL);

        // the dunes
        const maps = ['A', 'B'].map((side) =>
            createMap(device, `DuneHeight${side}`, SIZE, PIXELFORMAT_R32F, { linear: false })
        );
        bakeMap(device, maps[0], dune, { uSeed: seed });

        /** @type {Texture} */
        this.heightMap = bakeSteps(device, maps, slide, 'uSource', SLIDE_STEPS);
        maps.find((map) => map !== this.heightMap)?.destroy();

        // their slope along x and z, how open they are to the sky, and how far they stick out
        this.surfaceMap = createMap(device, 'DuneSurface', SIZE, PIXELFORMAT_RGBA16F, { mipmaps: true, anisotropy: 8 });
        bakeMap(device, this.surfaceMap, createBakeShader(device, 'DuneSurface', surfaceGLSL, surfaceWGSL), {
            uSource: this.heightMap
        });

        // the bumps, with their slope
        this._detailHeights = createMap(device, 'DuneDetailHeight', DETAIL_SIZE, PIXELFORMAT_R32F, { linear: false });
        bakeMap(device, this._detailHeights, createBakeShader(device, 'DuneDetail', detailGLSL, detailWGSL));
        this.detailMap = createMap(device, 'DuneDetail', DETAIL_SIZE, PIXELFORMAT_RGBA16F, {
            mipmaps: true,
            anisotropy: 8
        });
        bakeMap(device, this.detailMap, slope, { uSource: this._detailHeights, uCell: DETAIL_CELL });

        // the shadows, worked out by setSun
        this._shadowSteps = ['A', 'B'].map((side) =>
            createMap(device, `DuneShadow${side}`, SIZE, PIXELFORMAT_RG32F, { linear: false })
        );
        this.shadowMap = createMap(device, 'DuneShadow', SIZE, PIXELFORMAT_RG16F);
        this._shadowShader = createBakeShader(device, 'DuneShadow', shadowGLSL, shadowWGSL);
        this._softenShader = createBakeShader(device, 'DuneSoften', softenGLSL, softenWGSL);

        device.scope.resolve('duneHeightMap').setValue(this.heightMap);
        device.scope.resolve('duneDetailMap').setValue(this.detailMap);
        device.scope.resolve('duneShadowMap').setValue(this.shadowMap);

        this._heights = new Float32Array(SIZE * SIZE);
        this._detail = new Float32Array(DETAIL_SIZE * DETAIL_SIZE);
        this._bounds = new Float32Array(BOUNDS_SIZE * BOUNDS_SIZE * 2);
    }

    /**
     * Works out a desert, and waits for its heights to come back from the graphics card.
     *
     * @param {GraphicsDevice} device - The graphics device.
     * @param {number} [seed] - Which one, a whole number.
     * @returns {Promise<DuneField>} The desert.
     */
    static async create(device, seed = 1) {
        const field = new DuneField(device, seed);
        const [heights, detail] = await Promise.all([
            field.heightMap.read({ immediate: true }),
            field._detailHeights.read({ immediate: true })
        ]);

        // there is nothing to read back from without a graphics card, and the desert is flat
        if (heights?.length === field._heights.length) {
            field._heights = /** @type {Float32Array<ArrayBuffer>} */ (heights);
        }
        if (detail?.length === field._detail.length) {
            field._detail = /** @type {Float32Array<ArrayBuffer>} */ (detail);
        }
        field._detailHeights.destroy();
        field._findBounds();
        return field;
    }

    /**
     * Finds how low and how high the ground is around every cell of a coarse grid.
     *
     * @private
     */
    _findBounds() {
        const across = SIZE / BOUNDS_SIZE;
        for (let j = 0; j < BOUNDS_SIZE; j++) {
            for (let i = 0; i < BOUNDS_SIZE; i++) {
                let low = Infinity;
                let high = -Infinity;
                for (let y = 0; y <= across; y++) {
                    const row = ((j * across + y) % SIZE) * SIZE;
                    for (let x = 0; x <= across; x++) {
                        const height = this._heights[row + ((i * across + x) % SIZE)];
                        low = Math.min(low, height);
                        high = Math.max(high, height);
                    }
                }
                this._bounds[(j * BOUNDS_SIZE + i) * 2] = low - 0.5;
                this._bounds[(j * BOUNDS_SIZE + i) * 2 + 1] = high + 0.5;
            }
        }
        this.lowest = this._bounds.reduce((a, b) => Math.min(a, b), Infinity);
        this.highest = this._bounds.reduce((a, b) => Math.max(a, b), -Infinity);
    }

    /**
     * Moves the sun, and works out what the dunes hide from it.
     *
     * @param {Vec3} direction - The direction towards it, above the horizon.
     */
    setSun(direction) {
        const { device, sunDirection } = this;
        sunDirection.copy(direction).normalize();
        const flat = Math.max(Math.hypot(sunDirection.x, sunDirection.z), 1e-4);
        const drop = Math.max(sunDirection.y, 0.01) / flat;
        const setStep = (/** @type {number} */ reach, /** @type {boolean} */ first) => {
            _step[0] = (sunDirection.x / flat) * reach;
            _step[1] = (sunDirection.z / flat) * reach;
            _step[2] = drop * reach;
            _step[3] = first ? 1 : 0;
            return { uStep: _step };
        };
        bakeMap(device, this._shadowSteps[0], this._shadowShader, {
            uSource: this.heightMap,
            ...setStep(SHADOW_STEP, true)
        });
        const result = bakeSteps(device, this._shadowSteps, this._shadowShader, 'uSource', SHADOW_STEPS, (step) =>
            setStep(SHADOW_STEP * Math.pow(2, step), false)
        );
        bakeMap(device, this.shadowMap, this._softenShader, { uSource: result });
    }

    /**
     * The height of the dunes, without the bumps.
     *
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @returns {number} The height, in meters.
     */
    shapeAt(x, z) {
        const tx = x / CELL - 0.5;
        const tz = z / CELL - 0.5;
        const ix = Math.floor(tx);
        const iz = Math.floor(tz);
        cubicWeights(tx - ix, _wx);
        cubicWeights(tz - iz, _wz);
        const mask = SIZE - 1;
        const x0 = (ix - 1) & mask;
        const x1 = ix & mask;
        const x2 = (ix + 1) & mask;
        const x3 = (ix + 2) & mask;
        const heights = this._heights;
        let height = 0;
        for (let j = 0; j < 4; j++) {
            const row = ((iz + j - 1) & mask) * SIZE;
            height +=
                _wz[j] *
                (heights[row + x0] * _wx[0] +
                    heights[row + x1] * _wx[1] +
                    heights[row + x2] * _wx[2] +
                    heights[row + x3] * _wx[3]);
        }
        return height;
    }

    /**
     * The height of the ground.
     *
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @returns {number} The height, in meters.
     */
    heightAt(x, z) {
        const tx = x / DETAIL_CELL - 0.5;
        const tz = z / DETAIL_CELL - 0.5;
        const ix = Math.floor(tx);
        const iz = Math.floor(tz);
        const fx = tx - ix;
        const fz = tz - iz;
        const mask = DETAIL_SIZE - 1;
        const x0 = ix & mask;
        const x1 = (ix + 1) & mask;
        const row0 = (iz & mask) * DETAIL_SIZE;
        const row1 = ((iz + 1) & mask) * DETAIL_SIZE;
        const detail = this._detail;
        const a = detail[row0 + x0] + (detail[row0 + x1] - detail[row0 + x0]) * fx;
        const b = detail[row1 + x0] + (detail[row1 + x1] - detail[row1 + x0]) * fx;
        return this.shapeAt(x, z) + a + (b - a) * fz;
    }

    /**
     * The normal of the ground.
     *
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @param {Vec3} out - Receives the normal.
     * @param {number} [reach] - How far apart the heights it is worked out from are, in meters.
     * @returns {Vec3} The normal.
     */
    normalAt(x, z, out, reach = 0.4) {
        const dx = this.heightAt(x + reach, z) - this.heightAt(x - reach, z);
        const dz = this.heightAt(x, z + reach) - this.heightAt(x, z - reach);
        return out.set(-dx, 2 * reach, -dz).normalize();
    }

    /**
     * How much of the sun gets past the dunes to a place.
     *
     * @param {number} x - The x coordinate.
     * @param {number} y - The y coordinate.
     * @param {number} z - The z coordinate.
     * @returns {number} From 0, in the shade, to 1.
     */
    sunAt(x, y, z) {
        const sun = this.sunDirection;
        let light = 1;
        let reach = 3;
        while (reach < 700 && light > 0) {
            const clear = y + sun.y * reach - this.shapeAt(x + sun.x * reach, z + sun.z * reach);
            light = Math.min(light, math.clamp(0.5 + clear / (0.12 + reach * 0.018), 0, 1));
            reach *= 1.16;
        }
        return light;
    }

    /**
     * The lowest and the highest the ground gets in a square.
     *
     * @param {number} x - The x coordinate of its corner.
     * @param {number} z - The z coordinate of its corner.
     * @param {number} size - Its size, in meters.
     * @param {number[]} out - Receives the lowest and the highest.
     */
    boundsOf(x, z, size, out) {
        out[0] = this.lowest;
        out[1] = this.highest;
        if (size <= BOUNDS_CELL * 4) {
            out[0] = Infinity;
            out[1] = -Infinity;
            const mask = BOUNDS_SIZE - 1;
            const i1 = Math.floor((x + size) / BOUNDS_CELL);
            const j1 = Math.floor((z + size) / BOUNDS_CELL);
            for (let j = Math.floor(z / BOUNDS_CELL); j <= j1; j++) {
                for (let i = Math.floor(x / BOUNDS_CELL); i <= i1; i++) {
                    const o = ((j & mask) * BOUNDS_SIZE + (i & mask)) * 2;
                    out[0] = Math.min(out[0], this._bounds[o]);
                    out[1] = Math.max(out[1], this._bounds[o + 1]);
                }
            }
        }
    }

    destroy() {
        [this.heightMap, this.surfaceMap, this.detailMap, this.shadowMap, ...this._shadowSteps].forEach((map) =>
            map.destroy()
        );
    }
}
