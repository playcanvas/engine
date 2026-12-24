// The settlements of the Splash One demo - fishing villages along the coast, with their harbours and
// farms, and the roads and bridges between them.
//
// Mountains and water look the same at any size, so on their own they give the eye nothing to judge how
// high and how fast it is flying. Things people have built do, as everyone knows how big a house is.
//
// They go where people would have put them. A village needs a sheltered shore with room for houses, and
// likes a river and a mountain behind it, and a road takes whichever way is the least work - around a hill
// rather than over it, and across a strait only where it is narrow. The roads are worked out for the whole
// coast at once: the ways out of every village spread until they meet, and the cheapest of the meetings
// which link them all up are built. How a village is laid out is in villages.mjs, and the shapes everything
// is built from are in buildings.mjs.
//
// The roads and the yards are not geometry. They come as maps, which the shader of the ground draws them
// from, as sharp up close as the ground itself.

import {
    ADDRESS_CLAMP_TO_EDGE,
    BLEND_NORMAL,
    Entity,
    FILTER_LINEAR,
    FILTER_LINEAR_MIPMAP_LINEAR,
    MeshInstance,
    PIXELFORMAT_RGBA8,
    SEMANTIC_POSITION,
    SHADERLANGUAGE_GLSL,
    SHADERLANGUAGE_WGSL,
    ShaderMaterial,
    StandardMaterial,
    Texture,
    math
} from 'playcanvas';

import { applyAtmosphere } from './atmosphere.mjs';
import { Builder, CONCRETE, RED, TIMBER, WHITE, createWallTextures } from './buildings.mjs';
import { SEASON_WINTER } from './seasons.mjs';
import { snowLightGLSL, snowLightWGSL } from './snow.mjs';
import { PointQueue, curveLine, smoothLine } from './rivers.mjs';
import { MAX_VILLAGES, ROAD_REACH, VILLAGE_SIZE } from './terrain-surface.mjs';
import { createTreeShape } from './trees.mjs';
import { VillagePlan } from './villages.mjs';

/**
 * @import { AppBase, Color, GraphicsDevice, Layer, Vec3 } from 'playcanvas'
 * @import { Block, Building, Tree } from './buildings.mjs'
 * @import { Rivers } from './rivers.mjs'
 * @import { Plot } from './villages.mjs'
 */

/**
 * A point of a road.
 *
 * @typedef {object} RoadPoint
 * @property {number} x - The x coordinate.
 * @property {number} z - The z coordinate.
 * @property {number} y - The height of the road.
 * @property {boolean} bridge - Whether the road is on a bridge from here to the next point.
 */

/**
 * An upright cylinder - a tank, a silo, a pole, or a mast.
 *
 * @typedef {object} Cylinder
 * @property {number} x - The x coordinate of its center.
 * @property {number} z - The z coordinate of its center.
 * @property {number} y - The height of its top, above the ground.
 * @property {number} height - Its height.
 * @property {number} radius - Its radius.
 * @property {number[]} color - Its color.
 * @property {number} [tip] - How much higher the middle of its top is.
 * @property {boolean} [absolute] - Whether y is above the sea, rather than above the ground.
 * @property {boolean} [fine] - Whether it is too small to see from afar.
 */

// the distance between the points of the grid the villages and roads are planned on
const PLAN_SPACING = 64;

// how far apart the points of a road are
const ROAD_STEP = 16;

// how much of the level the settlements keep to, as it blends into the next one from there on
const USABLE = 0.83;

// the size of the meshes, and how far away the fine ones - of what is too small to see from afar - show
const MESH_SIZE = 2800;
const FINE_SIZE = 700;
const FINE_RANGE = 2300;

// the size of the cells of the grid to look up what stands on a place
const TAKEN_SIZE = 40;

const ROOFS = [
    [66, 66, 70],
    [84, 82, 82],
    [112, 64, 50]
];
const METAL = [138, 142, 144];

// how high the ground is drawn where it is this high, see Level.ground
const drawn = (/** @type {number} */ h) => (h < 0 ? h * 3 : h) + 1.5 * Math.tanh(h / 3);

/**
 * How far a rectangle reaches from its center in a direction.
 *
 * @param {Plot} plot - The rectangle.
 * @param {number} angle - The direction, in radians.
 * @returns {number} How far.
 */
const extentAlong = (plot, angle) =>
    (Math.abs(Math.cos(plot.yaw - angle)) * plot.length + Math.abs(Math.sin(plot.yaw - angle)) * plot.width) / 2;

/**
 * Whether two rectangles overlap, or are closer than a gap (separating axes).
 *
 * @param {Plot} a - The one.
 * @param {Plot} b - The other one.
 * @param {number} gap - The gap.
 * @returns {boolean} Whether they do.
 */
const overlap = (a, b, gap) => {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const reach = (Math.hypot(a.length, a.width) + Math.hypot(b.length, b.width)) / 2 + gap;
    if (dx * dx + dz * dz > reach * reach) {
        return false;
    }
    for (const angle of [a.yaw, a.yaw + Math.PI / 2, b.yaw, b.yaw + Math.PI / 2]) {
        const apart = Math.abs(dx * Math.cos(angle) + dz * Math.sin(angle));
        if (apart > extentAlong(a, angle) + extentAlong(b, angle) + gap) {
            return false;
        }
    }
    return true;
};

// The mountains shade the buildings as they do the ground, from the map of the landscape, which has the
// height of the ground and how far it is above the shadow of the mountains.
const declarationGLSL = /* glsl */ `
    uniform sampler2D settlementReliefMap;
    uniform vec2 settlementLevel;

    #ifdef WINTER
        ${snowLightGLSL}
    #endif
`;

const ambientGLSL = /* glsl */ `
    vec3 modifyAmbient(vec3 ambient, vec3 worldNormal) {
        return snowAmbient(ambient);
    }

    float getReflectionOcclusion() {
        return 1.0;
    }
`;

const lightGLSL = /* glsl */ `
    float getLightDiffuse(vec3 worldNormal, vec3 viewDir, vec3 lightDirNorm) {
        vec2 relief = textureLod(settlementReliefMap, vPositionW.xz * settlementLevel.x + settlementLevel.y, 0.0).xy;
        float lit = smoothstep(-6.0, 5.0, relief.y + max(vPositionW.y - relief.x, 0.0));
        return max(dot(worldNormal, -lightDirNorm), 0.0) * lit * cloudShadow(vPositionW);
    }
`;

const declarationWGSL = /* wgsl */ `
    var settlementReliefMap: texture_2d<f32>;
    var settlementReliefMapSampler: sampler;
    uniform settlementLevel: vec2f;

    #ifdef WINTER
        ${snowLightWGSL}
    #endif
`;

const ambientWGSL = /* wgsl */ `
    fn modifyAmbient(ambient: vec3f, worldNormal: vec3f) -> vec3f {
        return snowAmbient(ambient);
    }

    fn getReflectionOcclusion() -> f32 {
        return 1.0;
    }
`;

const lightWGSL = /* wgsl */ `
    fn getLightDiffuse(worldNormal: vec3f, viewDir: vec3f, lightDirNorm: vec3f) -> f32 {
        let uv = vPositionW.xz * uniform.settlementLevel.x + uniform.settlementLevel.y;
        let relief = textureSampleLevel(settlementReliefMap, settlementReliefMapSampler, uv, 0.0).xy;
        let lit = smoothstep(-6.0, 5.0, relief.y + max(vPositionW.y - relief.x, 0.0));
        return max(dot(worldNormal, -lightDirNorm), 0.0) * lit * cloudShadow(vPositionW);
    }
`;

// The shadows of the buildings are the buildings themselves, flattened onto the ground along the light of
// the sun. Every triangle that faces the sun still faces up once flattened, and every one that faces away
// is turned over and culled, so the shadow of each building is only drawn once.
const shadowVertexGLSL = /* glsl */ `
    attribute vec3 vertex_position;

    uniform mat4 matrix_viewProjection;
    uniform vec3 view_position;
    uniform sampler2D settlementReliefMap;
    uniform vec2 settlementLevel;

    // the direction towards the sun, and how dark the shadows are
    uniform vec4 uSun;

    varying float vAmount;
    varying float vLand;

    // the height of the ground, and how far it is above the shadow of the mountains
    vec2 settlementGround(vec2 p) {
        vec2 relief = textureLod(settlementReliefMap, p * settlementLevel.x + settlementLevel.y, 0.0).xy;
        return vec2(max(relief.x + 1.5 * tanh(relief.x / 3.0), 0.0), relief.y);
    }

    void main(void) {
        // where the light that just passes this point meets the ground, halving the way it is on
        vec3 top = vertex_position;
        float fall = max(uSun.y, 0.12);
        float near = 0.0;
        float far = min(top.y, 45.0) / fall;
        float above = top.y - settlementGround(top.xz).x;
        float below = -1.0;
        if (above > 0.0) {
            for (int i = 0; i < 7; i++) {
                float middle = (near + far) * 0.5;
                float clearance = top.y - middle * fall - settlementGround(top.xz - uSun.xz * middle).x;
                if (clearance > 0.0) {
                    near = middle;
                    above = clearance;
                } else {
                    far = middle;
                    below = clearance;
                }
            }
            near = mix(near, far, above / max(above - below, 0.001));
        }
        vec2 p = top.xz - uSun.xz * near;
        vec2 relief = settlementGround(p);
        float ground = relief.x;

        // drawn a little closer than the ground it is on, more so further away, where that is drawn coarser
        vec3 world = vec3(p.x, ground + 0.1, p.y);
        vec3 toCamera = view_position - world;
        float dist = length(toCamera);
        world += toCamera * min(0.004 + 0.4 / dist, 0.5);
        vAmount = uSun.w * smoothstep(-6.0, 5.0, relief.y) * exp(-dist / 7000.0);
        vLand = smoothstep(0.0, 3.0, ground);
        gl_Position = matrix_viewProjection * vec4(world, 1.0);
    }
`;

const shadowFragmentGLSL = /* glsl */ `
    varying float vAmount;
    varying float vLand;

    // the color of the shadows
    uniform vec3 uShade;

    void main(void) {
        gl_FragColor = vec4(uShade * vLand, vAmount);
    }
`;

const shadowVertexWGSL = /* wgsl */ `
    attribute vertex_position: vec3f;

    uniform matrix_viewProjection: mat4x4f;
    uniform view_position: vec3f;
    var settlementReliefMap: texture_2d<f32>;
    var settlementReliefMapSampler: sampler;
    uniform settlementLevel: vec2f;

    // the direction towards the sun, and how dark the shadows are
    uniform uSun: vec4f;

    varying vAmount: f32;
    varying vLand: f32;

    // the height of the ground, and how far it is above the shadow of the mountains
    fn settlementGround(p: vec2f) -> vec2f {
        let relief = textureSampleLevel(settlementReliefMap, settlementReliefMapSampler, p * uniform.settlementLevel.x + uniform.settlementLevel.y, 0.0).xy;
        return vec2f(max(relief.x + 1.5 * tanh(relief.x / 3.0), 0.0), relief.y);
    }

    @vertex
    fn vertexMain(input: VertexInput) -> VertexOutput {
        var output: VertexOutput;

        // where the light that just passes this point meets the ground, halving the way it is on
        let top: vec3f = input.vertex_position;
        let fall = max(uniform.uSun.y, 0.12);
        var near = 0.0;
        var far = min(top.y, 45.0) / fall;
        var above = top.y - settlementGround(top.xz).x;
        var below = -1.0;
        if (above > 0.0) {
            for (var i: i32 = 0; i < 7; i = i + 1) {
                let middle = (near + far) * 0.5;
                let clearance = top.y - middle * fall - settlementGround(top.xz - uniform.uSun.xz * middle).x;
                if (clearance > 0.0) {
                    near = middle;
                    above = clearance;
                } else {
                    far = middle;
                    below = clearance;
                }
            }
            near = mix(near, far, above / max(above - below, 0.001));
        }
        let p = top.xz - uniform.uSun.xz * near;
        let relief = settlementGround(p);
        let ground = relief.x;

        // drawn a little closer than the ground it is on, more so further away, where that is drawn coarser
        var world = vec3f(p.x, ground + 0.1, p.y);
        let toCamera = uniform.view_position - world;
        let dist = length(toCamera);
        world = world + toCamera * min(0.004 + 0.4 / dist, 0.5);
        output.vAmount = uniform.uSun.w * smoothstep(-6.0, 5.0, relief.y) * exp(-dist / 7000.0);
        output.vLand = smoothstep(0.0, 3.0, ground);
        output.position = uniform.matrix_viewProjection * vec4f(world, 1.0);
        return output;
    }
`;

const shadowFragmentWGSL = /* wgsl */ `
    varying vAmount: f32;
    varying vLand: f32;

    // the color of the shadows
    uniform uShade: vec3f;

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        output.color = vec4f(uniform.uShade * input.vLand, input.vAmount);
        return output;
    }
`;

// The walls have paint on them only where their texture says so. In winter there is snow on everything that
// faces up, in patches where little of it has stayed, which the alpha of the vertex colors tells.
const diffuseGLSL = /* glsl */ `
    #ifdef WINTER
        uniform sampler2D settlementNoiseMap;
    #endif

    void getAlbedo() {
        vec4 wall = texture2D({STD_DIFFUSE_TEXTURE_NAME}, {STD_DIFFUSE_TEXTURE_UV});
        dAlbedo = wall.rgb * mix(vec3(1.0), vVertexColor.rgb, wall.a);
        #ifdef WINTER
        vec4 patches = texture2D(settlementNoiseMap, vPositionW.xz / 94.0) * 0.6 + texture2D(settlementNoiseMap, vPositionW.zx / 38.0) * 0.4;
        float snow = smoothstep(0.35, 0.6, normalize(vNormalW).y) * smoothstep(-0.06, 0.06, vVertexColor.a - patches.r * 1.1);
        snowTinted = mix(vec3(1.0), snow_tint, snow);
        dAlbedo = mix(dAlbedo, mix(vec3(0.62, 0.66, 0.72), vec3(0.8, 0.82, 0.85), patches.g), snow) * snowTinted;
        #endif
    }
`;

const diffuseWGSL = /* wgsl */ `
    #ifdef WINTER
        var settlementNoiseMap: texture_2d<f32>;
        var settlementNoiseMapSampler: sampler;
    #endif

    fn getAlbedo() {
        let wall = textureSample({STD_DIFFUSE_TEXTURE_NAME}, {STD_DIFFUSE_TEXTURE_NAME}Sampler, {STD_DIFFUSE_TEXTURE_UV});
        dAlbedo = wall.rgb * mix(vec3f(1.0), vVertexColor.rgb, wall.a);
        #ifdef WINTER
        let patches = textureSample(settlementNoiseMap, settlementNoiseMapSampler, vPositionW.xz / 94.0) * 0.6 +
                      textureSample(settlementNoiseMap, settlementNoiseMapSampler, vPositionW.zx / 38.0) * 0.4;
        let snow = smoothstep(0.35, 0.6, normalize(vNormalW).y) * smoothstep(-0.06, 0.06, vVertexColor.a - patches.r * 1.1);
        snowTinted = mix(vec3f(1.0), uniform.snow_tint, vec3f(snow));
        dAlbedo = mix(dAlbedo, mix(vec3f(0.62, 0.66, 0.72), vec3f(0.8, 0.82, 0.85), vec3f(patches.g)), vec3f(snow)) * snowTinted;
        #endif
    }
`;

/**
 * Has the mountains shade a material as they do the ground.
 *
 * @param {StandardMaterial} material - The material.
 * @param {{ relief: Texture, transform: number[] }} level - The level of the terrain.
 * @param {boolean} winter - Whether there is snow on it.
 */
export const applyMountainShade = (material, level, winter) => {
    const glsl = material.getShaderChunks(SHADERLANGUAGE_GLSL);
    glsl.set('litUserDeclarationPS', declarationGLSL);
    glsl.set('lightDiffuseLambertPS', lightGLSL);
    const wgsl = material.getShaderChunks(SHADERLANGUAGE_WGSL);
    wgsl.set('litUserDeclarationPS', declarationWGSL);
    wgsl.set('lightDiffuseLambertPS', lightWGSL);
    if (winter) {
        glsl.set('ambientModifierPS', ambientGLSL);
        wgsl.set('ambientModifierPS', ambientWGSL);
        material.setDefine('WINTER', true);
    }
    material.setParameter('settlementReliefMap', level.relief);
    material.setParameter('settlementLevel', level.transform);
};

const _sun = new Float32Array(4);
const _shade = new Float32Array(3);

// how much stronger the light of the sky is over snow, which reflects it back
const SNOW_FILL = [1.55, 1.42, 1.22];

export class Settlements {
    /** @type {VillagePlan[]} */
    villages = [];

    /** @type {RoadPoint[][]} */
    roads = [];

    /** @type {Building[]} */
    buildings = [];

    /**
     * The lamps along the streets.
     *
     * @type {{ x: number, z: number }[]}
     */
    lamps = [];

    /** @type {Block[]} */
    blocks = [];

    /** @type {Cylinder[]} */
    cylinders = [];

    /** @type {Tree[]} */
    trees = [];

    /**
     * What stands where - the buildings, and the ground that is taken by something else - by the cells of a grid.
     *
     * @type {Map<number, { plot: Plot, building: boolean }[]>}
     */
    _taken = new Map();

    /**
     * Plans the settlements, and levels the ground under them.
     *
     * @param {import('./landscape.mjs').LandscapeLevel} landscape - The finest level of the landscape.
     * @param {{ x: number, z: number }[]} sites - The sites of the enemy bases, which they stay clear of.
     * @param {Rivers} rivers - The rivers.
     * @param {number} seed - The seed.
     * @param {string} season - The season, one of the SEASON_ constants.
     */
    constructor(landscape, sites, rivers, seed, season) {
        this.season = season;
        this.winter = season === SEASON_WINTER;
        this.landscape = landscape;
        this.sites = sites;
        this.rivers = rivers;

        let state = (seed * 7919 + 12345) % 233280;
        this.random = () => {
            state = (state * 9301 + 49297) % 233280;
            return state / 233280;
        };

        // the heights on the grid it is all planned on
        this._stride = Math.round(PLAN_SPACING / landscape.spacing);
        this._size = (landscape.count - 1) / this._stride + 1;
        const plan = new Float32Array(this._size * this._size);
        for (let j = 0, o = 0; j < this._size; j++) {
            for (let i = 0; i < this._size; i++, o++) {
                plan[o] = landscape.heights[(j * landscape.count + i) * this._stride];
            }
        }
        this._plan = plan;

        this._findVillages();
        this._linkVillages();
        this._drawRoads();
        this.villages.forEach((village) => village.build());
        this._addFarms();
        this.roads.forEach((road) => {
            if (road.length > 30) {
                this.addPoles(road, 4);
            }
        });
    }

    destroy() {
        this.entity?.destroy();
        this.shadows?.destroy();
        this.material?.destroy();
        this._shadowMaterial?.destroy();
        this._textures?.walls.destroy();
        this._textures?.lights.destroy();
    }

    /**
     * The height of the land at a point.
     *
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @returns {number} The height.
     */
    heightAt(x, z) {
        const { heights, count, spacing, extent } = this.landscape;
        const u = math.clamp((x + extent) / spacing, 0, count - 1.001);
        const v = math.clamp((z + extent) / spacing, 0, count - 1.001);
        const i = Math.floor(u);
        const j = Math.floor(v);
        const o = j * count + i;
        const a = math.lerp(heights[o], heights[o + 1], u - i);
        const b = math.lerp(heights[o + count], heights[o + count + 1], u - i);
        return math.lerp(a, b, v - j);
    }

    /**
     * Picks the places for the villages - by the water, with room for houses, the better the more sheltered
     * the shore, the higher the mountains behind it, and the closer a river - far enough from each other
     * and from the enemy bases.
     *
     * @private
     */
    _findVillages() {
        const size = this._size;
        const plan = this._plan;
        const { extent } = this.landscape;
        const margin = Math.ceil((size * (1 - USABLE)) / 2);

        // the ground that can be built on
        const room = new Uint8Array(size * size);
        for (let j = 1; j < size - 1; j++) {
            for (let i = 1; i < size - 1; i++) {
                const o = j * size + i;
                const h = plan[o];
                const uneven = Math.max(
                    Math.abs(plan[o - 1] - h),
                    Math.abs(plan[o + 1] - h),
                    Math.abs(plan[o - size] - h),
                    Math.abs(plan[o + size] - h)
                );
                room[o] = h > 2.5 && h < 60 && uneven < 14 ? 1 : 0;
            }
        }

        const candidates = [];
        for (let j = margin; j < size - margin; j++) {
            for (let i = margin; i < size - margin; i++) {
                const o = j * size + i;
                if (!room[o] || plan[o] > 24) {
                    continue;
                }
                let houses = 0;
                let water = 0;
                let shore = false;
                for (let v = -5; v <= 5; v++) {
                    for (let u = -5; u <= 5; u++) {
                        const at = o + v * size + u;
                        const d = u * u + v * v;
                        if (d <= 27) {
                            houses += room[at];
                            water += plan[at] < -2 ? 1 : 0;
                            shore ||= d <= 4 && plan[at] < -2;
                        }
                    }
                }
                if (!shore || houses < 15 || water < 9) {
                    continue;
                }

                // the mountains around it, and the land that keeps the sea out
                let peak = 0;
                let land = 0;
                for (let k = 0; k < 32; k++) {
                    const a = (k / 16) * Math.PI * 2;
                    const d = k < 16 ? 11 : 18;
                    const h =
                        plan[
                            math.clamp(j + Math.round(Math.sin(a) * d), 0, size - 1) * size +
                                math.clamp(i + Math.round(Math.cos(a) * d), 0, size - 1)
                        ];
                    peak = Math.max(peak, h);
                    land += h > 0 ? 1 : 0;
                }
                const x = i * PLAN_SPACING - extent;
                const z = j * PLAN_SPACING - extent;
                let stream = 0;
                for (const [dx, dz] of [
                    [0, 0],
                    [110, 0],
                    [-110, 0],
                    [0, 110],
                    [0, -110]
                ]) {
                    const river = this.rivers.at(x + dx, z + dz);
                    stream = Math.max(stream, river && river.half > 4 ? 1 : 0);
                }
                const score =
                    Math.min(houses, 44) * 0.8 +
                    Math.min(water, 20) +
                    Math.min(peak / 420, 1) * 34 +
                    (land / 32) * 12 +
                    stream * 16 +
                    this.random() * 18;
                candidates.push({ x, z, houses, score });
            }
        }

        candidates.sort((a, b) => b.score - a.score);
        for (const { x, z, houses } of candidates) {
            const near = (list, distance) => list.some((other) => Math.hypot(other.x - x, other.z - z) < distance);
            if (!near(this.villages, 1500) && !near(this.sites, 850)) {
                // a few of them have grown into small towns, and others are only a handful of houses
                const radius = math.clamp(70 + houses * 3.2 + (this.random() - 0.5) * 110, 90, 265);
                const village = new VillagePlan(this, x, z, radius);
                village.layStreets();
                if (village.streets.length > 0) {
                    this.villages.push(village);
                }
                if (this.villages.length === MAX_VILLAGES) {
                    break;
                }
            }
        }
    }

    /**
     * Works out the roads that link up the villages.
     *
     * @private
     */
    _linkVillages() {
        const size = this._size;
        const plan = this._plan;
        const { extent } = this.landscape;
        const total = size * size;
        const reach = extent * USABLE;

        // what it takes to build across every point, on top of the climb
        const effort = new Float32Array(total);
        for (let j = 0, o = 0; j < size; j++) {
            for (let i = 0; i < size; i++, o++) {
                const x = i * PLAN_SPACING - extent;
                const z = j * PLAN_SPACING - extent;
                const h = plan[o];
                if (Math.max(Math.abs(x), Math.abs(z)) > reach || h > 260) {
                    effort[o] = Infinity;
                } else if (h < 1.5) {
                    // a causeway, or a bridge
                    effort[o] = h > -5 ? 9 : 17;
                } else {
                    effort[o] = 1 + Math.max(h - 40, 0) / 45;
                    if (this.sites.some((site) => Math.hypot(site.x - x, site.z - z) < 230)) {
                        effort[o] += 12;
                    }

                    // rather along a river at a distance than right beside it, and over it only once
                    const river = this.rivers.at(x, z);
                    if (river) {
                        effort[o] += river.edge < 30 ? 5 : 1;
                    }
                }
            }
        }

        // the ways out of all of the villages at once, each point reached from the nearest one (Dijkstra)
        const cost = new Float32Array(total).fill(Infinity);
        const from = new Int32Array(total).fill(-1);
        const origin = new Int16Array(total).fill(-1);
        const done = new Uint8Array(total);
        const queue = new PointQueue();
        const step = (a, b, length) => {
            const climb = (Math.max(plan[b], 2) - Math.max(plan[a], 2)) / length;
            return length * ((effort[a] + effort[b]) * 0.5 + climb * climb * 130);
        };

        this.villages.forEach(({ front: { x, z } }, v) => {
            const o = Math.round((z + extent) / PLAN_SPACING) * size + Math.round((x + extent) / PLAN_SPACING);
            cost[o] = 0;
            origin[o] = v;
            queue.push(0, o);
        });

        // where the ways out of two villages meet, at the least cost for the two of them
        /** @type {Map<number, { a: number, b: number, cost: number }>} */
        const meetings = new Map();
        const neighbors = [1, -1, size, -size, size + 1, size - 1, -size + 1, -size - 1];
        while (!queue.empty) {
            const o = queue.pop();
            if (done[o]) {
                continue;
            }
            done[o] = 1;
            for (let k = 0; k < 8; k++) {
                const n = o + neighbors[k];
                if (n < 0 || n >= total || effort[n] === Infinity) {
                    continue;
                }
                const c = cost[o] + step(o, n, k < 4 ? PLAN_SPACING : PLAN_SPACING * Math.SQRT2);
                if (done[n]) {
                    if (origin[n] !== origin[o]) {
                        const key = Math.min(origin[n], origin[o]) * 1000 + Math.max(origin[n], origin[o]);
                        const sum = c + cost[n];
                        if (!meetings.has(key) || /** @type {{ cost: number }} */ (meetings.get(key)).cost > sum) {
                            meetings.set(key, { a: o, b: n, cost: sum });
                        }
                    }
                } else if (c < cost[n]) {
                    cost[n] = c;
                    from[n] = o;
                    origin[n] = origin[o];
                    queue.push(c, n);
                }
            }
        }

        // the cheapest ones, as long as they link up villages that are not linked yet (Kruskal)
        const group = this.villages.map((_, i) => i);
        const used = new Uint8Array(total);
        const links = [...meetings.values()].sort((a, b) => a.cost - b.cost);
        for (const link of links) {
            const ga = group[origin[link.a]];
            const gb = group[origin[link.b]];
            if (ga === gb || link.cost > 13000) {
                continue;
            }
            group.forEach((g, i) => {
                group[i] = g === gb ? ga : g;
            });

            // the way from one village to the other, without the parts that are already there
            const way = [];
            for (let o = link.a; o >= 0; o = from[o]) {
                way.unshift(o);
            }
            for (let o = link.b; o >= 0; o = from[o]) {
                way.push(o);
            }
            let piece = [way[0]];
            for (let k = 1; k < way.length; k++) {
                const there = used[way[k]];
                if (!there || !used[way[k - 1]]) {
                    piece.push(way[k]);
                }
                if ((there || k === way.length - 1) && piece.length > 1) {
                    const line = piece.map((o) => ({
                        x: (o % size) * PLAN_SPACING - extent,
                        z: Math.floor(o / size) * PLAN_SPACING - extent
                    }));

                    // from where it meets the streets of the village
                    while (line.length > 1 && this._nearStreet(line[1])) {
                        line.shift();
                    }
                    while (line.length > 1 && this._nearStreet(line[line.length - 2])) {
                        line.pop();
                    }
                    if (line.length > 1) {
                        this.addRoad(line, 150);
                    }
                }
                if (there) {
                    piece = [way[k]];
                }
            }
            for (const o of way) {
                used[o] = 1;
            }
        }
    }

    /**
     * Whether a point is among the streets of a village.
     *
     * @param {{ x: number, z: number }} point - The point.
     * @returns {boolean} Whether it is.
     * @private
     */
    _nearStreet({ x, z }) {
        return this.villages.some(
            (village) =>
                Math.hypot(village.x - x, village.z - z) < VILLAGE_SIZE &&
                village.streets.some((street) => street.some((point) => Math.hypot(point.x - x, point.z - z) < 80))
        );
    }

    /**
     * Builds a road along a rough line, smoothing out its corners.
     *
     * @param {{ x: number, z: number }[]} line - The line.
     * @param {number} snap - How far away from its ends to look for a road for them to join.
     * @returns {RoadPoint[]} The road.
     */
    addRoad(line, snap) {
        const ends = [line[0], line[line.length - 1]].map((end) => {
            let best = end;
            let nearest = snap;
            for (const road of this.roads) {
                for (const point of road) {
                    const d = Math.hypot(point.x - end.x, point.z - end.z);
                    if (d < nearest && !point.bridge) {
                        nearest = d;
                        best = point;
                    }
                }
            }
            return { x: best.x, z: best.z };
        });
        const points = line.map(({ x, z }) => ({ x, z }));
        points[0] = ends[0];
        points[points.length - 1] = ends[1];
        smoothLine(points, 5);
        const curve = curveLine(points, ROAD_STEP);

        // where it runs along a river, it keeps to the bank
        for (let round = 0; round < 3; round++) {
            for (let i = 1; i < curve.length - 1; i++) {
                const river = this.rivers.at(curve[i].x, curve[i].z);
                if (river && river.edge < 26) {
                    const dx = curve[i + 1].x - curve[i - 1].x;
                    const dz = curve[i + 1].z - curve[i - 1].z;
                    const away = 1 / Math.max(Math.hypot(river.x, river.z), 1);
                    const across = (Math.abs(dx * river.x + dz * river.z) * away) / Math.max(Math.hypot(dx, dz), 1e-3);
                    const push = (26 - river.edge) * Math.max(1 - across * 1.4, 0) * 0.7;
                    curve[i].x -= river.x * away * push;
                    curve[i].z -= river.z * away * push;
                }
            }
            smoothLine(curve, 1);
        }

        const road = curve.map(({ x, z }) => ({ x, z, y: 0, bridge: false }));
        this._gradeRoad(road);
        this.roads.push(road);
        return road;
    }

    /**
     * Works out the height of a road, and which parts of it are bridges.
     *
     * @param {RoadPoint[]} road - The road.
     * @private
     */
    _gradeRoad(road) {
        const ground = road.map(({ x, z }) => this.heightAt(x, z));
        const streams = road.map(({ x, z }) => {
            const river = this.rivers.at(x, z);
            return river && river.edge < 17 ? river : null;
        });

        // rivers and wide water are bridged, and anything narrower filled in
        for (let i = 1; i < road.length; i++) {
            if (ground[i] < 1.5 || streams[i]) {
                let end = i;
                while (end + 1 < road.length && (ground[end + 1] < 1.5 || streams[end + 1])) {
                    end++;
                }
                const deepest = Math.min(...ground.slice(i, end + 1));
                const crosses = streams.slice(i, end + 1).some((river) => river && river.edge < 2);
                if (end + 1 < road.length && (crosses || (end - i > 2 && deepest < -2))) {
                    for (let k = i - 1; k <= end; k++) {
                        road[k].bridge = true;
                    }
                }
                i = end;
            }
        }

        road.forEach((point, i) => {
            const river = streams[i];
            point.y = Math.max(ground[i], 3, river ? river.y + 4 : 0);
        });
        for (let round = 0; round < 8; round++) {
            let previous = road[0].y;
            for (let i = 1; i < road.length - 1; i++) {
                const y = road[i].y;
                road[i].y = y * 0.5 + (previous + road[i + 1].y) * 0.25;
                previous = y;
            }
        }

        // the bridges rise in the middle, for the boats to pass under
        for (let i = 0; i < road.length; i++) {
            if (road[i].bridge) {
                let end = i;
                while (road[end].bridge) {
                    end++;
                }
                const span = end - i;
                const start = road[i].y;
                const small = streams.slice(i, end + 1).some((river) => river && river.edge < 2);
                const rise = small ? 0.8 : math.clamp(span * ROAD_STEP * 0.045, 3, 16);
                for (let k = 0; k < span; k++) {
                    const t = k / span;
                    road[i + k].y = math.lerp(start, road[end].y, t) + Math.sin(t * Math.PI) ** 1.5 * rise;
                }
                for (let k = 0; k < span; k++) {
                    const a = road[i + k];
                    const b = road[i + k + 1];
                    const y = drawn(a.y) - 0.15;
                    const climb = drawn(b.y) - drawn(a.y);
                    const yaw = Math.atan2(b.z - a.z, b.x - a.x);
                    const length = Math.hypot(b.x - a.x, b.z - a.z) + 0.6;
                    const middle = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, yaw, length, rise: climb };
                    this.blocks.push({ ...middle, y, width: 9, height: 1.6, color: CONCRETE });
                    this.blocks.push({
                        ...middle,
                        y: y + 0.05,
                        width: 6.6,
                        height: 0.05,
                        color: [96, 96, 98],
                        snow: 0.35
                    });
                    for (const side of [1, -1]) {
                        const x = middle.x - Math.sin(yaw) * side * 4.3;
                        const z = middle.z + Math.cos(yaw) * side * 4.3;
                        this.blocks.push({
                            ...middle,
                            x,
                            z,
                            y: y + 1.1,
                            width: 0.16,
                            height: 0.35,
                            color: [172, 174, 174],
                            fine: true
                        });
                        this.blocks.push({
                            ...middle,
                            x,
                            z,
                            y: y + 1.1,
                            length: 0.2,
                            width: 0.2,
                            height: 1.1,
                            rise: 0,
                            color: [172, 174, 174],
                            fine: true
                        });
                    }
                    if (small ? k === 1 || k === span - 1 : k % 2 === 1) {
                        this.blocks.push({
                            x: a.x,
                            z: a.z,
                            yaw,
                            y: y - 1,
                            length: 1.6,
                            width: 6,
                            height: small ? 9 : a.y + 9,
                            color: CONCRETE
                        });
                    }
                }
                i = end;
            }
        }
    }

    /**
     * Adds the poles of a power line along a road.
     *
     * @param {RoadPoint[]} road - The road.
     * @param {number} every - How many points of the road apart they are.
     * @param {boolean} [lit] - Whether there are lamps on them.
     */
    addPoles(road, every, lit = false) {
        for (let i = 1; i < road.length - 1; i += every) {
            const { x, z, bridge } = road[i];
            const yaw = Math.atan2(road[i + 1].z - z, road[i + 1].x - x);
            const px = x - Math.sin(yaw) * 5.6;
            const pz = z + Math.cos(yaw) * 5.6;
            if (!bridge && this.fits({ x: px, z: pz, yaw, length: 1, width: 1 }, 0.5, false)) {
                this.cylinders.push({
                    x: px,
                    z: pz,
                    y: 8.5,
                    height: 9.5,
                    radius: 0.14,
                    color: [104, 88, 70],
                    fine: true
                });
                this.blocks.push({
                    x: px,
                    z: pz,
                    yaw,
                    y: 8,
                    length: 0.16,
                    width: 2.2,
                    height: 0.16,
                    color: [104, 88, 70],
                    ground: true,
                    fine: true
                });
                if (lit) {
                    this.lamps.push({ x: x + (px - x) * 0.7, z: z + (pz - z) * 0.7 });
                }
            }
        }
    }

    /**
     * Levels the ground of a rectangle, out to where it was before a little further out.
     *
     * @param {Plot} plot - The rectangle.
     * @param {number} y - The height to level it to.
     * @param {number} [blend] - How far out it takes to get back to where the ground was.
     */
    levelGround(plot, y, blend = 22) {
        const { heights, count, spacing, extent } = this.landscape;
        const c = Math.cos(plot.yaw);
        const s = Math.sin(plot.yaw);
        const reach = Math.hypot(plot.length, plot.width) / 2 + blend;
        const i0 = Math.max(Math.ceil((plot.x - reach + extent) / spacing), 0);
        const i1 = Math.min(Math.floor((plot.x + reach + extent) / spacing), count - 1);
        const j0 = Math.max(Math.ceil((plot.z - reach + extent) / spacing), 0);
        const j1 = Math.min(Math.floor((plot.z + reach + extent) / spacing), count - 1);
        for (let j = j0; j <= j1; j++) {
            for (let i = i0; i <= i1; i++) {
                const dx = i * spacing - extent - plot.x;
                const dz = j * spacing - extent - plot.z;
                const along = Math.max(Math.abs(dx * c + dz * s) - plot.length / 2, 0);
                const across = Math.max(Math.abs(dz * c - dx * s) - plot.width / 2, 0);
                const o = j * count + i;
                if (heights[o] > -1.5) {
                    heights[o] = math.lerp(y, heights[o], math.smoothstep(0, blend, Math.hypot(along, across)));
                }
            }
        }
    }

    /**
     * Works out the way to the nearest road from every point near one, and levels the ground under them.
     *
     * @private
     */
    _drawRoads() {
        const { heights, count, spacing, extent } = this.landscape;
        const total = count * count;
        const distance = new Float32Array(total).fill(ROAD_REACH * 2);
        const wayX = new Float32Array(total);
        const wayZ = new Float32Array(total);
        const level = new Float32Array(total);
        const reach = ROAD_REACH + spacing;

        for (const road of this.roads) {
            for (let k = 0; k < road.length - 1; k++) {
                const a = road[k];
                const b = road[k + 1];
                if (a.bridge) {
                    continue;
                }
                const ex = b.x - a.x;
                const ez = b.z - a.z;
                const scale = 1 / Math.max(ex * ex + ez * ez, 1e-6);
                const i0 = Math.max(Math.ceil((Math.min(a.x, b.x) - reach + extent) / spacing), 0);
                const i1 = Math.min(Math.floor((Math.max(a.x, b.x) + reach + extent) / spacing), count - 1);
                const j0 = Math.max(Math.ceil((Math.min(a.z, b.z) - reach + extent) / spacing), 0);
                const j1 = Math.min(Math.floor((Math.max(a.z, b.z) + reach + extent) / spacing), count - 1);
                for (let j = j0; j <= j1; j++) {
                    for (let i = i0; i <= i1; i++) {
                        const x = i * spacing - extent;
                        const z = j * spacing - extent;
                        const t = math.clamp(((x - a.x) * ex + (z - a.z) * ez) * scale, 0, 1);
                        const dx = a.x + ex * t - x;
                        const dz = a.z + ez * t - z;
                        const d = Math.hypot(dx, dz);
                        const o = j * count + i;
                        if (d < distance[o]) {
                            distance[o] = d;
                            wayX[o] = dx;
                            wayZ[o] = dz;
                            level[o] = math.lerp(a.y, b.y, t);
                        }
                    }
                }
            }
        }

        // the ground is leveled across the width of the road, and slopes back to where it was, but the rivers
        // are left as they are
        for (let j = 0, o = 0; j < count; j++) {
            for (let i = 0; i < count; i++, o++) {
                if (distance[o] < spacing * 1.6 && heights[o] > -6) {
                    const river = this.rivers.at(i * spacing - extent, j * spacing - extent);
                    const dry = river ? math.smoothstep(spacing * 0.5, spacing * 1.4, river.edge) : 1;
                    const amount = 1 - math.smoothstep(spacing * 0.5, spacing * 1.6, distance[o]);
                    heights[o] = math.lerp(heights[o], level[o] - 0.2, amount * dry);
                }
            }
        }
        this._roadMap = { distance, wayX, wayZ };
    }

    /**
     * Whether a rectangle is clear of the roads there are, before they are drawn.
     *
     * @param {Plot} plot - The rectangle.
     * @param {number} gap - How far it has to be from them.
     * @returns {boolean} Whether it is.
     */
    clearOfRoads(plot, gap) {
        const c = Math.cos(plot.yaw);
        const s = Math.sin(plot.yaw);
        return !this.roads.some((road) =>
            road.some(({ x, z }) => {
                const dx = x - plot.x;
                const dz = z - plot.z;
                return (
                    Math.abs(dx * c + dz * s) < plot.length / 2 + gap &&
                    Math.abs(dz * c - dx * s) < plot.width / 2 + gap
                );
            })
        );
    }

    /**
     * Goes through everything there is around a rectangle.
     *
     * @param {Plot} plot - The rectangle.
     * @param {number} gap - How far around it to look.
     * @param {(entry: { plot: Plot, building: boolean }[]) => boolean} visit - Called with what is in one cell of the
     * grid after another, until it returns true.
     * @returns {boolean} Whether it did.
     * @private
     */
    _around({ x, z, length, width }, gap, visit) {
        const reach = Math.hypot(length, width) / 2 + gap;
        for (let j = Math.floor((z - reach) / TAKEN_SIZE); j <= Math.floor((z + reach) / TAKEN_SIZE); j++) {
            for (let i = Math.floor((x - reach) / TAKEN_SIZE); i <= Math.floor((x + reach) / TAKEN_SIZE); i++) {
                const key = j * 4096 + i;
                let cell = this._taken.get(key);
                if (!cell) {
                    cell = [];
                    this._taken.set(key, cell);
                }
                if (visit(cell)) {
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * Whether nothing stands on a rectangle yet.
     *
     * @param {Plot} plot - The rectangle.
     * @param {number} gap - How far it has to be from anything else.
     * @returns {boolean} Whether it is free.
     */
    isFree(plot, gap) {
        return !this._around(plot, gap, (cell) => cell.some((other) => overlap(plot, other.plot, gap)));
    }

    /**
     * Keeps a rectangle clear of anything else.
     *
     * @param {Plot} plot - The rectangle.
     * @param {boolean} [building] - Whether there is a building on it.
     */
    reserve(plot, building = false) {
        this._around(plot, 0, (cell) => {
            cell.push({ plot, building });
            return false;
        });
    }

    /**
     * Whether something fits - on dry, even ground, clear of the roads, the rivers and everything else.
     *
     * @param {Plot} plot - The ground it takes.
     * @param {number} gap - How far it has to be from the buildings.
     * @param {boolean} [free] - Whether it has to be clear of the plots of others as well.
     * @returns {boolean} Whether it does.
     */
    fits(plot, gap, free = true) {
        const { count, spacing, extent } = this.landscape;
        const { x, z, yaw, length, width } = plot;
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        let low = Infinity;
        let high = -Infinity;
        for (const [along, across] of [
            [0.5, 0.5],
            [0.5, -0.5],
            [-0.5, -0.5],
            [-0.5, 0.5]
        ]) {
            const h = this.heightAt(
                x + c * along * length - s * across * width,
                z + s * along * length + c * across * width
            );
            low = Math.min(low, h);
            high = Math.max(high, h);
        }
        if (low < 1.2 || high > 95 || high - low > 1.2 + Math.hypot(length, width) * 0.2) {
            return false;
        }
        const i = math.clamp(Math.round((x + extent) / spacing), 0, count - 1);
        const j = math.clamp(Math.round((z + extent) / spacing), 0, count - 1);
        const o = j * count + i;
        const { wayX, wayZ, distance } = this._roadMap;
        if (distance[o] < ROAD_REACH) {
            const dx = i * spacing - extent + wayX[o] - x;
            const dz = j * spacing - extent + wayZ[o] - z;
            if (Math.hypot(dx, dz) < extentAlong(plot, Math.atan2(dz, dx)) + 4.2) {
                return false;
            }
        }
        const river = this.rivers.at(x, z);
        if (river && river.edge < extentAlong(plot, Math.atan2(river.z, river.x)) + 5) {
            return false;
        }
        return !this._around(plot, gap, (cell) =>
            cell.some((other) => (free || other.building) && overlap(plot, other.plot, gap))
        );
    }

    /**
     * Adds a building.
     *
     * @param {Building} building - The building.
     */
    addBuilding(building) {
        this.buildings.push(building);
        this.reserve(building, true);
    }

    /**
     * Adds the farms along the roads between the villages - a house, a barn, and maybe a silo.
     *
     * @private
     */
    _addFarms() {
        const { random } = this;
        for (const road of this.roads) {
            for (let i = 4; i < road.length - 4; i += 5) {
                const { x, z, bridge } = road[i];
                const inVillage = this.villages.some(
                    (village) => Math.hypot(village.x - x, village.z - z) < village.radius + 160
                );
                if (bridge || inVillage || random() > 0.4) {
                    continue;
                }
                const next = road[i + 1];
                const along = Math.atan2(next.z - z, next.x - x);
                const side = random() < 0.5 ? 1 : -1;
                const back = 22 + random() * 45;
                const yaw = along + (random() - 0.5) * 0.4;
                const c = Math.cos(yaw);
                const s = Math.sin(yaw);
                const fx = x - Math.sin(along) * side * back;
                const fz = z + Math.cos(along) * side * back;
                const at = (forward, across) => ({
                    x: fx + c * forward - s * across * side,
                    z: fz + s * forward + c * across * side
                });
                const house = { ...at(0, 0), yaw, length: 10 + random() * 3, width: 7.6 };
                if (!this.fits(house, 5)) {
                    continue;
                }
                const roof = ROOFS[Math.floor(random() * ROOFS.length)];
                this.addBuilding({
                    ...house,
                    height: random() < 0.7 ? 5.6 : 3.4,
                    wall: random() < 0.75 ? WHITE : RED,
                    roof,
                    pitch: 0.95,
                    porch: random() < 0.5 ? 1 : -1,
                    chimney: 0.3
                });
                const barn = { ...at(26, 5), yaw: yaw + Math.PI / 2, length: 20 + random() * 6, width: 10.5 };
                if (random() < 0.8 && this.fits(barn, 4)) {
                    this.addBuilding({ ...barn, height: 4.8, wall: RED, roof: METAL, pitch: 0.85, kind: 'shed' });
                    if (random() < 0.5) {
                        this.cylinders.push({
                            ...at(36, 2),
                            y: 10,
                            height: 12,
                            radius: 2.3,
                            color: [196, 198, 196],
                            tip: 1.6
                        });
                    }
                }
                const shed = { ...at(4, 17), yaw, length: 9, width: 6 };
                if (random() < 0.6 && this.fits(shed, 3)) {
                    this.addBuilding({
                        ...shed,
                        height: 2.8,
                        wall: random() < 0.6 ? RED : TIMBER,
                        roof,
                        pitch: 0.7,
                        kind: 'shed'
                    });
                }
                for (let k = 0; k < 5; k++) {
                    const point = at(-9 - random() * 9, (random() - 0.5) * 24);
                    if (this.fits({ ...point, yaw: 0, length: 3, width: 3 }, 1)) {
                        this.trees.push({
                            ...point,
                            height: 6 + random() * 5,
                            conifer: random() < 0.2,
                            tint: random()
                        });
                    }
                }
            }
        }
    }

    /**
     * The map of the settlements, for the shader of the ground.
     *
     * @returns {Uint8Array} The way to the nearest road along x and z in red and green, how far it is in
     * blue, up to ROAD_REACH, and how built up it is around in alpha.
     */
    createMap() {
        const { count, spacing, extent } = this.landscape;
        const size = count - 1;
        const { distance, wayX, wayZ } = this._roadMap;

        const built = new Float32Array(count * count);
        for (const { x, z } of this.buildings.filter(({ kind, part }) => kind !== 'shed' && !part)) {
            const reach = 130;
            const i0 = Math.max(Math.ceil((x - reach + extent) / spacing), 0);
            const i1 = Math.min(Math.floor((x + reach + extent) / spacing), count - 1);
            const j0 = Math.max(Math.ceil((z - reach + extent) / spacing), 0);
            const j1 = Math.min(Math.floor((z + reach + extent) / spacing), count - 1);
            for (let j = j0; j <= j1; j++) {
                for (let i = i0; i <= i1; i++) {
                    const dx = i * spacing - extent - x;
                    const dz = j * spacing - extent - z;
                    const near = 1 - (dx * dx + dz * dz) / (reach * reach);
                    if (near > 0) {
                        built[j * count + i] += near * near * 0.3;
                    }
                }
            }
        }

        const pixels = new Uint8Array(size * size * 4);
        for (let j = 0, o = 0; j < size; j++) {
            for (let i = 0; i < size; i++, o += 4) {
                const at = j * count + i;
                pixels[o] = 127.5 + math.clamp(wayX[at] / ROAD_REACH, -1, 1) * 127.5;
                pixels[o + 1] = 127.5 + math.clamp(wayZ[at] / ROAD_REACH, -1, 1) * 127.5;
                pixels[o + 2] = math.clamp(distance[at] / ROAD_REACH, 0, 1) * 255;
                pixels[o + 3] = (1 - Math.exp(-built[at])) * 255;
            }
        }
        return pixels;
    }

    /**
     * Creates the maps of the yards of the villages, one for each of them.
     *
     * @param {GraphicsDevice} device - The graphics device.
     * @returns {Texture} The maps, with gravel in red, lawns in green, and paving in blue, and in winter how much
     * light falls on the snow around the houses and under the lamps in alpha.
     */
    createVillageMaps(device) {
        const size = 512;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const context = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d', { willReadFrequently: true }));
        const scale = size / VILLAGE_SIZE;
        const layers = [];
        for (let v = 0; v < MAX_VILLAGES; v++) {
            const village = this.villages[v];
            context.setTransform(1, 0, 0, 1, 0, 0);
            context.fillStyle = '#000000';
            context.fillRect(0, 0, size, size);
            const place = () =>
                context.setTransform(scale, 0, 0, scale, size / 2 - village.x * scale, size / 2 - village.z * scale);
            for (const { color, plot, line, width } of village?.paints ?? []) {
                place();
                if (plot) {
                    context.translate(plot.x, plot.z);
                    context.rotate(plot.yaw);
                    context.fillStyle = color;
                    context.fillRect(-plot.length / 2, -plot.width / 2, plot.length, plot.width);
                } else if (line) {
                    context.strokeStyle = color;
                    context.lineWidth = width ?? 1;
                    context.lineJoin = 'round';
                    context.beginPath();
                    line.forEach(({ x, z }) => context.lineTo(x, z));
                    context.stroke();
                }
            }
            const layer = new Uint8Array(context.getImageData(0, 0, size, size).data);
            if (this.winter && village) {
                context.setTransform(1, 0, 0, 1, 0, 0);
                context.fillStyle = '#000000';
                context.fillRect(0, 0, size, size);
                context.globalCompositeOperation = 'lighter';
                place();
                const glow = (
                    /** @type {number} */ x,
                    /** @type {number} */ z,
                    /** @type {number} */ radius,
                    /** @type {number} */ strength
                ) => {
                    const gradient = context.createRadialGradient(x, z, 0, x, z, radius);
                    for (let k = 0; k <= 5; k++) {
                        gradient.addColorStop(k / 5, `rgba(255, 255, 255, ${strength * (1 - (k / 5) ** 0.7)})`);
                    }
                    context.fillStyle = gradient;
                    context.fillRect(x - radius, z - radius, radius * 2, radius * 2);
                };
                const near = (/** @type {{ x: number, z: number }} */ { x, z }) =>
                    Math.max(Math.abs(x - village.x), Math.abs(z - village.z)) < VILLAGE_SIZE / 2 + 20;
                this.lamps.filter(near).forEach(({ x, z }) => glow(x, z, 24, 0.9));
                this.buildings
                    .filter((building) => near(building) && building.kind !== 'shed')
                    .forEach(({ x, z, length, width }, k) =>
                        glow(x, z, Math.max(length, width) / 2 + 9, 0.25 + ((k * 0.618) % 1) * 0.5)
                    );
                context.globalCompositeOperation = 'source-over';
                const { data } = context.getImageData(0, 0, size, size);
                for (let o = 0; o < data.length; o += 4) {
                    layer[o + 3] = data[o];
                }
            }
            layers.push(layer);
        }
        const texture = new Texture(device, {
            name: 'VillageMaps',
            width: size,
            height: size,
            format: PIXELFORMAT_RGBA8,
            arrayLength: MAX_VILLAGES,
            mipmaps: true,
            minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
            magFilter: FILTER_LINEAR,
            addressU: ADDRESS_CLAMP_TO_EDGE,
            addressV: ADDRESS_CLAMP_TO_EDGE,
            anisotropy: 8,
            levels: [layers]
        });
        return texture;
    }

    /**
     * Creates the buildings, a mesh for every few square kilometers of them, and a finer grid of meshes for
     * what only shows up close.
     *
     * @param {AppBase} app - The application.
     * @param {{ relief: Texture, transform: number[], heightAt: (x: number, z: number) => number }} level - The
     * level of the terrain they stand on.
     * @param {Layer} shadowLayer - The layer their shadows are drawn in.
     * @param {Texture} noiseTexture - The noise of the terrain.
     */
    createEntity(app, level, shadowLayer, noiseTexture) {
        const device = app.graphicsDevice;
        const grid = (/** @type {number} */ size) => {
            /** @type {Map<string, { builder: Builder, x: number, z: number }>} */
            const cells = new Map();
            return {
                cells,
                at: (/** @type {number} */ x, /** @type {number} */ z) => {
                    const i = Math.floor(x / size);
                    const j = Math.floor(z / size);
                    const key = `${i},${j}`;
                    let cell = cells.get(key);
                    if (!cell) {
                        cell = { builder: new Builder(), x: (i + 0.5) * size, z: (j + 0.5) * size };
                        cells.set(key, cell);
                    }
                    return cell.builder;
                }
            };
        };
        const coarse = grid(MESH_SIZE);
        const fine = grid(FINE_SIZE);
        const outlines = grid(MESH_SIZE);

        let floor = 0;
        for (const building of this.buildings) {
            const { x, z, yaw, length, width, deck, part, kind } = building;
            let low = Infinity;
            let high = -Infinity;
            for (const along of [-0.5, 0.5]) {
                for (const across of [-0.5, 0.5]) {
                    const h = level.heightAt(
                        x + Math.cos(yaw) * along * length - Math.sin(yaw) * across * width,
                        z + Math.sin(yaw) * along * length + Math.cos(yaw) * across * width
                    );
                    low = Math.min(low, h);
                    high = Math.max(high, h);
                }
            }

            // a wing is as high as the house it was added right after
            floor = part ? floor : Math.max(deck ?? -Infinity, high + (kind === 'shed' ? 0.12 : 0.4));
            const ground = Math.max(low, -4) - 0.5;
            coarse.at(x, z).house(building, floor, ground, this.random());
            outlines.at(x, z).outline(building, floor, Math.max(low, 0));
            if (building.porch || building.chimney !== undefined) {
                fine.at(x, z).trim(building, floor);
            }
        }

        for (const block of this.blocks) {
            const { x, z, y, yaw, length, rise = 0 } = block;
            const builder = (block.fine ? fine : coarse).at(x, z);
            if (block.ground) {
                // the ends of the long ones follow the ground
                const c = (Math.cos(yaw) * length) / 2;
                const s = (Math.sin(yaw) * length) / 2;
                const a = level.heightAt(x - c, z - s);
                const b = level.heightAt(x + c, z + s);
                builder.block(
                    length > 5 ? { ...block, y: y + a, rise: rise + b - a } : { ...block, y: y + level.heightAt(x, z) }
                );
            } else {
                builder.block(block);
            }
        }

        for (const { x, z, y, height, radius, color, tip = 0, absolute, fine: small } of this.cylinders) {
            const top = absolute ? y : level.heightAt(x, z) + y;
            (small ? fine : coarse).at(x, z).cylinder(x, z, top - height, top, radius, color, tip);
        }

        // the trees in the gardens are drawn with those of the woods, but cast their shadows from here
        this.trees = this.trees.filter(({ x, z }) => this.fits({ x, z, yaw: 0, length: 3, width: 3 }, 0.4, false));
        const shapes = [createTreeShape(false, false, true), createTreeShape(true, false, true)];
        for (const tree of this.trees) {
            outlines.at(tree.x, tree.z).tree(tree, level.heightAt(tree.x, tree.z) - 0.2, shapes[tree.conifer ? 1 : 0]);
        }

        this._textures = createWallTextures(device);
        const material = new StandardMaterial();
        applyAtmosphere(material);
        applyMountainShade(material, level, this.winter);
        material.diffuseMap = this._textures.walls;
        material.diffuseVertexColor = true;
        material.vertexColorGamma = true;
        material.emissiveMap = this._textures.lights;
        material.emissive.set(1, 1, 1);
        material.emissiveIntensity = 0;
        if (this.winter) {
            material.setParameter('settlementNoiseMap', noiseTexture);
        }
        material.getShaderChunks(SHADERLANGUAGE_GLSL).set('diffusePS', diffuseGLSL);
        material.getShaderChunks(SHADERLANGUAGE_WGSL).set('diffusePS', diffuseWGSL);
        material.update();
        this.material = material;

        const shadowMaterial = new ShaderMaterial({
            uniqueName: 'SplashOneSettlementShadows',
            vertexGLSL: shadowVertexGLSL,
            fragmentGLSL: shadowFragmentGLSL,
            vertexWGSL: shadowVertexWGSL,
            fragmentWGSL: shadowFragmentWGSL,
            attributes: {
                vertex_position: SEMANTIC_POSITION
            }
        });
        shadowMaterial.blendType = BLEND_NORMAL;
        shadowMaterial.depthWrite = false;
        shadowMaterial.setParameter('settlementReliefMap', level.relief);
        shadowMaterial.setParameter('settlementLevel', level.transform);
        shadowMaterial.setParameter('uSun', _sun);
        shadowMaterial.setParameter('uShade', _shade);
        shadowMaterial.update();
        this._shadowMaterial = shadowMaterial;

        const create = (cells, using) =>
            [...cells.values()].flatMap(({ builder, x, z }) => {
                const mesh = builder.createMesh(device);
                if (!mesh) {
                    return [];
                }

                // before the ground, which then only has to be shaded where nothing covers it
                const meshInstance = new MeshInstance(mesh, using);
                meshInstance.drawBucket = 200;
                return [{ meshInstance, x, z }];
            });
        this._fine = create(fine.cells, material);
        this.entity = new Entity('Settlements');
        this.entity.addComponent('render', {
            meshInstances: [...create(coarse.cells, material), ...this._fine].map(({ meshInstance }) => meshInstance),
            castShadows: false,
            receiveShadows: false
        });
        app.root.addChild(this.entity);

        this.shadows = new Entity('SettlementShadows');
        this.shadows.addComponent('render', {
            meshInstances: create(outlines.cells, shadowMaterial).map(({ meshInstance }) => {
                meshInstance.drawOrder = 1;
                return meshInstance;
            }),
            castShadows: false,
            receiveShadows: false,
            layers: [shadowLayer.id]
        });
        app.root.addChild(this.shadows);
    }

    /**
     * Shows the small things that are near enough to see.
     *
     * @param {Vec3} eye - The position of the camera.
     */
    update(eye) {
        for (const { meshInstance, x, z } of this._fine) {
            meshInstance.visible = Math.hypot(eye.x - x, eye.y, eye.z - z) < FINE_RANGE;
        }
    }

    /**
     * Casts the shadows of the buildings, and turns the lights in their windows on as it gets dark.
     *
     * @param {Vec3} sunDir - The direction towards the sun.
     * @param {Color} sunColor - The color of the sunlight, scaled by its intensity.
     * @param {Color} skyColor - The light coming from the sky.
     * @param {{ sun: Color, sky: Color }} snowLight - The same two on snow.
     * @returns {number} How much of the light in the windows is on.
     */
    setLighting(sunDir, sunColor, skyColor, snowLight) {
        // a shadow is as dark as the part of the light that comes from the sun
        const direct = sunColor.g * Math.max(sunDir.y, 0);
        _sun[0] = sunDir.x;
        _sun[1] = sunDir.y;
        _sun[2] = sunDir.z;
        _sun[3] = ((direct * 0.8) / Math.max(direct + skyColor.g, 1e-4)) * math.smoothstep(0.02, 0.1, sunDir.y);

        // On snow the shadows are as blue as the sky - as dark as it takes for the red, with the green and the blue
        // that takes too much of added back, as much of it as snow reflects.
        _shade.fill(0);
        if (this.winter) {
            const { sun, sky } = snowLight;
            const up = Math.max(sunDir.y, 0);
            const shaded = [sky.r * SNOW_FILL[0], sky.g * SNOW_FILL[1], sky.b * SNOW_FILL[2]];
            const lit = [sun.r * up + shaded[0], sun.g * up + shaded[1], sun.b * up + shaded[2]];
            const left = math.clamp(shaded[0] / Math.max(lit[0], 1e-4), 0, 0.98);
            for (let c = 0; c < 3; c++) {
                _shade[c] = (Math.max(shaded[c] - lit[c] * left, 0) / (1 - left)) * 0.48;
            }
            _sun[3] = (1 - left) * 0.8 * math.smoothstep(0.02, 0.1, sunDir.y);
        }
        this._shadowMaterial.setParameter('uSun', _sun);
        this._shadowMaterial.setParameter('uShade', _shade);

        // the sun gives way to the moon at night, but the sky is only this dark after sunset
        const amount = 1 - math.smoothstep(0.03, 0.11, skyColor.g);
        if (Math.abs(amount - (this._amount ?? 0)) > 0.004) {
            this._amount = amount;
            this.material.emissiveIntensity = amount * 1.6;
            this.material.update();
        }
        return this._amount ?? 0;
    }
}
