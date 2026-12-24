// The clouds of the Splash One demo, which are volumes to fly around, over and through.
//
// The clouds of a mission are modelled out of round puffs, piled up the way the warm air rises - flat at the
// bottom, where the damp in it starts to condense, and heaped up in towers above. On the graphics card, the
// puffs are melted together into a volume, which holds how far each point is from the nearest cloud. It
// covers a square of the sky, and repeats past it. A second volume, worked out from it, holds how much cloud
// the light of the sun and of the sky has to go through to get to each point.
//
// Each frame the clouds are ray marched at half the resolution. The distances let a ray leap over the open
// air, and only take small steps where there is cloud, whose surface is broken up into billows by the volume
// of noise the smoke is made of too. The picture is built up over a few frames, following the clouds as the
// camera moves, and drawn over the land and the sea, under everything that is transparent.
//
// The mist on the ground is part of the same march. It lies in the hollows and over the water along the
// shores, on a map of the low ground made from the landscape, in banks which the sun shines through.

import {
    ADDRESS_CLAMP_TO_EDGE,
    ADDRESS_REPEAT,
    BLENDEQUATION_ADD,
    BLENDMODE_ONE,
    BLENDMODE_ONE_MINUS_SRC_ALPHA,
    BlendState,
    CULLFACE_NONE,
    CameraFrameEffect,
    Entity,
    FILTER_LINEAR,
    FILTER_NEAREST,
    FRAMERESOURCE_PREPASSDEPTH,
    FloatPacking,
    Mat4,
    Mesh,
    MeshInstance,
    PIXELFORMAT_RG16F,
    PIXELFORMAT_RG8,
    PIXELFORMAT_RGBA16F,
    PIXELFORMAT_RGBA32F,
    PIXELFORMAT_R8,
    RenderPassShaderQuad,
    RenderTarget,
    SEMANTIC_POSITION,
    ShaderMaterial,
    ShaderUtils,
    Texture,
    Vec3,
    drawQuadWithShader,
    math,
    platform
} from 'playcanvas';

import { atmosphereChunks, cloudShadowChunks } from './atmosphere.mjs';
import { createSliceTargets } from './volume-noise.mjs';

/**
 * @import { AppBase, CameraFrameEffectContext, CameraFrameEffectPasses, CameraFrameEffectResources,
 * Color, GraphicsDevice, Layer, Shader } from 'playcanvas'
 */

// how wide the square of sky is which the clouds repeat over, in meters
const TILE = 24000;

// The size of the volume of the clouds, and of the coarser one with their light.
const SHAPE_SIZE = platform.mobile ? 192 : 384;
const SHAPE_DEPTH = platform.mobile ? 40 : 64;
const LIGHT_SIZE = platform.mobile ? 128 : 192;
const LIGHT_DEPTH = platform.mobile ? 24 : 40;
const SHADOW_SIZE = platform.mobile ? 256 : 512;

// the distances the volume holds, from this deep inside a cloud to this far outside of one, in meters
const INSIDE = 300;
const OUTSIDE = 900;

// The sky is split into this many regions each way, each with a list of the puffs that reach into it - so
// each point only looks at a few of them.
const REGIONS = 8;

// How far the noise which pulls the clouds out of shape goes before it repeats, in meters. The clouds repeat
// over the square, so it has to fit into that a whole number of times.
const BEND_SIZE = (TILE / 7).toFixed(3);

/**
 * What the clouds of a mission can be like. Their bottoms are at about the height the jets fly at, or they
 * would only ever be something to look up at.
 *
 * @typedef {object} Weather
 * @property {string} name - What the briefing calls it.
 * @property {number} chance - How often it comes up, compared to the others.
 * @property {number[]} base - The least and the most height their flat bottoms are at, in meters.
 * @property {number} cover - How much of the sky they gather in, from 0 to 1.
 * @property {number} count - How many there are over the square.
 * @property {number[]} radius - How wide the smallest and the largest are.
 * @property {number[]} rise - How tall they are, compared to how wide.
 * @property {number} [towers] - How many of them tower far above the others.
 * @property {number} haze - How much high, thin cloud is above them.
 */

/** @type {Weather[]} */
export const WEATHERS = [
    { name: 'CLEAR', chance: 0.12, base: [1400, 1400], cover: 0, count: 0, radius: [0, 0], rise: [0, 0], haze: 0.35 },
    {
        name: 'FEW CLOUDS',
        chance: 0.22,
        base: [700, 1000],
        cover: 0.42,
        count: 150,
        radius: [190, 720],
        rise: [0.7, 1.2],
        haze: 0.5
    },
    {
        name: 'SCATTERED CLOUD',
        chance: 0.28,
        base: [650, 950],
        cover: 0.6,
        count: 180,
        radius: [260, 1250],
        rise: [0.65, 1.15],
        haze: 0.6
    },
    {
        name: 'TOWERING CLOUD',
        chance: 0.22,
        base: [600, 900],
        cover: 0.5,
        count: 120,
        radius: [240, 1000],
        rise: [0.7, 1.2],
        towers: 8,
        haze: 0.8
    },
    {
        name: 'LOW CLOUD',
        chance: 0.16,
        base: [420, 600],
        cover: 0.8,
        count: 460,
        radius: [380, 1250],
        rise: [0.32, 0.6],
        haze: 0.7
    }
];

// --------------------------------------------------------------------------------------------
// shaders

// The shape of the clouds - the puffs of the region melted together, pulled out of shape, and cut off flat at
// the bottom.
const shapeGLSL = /* glsl */ `
    // x: the height of the slice, y: how wide the square is, z: how many regions there are each way
    uniform vec4 uSlice;
    uniform highp sampler2D uPuffs;
    uniform highp sampler3D uVolumeNoise;
    varying vec2 uv0;

    void main(void) {
        float tile = uSlice.y;
        vec3 p = vec3(uv0.x * tile, uSlice.x, uv0.y * tile);
        int regions = int(uSlice.z);
        ivec2 region = clamp(ivec2(uv0 * uSlice.z), ivec2(0), ivec2(regions - 1));
        int row = region.y * regions + region.x;
        int count = int(texelFetch(uPuffs, ivec2(0, row), 0).x);

        float near = 2000.0;
        float rag = 0.5;
        float base = 0.0;
        for (int i = 0; i < count; i++) {
            vec4 a = texelFetch(uPuffs, ivec2(1 + i * 2, row), 0);
            vec4 b = texelFetch(uPuffs, ivec2(2 + i * 2, row), 0);
            vec3 o = p - a.xyz;
            o.x -= round(o.x / tile) * tile;
            o.z -= round(o.z / tile) * tile;

            // about how far it is from the surface of the puff, which is a squashed ball
            vec3 r = vec3(a.w, b.x, a.w);
            float k0 = length(o / r);
            float k1 = length(o / (r * r));
            float d = k0 < 0.01 ? -b.x : k0 * (k0 - 1.0) / max(k1, 0.00001);

            float blend = 40.0 + min(a.w, 500.0) * 0.16;
            float h = clamp(0.5 + 0.5 * (near - d) / blend, 0.0, 1.0);
            near = mix(near, d, h) - blend * h * (1.0 - h);
            rag = mix(rag, b.y, h);
            base = mix(base, b.z, h);
        }

        // Pulled out of shape, as the puffs on their own look like a heap of balls. Doing it here rather than in
        // the march also has the light fall into the hollows, and costs nothing per frame.
        if (count > 0) {
            vec4 bend = textureLod(uVolumeNoise, p / ${BEND_SIZE}, 1.5);
            near += (0.48 - bend.r) * 520.0;
            rag = clamp(max(rag, 0.4) + (bend.a - 0.5) * 0.3, 0.0, 1.0);

            // the flat bottom, rounded off into the sides
            float under = base - p.y;
            float h = clamp(0.5 + 0.5 * (under - near) / 60.0, 0.0, 1.0);
            near = mix(near, under, h) + 60.0 * h * (1.0 - h);
        }

        gl_FragColor = vec4(clamp((near + ${INSIDE}.0) / ${INSIDE + OUTSIDE}.0, 0.0, 1.0), rag, 0.0, 1.0);
    }
`;

const shapeWGSL = /* wgsl */ `
    // x: the height of the slice, y: how wide the square is, z: how many regions there are each way
    uniform uSlice: vec4f;
    var uPuffs: texture_2d<uff>;
    var uVolumeNoise: texture_3d<f32>;
    var uVolumeNoiseSampler: sampler;
    varying uv0: vec2f;

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let tile = uniform.uSlice.y;
        let p = vec3f(input.uv0.x * tile, uniform.uSlice.x, input.uv0.y * tile);
        let regions = i32(uniform.uSlice.z);
        let region = clamp(vec2i(input.uv0 * uniform.uSlice.z), vec2i(0), vec2i(regions - 1));
        let row = region.y * regions + region.x;
        let count = i32(textureLoad(uPuffs, vec2i(0, row), 0).x);

        var near = 2000.0;
        var rag = 0.5;
        var base = 0.0;
        for (var i = 0; i < count; i++) {
            let a = textureLoad(uPuffs, vec2i(1 + i * 2, row), 0);
            let b = textureLoad(uPuffs, vec2i(2 + i * 2, row), 0);
            var o = p - a.xyz;
            o.x -= round(o.x / tile) * tile;
            o.z -= round(o.z / tile) * tile;

            // about how far it is from the surface of the puff, which is a squashed ball
            let r = vec3f(a.w, b.x, a.w);
            let k0 = length(o / r);
            let k1 = length(o / (r * r));
            let d = select(k0 * (k0 - 1.0) / max(k1, 0.00001), -b.x, k0 < 0.01);

            let blend = 40.0 + min(a.w, 500.0) * 0.16;
            let h = clamp(0.5 + 0.5 * (near - d) / blend, 0.0, 1.0);
            near = mix(near, d, h) - blend * h * (1.0 - h);
            rag = mix(rag, b.y, h);
            base = mix(base, b.z, h);
        }

        // Pulled out of shape, as the puffs on their own look like a heap of balls. Doing it here rather than in
        // the march also has the light fall into the hollows, and costs nothing per frame.
        if (count > 0) {
            let bend = textureSampleLevel(uVolumeNoise, uVolumeNoiseSampler, p / ${BEND_SIZE}, 1.5);
            near += (0.48 - bend.r) * 520.0;
            rag = clamp(max(rag, 0.4) + (bend.a - 0.5) * 0.3, 0.0, 1.0);

            // the flat bottom, rounded off into the sides
            let floor_ = base - p.y;
            let h = clamp(0.5 + 0.5 * (floor_ - near) / 60.0, 0.0, 1.0);
            near = mix(near, floor_, h) + 60.0 * h * (1.0 - h);
        }

        output.color = vec4f(clamp((near + ${INSIDE}.0) / ${INSIDE + OUTSIDE}.0, 0.0, 1.0), rag, 0.0, 1.0);
        return output;
    }
`;

// where a point is in the volumes, and how far it is from the clouds
const volumeGLSL = /* glsl */ `
    uniform highp sampler3D uCloudShape;

    // xy: how far the clouds have drifted, z: one over how wide the square is
    uniform vec4 uCloudPlace;

    // x: the lowest height with cloud, y: one over how high the volume is, z: the highest
    uniform vec4 uCloudSlab;

    vec3 cloudCoord(vec3 p) {
        return vec3((p.xz + uCloudPlace.xy) * uCloudPlace.z, (p.y - uCloudSlab.x) * uCloudSlab.y);
    }

    // how far it is from the nearest cloud, and how ragged that is
    vec2 cloudShape(vec3 p) {
        vec2 shape = textureLod(uCloudShape, cloudCoord(p), 0.0).rg;
        return vec2(shape.r * ${INSIDE + OUTSIDE}.0 - ${INSIDE}.0, shape.g);
    }
`;

const volumeWGSL = /* wgsl */ `
    var uCloudShape: texture_3d<f32>;
    var uCloudShapeSampler: sampler;

    // xy: how far the clouds have drifted, z: one over how wide the square is
    uniform uCloudPlace: vec4f;

    // x: the lowest height with cloud, y: one over how high the volume is, z: the highest
    uniform uCloudSlab: vec4f;

    fn cloudCoord(p: vec3f) -> vec3f {
        return vec3f((p.xz + uniform.uCloudPlace.xy) * uniform.uCloudPlace.z, (p.y - uniform.uCloudSlab.x) * uniform.uCloudSlab.y);
    }

    // how far it is from the nearest cloud, and how ragged that is
    fn cloudShape(p: vec3f) -> vec2f {
        let shape = textureSampleLevel(uCloudShape, uCloudShapeSampler, cloudCoord(p), 0.0).rg;
        return vec2f(shape.r * ${INSIDE + OUTSIDE}.0 - ${INSIDE}.0, shape.g);
    }
`;

/**
 * The clouds as the sea reflects them, for custom shaders with the atmosphere to include. They provide
 * `cloudReflect`, which puts the clouds into the reflection of the sky. The waves blur it all, so a few looks
 * into the volume are enough.
 */
export const cloudReflectionChunks = {
    glsl: /* glsl */ `
        uniform mediump sampler3D uCloudShape;
        uniform vec4 uCloudPlace;
        uniform vec4 uCloudSlab;

        vec3 cloudReflect(vec3 sky, vec3 from, vec3 dir, vec3 sun, vec3 ambient) {
            float low = uCloudSlab.x + 200.0;
            float rise = min(uCloudSlab.z - low, 1100.0) / 6.0;
            float clear = 1.0;
            float lit = 0.0;
            float far = 0.0;
            for (int i = 0; i < 6; i++) {
                float t = (low + (float(i) + 0.5) * rise) / max(dir.y, 0.01);
                vec3 p = from + dir * t;
                float d = texture(uCloudShape, vec3((p.xz + uCloudPlace.xy) * uCloudPlace.z, (p.y - uCloudSlab.x) * uCloudSlab.y)).r * ${INSIDE + OUTSIDE}.0 - ${INSIDE}.0;
                float share = clear * clamp((90.0 - d) / 260.0, 0.0, 1.0) * min(0.25 + 0.12 / max(dir.y, 0.05), 1.0);
                lit += share * (0.16 + 0.055 * float(i));
                far += share * t;
                clear -= share;
            }
            float alpha = 1.0 - clear;
            if (alpha < 0.01) {
                return sky;
            }
            float haze = max(atmosphereAmount(from, from + dir * far / alpha), smoothstep(26000.0, 42000.0, far / alpha));
            return mix(sky, mix((sun * lit + ambient * 0.7 * alpha) * uCloudPlace.w / alpha, sky, haze), alpha);
        }
    `,
    wgsl: /* wgsl */ `
        var uCloudShape: texture_3d<f32>;
        var uCloudShapeSampler: sampler;
        uniform uCloudPlace: vec4f;
        uniform uCloudSlab: vec4f;

        fn cloudReflect(sky: vec3f, from_: vec3f, dir: vec3f, sun: vec3f, ambient: vec3f) -> vec3f {
            let low = uniform.uCloudSlab.x + 200.0;
            let rise = min(uniform.uCloudSlab.z - low, 1100.0) / 6.0;
            var clear = 1.0;
            var lit = 0.0;
            var far = 0.0;
            for (var i = 0; i < 6; i++) {
                let t = (low + (f32(i) + 0.5) * rise) / max(dir.y, 0.01);
                let p = from_ + dir * t;
                let at = vec3f((p.xz + uniform.uCloudPlace.xy) * uniform.uCloudPlace.z, (p.y - uniform.uCloudSlab.x) * uniform.uCloudSlab.y);
                let d = textureSampleLevel(uCloudShape, uCloudShapeSampler, at, 0.0).r * ${INSIDE + OUTSIDE}.0 - ${INSIDE}.0;
                let share = clear * clamp((90.0 - d) / 260.0, 0.0, 1.0) * min(0.25 + 0.12 / max(dir.y, 0.05), 1.0);
                lit += share * (0.16 + 0.055 * f32(i));
                far += share * t;
                clear -= share;
            }
            let alpha = 1.0 - clear;
            if (alpha < 0.01) {
                return sky;
            }
            let haze = max(atmosphereAmount(from_, from_ + dir * far / alpha), smoothstep(26000.0, 42000.0, far / alpha));
            return mix(sky, mix((sun * lit + ambient * 0.7 * alpha) * uniform.uCloudPlace.w / alpha, sky, haze), alpha);
        }
    `
};

// how much the billows, which the volume does not have, change how dense a cloud is around its edge
const softDensityGLSL = /* glsl */ `
    float cloudSoftDensity(vec3 p) {
        return smoothstep(0.0, 1.0, (30.0 - cloudShape(p).x) / 230.0);
    }
`;

const softDensityWGSL = /* wgsl */ `
    fn cloudSoftDensity(p: vec3f) -> f32 {
        return smoothstep(0.0, 1.0, (30.0 - cloudShape(p).x) / 230.0);
    }
`;

// How much of the light gets to each point - from the sun, and from the sky all round.
const lightGLSL = /* glsl */ `
    uniform vec4 uSlice;
    uniform vec3 uCloudSun;
    varying vec2 uv0;

    ${volumeGLSL}
    ${softDensityGLSL}

    float through(vec3 origin, vec3 dir, float start, float grow, int steps) {
        float total = 0.0;
        float stride = start;
        float t = 0.0;
        for (int i = 0; i < steps; i++) {
            vec3 p = origin + dir * (t + stride * 0.5);
            if (p.y > uCloudSlab.z || p.y < uCloudSlab.x) {
                break;
            }
            total += cloudSoftDensity(p) * stride;
            t += stride;
            stride *= grow;
        }
        return total;
    }

    void main(void) {
        vec3 p = vec3(uv0.x * uSlice.y - uCloudPlace.x, uSlice.x, uv0.y * uSlice.y - uCloudPlace.y);
        float sun = through(p, uCloudSun, 50.0, 1.12, 26);

        float open = exp(-through(p, vec3(0.0, 1.0, 0.0), 60.0, 1.3, 9) * 0.0035) * 0.28;
        for (int i = 0; i < 6; i++) {
            float a = (float(i) + 0.3) * 1.0472;
            vec3 dir = vec3(cos(a) * 0.82, 0.57, sin(a) * 0.82);
            open += exp(-through(p, dir, 60.0, 1.35, 8) * 0.0035) * 0.12;
        }
        gl_FragColor = vec4(sqrt(clamp(sun / 2400.0, 0.0, 1.0)), clamp(open, 0.0, 1.0), 0.0, 1.0);
    }
`;

const lightWGSL = /* wgsl */ `
    uniform uSlice: vec4f;
    uniform uCloudSun: vec3f;
    varying uv0: vec2f;

    ${volumeWGSL}
    ${softDensityWGSL}

    fn through(origin: vec3f, dir: vec3f, start: f32, grow: f32, steps: i32) -> f32 {
        var total = 0.0;
        var length_ = start;
        var t = 0.0;
        for (var i = 0; i < steps; i++) {
            let p = origin + dir * (t + length_ * 0.5);
            if (p.y > uniform.uCloudSlab.z || p.y < uniform.uCloudSlab.x) {
                break;
            }
            total += cloudSoftDensity(p) * length_;
            t += length_;
            length_ *= grow;
        }
        return total;
    }

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let p = vec3f(input.uv0.x * uniform.uSlice.y - uniform.uCloudPlace.x, uniform.uSlice.x, input.uv0.y * uniform.uSlice.y - uniform.uCloudPlace.y);
        let sun = through(p, uniform.uCloudSun, 50.0, 1.12, 26);

        var open = exp(-through(p, vec3f(0.0, 1.0, 0.0), 60.0, 1.3, 9) * 0.0035) * 0.28;
        for (var i = 0; i < 6; i++) {
            let a = (f32(i) + 0.3) * 1.0472;
            let dir = vec3f(cos(a) * 0.82, 0.57, sin(a) * 0.82);
            open += exp(-through(p, dir, 60.0, 1.35, 8) * 0.0035) * 0.12;
        }
        output.color = vec4f(sqrt(clamp(sun / 2400.0, 0.0, 1.0)), clamp(open, 0.0, 1.0), 0.0, 1.0);
        return output;
    }
`;

// The shadow the clouds cast, on the level of the sea.
const shadowGLSL = /* glsl */ `
    uniform vec4 uSlice;
    uniform vec3 uCloudSun;
    uniform mediump sampler3D uVolumeNoise;
    varying vec2 uv0;

    ${volumeGLSL}

    void main(void) {
        vec3 ground = vec3(uv0.x * uSlice.y - uCloudPlace.x, 0.0, uv0.y * uSlice.y - uCloudPlace.y);
        vec3 dir = uCloudSun / max(uCloudSun.y, 0.001);
        const int steps = 48;
        float rise = (uCloudSlab.z - uCloudSlab.x) / float(steps);
        float stride = rise * length(dir);
        float total = 0.0;
        for (int i = 0; i < steps; i++) {
            vec3 p = ground + dir * (uCloudSlab.x + (float(i) + 0.5) * rise);
            vec2 shape = cloudShape(p);
            vec3 q = (p + vec3(uCloudPlace.x, 0.0, uCloudPlace.y)) / 1500.0;
            float lumps = textureLod(uVolumeNoise, q, 1.0).r;
            total += smoothstep(0.0, 1.0, (45.0 - shape.x + (lumps - 0.5) * 360.0) / 250.0) * stride;
        }
        gl_FragColor = vec4(exp(-total * 0.012), 0.0, 0.0, 1.0);
    }
`;

const shadowWGSL = /* wgsl */ `
    uniform uSlice: vec4f;
    uniform uCloudSun: vec3f;
    var uVolumeNoise: texture_3d<f32>;
    var uVolumeNoiseSampler: sampler;
    varying uv0: vec2f;

    ${volumeWGSL}

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let ground = vec3f(input.uv0.x * uniform.uSlice.y - uniform.uCloudPlace.x, 0.0, input.uv0.y * uniform.uSlice.y - uniform.uCloudPlace.y);
        let dir = uniform.uCloudSun / max(uniform.uCloudSun.y, 0.001);
        let steps = 48;
        let rise = (uniform.uCloudSlab.z - uniform.uCloudSlab.x) / f32(steps);
        let stride = rise * length(dir);
        var total = 0.0;
        for (var i = 0; i < steps; i++) {
            let p = ground + dir * (uniform.uCloudSlab.x + (f32(i) + 0.5) * rise);
            let shape = cloudShape(p);
            let q = (p + vec3f(uniform.uCloudPlace.x, 0.0, uniform.uCloudPlace.y)) / 1500.0;
            let lumps = textureSampleLevel(uVolumeNoise, uVolumeNoiseSampler, q, 1.0).r;
            total += smoothstep(0.0, 1.0, (45.0 - shape.x + (lumps - 0.5) * 360.0) / 250.0) * stride;
        }
        output.color = vec4f(exp(-total * 0.012), 0.0, 0.0, 1.0);
        return output;
    }
`;

// the ray of a pixel, and where it meets something solid or the sea
const rayGLSL = /* glsl */ `
    uniform vec3 uCloudCamera;
    uniform vec3 uCloudForward;
    uniform mat4 uCloudInvView;
    uniform vec2 uCloudProjection;

    vec3 cloudRay(vec2 uv) {
        vec2 ndc = uv * 2.0 - 1.0;
        return normalize((uCloudInvView * vec4(ndc * uCloudProjection, -1.0, 0.0)).xyz);
    }

    float cloudSceneDistance(float linearDepth, vec3 dir) {
        float dist = linearDepth / max(dot(dir, uCloudForward), 0.001);
        if (dir.y < -0.0001) {
            dist = min(dist, uCloudCamera.y / -dir.y);
        }
        return dist;
    }
`;

const rayWGSL = /* wgsl */ `
    uniform uCloudCamera: vec3f;
    uniform uCloudForward: vec3f;
    uniform uCloudInvView: mat4x4f;
    uniform uCloudProjection: vec2f;

    fn cloudRay(uv: vec2f) -> vec3f {
        let ndc = vec2f(uv.x, 1.0 - uv.y) * 2.0 - 1.0;
        return normalize((uniform.uCloudInvView * vec4f(ndc * uniform.uCloudProjection, -1.0, 0.0)).xyz);
    }

    fn cloudSceneDistance(linearDepth: f32, dir: vec3f) -> f32 {
        var dist = linearDepth / max(dot(dir, uniform.uCloudForward), 0.001);
        if (dir.y < -0.0001) {
            dist = min(dist, uniform.uCloudCamera.y / -dir.y);
        }
        return dist;
    }
`;

const marchGLSL = /* glsl */ `
    #include "screenDepthPS"
    ${atmosphereChunks.glsl}
    ${cloudShadowChunks.glsl}

    varying vec2 uv0;

    ${volumeGLSL}
    ${rayGLSL}

    uniform highp sampler3D uCloudLight;
    uniform highp sampler3D uVolumeNoise;

    uniform vec3 uCloudSun;
    uniform vec3 uCloudSunColor;
    uniform vec3 uCloudSkyColor;
    uniform vec3 uCloudGroundColor;

    // x: changes every frame, y: how much a pixel covers at a distance of one, z: how thick the clouds are,
    // w: how much thin cloud there is high up
    uniform vec4 uCloudParams;

    // the height the mist lies at, and how much of it there is
    uniform highp sampler2D uMistMap;

    // the height of the ground, and how far it is above the shadow of the mountains
    uniform highp sampler2D uMistRelief;
    uniform vec2 uMistLevel;

    // x: how thick it is, y: how deep it lies, in meters, z: the height it never gets above
    uniform vec4 uMistParams;

    const float FAR = 45000.0;

    float phase(float c, float g) {
        float d = 1.0 + g * g - 2.0 * g * c;
        return (1.0 - g * g) / (d * sqrt(d));
    }

    // How dense the cloud is at a point, from 0 to 1, and how far down in a hollow between its billows that is.
    // The billows push its surface out and in, and where it is ragged, wisps are torn off it. There is no hard
    // surface to it anywhere - it slowly gets denser over a few hundred meters, or it would look solid.
    vec2 cloudDensity(vec3 p, vec2 shape, float t) {
        if (shape.x < -260.0 && t > 2500.0) {
            return vec2(1.0, 0.5);
        }
        vec3 q = p + vec3(uCloudPlace.x, 0.0, uCloudPlace.y);

        // a good deal less of the fine detail than there are pixels for, as it makes them look hard from afar
        float size = t * uCloudParams.y * mix(1.0, 2.6, smoothstep(1500.0, 7000.0, t));
        vec4 large = textureLod(uVolumeNoise, q / 1700.0, log2(max(size / 13.3, 1.0)));
        vec4 small = textureLod(uVolumeNoise, q / 460.0 + 0.37, log2(max(size / 3.6, 1.0)));

        // the bottom, where the damp in the rising air starts to condense, is flat but for some shreds
        float lift = smoothstep(-40.0, 260.0, p.y - uCloudSlab.x - 160.0);

        // Soft billows on top, and torn wisps where the cloud is falling apart. The billows are mostly made of
        // the smooth noise, as small round lumps all over would make it look like a cauliflower.
        float billows = ((large.r - 0.5) * 360.0 + (large.g - 0.44) * 100.0 + (small.r - 0.5) * 70.0) * mix(0.22, 1.0, lift);
        float wisps = (large.r - 0.54) * 560.0 + (small.a - 0.6) * 120.0;
        float rag = max(shape.y, 0.55 * (1.0 - lift));
        float d = shape.x - mix(billows, wisps, rag);
        float edge = smoothstep(0.0, 1.0, (45.0 - d) / mix(250.0, 300.0, rag));

        // up close, the inside is streaked with thinner air
        float thin = smoothstep(0.3, 0.75, small.b * 0.45 + large.g * 0.35 + small.r * 0.25);
        float inside = mix(0.16 + 1.1 * thin, 1.0, smoothstep(700.0, 2500.0, t));
        return vec2(edge * inside, 1.0 - smoothstep(0.34, 0.64, large.r));
    }

    // the same without the wisps and the small billows, which are too fine to matter to the shadows
    float cloudShade(vec3 p, float t) {
        vec3 q = p + vec3(uCloudPlace.x, 0.0, uCloudPlace.y);
        float large = textureLod(uVolumeNoise, q / 1700.0, log2(max(t * uCloudParams.y / 13.3, 1.0))).r;
        return smoothstep(0.0, 1.0, (45.0 - cloudShape(p).x + (large - 0.51) * 430.0) / 275.0);
    }

    // The light that reaches the eye from a point in the cloud. Light bounces around in a cloud many times
    // before it leaves, so it gets a lot deeper than what comes straight from the sun, and spreads out more
    // evenly - which is added up in a few steps, each deeper and more even than the one before it.
    vec3 cloudLight(vec3 p, float t, float hollow, vec3 sunPhase) {
        vec3 sun = uCloudSun;
        vec2 baked = textureLod(uCloudLight, cloudCoord(p + sun * 230.0), 0.0).rg;

        // the billows shade each other
        float near = cloudShade(p + sun * 45.0, t) * 80.0 + cloudShade(p + sun * 135.0, t) * 110.0;
        float depth = (baked.r * baked.r * 2400.0 + near) * uCloudParams.z;
        float direct = exp(-depth) * 0.42 * sunPhase.x + exp(-depth * 0.22) * 0.33 * sunPhase.y + exp(-depth * 0.035) * 0.13 * sunPhase.z;

        // Less light gets into the hollows and to the lower parts, which the rest of the cloud closes in. This
        // keeps a side that is all in the sun from looking flat.
        float height = clamp((p.y - uCloudSlab.x) * uCloudSlab.y, 0.0, 1.0);
        direct *= (1.0 - hollow * 0.42) * mix(0.25, 1.0, smoothstep(0.35, 1.0, baked.g)) * mix(0.6, 1.0, smoothstep(0.0, 0.45, height));
        vec3 sky = uCloudSkyColor * (0.24 + 0.62 * baked.g) * (1.0 - hollow * 0.3);
        vec3 ground = uCloudGroundColor * (1.0 - baked.g * 0.6) * (1.0 - height * 0.6);
        return uCloudSunColor * direct + sky + ground;
    }

    // What the mist adds to the light along the ray, and in w how much it lets through. The distance to it
    // is returned as well.
    vec4 mist(vec3 camera, vec3 dir, float scene, float jitter, inout float middle) {
        float start = 0.0;
        float end = min(scene, 30000.0);
        float high = uMistParams.z;
        if (camera.y > high) {
            if (dir.y > -0.0001) {
                return vec4(0.0, 0.0, 0.0, 1.0);
            }
            start = (high - camera.y) / dir.y;
        } else if (dir.y > 0.0001) {
            end = min(end, (high - camera.y) / dir.y);
        }
        if (start >= end) {
            return vec4(0.0, 0.0, 0.0, 1.0);
        }

        float c = dot(dir, uCloudSun);
        vec3 sun = uCloudSunColor * (vec3(0.2) + vec3(0.27, 0.24, 0.19) * phase(c, 0.55) + vec3(0.09, 0.07, 0.045) * phase(c, 0.86));
        vec3 sky = uCloudSkyColor * 0.8;
        vec3 light = vec3(0.0);
        float clear = 1.0;
        float depth = 0.0;
        float weight = 0.0;
        float last = start;
        float before = 0.0;

        // More of the steps are towards the end of the ray, where it gets down to the mist - but a ray which
        // hardly goes down can skim the mist anywhere along the way.
        float bias = 1.25 + min(-min(dir.y, 0.0) * 9.0, 0.85);
        for (int i = 0; i <= MIST_STEPS; i++) {
            float left = max(1.0 - (float(i) + jitter) / float(MIST_STEPS), 0.0);
            float t = mix(end, start, pow(left, bias));
            float stride = t - last;
            last = t;
            vec3 p = camera + dir * t;
            vec2 uv = p.xz * uMistLevel.x + uMistLevel.y;
            vec2 map = textureLod(uMistMap, uv, 0.0).rg;
            float above = p.y - map.x;
            float density = 0.0;
            if (map.y > 0.01 && above < uMistParams.y * 7.0) {
                // in banks, thick in some places and gone in others, with a top that is never quite level,
                // drawn out along the wind
                vec3 q = p + vec3(uCloudPlace.x, 0.0, uCloudPlace.y) * 0.25;
                vec3 along = vec3(q.x * 0.83 + q.z * 0.56, q.y, q.z * 0.83 - q.x * 0.56);
                float far = max(log2(t / 2500.0), 0.0);
                float banks = textureLod(uVolumeNoise, q / vec3(5200.0, 2600.0, 5200.0), 0.0).r;
                float shreds = textureLod(uVolumeNoise, along / vec3(2300.0, 800.0, 1300.0), far).r;
                float wisps = textureLod(uVolumeNoise, along / vec3(760.0, 260.0, 380.0), far + 1.0).r;
                float bank = smoothstep(0.4, 0.66, banks * 0.42 + shreds * 0.42 + wisps * 0.2);
                float deep = uMistParams.y * (0.3 + 1.5 * bank);
                density = uMistParams.x * map.y * (0.05 + 0.95 * bank) * exp(-max(above, 0.0) / deep) * (1.0 - smoothstep(deep * 2.5, deep * 5.0, above));
            }

            // as thick as it is on average since the step before
            float passed = exp(-(density + before) * 0.5 * stride);
            before = density;
            float share = clear * (1.0 - passed);
            if (share > 0.0004) {
                vec2 relief = textureLod(uMistRelief, uv, 0.0).xy;
                float lit = smoothstep(-25.0, 45.0, relief.y + p.y - relief.x) * cloudShadow(p);
                light += (sun * lit + sky) * share;
                depth += t * share;
                weight += share;
                clear *= passed;
            }
        }
        if (weight > 0.0001) {
            middle = depth / weight;
            light = mix(light, atmosphereSky(dir) * (1.0 - clear), atmosphereAmount(camera, camera + dir * middle));
        }
        return vec4(light, clear);
    }

    // The streaks of thin cloud high above everything else, which is ice.
    vec4 streaks(vec3 camera, vec3 dir) {
        float t = (9500.0 - camera.y) / dir.y;
        vec3 p = camera + dir * t;
        vec2 at = vec2(p.x * 0.83 + p.z * 0.56, p.z * 0.83 - p.x * 0.56);
        float bend = (textureLod(uVolumeNoise, vec3(at.x / 140000.0, 0.21, at.y / 110000.0), 1.0).r - 0.5) * 0.8;
        vec4 fine = textureLod(uVolumeNoise, vec3(at.x / 83000.0, 0.57, at.y / 21000.0 + bend * 0.7), 0.0);
        vec4 finer = textureLod(uVolumeNoise, vec3(at.x / 39000.0 + bend * 0.3, 0.83, at.y / 6100.0 + bend * 2.4), 0.0);
        vec4 finest = textureLod(uVolumeNoise, vec3(at.x / 14000.0, 0.13, at.y / 2300.0 + bend * 6.4), 0.0);
        float patches = smoothstep(0.44, 0.72, textureLod(uVolumeNoise, vec3(at.x / 118000.0, 0.4, at.y / 83000.0), 0.0).r);
        float amount = patches * smoothstep(0.34, 1.0, fine.r * 0.5 + finer.r * 0.4 + finest.r * 0.28 + finer.a * 0.06) * uCloudParams.w;
        float alpha = (1.0 - exp(-amount * 1.3)) * smoothstep(0.0, 0.1, dir.y);
        float c = dot(dir, uCloudSun);
        vec3 light = uCloudSunColor * (0.34 + 0.16 * phase(c, 0.6) + 0.03 * phase(c, 0.88)) + uCloudSkyColor * 0.45;
        return vec4(mix(light, atmosphereSky(dir), atmosphereAmount(camera, p)) * alpha, 1.0 - alpha);
    }

    void main(void) {
        vec3 dir = cloudRay(uv0);
        vec3 camera = uCloudCamera;
        float scene = cloudSceneDistance(getLinearScreenDepth(uv0), dir);

        // the part of the ray which is between the lowest and the highest clouds
        float start = 0.0;
        float end = min(scene, FAR);
        float low = uCloudSlab.x;
        float high = uCloudSlab.z;
        if (abs(dir.y) > 0.00001) {
            float a = (low - camera.y) / dir.y;
            float b = (high - camera.y) / dir.y;
            start = max(start, min(a, b));
            end = min(end, max(a, b));
        } else if (camera.y < low || camera.y > high) {
            end = -1.0;
        }

        vec3 light = vec3(0.0);
        float clear = 1.0;
        float depth = 0.0;
        float weight = 0.0;

        float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uCloudParams.x);
        if (start < end) {
            // a cloud lets most of the light straight on, which rims it brightly in front of the sun, and
            // throws a little of it back
            float c = dot(dir, uCloudSun);
            vec3 sunPhase = vec3(
                mix(phase(c, -0.13), phase(c, 0.82), 0.34),
                mix(phase(c, -0.06), phase(c, 0.45), 0.5),
                mix(1.0, phase(c, 0.2), 0.6)
            );

            float t = start;
            vec3 lit = vec3(0.0);
            bool looked = false;
            for (int i = 0; i < CLOUD_STEPS; i++) {
                if (t >= end) {
                    break;
                }
                // Each step covers all of its length, and only where in it the cloud is looked at changes from
                // pixel to pixel. This way what is in front of something close by, such as the jet, adds up to the
                // same everywhere rather than to a pattern.
                float least = 18.0 + t * 0.0085;
                float stride = min(least, end - t);
                float at = t + stride * jitter;
                vec3 p = camera + dir * at;
                vec2 shape = cloudShape(p);
                if (shape.x > 215.0) {
                    // nothing near, so it leaps ahead - not all the way, as the clouds are pulled out of shape
                    // and can be nearer than that
                    t = at + max(shape.x - 180.0, least) * (0.7 + 0.18 * jitter);
                    lit = vec3(0.0);
                    continue;
                }
                vec2 density = cloudDensity(p, shape, at);

                // Thinned out right around the camera, so the jet can still be seen in the middle of a cloud. Far
                // away as well, where their soft edges are only a few pixels wide and would look hard.
                float amount = density.x * uCloudParams.z * (0.12 + 0.88 * smoothstep(25.0, 260.0, at)) * mix(1.0, 0.22, smoothstep(1500.0, 9000.0, at));
                bool look = lit.g == 0.0 || !looked;
                looked = false;
                if (density.x > 0.001) {
                    float passed = exp(-amount * stride);
                    float share = clear * (1.0 - passed);
                    // The light changes slowly enough to only look at it every other step - but not from one
                    // cloud to the next.
                    if (look && (share > 0.012 || lit.g == 0.0)) {
                        lit = cloudLight(p, at, density.y, sunPhase);
                        looked = true;
                    }
                    light += lit * share;
                    depth += at * share;
                    weight += share;
                    clear *= passed;
                    if (clear < 0.025) {
                        clear = 0.0;
                        break;
                    }
                } else {
                    stride = max(least, (shape.x - 90.0) * 0.6);
                    lit = vec3(0.0);
                }
                t += stride;
            }
        }

        // the haze between the camera and the clouds, which they fade away into at the edge of the view
        float middle = FAR;
        if (weight > 0.0001) {
            middle = depth / weight;
            float gone = smoothstep(FAR * 0.6, FAR * 0.95, middle);
            float haze = max(atmosphereAmount(camera, camera + dir * middle), gone);
            light = mix(light, atmosphereSky(dir) * (1.0 - clear), haze);
        }
        if (scene > 59000.0 && dir.y > 0.004 && clear > 0.01 && uCloudParams.w > 0.0) {
            vec4 above = streaks(camera, dir);
            light += above.rgb * clear;
            clear *= above.a;
        }

        // the mist is below the clouds, so which of the two is in front depends on which way the ray goes
        if (uMistParams.x > 0.0) {
            float mistMiddle = FAR;
            vec4 below = mist(camera, dir, scene, jitter, mistMiddle);
            if (below.a < 0.999) {
                if (dir.y < 0.0) {
                    if (clear > 0.6) {
                        middle = mistMiddle;
                    }
                    light += below.rgb * clear;
                } else {
                    if (below.a < 0.4) {
                        middle = mistMiddle;
                    }
                    light = below.rgb + light * below.a;
                }
                clear *= below.a;
            }
        }

        gl_FragColor = vec4(light, clear);
        pcFragColor1 = vec4(middle * 0.001, min(scene, 60000.0) * 0.001, 0.0, 1.0);
    }
`;

const marchWGSL = /* wgsl */ `
    #include "screenDepthPS"
    ${atmosphereChunks.wgsl}
    ${cloudShadowChunks.wgsl}

    varying uv0: vec2f;

    ${volumeWGSL}
    ${rayWGSL}

    var uCloudLight: texture_3d<f32>;
    var uCloudLightSampler: sampler;
    var uVolumeNoise: texture_3d<f32>;
    var uVolumeNoiseSampler: sampler;

    uniform uCloudSun: vec3f;
    uniform uCloudSunColor: vec3f;
    uniform uCloudSkyColor: vec3f;
    uniform uCloudGroundColor: vec3f;

    // x: changes every frame, y: how much a pixel covers at a distance of one, z: how thick the clouds are,
    // w: how much thin cloud there is high up
    uniform uCloudParams: vec4f;

    // the height the mist lies at, and how much of it there is
    var uMistMap: texture_2d<f32>;
    var uMistMapSampler: sampler;

    // the height of the ground, and how far it is above the shadow of the mountains
    var uMistRelief: texture_2d<f32>;
    var uMistReliefSampler: sampler;
    uniform uMistLevel: vec2f;

    // x: how thick it is, y: how deep it lies, in meters, z: the height it never gets above
    uniform uMistParams: vec4f;

    const FAR = 45000.0;

    fn phase(c: f32, g: f32) -> f32 {
        let d = 1.0 + g * g - 2.0 * g * c;
        return (1.0 - g * g) / (d * sqrt(d));
    }

    // How dense the cloud is at a point, from 0 to 1, and how far down in a hollow between its billows that is.
    // The billows push its surface out and in, and where it is ragged, wisps are torn off it. There is no hard
    // surface to it anywhere - it slowly gets denser over a few hundred meters, or it would look solid.
    fn cloudDensity(p: vec3f, shape: vec2f, t: f32) -> vec2f {
        if (shape.x < -260.0 && t > 2500.0) {
            return vec2f(1.0, 0.5);
        }
        let q = p + vec3f(uniform.uCloudPlace.x, 0.0, uniform.uCloudPlace.y);

        // a good deal less of the fine detail than there are pixels for, as it makes them look hard from afar
        let size = t * uniform.uCloudParams.y * mix(1.0, 2.6, smoothstep(1500.0, 7000.0, t));
        let large = textureSampleLevel(uVolumeNoise, uVolumeNoiseSampler, q / 1700.0, log2(max(size / 13.3, 1.0)));
        let small = textureSampleLevel(uVolumeNoise, uVolumeNoiseSampler, q / 460.0 + 0.37, log2(max(size / 3.6, 1.0)));

        // the bottom, where the damp in the rising air starts to condense, is flat but for some shreds
        let lift = smoothstep(-40.0, 260.0, p.y - uniform.uCloudSlab.x - 160.0);

        // Soft billows on top, and torn wisps where the cloud is falling apart. The billows are mostly made of
        // the smooth noise, as small round lumps all over would make it look like a cauliflower.
        let billows = ((large.r - 0.5) * 360.0 + (large.g - 0.44) * 100.0 + (small.r - 0.5) * 70.0) * mix(0.22, 1.0, lift);
        let wisps = (large.r - 0.54) * 560.0 + (small.a - 0.6) * 120.0;
        let rag = max(shape.y, 0.55 * (1.0 - lift));
        let d = shape.x - mix(billows, wisps, rag);
        let edge = smoothstep(0.0, 1.0, (45.0 - d) / mix(250.0, 300.0, rag));

        // up close, the inside is streaked with thinner air
        let thin = smoothstep(0.3, 0.75, small.b * 0.45 + large.g * 0.35 + small.r * 0.25);
        let inside = mix(0.16 + 1.1 * thin, 1.0, smoothstep(700.0, 2500.0, t));
        return vec2f(edge * inside, 1.0 - smoothstep(0.34, 0.64, large.r));
    }

    // the same without the wisps and the small billows, which are too fine to matter to the shadows
    fn cloudShade(p: vec3f, t: f32) -> f32 {
        let q = p + vec3f(uniform.uCloudPlace.x, 0.0, uniform.uCloudPlace.y);
        let large = textureSampleLevel(uVolumeNoise, uVolumeNoiseSampler, q / 1700.0, log2(max(t * uniform.uCloudParams.y / 13.3, 1.0))).r;
        return smoothstep(0.0, 1.0, (45.0 - cloudShape(p).x + (large - 0.51) * 430.0) / 275.0);
    }

    // The light that reaches the eye from a point in the cloud. Light bounces around in a cloud many times
    // before it leaves, so it gets a lot deeper than what comes straight from the sun, and spreads out more
    // evenly - which is added up in a few steps, each deeper and more even than the one before it.
    fn cloudLight(p: vec3f, t: f32, hollow: f32, sunPhase: vec3f) -> vec3f {
        let sun = uniform.uCloudSun;
        let baked = textureSampleLevel(uCloudLight, uCloudLightSampler, cloudCoord(p + sun * 230.0), 0.0).rg;

        // the billows shade each other
        let near = cloudShade(p + sun * 45.0, t) * 80.0 + cloudShade(p + sun * 135.0, t) * 110.0;
        let depth = (baked.r * baked.r * 2400.0 + near) * uniform.uCloudParams.z;
        var direct = exp(-depth) * 0.42 * sunPhase.x + exp(-depth * 0.22) * 0.33 * sunPhase.y + exp(-depth * 0.035) * 0.13 * sunPhase.z;

        // Less light gets into the hollows and to the lower parts, which the rest of the cloud closes in. This
        // keeps a side that is all in the sun from looking flat.
        let height = clamp((p.y - uniform.uCloudSlab.x) * uniform.uCloudSlab.y, 0.0, 1.0);
        direct *= (1.0 - hollow * 0.42) * mix(0.25, 1.0, smoothstep(0.35, 1.0, baked.g)) * mix(0.6, 1.0, smoothstep(0.0, 0.45, height));
        let sky = uniform.uCloudSkyColor * (0.24 + 0.62 * baked.g) * (1.0 - hollow * 0.3);
        let ground = uniform.uCloudGroundColor * (1.0 - baked.g * 0.6) * (1.0 - height * 0.6);
        return uniform.uCloudSunColor * direct + sky + ground;
    }

    // What the mist adds to the light along the ray, and in w how much it lets through. The distance to it
    // is returned as well.
    fn mist(camera: vec3f, dir: vec3f, scene: f32, noise: f32, middle: ptr<function, f32>) -> vec4f {
        var start = 0.0;
        var end = min(scene, 30000.0);
        let high = uniform.uMistParams.z;
        if (camera.y > high) {
            if (dir.y > -0.0001) {
                return vec4f(0.0, 0.0, 0.0, 1.0);
            }
            start = (high - camera.y) / dir.y;
        } else if (dir.y > 0.0001) {
            end = min(end, (high - camera.y) / dir.y);
        }
        if (start >= end) {
            return vec4f(0.0, 0.0, 0.0, 1.0);
        }

        let c = dot(dir, uniform.uCloudSun);
        let sun = uniform.uCloudSunColor * (vec3f(0.2) + vec3f(0.27, 0.24, 0.19) * phase(c, 0.55) + vec3f(0.09, 0.07, 0.045) * phase(c, 0.86));
        let sky = uniform.uCloudSkyColor * 0.8;
        var light = vec3f(0.0);
        var clear = 1.0;
        var depth = 0.0;
        var weight = 0.0;
        var last = start;
        var before = 0.0;

        // More of the steps are towards the end of the ray, where it gets down to the mist - but a ray which
        // hardly goes down can skim the mist anywhere along the way.
        let bias = 1.25 + min(-min(dir.y, 0.0) * 9.0, 0.85);
        for (var i = 0; i <= MIST_STEPS; i++) {
            let left = max(1.0 - (f32(i) + noise) / f32(MIST_STEPS), 0.0);
            let t = mix(end, start, pow(left, bias));
            let stride = t - last;
            last = t;
            let p = camera + dir * t;
            let uv = p.xz * uniform.uMistLevel.x + uniform.uMistLevel.y;
            let map = textureSampleLevel(uMistMap, uMistMapSampler, uv, 0.0).rg;
            let above = p.y - map.x;
            var density = 0.0;
            if (map.y > 0.01 && above < uniform.uMistParams.y * 7.0) {
                // in banks, thick in some places and gone in others, with a top that is never quite level,
                // drawn out along the wind
                let q = p + vec3f(uniform.uCloudPlace.x, 0.0, uniform.uCloudPlace.y) * 0.25;
                let along = vec3f(q.x * 0.83 + q.z * 0.56, q.y, q.z * 0.83 - q.x * 0.56);
                let far = max(log2(t / 2500.0), 0.0);
                let banks = textureSampleLevel(uVolumeNoise, uVolumeNoiseSampler, q / vec3f(5200.0, 2600.0, 5200.0), 0.0).r;
                let shreds = textureSampleLevel(uVolumeNoise, uVolumeNoiseSampler, along / vec3f(2300.0, 800.0, 1300.0), far).r;
                let wisps = textureSampleLevel(uVolumeNoise, uVolumeNoiseSampler, along / vec3f(760.0, 260.0, 380.0), far + 1.0).r;
                let bank = smoothstep(0.4, 0.66, banks * 0.42 + shreds * 0.42 + wisps * 0.2);
                let deep = uniform.uMistParams.y * (0.3 + 1.5 * bank);
                density = uniform.uMistParams.x * map.y * (0.05 + 0.95 * bank) * exp(-max(above, 0.0) / deep) * (1.0 - smoothstep(deep * 2.5, deep * 5.0, above));
            }

            // as thick as it is on average since the step before
            let passed = exp(-(density + before) * 0.5 * stride);
            before = density;
            let share = clear * (1.0 - passed);
            if (share > 0.0004) {
                let relief = textureSampleLevel(uMistRelief, uMistReliefSampler, uv, 0.0).xy;
                let lit = smoothstep(-25.0, 45.0, relief.y + p.y - relief.x) * cloudShadow(p);
                light += (sun * lit + sky) * share;
                depth += t * share;
                weight += share;
                clear *= passed;
            }
        }
        if (weight > 0.0001) {
            *middle = depth / weight;
            light = mix(light, atmosphereSky(dir) * (1.0 - clear), atmosphereAmount(camera, camera + dir * *middle));
        }
        return vec4f(light, clear);
    }

    // The streaks of thin cloud high above everything else, which is ice.
    fn streaks(camera: vec3f, dir: vec3f) -> vec4f {
        let t = (9500.0 - camera.y) / dir.y;
        let p = camera + dir * t;
        let at = vec2f(p.x * 0.83 + p.z * 0.56, p.z * 0.83 - p.x * 0.56);
        let bend = (textureSampleLevel(uVolumeNoise, uVolumeNoiseSampler, vec3f(at.x / 140000.0, 0.21, at.y / 110000.0), 1.0).r - 0.5) * 0.8;
        let fine = textureSampleLevel(uVolumeNoise, uVolumeNoiseSampler, vec3f(at.x / 83000.0, 0.57, at.y / 21000.0 + bend * 0.7), 0.0);
        let finer = textureSampleLevel(uVolumeNoise, uVolumeNoiseSampler, vec3f(at.x / 39000.0 + bend * 0.3, 0.83, at.y / 6100.0 + bend * 2.4), 0.0);
        let finest = textureSampleLevel(uVolumeNoise, uVolumeNoiseSampler, vec3f(at.x / 14000.0, 0.13, at.y / 2300.0 + bend * 6.4), 0.0);
        let patches = smoothstep(0.44, 0.72, textureSampleLevel(uVolumeNoise, uVolumeNoiseSampler, vec3f(at.x / 118000.0, 0.4, at.y / 83000.0), 0.0).r);
        let amount = patches * smoothstep(0.34, 1.0, fine.r * 0.5 + finer.r * 0.4 + finest.r * 0.28 + finer.a * 0.06) * uniform.uCloudParams.w;
        let alpha = (1.0 - exp(-amount * 1.3)) * smoothstep(0.0, 0.1, dir.y);
        let c = dot(dir, uniform.uCloudSun);
        let light = uniform.uCloudSunColor * (0.34 + 0.16 * phase(c, 0.6) + 0.03 * phase(c, 0.88)) + uniform.uCloudSkyColor * 0.45;
        return vec4f(mix(light, atmosphereSky(dir), atmosphereAmount(camera, p)) * alpha, 1.0 - alpha);
    }

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let dir = cloudRay(input.uv0);
        let camera = uniform.uCloudCamera;
        let scene = cloudSceneDistance(getLinearScreenDepth(input.uv0), dir);

        // the part of the ray which is between the lowest and the highest clouds
        var start = 0.0;
        var end = min(scene, FAR);
        let low = uniform.uCloudSlab.x;
        let high = uniform.uCloudSlab.z;
        if (abs(dir.y) > 0.00001) {
            let a = (low - camera.y) / dir.y;
            let b = (high - camera.y) / dir.y;
            start = max(start, min(a, b));
            end = min(end, max(a, b));
        } else if (camera.y < low || camera.y > high) {
            end = -1.0;
        }

        var light = vec3f(0.0);
        var clear = 1.0;
        var depth = 0.0;
        var weight = 0.0;

        let noise = fract(52.9829189 * fract(dot(pcPosition.xy, vec2f(0.06711056, 0.00583715))) + uniform.uCloudParams.x);
        if (start < end) {
            // a cloud lets most of the light straight on, which rims it brightly in front of the sun, and
            // throws a little of it back
            let c = dot(dir, uniform.uCloudSun);
            let sunPhase = vec3f(
                mix(phase(c, -0.13), phase(c, 0.82), 0.34),
                mix(phase(c, -0.06), phase(c, 0.45), 0.5),
                mix(1.0, phase(c, 0.2), 0.6)
            );

            var t = start;
            var lit = vec3f(0.0);
            var looked = false;
            for (var i = 0; i < CLOUD_STEPS; i++) {
                if (t >= end) {
                    break;
                }
                // Each step covers all of its length, and only where in it the cloud is looked at changes from
                // pixel to pixel. This way what is in front of something close by, such as the jet, adds up to the
                // same everywhere rather than to a pattern.
                let least = 18.0 + t * 0.0085;
                var stride = min(least, end - t);
                let at = t + stride * noise;
                let p = camera + dir * at;
                let shape = cloudShape(p);
                if (shape.x > 215.0) {
                    // nothing near, so it leaps ahead - not all the way, as the clouds are pulled out of shape
                    // and can be nearer than that
                    t = at + max(shape.x - 180.0, least) * (0.7 + 0.18 * noise);
                    lit = vec3f(0.0);
                    continue;
                }
                let density = cloudDensity(p, shape, at);

                // Thinned out right around the camera, so the jet can still be seen in the middle of a cloud. Far
                // away as well, where their soft edges are only a few pixels wide and would look hard.
                let amount = density.x * uniform.uCloudParams.z * (0.12 + 0.88 * smoothstep(25.0, 260.0, at)) * mix(1.0, 0.22, smoothstep(1500.0, 9000.0, at));
                let look = lit.g == 0.0 || !looked;
                looked = false;
                if (density.x > 0.001) {
                    let passed = exp(-amount * stride);
                    let share = clear * (1.0 - passed);
                    // The light changes slowly enough to only look at it every other step - but not from one
                    // cloud to the next.
                    if (look && (share > 0.012 || lit.g == 0.0)) {
                        lit = cloudLight(p, at, density.y, sunPhase);
                        looked = true;
                    }
                    light += lit * share;
                    depth += at * share;
                    weight += share;
                    clear *= passed;
                    if (clear < 0.025) {
                        clear = 0.0;
                        break;
                    }
                } else {
                    stride = max(least, (shape.x - 90.0) * 0.6);
                    lit = vec3f(0.0);
                }
                t += stride;
            }
        }

        // the haze between the camera and the clouds, which they fade away into at the edge of the view
        var middle = FAR;
        if (weight > 0.0001) {
            middle = depth / weight;
            let gone = smoothstep(FAR * 0.6, FAR * 0.95, middle);
            let haze = max(atmosphereAmount(camera, camera + dir * middle), gone);
            let alpha = 1.0 - clear;
            light = mix(light, atmosphereSky(dir) * alpha, haze);
        }
        if (scene > 59000.0 && dir.y > 0.004 && clear > 0.01 && uniform.uCloudParams.w > 0.0) {
            let high = streaks(camera, dir);
            light += high.rgb * clear;
            clear *= high.a;
        }

        // the mist is below the clouds, so which of the two is in front depends on which way the ray goes
        if (uniform.uMistParams.x > 0.0) {
            var mistMiddle = FAR;
            let low = mist(camera, dir, scene, noise, &mistMiddle);
            if (low.a < 0.999) {
                if (dir.y < 0.0) {
                    if (clear > 0.6) {
                        middle = mistMiddle;
                    }
                    light += low.rgb * clear;
                } else {
                    if (low.a < 0.4) {
                        middle = mistMiddle;
                    }
                    light = low.rgb + light * low.a;
                }
                clear *= low.a;
            }
        }

        output.color = vec4f(light, clear);
        output.color1 = vec4f(middle * 0.001, min(scene, 60000.0) * 0.001, 0.0, 1.0);
        return output;
    }
`;

// Builds the picture up over the frames. What was seen in the frames before is found again by where the
// clouds were in it, and kept as long as it is like what is around it now.
const resolveGLSL = /* glsl */ `
    varying vec2 uv0;

    ${rayGLSL}

    uniform highp sampler2D uCloudRaw;
    uniform highp sampler2D uCloudRawDepth;
    uniform highp sampler2D uCloudHistory;
    uniform highp sampler2D uCloudHistoryDepth;
    uniform mat4 uCloudPrevious;

    // xyz: how far the clouds moved since the last frame, w: how much of the new picture is taken
    uniform vec4 uCloudMoved;

    void main(void) {
        ivec2 size = textureSize(uCloudRaw, 0);
        ivec2 texel = clamp(ivec2(uv0 * vec2(size)), ivec2(0), size - 1);
        vec4 now = texelFetch(uCloudRaw, texel, 0);
        vec2 depth = texelFetch(uCloudRawDepth, texel, 0).rg;

        // the range of what is around it, leaving out what is in front of or behind something else
        vec4 sum = now;
        vec4 squares = now * now;
        float count = 1.0;
        float nearest = now.a > 0.98 ? 100.0 : depth.x;
        for (int j = -1; j <= 1; j++) {
            for (int i = -1; i <= 1; i++) {
                if (i == 0 && j == 0) {
                    continue;
                }
                ivec2 at = clamp(texel + ivec2(i, j), ivec2(0), size - 1);
                vec2 d = texelFetch(uCloudRawDepth, at, 0).rg;
                if (abs(d.y - depth.y) < 0.25 * min(d.y, depth.y) + 0.05) {
                    vec4 c = texelFetch(uCloudRaw, at, 0);
                    sum += c;
                    squares += c * c;
                    count += 1.0;
                    if (c.a < 0.98) {
                        nearest = min(nearest, d.x);
                    }
                }
            }
        }
        vec4 mean = sum / count;
        vec4 spread = sqrt(max(squares / count - mean * mean, vec4(0.0)));

        // where that point was on the screen
        vec3 dir = cloudRay(uv0);
        vec3 world = uCloudCamera + dir * min(nearest, 45.0) * 1000.0 - uCloudMoved.xyz;
        vec4 clip = uCloudPrevious * vec4(world, 1.0);
        vec2 uv = clip.xy / max(clip.w, 0.001) * 0.5 + 0.5;

        vec4 color = now;
        if (clip.w > 0.0 && all(greaterThan(uv, vec2(0.0))) && all(lessThan(uv, vec2(1.0))) && uCloudMoved.w < 1.0) {
            float before = texelFetch(uCloudHistoryDepth, clamp(ivec2(uv * vec2(size)), ivec2(0), size - 1), 0).g;
            if (abs(before - depth.y) < 0.3 * min(before, depth.y) + 0.2) {
                // sampled with a sharp filter, as a soft one would blur it a little more every frame
                vec2 at = uv * vec2(size);
                vec2 middle = floor(at - 0.5) + 0.5;
                vec2 f = at - middle;
                vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
                vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
                vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
                vec2 w3 = f * f * (-0.5 + 0.5 * f);
                vec2 w12 = w1 + w2;
                vec2 texelSize = 1.0 / vec2(size);
                vec2 t0 = (middle - 1.0) * texelSize;
                vec2 t3 = (middle + 2.0) * texelSize;
                vec2 t12 = (middle + w2 / w12) * texelSize;
                vec4 history = textureLod(uCloudHistory, vec2(t12.x, t0.y), 0.0) * w12.x * w0.y;
                history += textureLod(uCloudHistory, vec2(t0.x, t12.y), 0.0) * w0.x * w12.y;
                history += textureLod(uCloudHistory, vec2(t12.x, t12.y), 0.0) * w12.x * w12.y;
                history += textureLod(uCloudHistory, vec2(t3.x, t12.y), 0.0) * w3.x * w12.y;
                history += textureLod(uCloudHistory, vec2(t12.x, t3.y), 0.0) * w12.x * w3.y;
                history /= w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
                vec4 reach = spread * 1.4 + 0.002;
                history = clamp(history, mean - reach, mean + reach);
                color = mix(history, now, uCloudMoved.w);
            }
        }
        gl_FragColor = vec4(max(color.rgb, vec3(0.0)), clamp(color.a, 0.0, 1.0));
        pcFragColor1 = vec4(depth, 0.0, 1.0);
    }
`;

const resolveWGSL = /* wgsl */ `
    varying uv0: vec2f;

    ${rayWGSL}

    var uCloudRaw: texture_2d<f32>;
    var uCloudRawSampler: sampler;
    var uCloudRawDepth: texture_2d<uff>;
    var uCloudHistory: texture_2d<f32>;
    var uCloudHistorySampler: sampler;
    var uCloudHistoryDepth: texture_2d<uff>;
    uniform uCloudPrevious: mat4x4f;

    // xyz: how far the clouds moved since the last frame, w: how much of the new picture is taken
    uniform uCloudMoved: vec4f;

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let size = vec2i(textureDimensions(uCloudRaw, 0));
        let texel = clamp(vec2i(input.uv0 * vec2f(size)), vec2i(0), size - 1);
        let now = textureLoad(uCloudRaw, texel, 0);
        let depth = textureLoad(uCloudRawDepth, texel, 0).rg;

        // the range of what is around it, leaving out what is in front of or behind something else
        var sum = now;
        var squares = now * now;
        var count = 1.0;
        var nearest = select(depth.x, 100.0, now.a > 0.98);
        for (var j = -1; j <= 1; j++) {
            for (var i = -1; i <= 1; i++) {
                if (i == 0 && j == 0) {
                    continue;
                }
                let at = clamp(texel + vec2i(i, j), vec2i(0), size - 1);
                let d = textureLoad(uCloudRawDepth, at, 0).rg;
                if (abs(d.y - depth.y) < 0.25 * min(d.y, depth.y) + 0.05) {
                    let c = textureLoad(uCloudRaw, at, 0);
                    sum += c;
                    squares += c * c;
                    count += 1.0;
                    if (c.a < 0.98) {
                        nearest = min(nearest, d.x);
                    }
                }
            }
        }
        let mean = sum / count;
        let spread = sqrt(max(squares / count - mean * mean, vec4f(0.0)));

        // where that point was on the screen
        let dir = cloudRay(input.uv0);
        let world = uniform.uCloudCamera + dir * min(nearest, 45.0) * 1000.0 - uniform.uCloudMoved.xyz;
        let clip = uniform.uCloudPrevious * vec4f(world, 1.0);
        let ndc = clip.xy / max(clip.w, 0.001);
        let uv = vec2f(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);

        var color = now;
        if (clip.w > 0.0 && all(uv > vec2f(0.0)) && all(uv < vec2f(1.0)) && uniform.uCloudMoved.w < 1.0) {
            let before = textureLoad(uCloudHistoryDepth, clamp(vec2i(uv * vec2f(size)), vec2i(0), size - 1), 0).g;
            if (abs(before - depth.y) < 0.3 * min(before, depth.y) + 0.2) {
                // sampled with a sharp filter, as a soft one would blur it a little more every frame
                let at = uv * vec2f(size);
                let middle = floor(at - 0.5) + 0.5;
                let f = at - middle;
                let w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
                let w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
                let w2 = f * (0.5 + f * (2.0 - 1.5 * f));
                let w3 = f * f * (-0.5 + 0.5 * f);
                let w12 = w1 + w2;
                let texelSize = 1.0 / vec2f(size);
                let t0 = (middle - 1.0) * texelSize;
                let t3 = (middle + 2.0) * texelSize;
                let t12 = (middle + w2 / w12) * texelSize;
                var history = textureSampleLevel(uCloudHistory, uCloudHistorySampler, vec2f(t12.x, t0.y), 0.0) * w12.x * w0.y;
                history += textureSampleLevel(uCloudHistory, uCloudHistorySampler, vec2f(t0.x, t12.y), 0.0) * w0.x * w12.y;
                history += textureSampleLevel(uCloudHistory, uCloudHistorySampler, vec2f(t12.x, t12.y), 0.0) * w12.x * w12.y;
                history += textureSampleLevel(uCloudHistory, uCloudHistorySampler, vec2f(t3.x, t12.y), 0.0) * w3.x * w12.y;
                history += textureSampleLevel(uCloudHistory, uCloudHistorySampler, vec2f(t12.x, t3.y), 0.0) * w12.x * w3.y;
                history /= w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
                let reach = spread * 1.4 + 0.002;
                history = clamp(history, mean - reach, mean + reach);
                color = mix(history, now, uniform.uCloudMoved.w);
            }
        }
        output.color = vec4f(max(color.rgb, vec3f(0.0)), clamp(color.a, 0.0, 1.0));
        output.color1 = vec4f(depth, 0.0, 1.0);
        return output;
    }
`;

const compositeVertexGLSL = /* glsl */ `
    attribute vec3 vertex_position;

    void main(void) {
        gl_Position = vec4(vertex_position.xy, 0.5, 1.0);
    }
`;

const compositeVertexWGSL = /* wgsl */ `
    attribute vertex_position: vec3f;

    @vertex
    fn vertexMain(input: VertexInput) -> VertexOutput {
        var output: VertexOutput;
        output.position = vec4f(input.vertex_position.xy, 0.5, 1.0);
        return output;
    }
`;

// Draws the clouds over the scene, out of those of the four half resolution pixels around which are as far
// away as what is behind them.
const compositeGLSL = /* glsl */ `
    #include "gammaPS"
    #include "screenDepthPS"

    ${rayGLSL}

    uniform highp sampler2D uCloudColor;
    uniform highp sampler2D uCloudDepth;

    void main(void) {
        vec2 uv = gl_FragCoord.xy * screen_size.zw;
        vec3 dir = cloudRay(uv);
        float scene = min(cloudSceneDistance(getLinearScreenDepth(uv), dir), 60000.0) * 0.001;

        ivec2 size = textureSize(uCloudColor, 0);
        vec2 at = uv * vec2(size) - 0.5;
        ivec2 base = ivec2(floor(at));
        vec2 f = fract(at);
        vec4 sum = vec4(0.0);
        float total = 0.0;
        for (int i = 0; i < 4; i++) {
            ivec2 o = ivec2(i & 1, i >> 1);
            ivec2 texel = clamp(base + o, ivec2(0), size - 1);
            vec2 w = mix(1.0 - f, f, vec2(o));
            float d = texelFetch(uCloudDepth, texel, 0).g;
            float apart = abs(d - scene) / max(min(scene, d), 0.001);
            float weight = (w.x * w.y + 0.001) / (1.0 + 400.0 * apart * apart);
            sum += texelFetch(uCloudColor, texel, 0) * weight;
            total += weight;
        }
        sum /= max(total, 0.0000001);
        gl_FragColor = vec4(gammaCorrectOutput(sum.rgb), 1.0 - sum.a);
    }
`;

const compositeWGSL = /* wgsl */ `
    #include "gammaPS"
    #include "screenDepthPS"

    ${rayWGSL}

    var uCloudColor: texture_2d<uff>;
    var uCloudDepth: texture_2d<uff>;

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let uv = pcPosition.xy * uniform.screen_size.zw;
        let dir = cloudRay(uv);
        let scene = min(cloudSceneDistance(getLinearScreenDepth(uv), dir), 60000.0) * 0.001;

        let size = vec2i(textureDimensions(uCloudColor, 0));
        let at = uv * vec2f(size) - 0.5;
        let base = vec2i(floor(at));
        let f = fract(at);
        var sum = vec4f(0.0);
        var total = 0.0;
        for (var i = 0; i < 4; i++) {
            let o = vec2i(i & 1, i >> 1u);
            let texel = clamp(base + o, vec2i(0), size - 1);
            let w = mix(1.0 - f, f, vec2f(o));
            let d = textureLoad(uCloudDepth, texel, 0).g;
            let apart = abs(d - scene) / max(min(scene, d), 0.001);
            let weight = (w.x * w.y + 0.001) / (1.0 + 400.0 * apart * apart);
            sum += textureLoad(uCloudColor, texel, 0) * weight;
            total += weight;
        }
        sum /= max(total, 0.0000001);
        output.color = vec4f(gammaCorrectOutput(sum.rgb), 1.0 - sum.a);
        return output;
    }
`;

// --------------------------------------------------------------------------------------------
// modelling

/**
 * A source of random numbers which repeats for the same seed.
 *
 * @param {number} seed - The seed.
 * @returns {() => number} Returns the next number, from 0 to 1.
 */
const createRandom = (seed) => {
    let state = (seed * 2654435761) >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
};

/**
 * One of the round puffs the clouds are piled up out of.
 *
 * @typedef {object} Puff
 * @property {number} x - The x coordinate, within the square.
 * @property {number} y - The height.
 * @property {number} z - The z coordinate.
 * @property {number} radius - How wide it is.
 * @property {number} height - How tall it is, from its middle.
 * @property {number} rag - How ragged it is, from 0 to 1.
 * @property {number} base - The height of the flat bottom of its cloud.
 */

/**
 * Piles up a cloud.
 *
 * @param {Puff[]} puffs - Receives the puffs.
 * @param {() => number} random - The source of random numbers.
 * @param {object} options - What it is like.
 * @param {number} options.x - The x coordinate of its middle.
 * @param {number} options.z - The z coordinate of its middle.
 * @param {number} options.radius - How wide it is.
 * @param {number} options.rise - How tall it is.
 * @param {number} options.base - The height of its flat bottom.
 * @param {number} options.rag - How ragged it is.
 * @param {number[]} options.lean - Which way it leans as it rises, in meters per meter.
 */
const pileCloud = (puffs, random, { x, z, radius, rise, base, rag, lean }) => {
    const stretch = 0.75 + random() * 0.5;
    const turn = random() * Math.PI;
    const columns = 2 + Math.round(random() * 2 + radius / 210);
    for (let c = 0; c < columns; c++) {
        // the tallest in the middle, and lower ones towards the edge
        const out = c === 0 ? 0 : Math.sqrt(random()) * 0.78;
        const angle = random() * Math.PI * 2;
        const along = Math.cos(angle) * out * radius * stretch;
        const across = (Math.sin(angle) * out * radius) / stretch;
        const top = rise * (1 - out * out * 1.15) * (c === 0 ? 1 : 0.55 + 0.45 * random());
        let px = x + along * Math.cos(turn) - across * Math.sin(turn);
        let pz = z + along * Math.sin(turn) + across * Math.cos(turn);
        let r = radius * math.lerp(0.46, 0.24, out) * (0.8 + random() * 0.4);
        let y = r * 0.3;
        for (let i = 0; i < 9; i++) {
            const squash = Math.min(0.86, (top * 0.8) / r);
            const torn = math.clamp(rag + (random() - 0.5) * 0.25, 0, 1);
            puffs.push({ x: px, y: base + y, z: pz, radius: r, height: r * squash, rag: torn, base });

            // smaller heads boiling up all over the large ones
            for (let heads = r > 210 ? 2 + Math.round(random() * 3) : 0; heads > 0; heads--) {
                const around = random() * Math.PI * 2;
                const up = random() * 0.95;
                const level = Math.sqrt(1 - up * up);
                const size = r * (0.3 + random() * 0.26);
                puffs.push({
                    x: px + Math.cos(around) * level * r * 0.95,
                    y: base + y + up * r * squash * 0.95,
                    z: pz + Math.sin(around) * level * r * 0.95,
                    radius: size,
                    height: size * 0.9,
                    rag: torn * 0.7,
                    base
                });
            }
            if (y + r * squash * 0.8 >= top) {
                break;
            }
            const step = r * 0.62;
            y += step;

            // staying wide enough for a round top, as the soft edge would leave a thin one looking like a horn
            r = Math.max(r * (0.84 + random() * 0.14), Math.min(r, 200));
            px += (random() - 0.5) * r * 0.7 + lean[0] * step;
            pz += (random() - 0.5) * r * 0.7 + lean[1] * step;
        }
    }
};

/**
 * Models the clouds of a mission.
 *
 * @param {Weather} weather - What they are like.
 * @param {() => number} random - The source of random numbers.
 * @returns {Puff[]} The puffs they are made of.
 */
const modelClouds = (weather, random) => {
    /** @type {Puff[]} */
    const puffs = [];
    const [lowest, highest] = weather.base;
    const base = math.lerp(lowest, highest, random());
    const lean = [(random() - 0.5) * 0.5, (random() - 0.5) * 0.5];

    // where they gather, from a few waves that repeat over the square
    const waves = Array.from({ length: 7 }, (_, i) => {
        const reach = i < 3 ? 2 : 4;
        return {
            x: Math.round((random() * 2 - 1) * reach),
            z: Math.round((random() * 2 - 1) * reach),
            phase: random() * Math.PI * 2,
            size: i < 3 ? 1 : 0.6
        };
    });
    const gather = (/** @type {number} */ x, /** @type {number} */ z) => {
        let sum = 0;
        for (const wave of waves) {
            sum += Math.sin(((wave.x * x + wave.z * z) / TILE) * Math.PI * 2 + wave.phase) * wave.size;
        }
        return 0.5 + sum * 0.16;
    };

    const add = (/** @type {number} */ radius, /** @type {number} */ rise, /** @type {number} */ rag) => {
        for (let attempt = 0; attempt < 12; attempt++) {
            const x = random() * TILE;
            const z = random() * TILE;
            const here = gather(x, z);
            if (here > 1 - weather.cover) {
                const size = radius * math.lerp(0.7, 1.1, math.clamp((here - 1 + weather.cover) * 3, 0, 1));
                pileCloud(puffs, random, {
                    x,
                    z,
                    radius: size,
                    rise: rise * size,
                    base: base + (random() - 0.5) * 70,
                    rag,
                    lean
                });
                return;
            }
        }
    };
    for (let i = 0; i < (weather.towers ?? 0); i++) {
        add(math.lerp(1300, 2100, random()), math.lerp(1.15, 1.7, random()), 0.04);
    }
    for (let i = 0; i < weather.count; i++) {
        // far more small ones than large ones, and the small ones are the ones falling apart
        const size = Math.pow(random(), 2.2);
        const radius = math.lerp(weather.radius[0], weather.radius[1], size);
        const torn = random() < math.lerp(0.65, 0.1, Math.sqrt(size));
        const rise = math.lerp(weather.rise[0], weather.rise[1], random()) * (torn ? 0.5 : math.lerp(0.75, 1, size));
        add(radius, rise, torn ? 0.55 + random() * 0.4 : math.lerp(0.3, 0.06, Math.sqrt(size)));
    }

    // and scraps of cloud all around them
    for (let i = 0; i < weather.count * 1.6; i++) {
        add(math.lerp(110, 260, random()), 0.3 + random() * 0.3, 0.6 + random() * 0.35);
    }
    return puffs;
};

/**
 * Replaces every value of a square map by the least or the average of those around it, in one direction.
 *
 * @param {Float32Array<ArrayBuffer>} map - The map.
 * @param {number} size - How wide it is.
 * @param {number} reach - How far around, in cells.
 * @param {number} step - From one cell to the next in that direction, which is 1 or the size of the map.
 * @param {boolean} least - Whether it is the least one rather than the average.
 * @returns {Float32Array<ArrayBuffer>} The new map.
 */
const spread = (map, size, reach, step, least) => {
    const out = new Float32Array(map.length);
    const line = size + 1 - step;
    for (let j = 0; j < size; j++) {
        const start = j * line;
        for (let i = 0; i < size; i++) {
            let value = least ? Infinity : 0;
            for (let k = i - reach; k <= i + reach; k++) {
                const at = map[start + math.clamp(k, 0, size - 1) * step];
                value = least ? Math.min(value, at) : value + at;
            }
            out[start + i * step] = least ? value : value / (reach * 2 + 1);
        }
    }
    return out;
};

// --------------------------------------------------------------------------------------------

const _v = new Vec3();
const _viewProjection = new Mat4();
const _view = new Mat4();

/**
 * Ray marches the clouds.
 */
class CloudMarchPass extends RenderPassShaderQuad {
    /**
     * @param {Clouds} clouds - The clouds.
     */
    constructor(clouds) {
        super(clouds.device);
        this.clouds = clouds;
    }

    execute() {
        this.clouds.setCamera();
        super.execute();
    }
}

/**
 * Builds up the picture of the clouds over the frames.
 */
class CloudResolvePass extends RenderPassShaderQuad {
    /**
     * @param {Clouds} clouds - The clouds.
     */
    constructor(clouds) {
        super(clouds.device);
        this.clouds = clouds;
    }

    execute() {
        this.clouds.setHistory();
        super.execute();
        this.clouds.keepCamera();
    }
}

/**
 * The clouds, as an effect of the camera frame.
 */
export class Clouds extends CameraFrameEffect {
    /**
     * @param {AppBase} app - The application.
     * @param {Texture} noise - The volume of noise the clouds are broken up by.
     * @param {Layer} layer - The layer they are drawn in, after everything else in it.
     */
    constructor(app, noise, layer) {
        super(app.graphicsDevice, 'splashOneClouds', { requires: [FRAMERESOURCE_PREPASSDEPTH] });
        const device = app.graphicsDevice;
        this.app = app;

        const volume = (/** @type {string} */ name, /** @type {number} */ size, /** @type {number} */ depth) =>
            new Texture(device, {
                name,
                width: size,
                height: size,
                depth,
                volume: true,
                format: PIXELFORMAT_RG8,
                mipmaps: false,
                minFilter: FILTER_LINEAR,
                magFilter: FILTER_LINEAR,
                addressU: ADDRESS_REPEAT,
                addressV: ADDRESS_REPEAT,
                addressW: ADDRESS_CLAMP_TO_EDGE
            });
        this.shape = volume('CloudShape', SHAPE_SIZE, SHAPE_DEPTH);
        this.light = volume('CloudLight', LIGHT_SIZE, LIGHT_DEPTH);
        this.shadow = new Texture(device, {
            name: 'CloudShadow',
            width: SHADOW_SIZE,
            height: SHADOW_SIZE,
            format: PIXELFORMAT_R8,
            mipmaps: false,
            minFilter: FILTER_LINEAR,
            magFilter: FILTER_LINEAR,
            addressU: ADDRESS_REPEAT,
            addressV: ADDRESS_REPEAT
        });
        this._shapeTargets = createSliceTargets(this.shape);
        this._lightTargets = createSliceTargets(this.light);
        this._shadowTarget = new RenderTarget({ name: 'CloudShadow', colorBuffer: this.shadow, depth: false });

        const shader = (
            /** @type {string} */ name,
            /** @type {string} */ fragmentGLSL,
            /** @type {string} */ fragmentWGSL
        ) =>
            ShaderUtils.createShader(device, {
                uniqueName: `SplashOneCloud${name}`,
                attributes: { aPosition: SEMANTIC_POSITION },
                vertexChunk: 'quadVS',
                fragmentGLSL,
                fragmentWGSL
            });
        this._shapeShader = shader('Shape', shapeGLSL, shapeWGSL);
        this._lightShader = shader('Light', lightGLSL, lightWGSL);
        this._shadowShader = shader('Shadow', shadowGLSL, shadowWGSL);

        // the uniforms
        this._ids = new Map();
        this._place = new Float32Array([0, 0, 1 / TILE, 0]);
        this._slab = new Float32Array(4);
        this._sun = new Float32Array([0, 1, 0]);
        this._sunColor = new Float32Array(3);
        this._skyColor = new Float32Array(3);
        this._groundColor = new Float32Array(3);
        this._params = new Float32Array([0, 0, 0.036, 0]);
        this._mistParams = new Float32Array([0, 30, 0, 0]);
        this._mistLevel = new Float32Array(2);
        this._camera = new Float32Array(3);
        this._forward = new Float32Array(3);
        this._projection = new Float32Array(2);
        this._moved = new Float32Array(4);
        this._previous = new Mat4();
        this._before = new Vec3();
        this._shadowPlace = new Float32Array(4);
        this._shadowSun = new Float32Array(4);
        this._set('uVolumeNoise', noise);

        /** @type {Weather} */
        this.weather = WEATHERS[0];

        /** @type {Puff[]} */
        this.puffs = [];

        // how much mist there is on the ground, from 0 to 1
        this.mist = 0;

        // how much of the sun the camera can see through the clouds, and how deep it is in one, see look
        this.sunThrough = 1;
        this.within = 0;

        // the wind that carries them, in meters per second
        this.wind = new Vec3();
        this._baked = new Vec3();
        this._stale = true;
        this._frame = 0;
        this._reset = true;
        this._age = 1;
        this._historyIndex = 0;

        this._createComposite(layer);
    }

    /**
     * Sets a value the shaders share.
     *
     * @param {string} name - The name of the uniform.
     * @param {*} value - The value.
     * @private
     */
    _set(name, value) {
        let id = this._ids.get(name);
        if (!id) {
            id = this.device.scope.resolve(name);
            this._ids.set(name, id);
        }
        id.setValue(value);
    }

    /**
     * Creates the quad which draws the clouds over the scene.
     *
     * @param {Layer} layer - The layer it is in.
     * @private
     */
    _createComposite(layer) {
        const material = new ShaderMaterial({
            uniqueName: 'SplashOneCloudComposite',
            vertexGLSL: compositeVertexGLSL,
            fragmentGLSL: compositeGLSL,
            vertexWGSL: compositeVertexWGSL,
            fragmentWGSL: compositeWGSL,
            attributes: { vertex_position: SEMANTIC_POSITION }
        });
        material.blendState = new BlendState(true, BLENDEQUATION_ADD, BLENDMODE_ONE, BLENDMODE_ONE_MINUS_SRC_ALPHA);
        material.cull = CULLFACE_NONE;
        material.depthTest = false;
        material.depthWrite = false;
        material.update();
        const mesh = new Mesh(this.device);
        mesh.setPositions([-1, -1, 0, 3, -1, 0, -1, 3, 0]);
        mesh.update();
        const meshInstance = new MeshInstance(mesh, material);
        meshInstance.cull = false;
        meshInstance.drawOrder = 100;
        this.entity = new Entity('Clouds');
        this.entity.addComponent('render', {
            meshInstances: [meshInstance],
            castShadows: false,
            receiveShadows: false,
            layers: [layer.id]
        });
        this.app.root.addChild(this.entity);
    }

    /**
     * Models new clouds.
     *
     * @param {Weather} weather - What they are like.
     * @param {number} seed - The seed.
     * @param {Vec3} start - Where the player starts, flying towards the middle of the combat area.
     * @param {number} radius - How far the combat area reaches from its middle, which is the origin.
     */
    generate(weather, seed, start, radius) {
        const random = createRandom(seed + 17);
        this.weather = weather;
        this.puffs = modelClouds(weather, random);
        this.entity.enabled = true;

        let low = Infinity;
        let high = -Infinity;
        for (const puff of this.puffs) {
            low = Math.min(low, puff.base);
            high = Math.max(high, puff.y + puff.height);
        }
        if (this.puffs.length === 0) {
            low = 1500;
            high = 1600;
        }
        const bottom = low - 160;
        const top = high + 150;
        this._slab.set([bottom, 1 / (top - bottom), top, 0]);

        // Out of a few places in the square for the combat area, the one with the most cloud in it - as long as
        // the player does not start in the middle of one, or fly into one right away.
        const ahead = 900 / Math.max(Math.hypot(start.x, start.z), 1);
        let best = -Infinity;
        for (let i = 0; i < 32; i++) {
            const x = random() * TILE;
            const z = random() * TILE;
            const clear = Math.min(
                this._distance(start.x + x, start.y, start.z + z),
                this._distance(start.x * (1 - ahead) + x, start.y, start.z * (1 - ahead) + z) + 150
            );
            const score =
                (this._amount(x, z, radius) + 0.001) * math.smoothstep(50, 450, clear) + Math.min(clear, 0) * 1e-6;
            if (score > best) {
                best = score;
                this._place[0] = x;
                this._place[1] = z;
            }
        }

        this._createShape();
        this._stale = true;
        this._reset = true;
    }

    /**
     * About how much cloud there is around a point of the square, counting less towards the edge.
     *
     * @param {number} x - The x coordinate, in the square.
     * @param {number} z - The z coordinate.
     * @param {number} radius - How far around.
     * @returns {number} The amount, compared to the area.
     * @private
     */
    _amount(x, z, radius) {
        let sum = 0;
        for (const puff of this.puffs) {
            const dx = puff.x - x - Math.round((puff.x - x) / TILE) * TILE;
            const dz = puff.z - z - Math.round((puff.z - z) / TILE) * TILE;
            sum +=
                puff.radius *
                puff.radius *
                (1 - math.smoothstep(radius * 0.45, radius * 0.95, Math.sqrt(dx * dx + dz * dz)));
        }
        return sum / (radius * radius);
    }

    /**
     * How far a point of the square is from the nearest puff.
     *
     * @param {number} x - The x coordinate, in the square.
     * @param {number} y - The height.
     * @param {number} z - The z coordinate.
     * @returns {number} The distance.
     * @private
     */
    _distance(x, y, z) {
        let near = 4000;
        for (const puff of this.puffs) {
            let dx = Math.abs(x - puff.x) % TILE;
            let dz = Math.abs(z - puff.z) % TILE;
            dx = Math.min(dx, TILE - dx);
            dz = Math.min(dz, TILE - dz);
            near = Math.min(near, Math.hypot(dx, y - puff.y, dz) - puff.radius);
        }
        return near;
    }

    /**
     * Works out about how much of the sun can be seen through the clouds, and how deep inside one a place is.
     *
     * @param {Vec3} from - The place.
     */
    look(from) {
        const [sx, sy, sz] = this._sun;
        const top = this._slab[2];
        this.sunThrough = 1;
        this.within = 0;
        if (from.y > top) {
            return;
        }
        const x = from.x + this._place[0];
        const z = from.z + this._place[1];

        // the puffs along the first stretch of the way, each in the one of its places which is the nearest
        // to the middle of it
        const reach = Math.min((top - from.y) / Math.max(sy, 0.01), 16000);
        const mx = x + sx * reach * 0.5;
        const mz = z + sz * reach * 0.5;
        let depth = 0;
        let within = 0;
        for (const puff of this.puffs) {
            const px = puff.x - Math.round((puff.x - mx) / TILE) * TILE - x;
            const py = puff.y - from.y;
            const pz = puff.z - Math.round((puff.z - mz) / TILE) * TILE - z;
            const along = px * sx + py * sy + pz * sz;

            // the soft edge of a cloud reaches out past its puffs
            const r = puff.radius * 1.1 + 25;
            const apart = px * px + py * py + pz * pz;
            const inside = r * r - (apart - along * along);
            if (apart < r * r && from.y > puff.base - 40) {
                within = Math.max(within, 1 - Math.sqrt(apart) / r);
            }
            if (along > 0 && inside > 0) {
                depth += Math.sqrt(inside) * (1 - puff.rag * 0.4);
            }
        }
        this.sunThrough = sy < 0.01 ? 1 : Math.exp(-depth * 0.02);
        this.within = math.smoothstep(0, 0.35, within);
    }

    /**
     * Melts the puffs together into the volume.
     *
     * @private
     */
    _createShape() {
        const { device, puffs } = this;

        // the puffs that reach into each region, near enough to matter to the distances there
        const size = TILE / REGIONS;
        /** @type {Puff[][]} */
        const lists = Array.from({ length: REGIONS * REGIONS }, () => []);
        for (const puff of puffs) {
            const reach = puff.radius + OUTSIDE;
            for (let j = Math.floor((puff.z - reach) / size); j <= Math.floor((puff.z + reach) / size); j++) {
                for (let i = Math.floor((puff.x - reach) / size); i <= Math.floor((puff.x + reach) / size); i++) {
                    const list =
                        lists[(((j % REGIONS) + REGIONS) % REGIONS) * REGIONS + (((i % REGIONS) + REGIONS) % REGIONS)];
                    if (list[list.length - 1] !== puff) {
                        list.push(puff);
                    }
                }
            }
        }
        const most = Math.min(Math.max(...lists.map((list) => list.length)), 1000);
        const width = 1 + most * 2;
        const data = new Float32Array(width * lists.length * 4);
        lists.forEach((list, row) => {
            let o = row * width * 4;
            data[o] = Math.min(list.length, most);
            o += 4;
            for (let i = 0; i < Math.min(list.length, most); i++, o += 8) {
                const { x, y, z, radius, height, rag, base } = list[i];
                data.set([x, y, z, radius, height, rag, base, 0], o);
            }
        });
        const map = new Texture(device, {
            name: 'CloudPuffs',
            width,
            height: lists.length,
            format: PIXELFORMAT_RGBA32F,
            mipmaps: false,
            minFilter: FILTER_NEAREST,
            magFilter: FILTER_NEAREST,
            levels: [data]
        });
        this._set('uPuffs', map);
        this._renderSlices(this._shapeTargets, this._shapeShader, 'CloudShape');
        map.destroy();
    }

    /**
     * Renders every slice of a volume.
     *
     * @param {RenderTarget[]} targets - The slices.
     * @param {Shader} shader - What draws them.
     * @param {string} name - The name of the passes.
     * @private
     */
    _renderSlices(targets, shader, name) {
        const slice = new Float32Array([0, TILE, REGIONS, 0]);
        const [bottom, , top] = this._slab;
        targets.forEach((target, i) => {
            slice[0] = math.lerp(bottom, top, (i + 0.5) / targets.length);
            this._set('uSlice', slice);
            drawQuadWithShader(this.device, target, shader, undefined, undefined, name);
        });
    }

    /**
     * Sets the light on the clouds. Their shading and the shadows they cast are only worked out again when
     * the sun has moved.
     *
     * @param {Vec3} sunDir - The direction towards the sun.
     * @param {Color} sunColor - The color of the sunlight, scaled by its intensity.
     * @param {Color} skyColor - The light coming from the sky.
     * @param {Color} groundColor - The light coming from the ground.
     * @param {number} brightness - How bright the clouds and the mist are in this light.
     */
    setLighting(sunDir, sunColor, skyColor, groundColor, brightness) {
        this._sun.set([sunDir.x, sunDir.y, sunDir.z]);

        // The clouds take on more of the color of a low sun than the land does, and less of its brightness,
        // as their white sides would lose the color to the glare. What they get from the sky is a good deal
        // less blue than the sky above them, as it has been all over the clouds around them first.
        const low = 1 - math.smoothstep(0.04, 0.42, sunDir.y);
        const sun = Math.max(sunColor.r * 0.3 + sunColor.g * 0.59 + sunColor.b * 0.11, 0.0001);
        const sky = skyColor.r * 0.3 + skyColor.g * 0.59 + skyColor.b * 0.11;
        const deeper = 1 + low * 0.5;
        const dimmer = sun * (1 - low * 0.38) * brightness;
        const softer = math.lerp(brightness, 1, 0.2);
        this._sunColor[0] = Math.pow(sunColor.r / sun, deeper) * dimmer;
        this._sunColor[1] = Math.pow(sunColor.g / sun, deeper) * dimmer;
        this._sunColor[2] = Math.pow(sunColor.b / sun, deeper) * dimmer;
        this._skyColor[0] = math.lerp(skyColor.r, sky, 0.42) * softer;
        this._skyColor[1] = math.lerp(skyColor.g, sky, 0.42) * softer;
        this._skyColor[2] = math.lerp(skyColor.b, sky, 0.42) * softer;
        this._groundColor[0] = groundColor.r * softer;
        this._groundColor[1] = groundColor.g * softer;
        this._groundColor[2] = groundColor.b * softer;
        this._place[3] = brightness;
        if (this._stale || this._baked.distance(sunDir) > 0.004) {
            this._stale = false;
            this._baked.copy(sunDir);
            this._setShared();
            this._renderSlices(this._lightTargets, this._lightShader, 'CloudLight');

            // a low sun would stretch the shadows out for ever
            _v.set(sunDir.x, Math.max(sunDir.y, 0.14), sunDir.z).normalize();
            this._set('uCloudSun', new Float32Array([_v.x, _v.y, _v.z]));
            drawQuadWithShader(
                this.device,
                this._shadowTarget,
                this._shadowShader,
                undefined,
                undefined,
                'CloudShadow'
            );
            this._shadowSun.set([_v.x / _v.y, _v.z / _v.y, this._slab[0] + 160, this._slab[2]]);

            // which fade with it, as its light comes in under the clouds
            this._shadowPlace[2] = 1 / TILE;
            this._shadowPlace[3] = this.puffs.length ? 0.94 * math.smoothstep(0.03, 0.17, sunDir.y) : 0;
            this._reset = true;
        }
        this._setShared();
    }

    /**
     * Sets the values which the shaders of the clouds share.
     *
     * @private
     */
    _setShared() {
        this._set('uCloudShape', this.shape);
        this._set('uCloudLight', this.light);
        this._set('uCloudPlace', this._place);
        this._set('uCloudSlab', this._slab);
        this._set('uCloudSun', this._sun);
        this._shadowPlace[0] = this._place[0];
        this._shadowPlace[1] = this._place[1];
        this._set('cloud_shadow', this.shadow);
        this._set('cloud_shadow_place', this._shadowPlace);
        this._set('cloud_shadow_sun', this._shadowSun);
    }

    /**
     * Has the clouds drift on the wind.
     *
     * @param {number} dt - The time step.
     */
    drift(dt) {
        this._place[0] -= this.wind.x * dt;
        this._place[1] -= this.wind.z * dt;
        this._moved[0] += this.wind.x * dt;
        this._moved[2] += this.wind.z * dt;
    }

    /**
     * @param {CameraFrameEffectResources} resources - The resources of the frame.
     * @param {CameraFrameEffectPasses} passes - Receives the passes.
     */
    createPasses(resources, passes) {
        const { device } = this;
        const depth = resources.prepassDepth;
        const format =
            device.getRenderableHdrFormat([PIXELFORMAT_RGBA16F, PIXELFORMAT_RGBA32F], true) ?? PIXELFORMAT_RGBA16F;
        const target = (/** @type {string} */ name) => {
            const texture = (
                /** @type {string} */ suffix,
                /** @type {number} */ pixels,
                /** @type {number} */ filter
            ) =>
                new Texture(device, {
                    name: `${name}${suffix}`,
                    width: 4,
                    height: 4,
                    format: pixels,
                    mipmaps: false,
                    minFilter: filter,
                    magFilter: filter,
                    addressU: ADDRESS_CLAMP_TO_EDGE,
                    addressV: ADDRESS_CLAMP_TO_EDGE
                });
            return new RenderTarget({
                name,
                colorBuffers: [
                    texture('Color', format, FILTER_LINEAR),
                    texture('Depth', PIXELFORMAT_RG16F, FILTER_NEAREST)
                ],
                depth: false
            });
        };
        this._raw = target('CloudRaw');
        this._history = [target('CloudHistory0'), target('CloudHistory1')];

        const steps = (/** @type {string} */ source) =>
            source
                .replaceAll('CLOUD_STEPS', platform.mobile ? '56' : '110')
                .replaceAll('MIST_STEPS', platform.mobile ? '10' : '20');
        const march = new CloudMarchPass(this);
        march.name = 'CloudMarch';
        march.shader = ShaderUtils.createShader(device, {
            uniqueName: `SplashOneCloudMarch${depth.key}`,
            attributes: { aPosition: SEMANTIC_POSITION },
            vertexChunk: 'quadVS',
            fragmentGLSL: steps(marchGLSL),
            fragmentWGSL: steps(marchWGSL),
            fragmentDefines: new Map(depth.defines)
        });
        const scale = platform.mobile ? 0.35 : 0.5;
        const options = { resizeSource: depth.texture, scaleX: scale, scaleY: scale };
        march.init(this._raw, { ...options });

        const resolve = new CloudResolvePass(this);
        resolve.name = 'CloudResolve';
        resolve.shader = ShaderUtils.createShader(device, {
            uniqueName: 'SplashOneCloudResolve',
            attributes: { aPosition: SEMANTIC_POSITION },
            vertexChunk: 'quadVS',
            fragmentGLSL: resolveGLSL,
            fragmentWGSL: resolveWGSL
        });
        resolve.init(this._history[0], { ...options });
        this._passes = [march, resolve];
        passes.preScene.push(march, resolve);
        this._reset = true;
    }

    destroyPasses() {
        this._passes?.forEach((pass) => pass.destroy());
        this._passes = null;
        [this._raw, ...(this._history ?? [])].forEach((target) => {
            target?.destroyTextureBuffers();
            target?.destroy();
        });
        this._raw = null;
        this._history = null;
    }

    /**
     * @param {CameraFrameEffectContext} frame - The values of the frame.
     */
    frameUpdate(frame) {
        this._historyIndex = 1 - this._historyIndex;
        const target = this._history[this._historyIndex];
        this._passes[1].renderTarget = target;
        this._set('uCloudColor', target.getColorBuffer(0));
        this._set('uCloudDepth', target.getColorBuffer(1));
        if (this._width !== frame.renderWidth || this._height !== frame.renderHeight) {
            this._width = frame.renderWidth;
            this._height = frame.renderHeight;
            this._reset = true;
        }
    }

    /**
     * Sets the values the clouds are marched with.
     */
    setCamera() {
        const component = this.cameraFrame.cameraComponent;
        const camera = component.camera;
        const node = component.entity;
        const position = node.getPosition();
        const forward = node.forward;
        const projection = camera.projectionMatrix.data;
        this._camera.set([position.x, position.y, position.z]);
        this._forward.set([forward.x, forward.y, forward.z]);
        this._projection.set([1 / projection[0], 1 / projection[5]]);
        this._set('uCloudCamera', this._camera);
        this._set('uCloudForward', this._forward);
        this._set('uCloudInvView', node.getWorldTransform().data);
        this._set('uCloudProjection', this._projection);

        this._frame = (this._frame + 1) % 64;
        this._params[0] = (this._frame * 0.61803398875) % 1;
        this._params[1] = 2 / projection[5] / Math.max(this._raw.height, 1);
        this._set('uCloudParams', this._params);
        this._set('uCloudSunColor', this._sunColor);
        this._set('uCloudSkyColor', this._skyColor);
        this._set('uCloudGroundColor', this._groundColor);
        this._params[3] = this.weather.haze;
        this._set('uMistMap', this._mistMap);
        this._set('uMistRelief', this._mistRelief);
        this._set('uMistLevel', this._mistLevel);
        this._set('uMistParams', this._mistParams);
        this._setShared();
    }

    /**
     * Lays the mist over a landscape.
     *
     * @param {{ size: number, count: number, spacing: number, heights: Float32Array, relief: Texture, transform: number[] }} level - The
     * heights of the land, wide enough for all of the mist.
     * @param {number} amount - How much of it there is, from 0 to 1.
     */
    setMist(level, amount) {
        const { size, count, spacing, heights } = level;
        this.mist = amount;
        this._mistParams[0] = amount * 0.0062;
        this._mistParams[1] = 18 + amount * 12;
        this._mistRelief = level.relief;
        this._mistLevel.set(level.transform);
        this._mistMap?.destroy();

        // it lies about as high as the lowest ground nearby, so it fills the hollows and the slopes stick out
        let low = new Float32Array(size * size);
        let land = new Float32Array(size * size);
        for (let j = 0, o = 0; j < size; j++) {
            for (let i = 0; i < size; i++, o++) {
                const height = heights[j * count + i];
                low[o] = Math.max(height, 0);
                land[o] = height > 0 ? 1 : 0;
            }
        }
        const reach = Math.round(190 / spacing);
        const ground = low;
        low = spread(spread(low, size, reach, 1, true), size, reach, size, true);
        for (let o = 0; o < low.length; o++) {
            low[o] = math.lerp(low[o], Math.min(ground[o], low[o] + 60), 0.3);
        }
        for (let i = 0; i < 2; i++) {
            low = spread(spread(low, size, reach, 1, false), size, reach, size, false);
        }
        const coast = Math.round(700 / spacing);
        land = spread(spread(land, size, coast, 1, false), size, coast, size, false);

        const pixels = new Uint16Array(size * size * 2);
        let top = 0;
        for (let j = 0, o = 0; j < size; j++) {
            for (let i = 0; i < size; i++, o++) {
                // the most of it is over the low land and the water along the shores, less out at sea, and
                // none of it up on the mountains or past the edge of the map
                const edge = Math.min(i, j, size - 1 - i, size - 1 - j) * spacing;
                const share =
                    math.lerp(0.22, 1, math.clamp(land[o] * 2.2, 0, 1)) *
                    (1 - math.smoothstep(90, 380, low[o])) *
                    math.smoothstep(100, 2200, edge);
                pixels[o * 2] = FloatPacking.float2Half(low[o]);
                pixels[o * 2 + 1] = FloatPacking.float2Half(share);
                if (share > 0.01) {
                    top = Math.max(top, low[o]);
                }
            }
        }
        this._mistParams[2] = top + this._mistParams[1] * 7;
        this._mistMap = new Texture(this.device, {
            name: 'MistMap',
            width: size,
            height: size,
            format: PIXELFORMAT_RG16F,
            mipmaps: false,
            minFilter: FILTER_LINEAR,
            magFilter: FILTER_LINEAR,
            addressU: ADDRESS_CLAMP_TO_EDGE,
            addressV: ADDRESS_CLAMP_TO_EDGE,
            levels: [pixels]
        });
    }

    /**
     * Sets the values the picture is built up with.
     */
    setHistory() {
        const history = this._history[1 - this._historyIndex];
        this._set('uCloudRaw', this._raw.getColorBuffer(0));
        this._set('uCloudRawDepth', this._raw.getColorBuffer(1));
        this._set('uCloudHistory', history.getColorBuffer(0));
        this._set('uCloudHistoryDepth', history.getColorBuffer(1));
        this._set('uCloudPrevious', this._previous.data);

        // settling quickly at first
        this._age = this._reset ? 1 : this._age + 1;
        this._moved[3] = Math.max(1 / this._age, 0.07);
        this._set('uCloudMoved', this._moved);
        this._reset = false;
    }

    /**
     * Remembers where the camera was, for the next frame.
     */
    keepCamera() {
        const component = this.cameraFrame.cameraComponent;
        _view.copy(component.entity.getWorldTransform()).invert();
        _viewProjection.mul2(component.camera.projectionMatrix, _view);
        this._previous.copy(_viewProjection);
        this._moved.fill(0);
    }

    destroy() {
        this.entity.destroy();
        [...this._shapeTargets, ...this._lightTargets, this._shadowTarget].forEach((target) => target.destroy());
        [this.shape, this.light, this.shadow, this._mistMap].forEach((texture) => texture?.destroy());
        super.destroy();
    }
}
