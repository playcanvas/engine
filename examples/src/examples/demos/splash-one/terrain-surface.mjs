// The surface of the land of the Splash One demo.
//
// Its color is worked out per pixel, from the shape of the land and noise at several scales - grass and
// moss, lush in the gullies and bleached on the ridges, scrub in the shelter of the lower slopes, scree,
// bare rock where it is too steep for anything to grow, and along the water slabs of rock washed clean by
// the waves. The shape comes from maps of the landscape far finer than the triangles drawn in the
// distance, so the ridges and gullies stay sharp out to the horizon.
//
// Scanned material textures add the detail of each up close: hex tiled, each tile turned and shifted at
// random so they never repeat in a grid, blended into larger copies of themselves further away. The
// forest has no texture - its trees are drawn one by one, each crown lit by the sun on one side and
// casting a shadow on the ground beside it.

import { platform } from 'playcanvas';

import { groundNoiseChunks } from './ground-noise.mjs';
import { RIVER_HALF, RIVER_REACH } from './rivers.mjs';
import { snowLightGLSL, snowLightWGSL } from './snow.mjs';

// how many base sites the shader can draw the pads of
export const MAX_SITES = 8;

// how many villages the shader can draw the yards of, and the size of the map of each, in meters
export const MAX_VILLAGES = 16;
export const VILLAGE_SIZE = 640;

// how far away the trees stand on the crowns the shader paints, in meters
export const TREE_RANGE = platform.mobile ? 600 : 1300;

// The textured layers of the ground - scanned materials from Poly Haven (CC0), credited in
// assets/textures/terrain/polyhaven.credits.txt. Each has the mean linear albedo of its texture, which
// the shader divides by so the texture varies the landscape's color rather than replacing it, and the
// size of one tile, in meters - a little under the scanned size, apart from the two meter patch of
// sparse grass, which is stretched to read from the air.
export const TERRAIN_LAYERS = [
    { name: 'aerial_grass_rock', mean: [0.1695, 0.1217, 0.0262], size: 15 },
    { name: 'sparse_grass', mean: [0.0804, 0.0481, 0.008], size: 5 },
    { name: 'dirt_aerial_02', mean: [0.2066, 0.1175, 0.0552], size: 20 },
    { name: 'aerial_rocks_02', mean: [0.1695, 0.1196, 0.0495], size: 35 },
    { name: 'aerial_beach_01', mean: [0.2826, 0.2371, 0.1959], size: 30 },
    { name: 'rock_face_03', mean: [0.2323, 0.1455, 0.0838], size: 26 }
];
const LAYER_COUNT = TERRAIN_LAYERS.length;

// how far from a road the map of the settlements still tells the way to it, in meters
export const ROAD_REACH = 32;

// the layers the shader picks out
const SOIL = 2;
const ROCK = 3;
const SAND = 4;
// the scan of a cliff face, for the upright sides of the rock
const CLIFF = 5;

// How far under water the ground is still worth working out, in meters. The water hides all of it from well
// before that.
const SEEN_DEPTH = '-2.0';

// shared by the chunks that work out the surface and those that light it
const declarationWGSL = /* wgsl */ `
    // how much of the sun and of the sky reaches the ground, past the mountains around it
    var<private> terrainSun: f32 = 1.0;
    var<private> terrainSky: f32 = 1.0;

    #ifdef WINTER
        ${snowLightWGSL}
    #endif

    // how much stronger the light of the sky gets by what the ground reflects back
    var<private> terrainFill: vec3f = vec3f(1.0);

    // the light the water of the rivers reflects
    var<private> terrainShine: vec3f = vec3f(0.0);
`;

const diffuseWGSL = /* wgsl */ `
    var terrainNoiseMap: texture_2d<f32>;
    var terrainNoiseMapSampler: sampler;
    var terrainAlbedoMaps: texture_2d_array<f32>;
    var terrainAlbedoMapsSampler: sampler;
    var terrainNormalMaps: texture_2d_array<f32>;
    var terrainNormalMapsSampler: sampler;

    // the maps of the landscape, of this level of it and of the wider one around it - the height of the
    // ground and how far it is above the shadow of the mountains, and the normal, the curvature and how
    // open it is to the sky
    var terrainReliefMap: texture_2d<f32>;
    var terrainReliefMapSampler: sampler;
    var terrainSurfaceMap: texture_2d<f32>;
    var terrainSurfaceMapSampler: sampler;
    var terrainOuterReliefMap: texture_2d<f32>;
    var terrainOuterReliefMapSampler: sampler;
    var terrainOuterSurfaceMap: texture_2d<f32>;
    var terrainOuterSurfaceMapSampler: sampler;

    // the way to the nearest road, how far it is, and how built up the land around is
    var terrainSettlementMap: texture_2d<f32>;
    var terrainSettlementMapSampler: sampler;

    // how far it is to the middle of the nearest river, the way it flows, and half of its width
    var terrainRiverMap: texture_2d<f32>;
    var terrainRiverMapSampler: sampler;

    // the yards of every village - gravel in red, lawns in green, and paving in blue - and per village its
    // center, one over the size of its map, and whether there is one
    var terrainVillageMaps: texture_2d_array<f32>;
    var terrainVillageMapsSampler: sampler;
    uniform terrainVillages: array<vec4f, ${MAX_VILLAGES}>;

    // the direction towards the sun, or the moon, and its light, with the time in w
    uniform terrainSunDir: vec3f;
    uniform terrainSunColor: vec4f;

    // how bright the light from the windows and the lamps of the villages is on the snow
    #ifdef WINTER
        uniform terrainLamps: f32;
    #endif

    // x: the scale from the world to the maps, y: the offset, z and w: where this level fades into the outer
    // one - and of the outer one, z: how far off the nearest road can be, on the map, for a road to be here
    uniform terrainLevel: vec4f;
    uniform terrainOuterLevel: vec4f;
    uniform terrainSites: array<vec4f, ${MAX_SITES}>;

    // per layer - the mean albedo of its texture, and the size of one tile of it, in meters
    uniform terrainLayers: array<vec4f, ${LAYER_COUNT}>;

    // the normal of the ground, from its maps
    var<private> terrainNormal: vec3f;

    // the normal maps of the layers, blended in getAlbedo for getNormal - x and z on the ground
    var<private> terrainDetailNormal: vec2f;

    // the bend of the normal of the rock - from the cliff scan's normal map on the upright faces, and
    // the relief of the gullies - in the world, as the faces' own tangents do not line up with x and z
    var<private> terrainRockNormal: vec3f;

    fn terrainHash(p: vec2f) -> f32 {
        return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453);
    }

    fn terrainHash2(p: vec2f) -> vec2f {
        return fract(sin(vec2f(dot(p, vec2f(127.1, 311.7)), dot(p, vec2f(269.5, 183.3)))) * 43758.5453);
    }

    fn terrainRotate(v: vec2f, a: f32) -> vec2f {
        let c = cos(a);
        let s = sin(a);
        return vec2f(v.x * c - v.y * s, v.x * s + v.y * c);
    }

    // How a layer's texture differs from its mean - its brightness in full, and its tint only in part,
    // measured with a floor, so a channel that is nearly black on average (the blue of grass) does not
    // turn a few bright texels into sparkles.
    fn terrainRatio(albedo: vec3f, mean: vec3f) -> vec3f {
        let luma = vec3f(0.2126, 0.7152, 0.0722);
        let a = dot(albedo, luma);
        let m = dot(mean, luma);
        let tint = ((albedo + 0.03) / (a + 0.03)) / ((mean + 0.03) / (m + 0.03));
        return a / m * mix(vec3f(1.0), clamp(tint, vec3f(0.6), vec3f(1.6)), vec3f(0.6));
    }

    struct TerrainSample {
        albedo: vec3f,
        normal: vec2f
    };

    // One texture sample of a layer, with its own rotation and offset, and the gradients turned to
    // match, so the mip level is right at the seams between the samples.
    fn terrainSample(layer: i32, st: vec2f, dx: vec2f, dy: vec2f, angle: f32, offset: vec2f) -> TerrainSample {
        let uv = terrainRotate(st, angle) + offset;
        let gx = terrainRotate(dx, angle);
        let gy = terrainRotate(dy, angle);
        var result: TerrainSample;
        result.albedo = textureSampleGrad(terrainAlbedoMaps, terrainAlbedoMapsSampler, uv, layer, gx, gy).rgb;
        let n = textureSampleGrad(terrainNormalMaps, terrainNormalMapsSampler, uv, layer, gx, gy).xy * 2.0 - 1.0;
        result.normal = terrainRotate(n, -angle);
        return result;
    }

    // Hex tiling - a grid of hexagons, each with its own random turn and shift of a texture, blended
    // over the triangles between their centers, so the texture never lines up into a repeating grid
    // (after Mikkelsen, Practical Real-Time Hex-Tiling, and Heitz and Neyret's triangle grid) - the
    // weights of the three hexagons around a point, and where they are in the grid.
    struct TerrainHex {
        w: vec3f,
        v1: vec2f,
        v2: vec2f,
        v3: vec2f
    };

    fn terrainHexGrid(st: vec2f) -> TerrainHex {
        let grid = st * 3.4641016;
        let skewed = vec2f(grid.x, grid.y * 1.15470054 - grid.x * 0.57735027);
        let base = floor(skewed);
        let fr = fract(skewed);
        let fz = 1.0 - fr.x - fr.y;
        var hex: TerrainHex;
        if (fz > 0.0) {
            hex.w = vec3f(fz, fr.y, fr.x);
            hex.v1 = base; hex.v2 = base + vec2f(0.0, 1.0); hex.v3 = base + vec2f(1.0, 0.0);
        } else {
            hex.w = vec3f(-fz, 1.0 - fr.y, 1.0 - fr.x);
            hex.v1 = base + vec2f(1.0); hex.v2 = base + vec2f(1.0, 0.0); hex.v3 = base + vec2f(0.0, 1.0);
        }
        return hex;
    }

    // a layer's texture, hex tiled
    fn terrainHexSample(layer: i32, st: vec2f, dx: vec2f, dy: vec2f) -> TerrainSample {
        let hex = terrainHexGrid(st);
        var w = pow(hex.w, vec3f(6.0));

        // most points are well inside of a single hexagon, and the others are too faint there to be seen
        w = max(w / (w.x + w.y + w.z) - 0.04, vec3f(0.0));
        w = w / (w.x + w.y + w.z);

        let fl = f32(layer);
        var result: TerrainSample;
        if (w.x > 0.0) {
            let s = terrainSample(layer, st, dx, dy, terrainHash(hex.v1 + fl) * 6.2832, terrainHash2(hex.v1 * 1.7 + fl));
            result.albedo = result.albedo + s.albedo * w.x;
            result.normal = result.normal + s.normal * w.x;
        }
        if (w.y > 0.0) {
            let s = terrainSample(layer, st, dx, dy, terrainHash(hex.v2 + fl) * 6.2832, terrainHash2(hex.v2 * 1.7 + fl));
            result.albedo = result.albedo + s.albedo * w.y;
            result.normal = result.normal + s.normal * w.y;
        }
        if (w.z > 0.0) {
            let s = terrainSample(layer, st, dx, dy, terrainHash(hex.v3 + fl) * 6.2832, terrainHash2(hex.v3 * 1.7 + fl));
            result.albedo = result.albedo + s.albedo * w.z;
            result.normal = result.normal + s.normal * w.z;
        }
        return result;
    }

    ${groundNoiseChunks.wgsl}
    // how much a face looks along the two upright planes, which only counts one of them for most faces
    fn terrainUpright(N: vec3f) -> vec2f {
        var w = abs(N.xz) + vec2f(0.001);
        w = max(w / (w.x + w.y) - 0.12, vec2f(0.0));
        return w / (w.x + w.y);
    }

    // noise stretched upright on the two upright planes, mixed by which one a face looks along - the
    // gullies and the streaks the water leaves running down the faces of the rock
    fn terrainStreaks(pos: vec3f, w: vec2f, scale: f32, footprint: f32) -> f32 {
        var streaks = 0.0;
        if (w.x > 0.0) { streaks = streaks + terrainNoiseLod(vec2f(pos.z, pos.y * 0.2), scale, footprint).r * w.x; }
        if (w.y > 0.0) { streaks = streaks + terrainNoiseLod(vec2f(pos.x, pos.y * 0.2), scale, footprint).r * w.y; }
        return streaks;
    }

    // noise stretched level on the same two planes - the ledges across the faces
    fn terrainLedges(pos: vec3f, w: vec2f, scale: f32, footprint: f32) -> f32 {
        var ledges = 0.0;
        if (w.x > 0.0) { ledges = ledges + terrainNoiseLod(vec2f(pos.z * 0.24 + pos.y * 0.12, pos.y), scale, footprint).g * w.x; }
        if (w.y > 0.0) { ledges = ledges + terrainNoiseLod(vec2f(pos.x * 0.24 - pos.y * 0.12, pos.y), scale, footprint).g * w.y; }
        return ledges;
    }

    struct TerrainStone {
        color: vec3f,
        tilt: vec3f
    }

    // Bare rock - gray gneiss in broad bands of darker and lighter stone, with clean, pale slabs where it
    // has broken away, patches stained by iron, and dark streaks where water runs down the faces. The
    // gullies it runs in bend the normal across the face, returned in tilt, in the world.
    fn terrainStone(pos: vec3f, N: vec3f, upright: vec2f, broad: vec4f, medium: vec4f, fine: vec4f, footprint: f32) -> TerrainStone {
        let level = pos.y + (broad.r - 0.5) * 190.0 + (medium.g - 0.5) * 30.0 + pos.x * 0.1;
        let bands = terrainNoiseLod(vec2f(level, 17.3), 110.0, footprint).b;
        var stone = mix(vec3f(0.105, 0.103, 0.098), vec3f(0.19, 0.185, 0.172), vec3f(bands * 0.55 + medium.r * 0.45));
        stone = mix(stone, vec3f(0.27, 0.262, 0.24), vec3f(smoothstep(0.5, 0.72, broad.b * 0.45 + medium.b * 0.55) * 0.7));
        stone = mix(stone, vec3f(0.165, 0.125, 0.08), vec3f(smoothstep(0.62, 0.82, medium.a) * 0.3));
        stone = stone * (0.78 + fine.a * 0.44);

        // the streaks down the faces, and the gullies at two scales
        let steep = smoothstep(0.35, 0.6, 1.0 - N.y);
        if (steep > 0.0) {
            stone = stone * (1.0 - smoothstep(0.5, 0.75, terrainStreaks(pos, upright, 70.0, footprint)) * 0.42 * steep);
        }
        let across = normalize(vec3f(-N.z, 0.0, N.x) + vec3f(1e-4, 0.0, 0.0));
        let gully = terrainStreaks(pos, upright, 260.0, footprint);
        let next = terrainStreaks(pos + across * 9.0, upright, 260.0, footprint);
        stone = stone * mix(1.0, 0.5 + 0.95 * smoothstep(0.28, 0.68, 1.0 - gully), steep);

        let lichen = smoothstep(0.5, 0.75, medium.b * 0.5 + fine.g * 0.5) * (1.0 - steep);
        var result: TerrainStone;
        result.color = mix(stone, vec3f(0.085, 0.095, 0.045), vec3f(lichen * 0.5));
        result.tilt = across * clamp((next - gully) * 9.0, -0.6, 0.6);
        return result;
    }

    // four values in 0..1 for a cell, from multiplies alone, without the cost of a sine (after Dave
    // Hoskins, Hash without Sine) - the crowns hash every cell around a pixel
    fn terrainHash4(p: vec2f) -> vec4f {
        var p4 = fract(p.xyxy * vec4f(0.1031, 0.103, 0.0973, 0.1099));
        p4 = p4 + dot(p4, p4.wzxy + 33.33);
        return fract((p4.xxyz + p4.yzzw) * p4.zywx);
    }

    // The highest tree crown over a point, in a jittered grid of crowns seven meters apart, of varied
    // size and ragged outline, with fewer of them where the forest thins out - the crown's height
    // squared, which is zero where no crown covers the point, and its offset from the point, radius
    // and id.
    struct TerrainCrownTop {
        top: f32,
        offset: vec2f,
        radius: f32,
        id: vec2f
    };

    fn terrainCrownTop(cs: vec2f, density: f32) -> TerrainCrownTop {
        let base = floor(cs);
        let f = fract(cs);
        var top = 0.0;
        var offset = vec2f(0.0);
        var radius = 1.0;
        var id = vec2f(0.0);

        // the largest crowns do not reach the point from a cell on the far side of its own
        let first = vec2i(select(vec2f(-1.0), vec2f(0.0), f > vec2f(0.69)));
        let last = vec2i(select(vec2f(1.0), vec2f(0.0), f < vec2f(0.31)));
        for (var j: i32 = first.y; j <= last.y; j = j + 1) {
            for (var i: i32 = first.x; i <= last.x; i = i + 1) {
                let cell = base + vec2f(f32(i), f32(j));
                let hash = terrainHash4(cell);
                let o = f - vec2f(f32(i), f32(j)) - 0.15 - hash.xy * 0.7;
                let size = 0.42 + 0.3 * fract(hash.z * 13.0);

                // the lobes reach out by up to 1.16 times its size
                if (hash.w < density * 1.4 - 0.3 && size * size * 1.3456 - dot(o, o) > top) {
                    // A ragged outline of five and three lobes - Chebyshev polynomials of the direction
                    // give the cosines of its multiples without an angle, and swapping and mirroring
                    // the direction turns the lobes from crown to crown.
                    var dir = o * inverseSqrt(dot(o, o) + 0.000001);
                    dir = select(dir.yx, dir, hash.z > 0.5);
                    let c = select(-dir.x, dir.x, fract(hash.z * 7.0) > 0.5);
                    let lobes = c * (16.0 * c * c * c * c - 20.0 * c * c + 5.0) * 0.1 + dir.y * (4.0 * dir.y * dir.y - 3.0) * 0.06;
                    let r = size * (1.0 + lobes);
                    // the highest crown over the point - a dome's height squared is r^2 - d^2
                    let height = r * r - dot(o, o);
                    if (height > top) {
                        top = height;
                        offset = o;
                        radius = r;
                        id = cell;
                    }
                }
            }
        }
        return TerrainCrownTop(top, offset, radius, id);
    }

    // Tree crowns, each a cluster of smaller clumps of leaves. The crowns are domes that bend the
    // normal, so the sun lights one side of each and leaves the other in shade, and they cast their
    // shadows on the ground between them, which is most of what makes a forest read from the air.
    // Returns how much of the point is under a crown, with the crown's albedo relative to the forest's
    // color and its normal, and how much of the ground there is in the shadow of the trees. The sun's
    // direction comes from the atmosphere's chunks.
    // the leaves of the autumn, from the last green ones over gold and orange to russet
    #ifdef AUTUMN
    fn terrainTurned(tone: f32) -> vec3f {
        var color = mix(vec3f(0.1, 0.1, 0.02), vec3f(0.29, 0.142, 0.015), vec3f(smoothstep(0.02, 0.34, tone)));
        color = mix(color, vec3f(0.29, 0.092, 0.011), vec3f(smoothstep(0.38, 0.66, tone)));
        return mix(color, vec3f(0.17, 0.036, 0.012), vec3f(smoothstep(0.74, 1.0, tone)));
    }
    #endif

    struct TerrainCrown {
        kind: f32,
        leaf: f32,
        cover: f32,
        shade: vec3f,
        normal: vec2f,
        shadow: f32
    };

    fn terrainCrowns(p: vec2f, footprint: f32, density: f32, standing: f32) -> TerrainCrown {
        // the edges of the crowns and of their shadows are softened over a pixel
        let soft = 2.0 * footprint / 7.0 + 0.0001;
        var crown: TerrainCrown;
        crown.kind = 1.0;
        crown.leaf = 0.5;
        crown.cover = 0.0;
        crown.shade = vec3f(1.0);
        crown.normal = vec2f(0.0);
        crown.shadow = 0.0;

        let hit = terrainCrownTop(p / 7.0, density);
        let top = hit.top;
        let offset = hit.offset;
        let radius = hit.radius;
        let id = hit.id;
        crown.cover = clamp(top / (radius * soft), 0.0, 1.0);

        // The shadow on the ground which shows between them, from crowns about fifteen meters up. The sun's
        // direction in the world is the sky's own mirrored on x.
        let sun = vec3f(-uniform.dynSkySunDir.x, uniform.dynSkySunDir.y, uniform.dynSkySunDir.z);
        if (sun.y > 0.02 && crown.cover < 1.0) {
            let reach = sun.xz / max(sun.y, 0.3) * 15.0;
            let caster = terrainCrownTop((p + reach) / 7.0, density);
            crown.shadow = clamp(caster.top / (caster.radius * soft), 0.0, 1.0) * smoothstep(0.02, 0.15, sun.y);
        }
        if (top <= 0.0) {
            return crown;
        }
        let h = sqrt(top);
        let hash = terrainHash4(id + 0.5);
        var shade = vec3f(0.7 + 0.6 * hash.x);
        // a few broadleaf trees lighter and yellower, a few conifers darker and bluer
        let kind = hash.y;
        crown.kind = kind;
        crown.leaf = hash.w;
        if (kind > 0.85) {
            shade = shade * vec3f(1.2, 1.1, 0.75);
        } else if (kind < 0.2) {
            shade = shade * vec3f(0.8, 0.9, 1.0);
        }
        shade = shade * (0.65 + 0.35 * h / radius);
        var normal = vec2f(offset.x, -offset.y) / max(h, 0.35 * radius) * 0.5;

        // the clumps of leaves, close up, where there are no trees standing on them
        let clumps = (1.0 - smoothstep(0.25, 0.9, footprint)) * (1.0 - standing);
        if (clumps > 0.0) {
            let cq = p / 2.2 + id * 3.7;
            let cb = floor(cq);
            let cf = fract(cq);
            var near = 8.0;
            var next = 8.0;
            var co = vec2f(0.0);
            for (var j: i32 = -1; j <= 1; j = j + 1) {
                for (var i: i32 = -1; i <= 1; i = i + 1) {
                    let o = cf - vec2f(f32(i), f32(j)) - terrainHash4(cb + vec2f(f32(i), f32(j))).xy;
                    let d = dot(o, o);
                    if (d < near) {
                        next = near;
                        near = d;
                        co = o;
                    } else if (d < next) {
                        next = d;
                    }
                }
            }
            // each clump a soft bump, its tilt gone by the border with the next, so there is no crease
            let edge = smoothstep(0.0, 0.2, sqrt(next) - sqrt(near));
            shade = shade * mix(1.0, 0.82 + 0.3 * (1.0 - min(near * 2.0, 1.0)), clumps);
            normal = normal + vec2f(co.x, -co.y) * 0.45 * edge * clumps;
        }

        // the mean of the shades is about 0.88
        crown.shade = shade / 0.88;
        crown.normal = normal;
        return crown;
    }

    // A layer's detail at a point, at whichever of three scales of its texture is resolved at this
    // distance - its own size near the ground, eight times larger hex tiled from a few hundred meters,
    // and sixty four times larger, in two turned copies, further out - so there is detail at any
    // altitude, and the texture never repeats in a grid. Returns the albedo relative to the layer's
    // mean, so it varies the color of the landscape rather than replacing it.
    fn terrainLayer(index: i32, weight: f32, p: vec2f, dpx: vec2f, dpy: vec2f, footprint: f32, turn: f32) -> TerrainSample {
        let info = uniform.terrainLayers[index];
        let size = info.w;
        let texel = size / 1024.0;
        let fade = 1.0 - smoothstep(texel * 64.0 * 1.5, texel * 64.0 * 10.0, footprint);
        var result: TerrainSample;
        if (fade <= 0.0) {
            result.albedo = vec3f(weight);
            result.normal = vec2f(0.0);
            return result;
        }
        let fl = f32(index);
        let q = terrainRotate(p, turn);
        let qx = terrainRotate(dpx, turn);
        let qy = terrainRotate(dpy, turn);
        let toMid = smoothstep(texel * 1.5, texel * 6.0, footprint);
        let toFar = smoothstep(texel * 12.0, texel * 48.0, footprint);

        var albedo = vec3f(0.0);
        var nrm = vec2f(0.0);
        if (toMid < 0.99) {
            let s0 = terrainSample(index, q / size, qx / size, qy / size, 0.37 + fl, vec2f(0.0));
            albedo = albedo + s0.albedo * (1.0 - toMid);
            nrm = nrm + s0.normal * (1.0 - toMid);
        }
        if (toMid > 0.01 && toFar < 0.99) {
            let mid = size * 8.0;
            let s1 = terrainHexSample(index, q / mid, qx / mid, qy / mid);
            let k = toMid * (1.0 - toFar);
            albedo = albedo + s1.albedo * k;
            nrm = nrm + s1.normal * 0.6 * k;
        }
        if (toFar > 0.01) {
            let far = size * 64.0;
            let s2 = terrainSample(index, q / far, qx / far, qy / far, 0.61 + fl, vec2f(0.37, 0.71) * fl);
            let s3 = terrainSample(index, q / (far * 1.37), qx / (far * 1.37), qy / (far * 1.37), 2.3 + fl, vec2f(0.13, 0.52));
            albedo = albedo + (s2.albedo + s3.albedo) * 0.5 * toMid * toFar;
            nrm = nrm + (s2.normal + s3.normal) * 0.2 * toMid * toFar;
        }
        result.albedo = weight * mix(vec3f(1.0), terrainRatio(albedo, info.rgb), vec3f(fade));
        result.normal = weight * fade * terrainRotate(nrm, -turn);
        return result;
    }

    struct TerrainRock {
        ratio: vec3f,
        normal: vec2f,
        world: vec3f
    }

    // one sample of a rock scan, hex tiled close up and plain further away
    fn terrainRockSample(layer: i32, hex: bool, st: vec2f, dx: vec2f, dy: vec2f, offset: vec2f) -> TerrainSample {
        if (hex) {
            return terrainHexSample(layer, st + offset, dx, dy);
        }
        return terrainSample(layer, st, dx, dy, 0.0, offset);
    }

    // Rock, projected from three sides, so it does not stretch down the cliffs - the aerial scan from
    // above, and the scan of a cliff face on the two upright sides, its normal map bending the normal
    // in the world. Each is measured against its own mean. Hex tiled close up, so neither repeats.
    fn terrainRockPlanes(rockSize: f32, cliffSize: f32, hex: bool, pos: vec3f, dpx: vec3f, dpy: vec3f, blend: vec3f, k: f32) -> TerrainRock {
        let rockMean = uniform.terrainLayers[${ROCK}].rgb;
        let cliffMean = uniform.terrainLayers[${CLIFF}].rgb;
        var result: TerrainRock;
        result.ratio = vec3f(0.0);
        result.normal = vec2f(0.0);
        result.world = vec3f(0.0);
        if (blend.y > 0.0) {
            var top: TerrainSample;
            if (hex) {
                top = terrainHexSample(${ROCK}, pos.xz / rockSize, dpx.xz / rockSize, dpy.xz / rockSize);
            } else {
                top = terrainSample(${ROCK}, pos.xz / rockSize, dpx.xz / rockSize, dpy.xz / rockSize, 0.3, vec2f(0.0));
            }
            result.ratio = result.ratio + terrainRatio(top.albedo, rockMean) * blend.y * k;
            result.normal = top.normal * blend.y * k;
        }
        if (blend.x > 0.0) {
            let side = terrainRockSample(${CLIFF}, hex, pos.zy / cliffSize, dpx.zy / cliffSize, dpy.zy / cliffSize, vec2f(0.5));
            result.ratio = result.ratio + terrainRatio(side.albedo, cliffMean) * blend.x * k;
            result.world = result.world + vec3f(0.0, side.normal.y, side.normal.x) * blend.x * k;
        }
        if (blend.z > 0.0) {
            let side = terrainRockSample(${CLIFF}, hex, pos.xy / cliffSize, dpx.xy / cliffSize, dpy.xy / cliffSize, vec2f(0.25));
            result.ratio = result.ratio + terrainRatio(side.albedo, cliffMean) * blend.z * k;
            result.world = result.world + vec3f(side.normal.x, side.normal.y, 0.0) * blend.z * k;
        }
        return result;
    }

    fn terrainRock(weight: f32, pos: vec3f, N: vec3f, dpx: vec3f, dpy: vec3f, footprint: f32) -> TerrainSample {
        let size = uniform.terrainLayers[${ROCK}].w;
        let cliffSize = uniform.terrainLayers[${CLIFF}].w;
        let texel = size / 1024.0;
        let fade = 1.0 - smoothstep(texel * 8.0 * 1.5, texel * 8.0 * 12.0, footprint);
        var result: TerrainSample;
        if (fade <= 0.0) {
            result.albedo = vec3f(weight);
            result.normal = vec2f(0.0);
            return result;
        }
        var blend = pow(abs(N), vec3f(4.0));
        blend = max(blend / (blend.x + blend.y + blend.z) - 0.04, vec3f(0.0));
        blend = blend / (blend.x + blend.y + blend.z);
        let toMid = smoothstep(texel * 1.5, texel * 6.0, footprint);
        var detail = vec3f(0.0);
        var nrm = vec2f(0.0);
        var world = vec3f(0.0);
        if (toMid < 0.99) {
            let near = terrainRockPlanes(size, cliffSize, true, pos, dpx, dpy, blend, 1.0 - toMid);
            detail = detail + near.ratio;
            nrm = nrm + near.normal;
            world = world + near.world;
        }
        if (toMid > 0.01) {
            let far = terrainRockPlanes(size * 8.0, cliffSize * 8.0, false, pos, dpx, dpy, blend, toMid);
            detail = detail + far.ratio;
            nrm = nrm + far.normal;
            world = world + far.world;
        }
        // the scans' light slabs, well over twice as bright as their means, would turn whole faces pale
        // - their contrast is kept down, so the color of the stone shows through them
        detail = pow(max(detail, vec3f(0.05)), vec3f(0.6));
        result.albedo = weight * mix(vec3f(1.0), detail, vec3f(fade));
        result.normal = weight * fade * nrm;
        terrainRockNormal = terrainRockNormal + world * weight * fade * 0.8;
        return result;
    }

    struct TerrainRiver {
        color: vec3f,
        normal: vec3f
    };

    // The water of a river - clear over its stones along the banks, dark in the middle, and white where it
    // runs down steeply. The ripples are carried along by it: two copies of the noise drift downstream, each
    // back to where it started before it is stretched out too far, while the other one covers for it.
    fn terrainRiver(pos: vec3f, N: vec3f, flow: vec2f, middle: f32, fine: vec4f, footprint: f32) -> TerrainRiver {
        // how steeply it falls along its way, whatever the banks do
        let fall = max(dot(N.xz, flow) / N.y, 0.0);
        let level = normalize(vec3f(flow.x * fall, 1.0, flow.y * fall));

        let time = uniform.terrainSunColor.w;
        let drift = flow * (3.0 + min(fall, 0.5) * 16.0);
        let phaseA = fract(time * 0.4);
        let phaseB = fract(time * 0.4 + 0.5);
        let rippleA = terrainNoiseLod(pos.xz - drift * phaseA, 13.0, footprint);
        let rippleB = terrainNoiseLod(pos.xz - drift * phaseB + 41.0, 13.0, footprint);
        let ripple = mix(rippleA, rippleB, abs(phaseA * 2.0 - 1.0));

        // the foam is drawn out along the way the water runs, the longer the steeper it is
        let rapid = smoothstep(0.03, 0.24, fall) * smoothstep(0.4, 2.6, pos.y);
        var streaks = ripple.r * 0.65 + ripple.g * 0.35;
        if (rapid > 0.0) {
            var sum = 0.0;
            for (var k: i32 = -2; k <= 2; k = k + 1) {
                let q = pos.xz + flow * f32(k) * (0.8 + 1.4 * rapid);
                sum = sum + mix(terrainNoiseLod(q - drift * phaseA, 19.0, footprint).r, terrainNoiseLod(q - drift * phaseB + 41.0, 19.0, footprint).r, abs(phaseA * 2.0 - 1.0));
            }
            streaks = mix(streaks, clamp((sum * 0.2 - 0.5) * 1.7 + 0.5, 0.0, 1.0) * 0.75 + streaks * 0.25, rapid);
        }
        let foam = smoothstep(0.86 - rapid * 0.5, 1.02 - rapid * 0.28, streaks + (1.0 - middle) * 0.05) * (0.5 + 0.35 * rapid);
        let bed = mix(vec3f(0.05, 0.046, 0.03), vec3f(0.12, 0.112, 0.085), vec3f(fine.b));
        let water = mix(bed, vec3f(0.009, 0.03, 0.031), vec3f(smoothstep(0.0, 0.55, middle + (ripple.b - 0.5) * 0.3)));

        let V = normalize(uniform.view_position - pos);
        let choppy = (0.05 + rapid * 0.3) * (1.0 - smoothstep(0.4, 4.0, footprint));
        let W = normalize(level + vec3f(ripple.r + ripple.b - 1.0, 0.0, ripple.g + ripple.a - 1.0) * choppy * 1.6);
        let fresnel = 0.02 + 0.7 * pow(1.0 - max(dot(W, V), 0.0), 5.0);

        // the sky, over the sides of the valley
        var R = reflect(-V, W);
        R = vec3f(R.x, abs(R.y) + 0.01, R.z);
        let open = smoothstep(0.0, 0.05 + (1.0 - terrainSky) * 1.2, R.y);
        var shine = atmosphereSky(normalize(R)) * fresnel * mix(0.2, 1.0, open);

        // and the sun glittering in the ripples
        let H = normalize(uniform.terrainSunDir + V);
        let toward = H.xz / max(H.y, 0.001) - W.xz / W.y;
        let rough = 0.004 + rapid * 0.03;
        let glint = min((0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0)) * exp(-dot(toward, toward) / (2.0 * rough)) / (8.0 * rough * max(V.y, 0.06)), 30.0);
        shine = shine + uniform.terrainSunColor.rgb * terrainSun * (glint * (0.4 + ripple.a * 1.2) / (1.0 + glint));

        var result: TerrainRiver;
        result.color = mix(water * (1.0 - fresnel), vec3f(0.52, 0.565, 0.58), vec3f(foam));
        result.normal = mix(W, level, foam * 0.5);
        terrainShine = shine * (1.0 - foam);
        return result;
    }

    fn getAlbedo() {
        let pos = vPositionW;
        let p = pos.xz;

        // how large a pixel is on the ground, used to fade out detail that would only shimmer
        let dpx = dpdx(p);
        let dpy = dpdy(p);
        let dposx = dpdx(pos);
        let dposy = dpdy(pos);
        let footprint = length(abs(dpx) + abs(dpy));

        // the shape of the land, from the maps of this level, blended into those of the one around it
        // towards the edge
        let level = uniform.terrainLevel;
        let uv = p * level.x + level.y;
        var relief = textureSample(terrainReliefMap, terrainReliefMapSampler, uv).xy;
        var surface = textureSample(terrainSurfaceMap, terrainSurfaceMapSampler, uv);
        let edge = smoothstep(level.z, level.w, max(abs(p.x), abs(p.y)));
        if (edge > 0.0) {
            let outer = uniform.terrainOuterLevel;
            let outerUv = p * outer.x + outer.y;
            relief = mix(relief, textureSampleGrad(terrainOuterReliefMap, terrainOuterReliefMapSampler, outerUv, dpx * outer.x, dpy * outer.x).xy, vec2f(edge));
            surface = mix(surface, textureSampleGrad(terrainOuterSurfaceMap, terrainOuterSurfaceMapSampler, outerUv, dpx * outer.x, dpy * outer.x), vec4f(edge));
        }
        let lean = surface.xy * 2.0 - 1.0;
        let N = normalize(vec3f(lean.x, sqrt(max(1.0 - dot(lean, lean), 0.01)), lean.y));
        terrainNormal = N;

        // the bed of the sea, which can not be seen through the water, is only as dark as the weed at its shore
        if (max(relief.x, pos.y) < ${SEEN_DEPTH}) {
            dAlbedo = vec3f(0.068, 0.062, 0.042);
            return;
        }
        let slope = length(N.xz) / N.y;

        // above zero on the ridges, below it in the gullies
        let ridge = surface.z * 2.0 - 1.0;

        // the sun reaches the ground above the shadow of the mountains around it, and the sky as much
        // of it as they leave open
        terrainSun = smoothstep(-6.0, 5.0, relief.y);
        terrainSky = surface.w;

        // the noise that varies the landscape, at four scales
        let macro_ = terrainNoise(p, dpx, dpy, 4100.0);
        let broad = terrainNoise(p, dpx, dpy, 830.0);
        let medium = terrainNoise(p, dpx, dpy, 131.0);
        let fine = terrainNoise(p, dpx, dpy, 27.0);

        // How far it is to the water of the nearest river, along a ragged edge. There is none where the map
        // has no width for it.
        #ifdef WILDERNESS
        let riverHalf = 0.0;
        let riverEdge = 100.0;
        let riverside = 0.0;
        #else
        let river = textureSampleGrad(terrainRiverMap, terrainRiverMapSampler, uv, dpx * level.x, dpy * level.x);
        let riverHalf = river.a * ${RIVER_HALF}.0;
        let riverMiddle = abs(river.r * 2.0 - 1.0) * ${RIVER_REACH}.0;
        let riverEdge = riverMiddle - riverHalf + ((fine.r - 0.5) * 2.6 + (medium.b - 0.5) * 2.4) * clamp(riverHalf / 5.0, 0.3, 1.2) +
                        step(riverHalf, 0.4) * 100.0;
        let riverside = (1.0 - smoothstep(12.0, 44.0, riverMiddle)) * (1.0 - edge);
        #endif

        // Grass and moss - lush where water gathers, bleached on the dry, exposed ground, and turning
        // to the browns of heather and moor in places, more of it higher up.
        let dry = smoothstep(0.3, 0.75, 0.5 - riverside * 0.25 + ridge * 0.8 + (macro_.r - 0.5) * 0.7 + (broad.g - 0.5) * 0.7 + (medium.b - 0.5) * 0.35);
        let moor = smoothstep(0.5, 0.75, broad.a * 0.6 + medium.a * 0.4 + clamp(pos.y / 2600.0, 0.0, 0.2));
        var color = mix(vec3f(0.05, 0.082, 0.02), vec3f(0.108, 0.112, 0.036), vec3f(dry));
        color = mix(color, vec3f(0.078, 0.066, 0.029), vec3f(moor * 0.7));

        // In autumn the grass is bleached to straw, and between it the blueberry and the dwarf birch have turned.
        #ifdef AUTUMN
        color = mix(vec3f(0.088, 0.086, 0.021), vec3f(0.185, 0.128, 0.034), vec3f(dry));
        let mossy = smoothstep(0.46, 0.66, macro_.a * 0.45 + broad.b * 0.4 + medium.g * 0.15 - ridge * 0.2);
        color = mix(color, vec3f(0.058, 0.066, 0.02), vec3f(mossy * 0.75));
        let heath = smoothstep(0.4, 0.62, broad.a * 0.4 + medium.a * 0.35 + fine.r * 0.25 + clamp(pos.y / 4000.0, 0.0, 0.1));
        color = mix(color, mix(vec3f(0.21, 0.079, 0.016), vec3f(0.135, 0.034, 0.014), vec3f(smoothstep(0.42, 0.62, medium.r * 0.3 + fine.a * 0.3 + broad.r * 0.4))), vec3f(heath * (0.85 - 0.45 * mossy)));
        #endif
        color = color * (0.6 + fine.g * 0.5 + medium.g * 0.3);

        #ifdef WILDERNESS
        let road = 100.0;
        let farmed = 0.0;
        let yard = vec3f(0.0);
        let glow = 0.0;
        let lawn = 0.0;
        let gravel = 0.0;
        let paving = 0.0;
        let soil = 0.0;
        #else

        // How far it is to the middle of the nearest road. The map has the way to it, which turns around
        // halfway between two roads - no road runs there, as it is still far from both.
        let settlement = textureSampleGrad(terrainSettlementMap, terrainSettlementMapSampler, uv, dpx * level.x, dpy * level.x);
        let road = length((settlement.rg * 2.0 - 1.0) * ${ROAD_REACH}.0) + step(uniform.terrainOuterLevel.z, settlement.b) * 100.0;

        // Meadows around the villages, in strips and plots, some of them mown.
        let plots = terrainRotate(p, 0.6) / vec2f(132.0, 58.0) + (medium.rg - 0.5) * 0.35;
        let plot = terrainHash2(floor(plots));
        let farmed = smoothstep(0.12, 0.42, settlement.a + (broad.g - 0.5) * 0.35) * smoothstep(0.0, 0.03, settlement.a) *
                     (1.0 - smoothstep(0.16, 0.36, slope)) * smoothstep(2.5, 5.0, pos.y);
        let border = min(abs(fract(plots.x) - 0.5) * -132.0 + 66.0, abs(fract(plots.y) - 0.5) * -58.0 + 29.0);
        var meadow = mix(vec3f(0.066, 0.118, 0.02), vec3f(0.15, 0.148, 0.045), vec3f(plot.x * plot.x));
        meadow = meadow * (0.75 + plot.y * 0.35 + (fine.g - 0.5) * 0.25);
        meadow = meadow * mix(1.0, 0.62, (1.0 - smoothstep(0.8, 2.2, border)) * (1.0 - smoothstep(1.0, 5.0, footprint)));
        #ifdef AUTUMN
        meadow = meadow * vec3f(1.12, 0.86, 0.95);
        #endif
        color = mix(color, meadow, vec3f(farmed * 0.8));

        // The yards of the villages, from the map of whichever this is in.
        var yard = vec3f(0.0);
        var glow = 0.0;
        if (settlement.a > 0.004) {
            for (var v: i32 = 0; v < ${MAX_VILLAGES}; v = v + 1) {
                let village = uniform.terrainVillages[v];
                let q = (p - village.xy) * village.z;
                if (village.w > 0.0 && max(abs(q.x), abs(q.y)) < 0.5) {
                    let painted = textureSampleGrad(terrainVillageMaps, terrainVillageMapsSampler, q + 0.5, v, dpx * village.z, dpy * village.z);
                    yard = painted.rgb;
                    #ifdef WINTER
                        glow = painted.a * uniform.terrainLamps;
                    #endif
                    break;
                }
            }
        }
        let lawn = smoothstep(0.15, 0.4, yard.g);
        let crisp = mix(1.0, 2.6, 1.0 - smoothstep(0.4, 2.0, footprint));
        let gravel = clamp((yard.r - 0.5 + (fine.b - 0.5) * 0.3) * crisp + 0.5, 0.0, 1.0) * step(0.02, yard.r);
        let paving = clamp((yard.b - 0.5) * crisp + 0.5, 0.0, 1.0);
        let soil = min(gravel, smoothstep(0.5, 0.8, yard.g));
        color = mix(color, mix(vec3f(0.05, 0.1, 0.018), vec3f(0.125, 0.165, 0.045), vec3f(yard.g)) * (0.8 + fine.g * 0.4), vec3f(lawn * 0.9));
        #endif

        // in winter nothing is green, and what the snow leaves of the grass and the heather is straw and brown
        #ifdef WINTER
        color = vec3f(0.96, 0.72, 0.46) * dot(color, vec3f(0.3, 0.6, 0.1));
        #endif

        // Birch scrub and spruce on the lower slopes, in the shelter of the gullies, dense and dark.
        let shelter = broad.r * 0.45 + macro_.b * 0.4 + 0.075 + (medium.r - 0.5) * 0.5 + (fine.a - 0.5) * 0.25 - ridge * 0.5 +
                      riverside * 0.07;
        var forest = smoothstep(0.53, 0.66, shelter) * (1.0 - smoothstep(0.75, 1.05, slope + (medium.b - 0.5) * 0.5)) *
                     (1.0 - smoothstep(170.0, 330.0, pos.y + (broad.b - 0.5) * 160.0)) * smoothstep(5.0, 13.0, pos.y) * (1.0 - farmed) * smoothstep(5.0, 9.0, road) *
                     smoothstep(2.0, 5.0, riverEdge) * (1.0 - max(lawn, max(gravel, paving)));
        var trees = mix(vec3f(0.018, 0.034, 0.012), vec3f(0.046, 0.074, 0.02), vec3f(medium.g * 0.5 + fine.b * 0.5));

        // the birches are bare then, and only the spruces stay green
        let spruces = smoothstep(0.5, 0.68, broad.a * 0.7 + medium.a * 0.3);
        #ifdef WINTER
        trees = mix(vec3f(0.074, 0.062, 0.056), vec3f(0.022, 0.038, 0.024), vec3f(spruces * 0.85)) * (0.7 + fine.b * 0.6);
        #endif

        // in autumn the birches turn, a whole slope of them alike, and here and there one of them further than the others
        let leaf = 0.5 + (medium.g * 0.5 + fine.b * 0.5 - 0.5) * 2.4;
        #ifdef AUTUMN
        trees = mix(terrainTurned(leaf), vec3f(0.024, 0.044, 0.018), vec3f(spruces * 0.8 + 0.06));
        #endif

        // The floor of the woods, in the shade of the trees and as dark a green as they are. It reaches as far
        // as the trees do, so there is little to see of them growing out of it.
        let wooded = smoothstep(0.03, 0.4, forest);
        color = mix(color, trees * 0.45, vec3f(wooded * 0.95));

        // up close, the crowns of the trees on it
        let crownDetail = 1.0 - smoothstep(1.2, 3.5, footprint);
        var crownNormal = vec2f(0.0);
        if (crownDetail > 0.0 && forest > 0.01) {
            // where the trees themselves stand on the crowns, all that is left of those is the shade under them
            #ifdef WINTER
                let standing = (1.0 - smoothstep(${TREE_RANGE}.0 * 0.5, ${TREE_RANGE}.0 * 0.72, distance(uniform.view_position, pos))) * crownDetail;
            #else
                let standing = (1.0 - smoothstep(${TREE_RANGE}.0 * 0.55, ${TREE_RANGE}.0 * 0.85, distance(uniform.view_position, pos))) * crownDetail;
            #endif
            let crown = terrainCrowns(p, footprint, forest, standing);
            color = color * (1.0 - (1.0 - crown.cover) * crownDetail * crown.shadow * (0.55 - 0.3 * wooded));
            #ifdef AUTUMN
            trees = mix(trees, mix(terrainTurned(leaf + (crown.leaf - 0.5) * 0.6), vec3f(0.024, 0.044, 0.018), vec3f(step(crown.kind, 0.06 + 0.8 * spruces))), vec3f(crownDetail));
            #endif
            trees = trees * mix(vec3f(0.55), crown.shade * 0.75, vec3f(crownDetail));
            forest = mix(forest, crown.cover, crownDetail);
            color = color * (1.0 - (0.6 - 0.5 * wooded) * forest * standing);
            forest = forest * (1.0 - 0.9 * standing);
            crownNormal = crown.normal * crownDetail * (1.0 - standing);
        } else {
            trees = trees * 0.55;
        }
        color = mix(color, trees, vec3f(forest));

        // Scree - loose stone in the runs below the faces.
        let runs = slope + (medium.b - 0.5) * 0.5 + (fine.r - 0.5) * 0.3 - ridge * 0.25;
        let scree = smoothstep(0.62, 0.8, runs) * smoothstep(0.42, 0.62, medium.a * 0.5 + broad.r * 0.5) *
                    smoothstep(60.0, 190.0, pos.y) * (1.0 - max(forest, wooded));
        color = mix(color, mix(vec3f(0.11, 0.105, 0.095), vec3f(0.2, 0.192, 0.175), vec3f(fine.b)), vec3f(scree * 0.85));

        // Bare rock, where it is too steep for anything to hold on to it. The grass climbs up the faces
        // along every ledge and gully, so the line between them is ragged at every scale.
        let upright = terrainUpright(N);
        var bare = slope + (broad.b - 0.5) * 0.9 + (medium.g - 0.5) * 0.95 + (fine.r - 0.5) * 0.7 + ridge * 0.9 +
                   smoothstep(250.0, 700.0, pos.y) * 0.3;
        var ledge = 0.0;
        #ifdef WINTER
        if (bare > 0.98 || slope > 0.2) {
        #else
        if (bare > 0.98) {
        #endif
            ledge = terrainLedges(pos, upright, 150.0, footprint);
            bare = bare - smoothstep(0.52, 0.74, ledge) * 0.75;
        }

        // and the knolls the ice has scraped bare, all over the low land by the sea
        let knoll = smoothstep(0.53, 0.63, medium.g * 0.42 + fine.b * 0.23 + broad.a * 0.35 + ridge * 0.35) *
                    (1.0 - smoothstep(50.0, 150.0, pos.y)) * smoothstep(3.6, 7.0, road) * (1.0 - max(lawn, max(gravel, paving)));
        var rock = max(smoothstep(0.98, 1.2, bare), knoll * 0.9) * (1.0 - lawn) * (1.0 - 0.9 * wooded);
        var stoneTilt = vec3f(0.0);
        if (rock > 0.002) {
            let stone = terrainStone(pos, N, upright, broad, medium, fine, footprint);
            color = mix(color, stone.color, vec3f(rock));
            stoneTilt = stone.tilt;
        }

        // Snow left over from the winter in the high, shaded gullies.
        let drift = smoothstep(0.25, 0.6, -ridge + (medium.r - 0.5) * 0.5) * smoothstep(430.0, 640.0, pos.y + (broad.a - 0.5) * 260.0);
        #ifdef WINTER
            let snow = 0.0;
        #else
            let snow = smoothstep(0.35, 0.5, drift + (fine.b - 0.5) * 0.3) * (1.0 - smoothstep(1.3, 1.8, slope));
        #endif

        // The shore - slabs of rock washed clean by the waves, dark with weed at the waterline, and in
        // some of the sheltered bays a beach of shell sand. The band widens with the size of a pixel,
        // so a distant shoreline stays a soft band rather than a line too thin to draw.
        let shoreHeight = pos.y + (medium.r - 0.5) * 3.5 + (fine.g - 0.5) * 3.0;
        let washed = mix(1.2, 5.5, smoothstep(0.35, 0.7, broad.b * 0.6 + medium.a * 0.4));
        let shore = 1.0 - smoothstep(washed, washed + 1.6 + footprint * 0.12, shoreHeight + farmed * 2.5);
        let beach = smoothstep(0.57, 0.64, macro_.a * 0.4 + broad.g * 0.6) * (1.0 - smoothstep(0.1, 0.3, slope));
        var shoreColor = mix(vec3f(0.12, 0.112, 0.095), vec3f(0.225, 0.212, 0.186), vec3f(fine.b * 0.6 + medium.g * 0.4));
        shoreColor = mix(shoreColor, vec3f(0.38, 0.345, 0.27), vec3f(beach));
        shoreColor = mix(vec3f(0.068, 0.062, 0.042), shoreColor, vec3f(smoothstep(0.6, 1.9, shoreHeight + beach)));
        color = mix(color, shoreColor, vec3f(shore));

        // The stones along the rivers, wide bars of them in some of the bends, wet at the edge of the water.
        #ifdef WILDERNESS
        let stones = 0.0;
        #else
        let bars = mix(1.0, 11.0, smoothstep(0.45, 0.7, medium.a * 0.65 + broad.g * 0.35)) * clamp(riverHalf / 6.0, 0.3, 1.2);
        let stones = (1.0 - smoothstep(bars * 0.6, bars + 0.8 + footprint * 0.3, riverEdge)) * step(0.4, riverHalf) * (1.0 - edge);
        color = mix(color, mix(vec3f(0.135, 0.128, 0.112), vec3f(0.27, 0.258, 0.23), vec3f(fine.b * 0.6 + medium.g * 0.4)) * mix(0.5, 1.0, smoothstep(0.0, 1.6, riverEdge)), vec3f(stones * 0.92));
        #endif

        // the pads the enemy bases stand on, which do not overlap
        var pads = 0.0;
        #ifndef WILDERNESS
        for (var s: i32 = 0; s < ${MAX_SITES}; s = s + 1) {
            let site = uniform.terrainSites[s];
            let away = length(p - site.xy);
            if (away < (site.z + 8.0) * site.w) {
                pads = 1.0 - smoothstep(site.z * 0.8, site.z * 0.95, away + (fine.g - 0.5) * 14.0);
                let ring = 1.0 - smoothstep(4.0, 7.0, abs(away - site.z * 0.6));
                color = mix(color, vec3f(0.19, 0.175, 0.15) * (0.8 + fine.a * 0.4), vec3f(pads));
                color = mix(color, vec3f(0.1, 0.095, 0.088), vec3f(ring * pads * 0.8));
                break;
            }
        }
        #endif

        // How much each of the textured layers covers here, following the same mixes as the color - the trees
        // over the grass, then the scree, the rock, the stones and the sand of the shore, and the pads.
        let slabs = max(shore * (1.0 - beach), stones);
        let sands = shore * beach;
        let overSand = 1.0 - pads;
        let overStones = (1.0 - sands) * overSand;
        let overScree = (1.0 - rock) * (1.0 - slabs) * overStones;
        let overTrees = (1.0 - scree * 0.85) * overScree;
        let grass = (1.0 - forest) * overTrees;
        let treeWeight = forest * overTrees;
        let rockWeight = scree * 0.85 * overScree + (rock * (1.0 - slabs) + slabs) * overStones;
        let weights = vec4f((1.0 - dry) * grass, dry * grass, pads, sands * overSand);
        let indices = vec4i(0, 1, ${SOIL}, ${SAND});

        // the detail of the layers that cover enough of this pixel to show
        var ratio = vec3f(0.0);
        var normal = vec2f(0.0);
        var total = 0.0;
        for (var i: i32 = 0; i < 4; i = i + 1) {
            if (weights[i] > 0.03) {
                let detail = terrainLayer(indices[i], weights[i], p, dpx, dpy, footprint, 0.0);
                ratio = ratio + detail.albedo;
                normal = normal + detail.normal;
                total = total + weights[i];
            }
        }
        if (rockWeight > 0.03) {
            let detail = terrainRock(rockWeight, pos, N, dposx, dposy, footprint);
            ratio = ratio + detail.albedo;
            normal = normal + detail.normal;
            total = total + rockWeight;
        }
        if (treeWeight > 0.03) {
            ratio = ratio + vec3f(treeWeight);
            normal = normal + treeWeight * crownNormal;
            total = total + treeWeight;
        }
        if (total > 0.0) {
            ratio = ratio / total;
            terrainDetailNormal = normal / total;
        } else {
            ratio = vec3f(1.0);
            terrainDetailNormal = vec2f(0.0);
        }
        terrainRockNormal = terrainRockNormal + stoneTilt * rockWeight;

        color = color * clamp(ratio, vec3f(0.2), vec3f(3.0));

        // The snow of the winter. It lies on everything that is not too steep to hold it, and on the ledges and
        // in the gullies of what is. The wind blows it off the knolls in places, so stones and heather stick out of
        // it, and the tide keeps the shore clear of it, in a dark band all along the sea, but not around the lakes.
        var cover = 0.0;
        var white = vec3f(0.0);
        #ifdef WINTER
        let bits = terrainNoiseLod(p, 8.5, footprint);
        let exposed = smoothstep(0.42, 0.62, macro_.g * 0.4 + broad.r * 0.6);

        // it slides off the faces, along the grooves that run down them, and catches on the edges of the stone
        let faces = smoothstep(0.6, 1.05, slope);
        var grooves = 0.0;
        if (faces > 0.0) {
            grooves = (terrainStreaks(pos, upright, 44.0, footprint) - 0.5) * 1.5 + (0.5 - terrainStreaks(pos, upright, 13.0, footprint)) * 0.6 - clamp(terrainRockNormal.y, -0.4, 0.4) * 0.9;
        }
        let steep = slope + (broad.b - 0.5) * 0.35 + ridge * 0.55 - smoothstep(0.42, 0.7, ledge) * 0.6 - smoothstep(150.0, 500.0, pos.y) * 0.2 +
                    (medium.g - 0.5) * 0.7 * mix(0.55, 1.1, exposed) + mix(((fine.r - 0.5) * 0.6 + (bits.b - 0.5) * 0.5) * mix(0.55, 1.1, exposed), grooves, faces);
        let blown = smoothstep(0.57, 0.73, fine.b * 0.35 + bits.r * 0.4 + medium.g * 0.25 + min(slope, 0.7) * 0.14 + ridge * 0.2 - 0.09 + exposed * 0.11) * (1.0 - 0.85 * faces);
        #ifdef WILDERNESS
        let lake = 0.0;
        #else
        let lake = smoothstep(0.35, 0.6, settlement.b) * uniform.terrainOuterLevel.w;
        #endif
        let tide = mix(1.2, 3.2, smoothstep(0.35, 0.7, broad.b * 0.6 + medium.a * 0.4)) - lake * 6.0;

        // under the trees it is strewn with needles and twigs, and their crowns hide it from above
        let strewn = smoothstep(0.35, 0.65, bits.g * 0.55 + fine.b * 0.45);
        cover = (1.0 - smoothstep(1.1, mix(1.5, 1.78, faces), steep)) * (1.0 - blown * 0.85 * (1.0 - max(farmed, lawn))) *
                smoothstep(tide, tide + 0.6 + footprint * 0.08, shoreHeight + farmed * 2.5) * mix(0.3, 1.0, smoothstep(0.0, 2.0, riverEdge)) *
                (1.0 - forest * mix(0.62, 0.86, spruces) * mix(0.75, 1.0, strewn)) * (1.0 - wooded * mix(0.34, 0.72, strewn)) *
                (1.0 - pads * mix(0.58, 0.95, smoothstep(0.25, 0.75, fine.a * 0.45 + bits.a * 0.55)));
        white = mix(vec3f(0.62, 0.66, 0.72), vec3f(0.8, 0.82, 0.85), vec3f(smoothstep(0.3, 0.7, fine.g * 0.4 + bits.g * 0.3 + medium.r * 0.3)));
        color = mix(color, vec3f(0.075, 0.074, 0.076) * (0.6 + 4.0 * color.g), vec3f(rock * 0.75));
        color = mix(color * (1.0 - 0.4 * shore * (1.0 - lake)), white, vec3f(cover));

        // soft drifts cover the grain of whatever is under them
        let drifts = (bits.rb - 0.5) * 0.2 + (fine.ga - 0.5) * 0.26;
        terrainDetailNormal = mix(terrainDetailNormal, drifts, vec2f(cover));
        terrainRockNormal = terrainRockNormal * (1.0 - cover * 0.85);

        // the shade is filled with the light from all the snow around
        terrainFill = vec3f(1.55, 1.42, 1.22);
        #endif

        // the ground around the houses, of gravel, dug over, or paved
        color = mix(color, vec3f(0.2, 0.186, 0.16) * (0.78 + fine.a * 0.44), vec3f(gravel * 0.92));
        color = mix(color, vec3f(0.058, 0.04, 0.026) * (0.7 + fine.r * 0.6), vec3f(soil));
        color = mix(color, vec3f(0.115, 0.114, 0.116) * (0.85 + fine.r * 0.3), vec3f(paving));

        // and the lines painted on it, which are gravel and paving at once
        #ifndef WINTER
            color = mix(color, vec3f(0.5), vec3f(smoothstep(0.5, 0.72, min(yard.r, yard.b)) * 0.85));
        #endif

        // trodden down around the houses, and cleared where they park
        let trodden = smoothstep(0.35, 0.65, fine.a * 0.5 + fine.r * 0.5);
        #ifdef WINTER
        color = mix(color, white * 0.85, vec3f(max(gravel, soil) * mix(0.6, 0.95, trodden)));
        color = mix(color, white * 0.7, vec3f(paving * trodden * 0.6));
        #endif

        // the roads - worn, pale asphalt between shoulders of gravel
        let roadSoft = 0.35 + footprint * 0.6;
        let shoulder = (1.0 - smoothstep(3.9 - roadSoft, 3.9 + roadSoft, road)) * (1.0 - edge);
        let asphalt = (1.0 - smoothstep(2.6 - roadSoft, 2.6 + roadSoft, road)) * (1.0 - edge);
        color = mix(color, vec3f(0.19, 0.178, 0.155) * (0.8 + fine.a * 0.4), vec3f(shoulder * 0.85));
        color = mix(color, vec3f(0.105, 0.105, 0.108) * (0.9 + fine.r * 0.2), vec3f(asphalt));

        // ploughed in winter, with snow along their sides, and some of it left between the tracks of the wheels
        #ifdef WINTER
        let tracks = 1.0 - smoothstep(0.35, 0.8, abs(road - 1.15));
        let kept = mix(0.2, 0.8, smoothstep(0.38, 0.62, medium.b * 0.4 + broad.r * 0.6));
        color = mix(color, white, vec3f(shoulder * (1.0 - asphalt) * 0.95));
        color = mix(color * (1.0 - asphalt * 0.3), white * 0.68, vec3f(asphalt * kept * (1.0 - tracks * 0.7)));
        #endif

        color = mix(color, vec3f(0.72, 0.75, 0.78), vec3f(snow));
        terrainDetailNormal = terrainDetailNormal * (1.0 - snow * 0.8) * (1.0 - max(asphalt, paving) * 0.85) * (1.0 - gravel * 0.5);
        terrainRockNormal = terrainRockNormal * (1.0 - snow * 0.8);

        // the rivers, over all of it, but not over the sea they run into
        #ifndef WILDERNESS
        let riverSoft = 0.3 + footprint * 0.6;
        let water = (1.0 - smoothstep(-riverSoft, riverSoft, riverEdge)) * (1.0 - edge);
        if (water > 0.002) {
            let flow = normalize(river.gb * 2.0 - 1.0 + vec2f(0.0001, 0.0));
            let stream = terrainRiver(pos, N, flow, clamp(-riverEdge / max(riverHalf, 0.5), 0.0, 1.0), fine, footprint);
            color = mix(color, stream.color, vec3f(water));
            terrainNormal = normalize(mix(N, stream.normal, vec3f(water)));
            terrainShine = terrainShine * water;
            terrainDetailNormal = terrainDetailNormal * (1.0 - water);
            terrainRockNormal = terrainRockNormal * (1.0 - water);

            // ice grows out from the banks, all the way across where the water is slow
            #ifdef WINTER
            let steepness = max(dot(N.xz, flow) / N.y, 0.0);
            let grown = mix(0.4, 9.0, smoothstep(0.42, 0.62, broad.r * 0.6 + medium.b * 0.4)) + (fine.b - 0.5) * 4.0;
            let frozen = (1.0 - smoothstep(grown - 0.4, grown + 0.4 + footprint * 0.5, -riverEdge)) * (1.0 - smoothstep(0.05, 0.16, steepness)) * water;
            color = mix(color, mix(vec3f(0.24, 0.3, 0.33), white, vec3f(smoothstep(0.35, 0.6, fine.g * 0.6 + medium.r * 0.4))), vec3f(frozen));
            terrainShine = terrainShine * (1.0 - frozen);
            #endif
        }
        #endif

        // the light from the windows and the lamps, on the snow around them
        #ifdef WINTER
        terrainShine = terrainShine + color * vec3f(1.0, 0.5, 0.17) * glow;
        color = color * uniform.snow_tint;
        snowTinted = uniform.snow_tint;
        #endif
        dAlbedo = color;
    }
`;

const normalWGSL = /* wgsl */ `
    fn getNormal() {
        // the normal maps of the layers, bent around the slope of the ground
        let N = terrainNormal;
        let T = normalize(vec3f(1.0, 0.0, 0.0) - N * N.x);
        let B = normalize(vec3f(0.0, 0.0, 1.0) - N * N.z);
        dNormalW = normalize(N + (T * terrainDetailNormal.x - B * terrainDetailNormal.y) * 0.9 + terrainRockNormal);
    }
`;

const lightWGSL = /* wgsl */ `
    fn getLightDiffuse(worldNormal: vec3f, viewDir: vec3f, lightDirNorm: vec3f) -> f32 {
        return max(dot(worldNormal, -lightDirNorm), 0.0) * terrainSun * cloudShadow(vPositionW);
    }
`;

const emissiveWGSL = /* wgsl */ `
    fn getEmission() {
        dEmission = terrainShine;
    }
`;

const ambientWGSL = /* wgsl */ `
    fn modifyAmbient(ambient: vec3f, worldNormal: vec3f) -> vec3f {
        #ifdef WINTER
            return snowAmbient(ambient) * terrainSky * terrainFill;
        #else
            return ambient * terrainSky;
        #endif
    }

    fn getReflectionOcclusion() -> f32 {
        return terrainSky;
    }
`;

// the same in GLSL
const declarationGLSL = /* glsl */ `
    // how much of the sun and of the sky reaches the ground, past the mountains around it
    float terrainSun = 1.0;
    float terrainSky = 1.0;

    #ifdef WINTER
        ${snowLightGLSL}
    #endif

    // how much stronger the light of the sky gets by what the ground reflects back
    vec3 terrainFill = vec3(1.0);

    // the light the water of the rivers reflects
    vec3 terrainShine = vec3(0.0);
`;

const diffuseGLSL = /* glsl */ `
    uniform sampler2D terrainNoiseMap;
    uniform mediump sampler2DArray terrainAlbedoMaps;
    uniform mediump sampler2DArray terrainNormalMaps;
    uniform highp sampler2D terrainReliefMap;
    uniform sampler2D terrainSurfaceMap;
    uniform highp sampler2D terrainOuterReliefMap;
    uniform sampler2D terrainOuterSurfaceMap;
    uniform sampler2D terrainSettlementMap;
    uniform sampler2D terrainRiverMap;
    uniform mediump sampler2DArray terrainVillageMaps;
    uniform vec4 terrainVillages[${MAX_VILLAGES}];
    uniform vec3 terrainSunDir;
    uniform vec4 terrainSunColor;

    // how bright the light from the windows and the lamps of the villages is on the snow
    #ifdef WINTER
        uniform float terrainLamps;
    #endif
    uniform vec4 terrainLevel;
    uniform vec4 terrainOuterLevel;
    uniform vec4 terrainSites[${MAX_SITES}];
    uniform vec4 terrainLayers[${LAYER_COUNT}];

    // the normal of the ground, from its maps
    vec3 terrainNormal;

    // the normal maps of the layers, blended in getAlbedo for getNormal - x and z on the ground
    vec2 terrainDetailNormal;

    // the bend of the normal of the rock, in the world
    vec3 terrainRockNormal = vec3(0.0);

    float terrainHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }

    vec2 terrainHash2(vec2 p) {
        return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
    }

    vec2 terrainRotate(vec2 v, float a) {
        float c = cos(a);
        float s = sin(a);
        return vec2(v.x * c - v.y * s, v.x * s + v.y * c);
    }

    // How a layer's texture differs from its mean - its brightness in full, and its tint only in part,
    // measured with a floor, so a channel that is nearly black on average (the blue of grass) does not
    // turn a few bright texels into sparkles.
    vec3 terrainRatio(vec3 albedo, vec3 mean) {
        const vec3 luma = vec3(0.2126, 0.7152, 0.0722);
        float a = dot(albedo, luma);
        float m = dot(mean, luma);
        vec3 tint = ((albedo + 0.03) / (a + 0.03)) / ((mean + 0.03) / (m + 0.03));
        return a / m * mix(vec3(1.0), clamp(tint, vec3(0.6), vec3(1.6)), 0.6);
    }

    // One texture sample of a layer, with its own rotation and offset, and the gradients turned to
    // match, so the mip level is right at the seams between the samples.
    void terrainSample(float layer, vec2 st, vec2 dx, vec2 dy, float angle, vec2 offset, out vec3 albedo, out vec2 normal) {
        vec2 uv = terrainRotate(st, angle) + offset;
        vec2 gx = terrainRotate(dx, angle);
        vec2 gy = terrainRotate(dy, angle);
        albedo = textureGrad(terrainAlbedoMaps, vec3(uv, layer), gx, gy).rgb;
        normal = terrainRotate(textureGrad(terrainNormalMaps, vec3(uv, layer), gx, gy).xy * 2.0 - 1.0, -angle);
    }

    // Hex tiling - a grid of hexagons, each with its own random turn and shift of a texture, blended
    // over the triangles between their centers, so the texture never lines up into a repeating grid
    // (after Mikkelsen, Practical Real-Time Hex-Tiling, and Heitz and Neyret's triangle grid). Returns
    // the weights of the three hexagons around a point, and where they are in the grid.
    vec3 terrainHexGrid(vec2 st, out vec2 v1, out vec2 v2, out vec2 v3) {
        vec2 grid = st * 3.4641016;
        vec2 skewed = vec2(grid.x, grid.y * 1.15470054 - grid.x * 0.57735027);
        vec2 base = floor(skewed);
        vec3 f = vec3(fract(skewed), 0.0);
        f.z = 1.0 - f.x - f.y;
        if (f.z > 0.0) {
            v1 = base; v2 = base + vec2(0.0, 1.0); v3 = base + vec2(1.0, 0.0);
            return vec3(f.z, f.y, f.x);
        }
        v1 = base + vec2(1.0); v2 = base + vec2(1.0, 0.0); v3 = base + vec2(0.0, 1.0);
        return vec3(-f.z, 1.0 - f.y, 1.0 - f.x);
    }

    // a layer's texture, hex tiled
    void terrainHexSample(float layer, vec2 st, vec2 dx, vec2 dy, out vec3 albedo, out vec2 normal) {
        vec2 v1, v2, v3;
        vec3 w = pow(terrainHexGrid(st, v1, v2, v3), vec3(6.0));

        // most points are well inside of a single hexagon, and the others are too faint there to be seen
        w = max(w / (w.x + w.y + w.z) - 0.04, vec3(0.0));
        w /= w.x + w.y + w.z;

        albedo = vec3(0.0);
        normal = vec2(0.0);
        vec3 a;
        vec2 n;
        if (w.x > 0.0) {
            terrainSample(layer, st, dx, dy, terrainHash(v1 + layer) * 6.2832, terrainHash2(v1 * 1.7 + layer), a, n);
            albedo += a * w.x;
            normal += n * w.x;
        }
        if (w.y > 0.0) {
            terrainSample(layer, st, dx, dy, terrainHash(v2 + layer) * 6.2832, terrainHash2(v2 * 1.7 + layer), a, n);
            albedo += a * w.y;
            normal += n * w.y;
        }
        if (w.z > 0.0) {
            terrainSample(layer, st, dx, dy, terrainHash(v3 + layer) * 6.2832, terrainHash2(v3 * 1.7 + layer), a, n);
            albedo += a * w.z;
            normal += n * w.z;
        }
    }

    ${groundNoiseChunks.glsl}
    // how much a face looks along the two upright planes, which only counts one of them for most faces
    vec2 terrainUpright(vec3 N) {
        vec2 w = abs(N.xz) + 0.001;
        w = max(w / (w.x + w.y) - 0.12, vec2(0.0));
        return w / (w.x + w.y);
    }

    // noise stretched upright on the two upright planes, mixed by which one a face looks along - the
    // gullies and the streaks the water leaves running down the faces of the rock
    float terrainStreaks(vec3 pos, vec2 w, float scale, float footprint) {
        float streaks = 0.0;
        if (w.x > 0.0) { streaks += terrainNoiseLod(vec2(pos.z, pos.y * 0.2), scale, footprint).r * w.x; }
        if (w.y > 0.0) { streaks += terrainNoiseLod(vec2(pos.x, pos.y * 0.2), scale, footprint).r * w.y; }
        return streaks;
    }

    // noise stretched level on the same two planes - the ledges across the faces
    float terrainLedges(vec3 pos, vec2 w, float scale, float footprint) {
        float ledges = 0.0;
        if (w.x > 0.0) { ledges += terrainNoiseLod(vec2(pos.z * 0.24 + pos.y * 0.12, pos.y), scale, footprint).g * w.x; }
        if (w.y > 0.0) { ledges += terrainNoiseLod(vec2(pos.x * 0.24 - pos.y * 0.12, pos.y), scale, footprint).g * w.y; }
        return ledges;
    }

    // Bare rock - gray gneiss in broad bands of darker and lighter stone, with clean, pale slabs where it
    // has broken away, patches stained by iron, and dark streaks where water runs down the faces. The
    // gullies it runs in bend the normal across the face, returned in tilt, in the world.
    vec3 terrainStone(vec3 pos, vec3 N, vec2 upright, vec4 broad, vec4 medium, vec4 fine, float footprint, out vec3 tilt) {
        float level = pos.y + (broad.r - 0.5) * 190.0 + (medium.g - 0.5) * 30.0 + pos.x * 0.1;
        float bands = terrainNoiseLod(vec2(level, 17.3), 110.0, footprint).b;
        vec3 stone = mix(vec3(0.105, 0.103, 0.098), vec3(0.19, 0.185, 0.172), bands * 0.55 + medium.r * 0.45);
        stone = mix(stone, vec3(0.27, 0.262, 0.24), smoothstep(0.5, 0.72, broad.b * 0.45 + medium.b * 0.55) * 0.7);
        stone = mix(stone, vec3(0.165, 0.125, 0.08), smoothstep(0.62, 0.82, medium.a) * 0.3);
        stone *= 0.78 + fine.a * 0.44;

        // the streaks down the faces, and the gullies at two scales
        float steep = smoothstep(0.35, 0.6, 1.0 - N.y);
        if (steep > 0.0) {
            stone *= 1.0 - smoothstep(0.5, 0.75, terrainStreaks(pos, upright, 70.0, footprint)) * 0.42 * steep;
        }
        vec3 across = normalize(vec3(-N.z, 0.0, N.x) + vec3(1e-4, 0.0, 0.0));
        float gully = terrainStreaks(pos, upright, 260.0, footprint);
        float next = terrainStreaks(pos + across * 9.0, upright, 260.0, footprint);
        stone *= mix(1.0, 0.5 + 0.95 * smoothstep(0.28, 0.68, 1.0 - gully), steep);
        tilt = across * clamp((next - gully) * 9.0, -0.6, 0.6);

        float lichen = smoothstep(0.5, 0.75, medium.b * 0.5 + fine.g * 0.5) * (1.0 - steep);
        return mix(stone, vec3(0.085, 0.095, 0.045), lichen * 0.5);
    }

    // four values in 0..1 for a cell, from multiplies alone, without the cost of a sine (after Dave
    // Hoskins, Hash without Sine) - the crowns hash every cell around a pixel
    vec4 terrainHash4(vec2 p) {
        vec4 p4 = fract(p.xyxy * vec4(0.1031, 0.103, 0.0973, 0.1099));
        p4 += dot(p4, p4.wzxy + 33.33);
        return fract((p4.xxyz + p4.yzzw) * p4.zywx);
    }

    // The highest tree crown over a point, in a jittered grid of crowns seven meters apart, of varied
    // size and ragged outline, with fewer of them where the forest thins out. Returns the crown's
    // height squared, which is zero where no crown covers the point, and its offset from the point,
    // radius and id.
    float terrainCrownTop(vec2 cs, float density, out vec2 offset, out float radius, out vec2 id) {
        vec2 base = floor(cs);
        vec2 f = fract(cs);
        float top = 0.0;
        offset = vec2(0.0);
        radius = 1.0;
        id = vec2(0.0);

        // the largest crowns do not reach the point from a cell on the far side of its own
        ivec2 first = ivec2(f.x > 0.69 ? 0 : -1, f.y > 0.69 ? 0 : -1);
        ivec2 last = ivec2(f.x < 0.31 ? 0 : 1, f.y < 0.31 ? 0 : 1);
        for (int j = first.y; j <= last.y; j++) {
            for (int i = first.x; i <= last.x; i++) {
                vec2 cell = base + vec2(float(i), float(j));
                vec4 hash = terrainHash4(cell);
                vec2 o = f - vec2(float(i), float(j)) - 0.15 - hash.xy * 0.7;
                float size = 0.42 + 0.3 * fract(hash.z * 13.0);

                // the lobes reach out by up to 1.16 times its size
                if (hash.w < density * 1.4 - 0.3 && size * size * 1.3456 - dot(o, o) > top) {
                    // A ragged outline of five and three lobes - Chebyshev polynomials of the direction
                    // give the cosines of its multiples without an angle, and swapping and mirroring
                    // the direction turns the lobes from crown to crown.
                    vec2 dir = o * inversesqrt(dot(o, o) + 0.000001);
                    dir = hash.z > 0.5 ? dir : dir.yx;
                    float c = fract(hash.z * 7.0) > 0.5 ? dir.x : -dir.x;
                    float lobes = c * (16.0 * c * c * c * c - 20.0 * c * c + 5.0) * 0.1 + dir.y * (4.0 * dir.y * dir.y - 3.0) * 0.06;
                    float r = size * (1.0 + lobes);
                    // the highest crown over the point - a dome's height squared is r^2 - d^2
                    float height = r * r - dot(o, o);
                    if (height > top) {
                        top = height;
                        offset = o;
                        radius = r;
                        id = cell;
                    }
                }
            }
        }
        return top;
    }

    // the leaves of the autumn, from the last green ones over gold and orange to russet
    #ifdef AUTUMN
    vec3 terrainTurned(float tone) {
        vec3 color = mix(vec3(0.1, 0.1, 0.02), vec3(0.29, 0.142, 0.015), vec3(smoothstep(0.02, 0.34, tone)));
        color = mix(color, vec3(0.29, 0.092, 0.011), vec3(smoothstep(0.38, 0.66, tone)));
        return mix(color, vec3(0.17, 0.036, 0.012), vec3(smoothstep(0.74, 1.0, tone)));
    }
    #endif

    // Tree crowns, each a cluster of smaller clumps of leaves. The crowns are domes that bend the
    // normal, so the sun lights one side of each and leaves the other in shade, and they cast their
    // shadows on the ground between them, which is most of what makes a forest read from the air.
    // Returns how much of the point is under a crown, with the crown's albedo relative to the forest's
    // color and its normal, and how much of the ground there is in the shadow of the trees. The sun's
    // direction comes from the atmosphere's chunks.
    float terrainCrowns(vec2 p, float footprint, float density, float standing, out vec3 shade, out vec2 normal, out float shadow, out vec2 kinds) {
        // the edges of the crowns and of their shadows are softened over a pixel
        float soft = 2.0 * footprint / 7.0 + 0.0001;

        vec2 offset;
        float radius;
        vec2 id;
        float top = terrainCrownTop(p / 7.0, density, offset, radius, id);
        float covered = clamp(top / (radius * soft), 0.0, 1.0);

        // The shadow on the ground which shows between them, from crowns about fifteen meters up. The sun's
        // direction in the world is the sky's own mirrored on x.
        shadow = 0.0;
        vec3 sun = vec3(-dynSkySunDir.x, dynSkySunDir.y, dynSkySunDir.z);
        if (sun.y > 0.02 && covered < 1.0) {
            vec2 reach = sun.xz / max(sun.y, 0.3) * 15.0;
            vec2 casterOffset;
            float casterRadius;
            vec2 casterId;
            float caster = terrainCrownTop((p + reach) / 7.0, density, casterOffset, casterRadius, casterId);
            shadow = clamp(caster / (casterRadius * soft), 0.0, 1.0) * smoothstep(0.02, 0.15, sun.y);
        }
        shade = vec3(1.0);
        normal = vec2(0.0);
        kinds = vec2(1.0, 0.5);
        if (top <= 0.0) {
            return 0.0;
        }
        float h = sqrt(top);
        vec4 hash = terrainHash4(id + 0.5);
        shade = vec3(0.7 + 0.6 * hash.x);
        // a few broadleaf trees lighter and yellower, a few conifers darker and bluer
        float kind = hash.y;
        kinds = hash.yw;
        shade *= kind > 0.85 ? vec3(1.2, 1.1, 0.75) : kind < 0.2 ? vec3(0.8, 0.9, 1.0) : vec3(1.0);
        shade *= 0.65 + 0.35 * h / radius;
        normal = vec2(offset.x, -offset.y) / max(h, 0.35 * radius) * 0.5;

        // the clumps of leaves, close up, where there are no trees standing on them
        float clumps = (1.0 - smoothstep(0.25, 0.9, footprint)) * (1.0 - standing);
        if (clumps > 0.0) {
            vec2 cq = p / 2.2 + id * 3.7;
            vec2 cb = floor(cq);
            vec2 cf = fract(cq);
            float near = 8.0;
            float next = 8.0;
            vec2 co = vec2(0.0);
            for (int j = -1; j <= 1; j++) {
                for (int i = -1; i <= 1; i++) {
                    vec2 o = cf - vec2(float(i), float(j)) - terrainHash4(cb + vec2(float(i), float(j))).xy;
                    float d = dot(o, o);
                    if (d < near) {
                        next = near;
                        near = d;
                        co = o;
                    } else if (d < next) {
                        next = d;
                    }
                }
            }
            // each clump a soft bump, its tilt gone by the border with the next, so there is no crease
            float edge = smoothstep(0.0, 0.2, sqrt(next) - sqrt(near));
            shade *= mix(1.0, 0.82 + 0.3 * (1.0 - min(near * 2.0, 1.0)), clumps);
            normal += vec2(co.x, -co.y) * 0.45 * edge * clumps;
        }

        // the mean of the shades is about 0.88
        shade /= 0.88;
        return covered;
    }

    // A layer's detail at a point, at whichever of three scales of its texture is resolved at this
    // distance - its own size near the ground, eight times larger hex tiled from a few hundred meters,
    // and sixty four times larger, in two turned copies, further out - so there is detail at any
    // altitude, and the texture never repeats in a grid. Returns the albedo relative to the layer's
    // mean, so it varies the color of the landscape rather than replacing it.
    void terrainLayer(int index, float weight, vec2 p, vec2 dpx, vec2 dpy, float footprint, float turn, inout vec3 ratio, inout vec2 normal) {
        vec4 info = terrainLayers[index];
        float size = info.w;
        float texel = size / 1024.0;
        float fade = 1.0 - smoothstep(texel * 64.0 * 1.5, texel * 64.0 * 10.0, footprint);
        if (fade <= 0.0) {
            ratio += weight;
            return;
        }
        float layer = float(index);
        vec2 q = terrainRotate(p, turn);
        vec2 qx = terrainRotate(dpx, turn);
        vec2 qy = terrainRotate(dpy, turn);
        float toMid = smoothstep(texel * 1.5, texel * 6.0, footprint);
        float toFar = smoothstep(texel * 12.0, texel * 48.0, footprint);

        vec3 albedo = vec3(0.0);
        vec2 nrm = vec2(0.0);
        vec3 a;
        vec2 n;
        if (toMid < 0.99) {
            terrainSample(layer, q / size, qx / size, qy / size, 0.37 + layer, vec2(0.0), a, n);
            albedo += a * (1.0 - toMid);
            nrm += n * (1.0 - toMid);
        }
        if (toMid > 0.01 && toFar < 0.99) {
            float mid = size * 8.0;
            terrainHexSample(layer, q / mid, qx / mid, qy / mid, a, n);
            float k = toMid * (1.0 - toFar);
            albedo += a * k;
            nrm += n * 0.6 * k;
        }
        if (toFar > 0.01) {
            float far = size * 64.0;
            vec3 b;
            vec2 m;
            terrainSample(layer, q / far, qx / far, qy / far, 0.61 + layer, vec2(0.37, 0.71) * layer, a, n);
            terrainSample(layer, q / (far * 1.37), qx / (far * 1.37), qy / (far * 1.37), 2.3 + layer, vec2(0.13, 0.52), b, m);
            albedo += (a + b) * 0.5 * toMid * toFar;
            nrm += (n + m) * 0.2 * toMid * toFar;
        }
        ratio += weight * mix(vec3(1.0), terrainRatio(albedo, info.rgb), fade);
        normal += weight * fade * terrainRotate(nrm, -turn);
    }

    // Rock, projected from three sides, so it does not stretch down the cliffs - the aerial scan from
    // above, and the scan of a cliff face on the two upright sides, its normal map bending the normal
    // in the world. Each is measured against its own mean. Hex tiled close up, so neither repeats.
    void terrainRockPlanes(float rockSize, float cliffSize, bool hex, vec3 pos, vec3 dpx, vec3 dpy, vec3 blend, float k,
                           inout vec3 ratio, inout vec2 normal, inout vec3 world) {
        vec3 rockMean = terrainLayers[${ROCK}].rgb;
        vec3 cliffMean = terrainLayers[${CLIFF}].rgb;
        vec3 a;
        vec2 n;
        if (blend.y > 0.0) {
            if (hex) {
                terrainHexSample(${ROCK}.0, pos.xz / rockSize, dpx.xz / rockSize, dpy.xz / rockSize, a, n);
            } else {
                terrainSample(${ROCK}.0, pos.xz / rockSize, dpx.xz / rockSize, dpy.xz / rockSize, 0.3, vec2(0.0), a, n);
            }
            ratio += terrainRatio(a, rockMean) * blend.y * k;
            normal += n * blend.y * k;
        }
        if (blend.x > 0.0) {
            if (hex) {
                terrainHexSample(${CLIFF}.0, pos.zy / cliffSize + 0.5, dpx.zy / cliffSize, dpy.zy / cliffSize, a, n);
            } else {
                terrainSample(${CLIFF}.0, pos.zy / cliffSize, dpx.zy / cliffSize, dpy.zy / cliffSize, 0.0, vec2(0.5), a, n);
            }
            ratio += terrainRatio(a, cliffMean) * blend.x * k;
            world += vec3(0.0, n.y, n.x) * blend.x * k;
        }
        if (blend.z > 0.0) {
            if (hex) {
                terrainHexSample(${CLIFF}.0, pos.xy / cliffSize + 0.25, dpx.xy / cliffSize, dpy.xy / cliffSize, a, n);
            } else {
                terrainSample(${CLIFF}.0, pos.xy / cliffSize, dpx.xy / cliffSize, dpy.xy / cliffSize, 0.0, vec2(0.25), a, n);
            }
            ratio += terrainRatio(a, cliffMean) * blend.z * k;
            world += vec3(n.x, n.y, 0.0) * blend.z * k;
        }
    }

    void terrainRock(float weight, vec3 pos, vec3 N, vec3 dpx, vec3 dpy, float footprint, inout vec3 ratio, inout vec2 normal) {
        float size = terrainLayers[${ROCK}].w;
        float cliffSize = terrainLayers[${CLIFF}].w;
        float texel = size / 1024.0;
        float fade = 1.0 - smoothstep(texel * 8.0 * 1.5, texel * 8.0 * 12.0, footprint);
        if (fade <= 0.0) {
            ratio += weight;
            return;
        }
        vec3 blend = pow(abs(N), vec3(4.0));
        blend = max(blend / (blend.x + blend.y + blend.z) - 0.04, vec3(0.0));
        blend /= blend.x + blend.y + blend.z;
        float toMid = smoothstep(texel * 1.5, texel * 6.0, footprint);
        vec3 detail = vec3(0.0);
        vec2 nrm = vec2(0.0);
        vec3 world = vec3(0.0);
        if (toMid < 0.99) {
            terrainRockPlanes(size, cliffSize, true, pos, dpx, dpy, blend, 1.0 - toMid, detail, nrm, world);
        }
        if (toMid > 0.01) {
            terrainRockPlanes(size * 8.0, cliffSize * 8.0, false, pos, dpx, dpy, blend, toMid, detail, nrm, world);
        }
        // the scans' light slabs, well over twice as bright as their means, would turn whole faces pale
        // - their contrast is kept down, so the color of the stone shows through them
        detail = pow(max(detail, vec3(0.05)), vec3(0.6));
        ratio += weight * mix(vec3(1.0), detail, fade);
        normal += weight * fade * nrm;
        terrainRockNormal += world * weight * fade * 0.8;
    }

    vec3 atmosphereSky(vec3 worldDir);

    // The water of a river - clear over its stones along the banks, dark in the middle, and white where it
    // runs down steeply. The ripples are carried along by it: two copies of the noise drift downstream, each
    // back to where it started before it is stretched out too far, while the other one covers for it.
    vec3 terrainRiver(vec3 pos, vec3 N, vec2 flow, float middle, vec4 fine, float footprint, out vec3 normal) {
        // how steeply it falls along its way, whatever the banks do
        float fall = max(dot(N.xz, flow) / N.y, 0.0);
        vec3 level = normalize(vec3(flow.x * fall, 1.0, flow.y * fall));

        float time = terrainSunColor.w;
        vec2 drift = flow * (3.0 + min(fall, 0.5) * 16.0);
        float phaseA = fract(time * 0.4);
        float phaseB = fract(time * 0.4 + 0.5);
        vec4 rippleA = terrainNoiseLod(pos.xz - drift * phaseA, 13.0, footprint);
        vec4 rippleB = terrainNoiseLod(pos.xz - drift * phaseB + 41.0, 13.0, footprint);
        vec4 ripple = mix(rippleA, rippleB, abs(phaseA * 2.0 - 1.0));

        // the foam is drawn out along the way the water runs, the longer the steeper it is
        float rapid = smoothstep(0.03, 0.24, fall) * smoothstep(0.4, 2.6, pos.y);
        float streaks = ripple.r * 0.65 + ripple.g * 0.35;
        if (rapid > 0.0) {
            float sum = 0.0;
            for (int k = -2; k <= 2; k++) {
                vec2 q = pos.xz + flow * float(k) * (0.8 + 1.4 * rapid);
                sum = sum + mix(terrainNoiseLod(q - drift * phaseA, 19.0, footprint).r, terrainNoiseLod(q - drift * phaseB + 41.0, 19.0, footprint).r, abs(phaseA * 2.0 - 1.0));
            }
            streaks = mix(streaks, clamp((sum * 0.2 - 0.5) * 1.7 + 0.5, 0.0, 1.0) * 0.75 + streaks * 0.25, rapid);
        }
        float foam = smoothstep(0.86 - rapid * 0.5, 1.02 - rapid * 0.28, streaks + (1.0 - middle) * 0.05) * (0.5 + 0.35 * rapid);
        vec3 bed = mix(vec3(0.05, 0.046, 0.03), vec3(0.12, 0.112, 0.085), vec3(fine.b));
        vec3 water = mix(bed, vec3(0.009, 0.03, 0.031), vec3(smoothstep(0.0, 0.55, middle + (ripple.b - 0.5) * 0.3)));

        vec3 V = normalize(view_position - pos);
        float choppy = (0.05 + rapid * 0.3) * (1.0 - smoothstep(0.4, 4.0, footprint));
        vec3 W = normalize(level + vec3(ripple.r + ripple.b - 1.0, 0.0, ripple.g + ripple.a - 1.0) * choppy * 1.6);
        float fresnel = 0.02 + 0.7 * pow(1.0 - max(dot(W, V), 0.0), 5.0);

        // the sky, over the sides of the valley
        vec3 R = reflect(-V, W);
        R = vec3(R.x, abs(R.y) + 0.01, R.z);
        float open = smoothstep(0.0, 0.05 + (1.0 - terrainSky) * 1.2, R.y);
        vec3 shine = atmosphereSky(normalize(R)) * fresnel * mix(0.2, 1.0, open);

        // and the sun glittering in the ripples
        vec3 H = normalize(terrainSunDir + V);
        vec2 toward = H.xz / max(H.y, 0.001) - W.xz / W.y;
        float rough = 0.004 + rapid * 0.03;
        float glint = min((0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0)) * exp(-dot(toward, toward) / (2.0 * rough)) / (8.0 * rough * max(V.y, 0.06)), 30.0);
        shine = shine + terrainSunColor.rgb * terrainSun * (glint * (0.4 + ripple.a * 1.2) / (1.0 + glint));

        vec3 result = mix(water * (1.0 - fresnel), vec3(0.52, 0.565, 0.58), vec3(foam));
        normal = mix(W, level, foam * 0.5);
        terrainShine = shine * (1.0 - foam);
        return result;
    }

    void getAlbedo() {
        vec3 pos = vPositionW;
        vec2 p = pos.xz;

        // how large a pixel is on the ground, used to fade out detail that would only shimmer
        vec2 dpx = dFdx(p);
        vec2 dpy = dFdy(p);
        vec3 dposx = dFdx(pos);
        vec3 dposy = dFdy(pos);
        float footprint = length(abs(dpx) + abs(dpy));

        // the shape of the land, from the maps of this level, blended into those of the one around it
        // towards the edge
        vec4 level = terrainLevel;
        vec2 uv = p * level.x + level.y;
        vec2 relief = texture2D(terrainReliefMap, uv).xy;
        vec4 surface = texture2D(terrainSurfaceMap, uv);
        float edge = smoothstep(level.z, level.w, max(abs(p.x), abs(p.y)));
        if (edge > 0.0) {
            vec4 outer = terrainOuterLevel;
            vec2 outerUv = p * outer.x + outer.y;
            relief = mix(relief, textureGrad(terrainOuterReliefMap, outerUv, dpx * outer.x, dpy * outer.x).xy, edge);
            surface = mix(surface, textureGrad(terrainOuterSurfaceMap, outerUv, dpx * outer.x, dpy * outer.x), edge);
        }
        vec2 lean = surface.xy * 2.0 - 1.0;
        vec3 N = normalize(vec3(lean.x, sqrt(max(1.0 - dot(lean, lean), 0.01)), lean.y));
        terrainNormal = N;

        // the bed of the sea, which can not be seen through the water, is only as dark as the weed at its shore
        if (max(relief.x, pos.y) < ${SEEN_DEPTH}) {
            dAlbedo = vec3(0.068, 0.062, 0.042);
            return;
        }
        float slope = length(N.xz) / N.y;

        // above zero on the ridges, below it in the gullies
        float ridge = surface.z * 2.0 - 1.0;

        // the sun reaches the ground above the shadow of the mountains around it, and the sky as much
        // of it as they leave open
        terrainSun = smoothstep(-6.0, 5.0, relief.y);
        terrainSky = surface.w;

        // the noise that varies the landscape, at four scales
        vec4 macro_ = terrainNoise(p, dpx, dpy, 4100.0);
        vec4 broad = terrainNoise(p, dpx, dpy, 830.0);
        vec4 medium = terrainNoise(p, dpx, dpy, 131.0);
        vec4 fine = terrainNoise(p, dpx, dpy, 27.0);

        // How far it is to the water of the nearest river, along a ragged edge. There is none where the map
        // has no width for it.
        #ifdef WILDERNESS
        float riverHalf = 0.0;
        float riverEdge = 100.0;
        float riverside = 0.0;
        #else
        vec4 river = textureGrad(terrainRiverMap, uv, dpx * level.x, dpy * level.x);
        float riverHalf = river.a * ${RIVER_HALF}.0;
        float riverMiddle = abs(river.r * 2.0 - 1.0) * ${RIVER_REACH}.0;
        float riverEdge = riverMiddle - riverHalf + ((fine.r - 0.5) * 2.6 + (medium.b - 0.5) * 2.4) * clamp(riverHalf / 5.0, 0.3, 1.2) +
                        step(riverHalf, 0.4) * 100.0;
        float riverside = (1.0 - smoothstep(12.0, 44.0, riverMiddle)) * (1.0 - edge);
        #endif

        // Grass and moss - lush where water gathers, bleached on the dry, exposed ground, and turning
        // to the browns of heather and moor in places, more of it higher up.
        float dry = smoothstep(0.3, 0.75, 0.5 - riverside * 0.25 + ridge * 0.8 + (macro_.r - 0.5) * 0.7 + (broad.g - 0.5) * 0.7 + (medium.b - 0.5) * 0.35);
        float moor = smoothstep(0.5, 0.75, broad.a * 0.6 + medium.a * 0.4 + clamp(pos.y / 2600.0, 0.0, 0.2));
        vec3 color = mix(vec3(0.05, 0.082, 0.02), vec3(0.108, 0.112, 0.036), dry);
        color = mix(color, vec3(0.078, 0.066, 0.029), vec3(moor * 0.7));

        // In autumn the grass is bleached to straw, and between it the blueberry and the dwarf birch have turned.
        #ifdef AUTUMN
        color = mix(vec3(0.088, 0.086, 0.021), vec3(0.185, 0.128, 0.034), vec3(dry));
        float mossy = smoothstep(0.46, 0.66, macro_.a * 0.45 + broad.b * 0.4 + medium.g * 0.15 - ridge * 0.2);
        color = mix(color, vec3(0.058, 0.066, 0.02), vec3(mossy * 0.75));
        float heath = smoothstep(0.4, 0.62, broad.a * 0.4 + medium.a * 0.35 + fine.r * 0.25 + clamp(pos.y / 4000.0, 0.0, 0.1));
        color = mix(color, mix(vec3(0.21, 0.079, 0.016), vec3(0.135, 0.034, 0.014), vec3(smoothstep(0.42, 0.62, medium.r * 0.3 + fine.a * 0.3 + broad.r * 0.4))), vec3(heath * (0.85 - 0.45 * mossy)));
        #endif
        color = color * (0.6 + fine.g * 0.5 + medium.g * 0.3);

        #ifdef WILDERNESS
        float road = 100.0;
        float farmed = 0.0;
        vec3 yard = vec3(0.0);
        float glow = 0.0;
        float lawn = 0.0;
        float gravel = 0.0;
        float paving = 0.0;
        float soil = 0.0;
        #else

        // How far it is to the middle of the nearest road. The map has the way to it, which turns around
        // halfway between two roads - no road runs there, as it is still far from both.
        vec4 settlement = textureGrad(terrainSettlementMap, uv, dpx * level.x, dpy * level.x);
        float road = length((settlement.rg * 2.0 - 1.0) * ${ROAD_REACH}.0) + step(terrainOuterLevel.z, settlement.b) * 100.0;

        // Meadows around the villages, in strips and plots, some of them mown.
        vec2 plots = terrainRotate(p, 0.6) / vec2(132.0, 58.0) + (medium.rg - 0.5) * 0.35;
        vec2 plot = terrainHash2(floor(plots));
        float farmed = smoothstep(0.12, 0.42, settlement.a + (broad.g - 0.5) * 0.35) * smoothstep(0.0, 0.03, settlement.a) *
                       (1.0 - smoothstep(0.16, 0.36, slope)) * smoothstep(2.5, 5.0, pos.y);
        float border = min(abs(fract(plots.x) - 0.5) * -132.0 + 66.0, abs(fract(plots.y) - 0.5) * -58.0 + 29.0);
        vec3 meadow = mix(vec3(0.066, 0.118, 0.02), vec3(0.15, 0.148, 0.045), vec3(plot.x * plot.x));
        meadow = meadow * (0.75 + plot.y * 0.35 + (fine.g - 0.5) * 0.25);
        meadow = meadow * mix(1.0, 0.62, (1.0 - smoothstep(0.8, 2.2, border)) * (1.0 - smoothstep(1.0, 5.0, footprint)));
        #ifdef AUTUMN
        meadow = meadow * vec3(1.12, 0.86, 0.95);
        #endif
        color = mix(color, meadow, vec3(farmed * 0.8));

        // The yards of the villages, from the map of whichever this is in.
        vec3 yard = vec3(0.0);
        float glow = 0.0;
        if (settlement.a > 0.004) {
            for (int v = 0; v < ${MAX_VILLAGES}; v++) {
                vec4 village = terrainVillages[v];
                vec2 q = (p - village.xy) * village.z;
                if (village.w > 0.0 && max(abs(q.x), abs(q.y)) < 0.5) {
                    vec4 painted = textureGrad(terrainVillageMaps, vec3(q + 0.5, float(v)), dpx * village.z, dpy * village.z);
                    yard = painted.rgb;
                    #ifdef WINTER
                        glow = painted.a * terrainLamps;
                    #endif
                    break;
                }
            }
        }
        float lawn = smoothstep(0.15, 0.4, yard.g);
        float crisp = mix(1.0, 2.6, 1.0 - smoothstep(0.4, 2.0, footprint));
        float gravel = clamp((yard.r - 0.5 + (fine.b - 0.5) * 0.3) * crisp + 0.5, 0.0, 1.0) * step(0.02, yard.r);
        float paving = clamp((yard.b - 0.5) * crisp + 0.5, 0.0, 1.0);
        float soil = min(gravel, smoothstep(0.5, 0.8, yard.g));
        color = mix(color, mix(vec3(0.05, 0.1, 0.018), vec3(0.125, 0.165, 0.045), vec3(yard.g)) * (0.8 + fine.g * 0.4), vec3(lawn * 0.9));
        #endif

        // in winter nothing is green, and what the snow leaves of the grass and the heather is straw and brown
        #ifdef WINTER
        color = vec3(0.96, 0.72, 0.46) * dot(color, vec3(0.3, 0.6, 0.1));
        #endif

        // Birch scrub and spruce on the lower slopes, in the shelter of the gullies, dense and dark.
        float shelter = broad.r * 0.45 + macro_.b * 0.4 + 0.075 + (medium.r - 0.5) * 0.5 + (fine.a - 0.5) * 0.25 - ridge * 0.5 +
                        riverside * 0.07;
        float forest = smoothstep(0.53, 0.66, shelter) * (1.0 - smoothstep(0.75, 1.05, slope + (medium.b - 0.5) * 0.5)) *
                     (1.0 - smoothstep(170.0, 330.0, pos.y + (broad.b - 0.5) * 160.0)) * smoothstep(5.0, 13.0, pos.y) * (1.0 - farmed) * smoothstep(5.0, 9.0, road) *
                     smoothstep(2.0, 5.0, riverEdge) * (1.0 - max(lawn, max(gravel, paving)));
        vec3 trees = mix(vec3(0.018, 0.034, 0.012), vec3(0.046, 0.074, 0.02), vec3(medium.g * 0.5 + fine.b * 0.5));

        // the birches are bare then, and only the spruces stay green
        float spruces = smoothstep(0.5, 0.68, broad.a * 0.7 + medium.a * 0.3);
        #ifdef WINTER
        trees = mix(vec3(0.074, 0.062, 0.056), vec3(0.022, 0.038, 0.024), vec3(spruces * 0.85)) * (0.7 + fine.b * 0.6);
        #endif

        // in autumn the birches turn, a whole slope of them alike, and here and there one of them further than the others
        float leaf = 0.5 + (medium.g * 0.5 + fine.b * 0.5 - 0.5) * 2.4;
        #ifdef AUTUMN
        trees = mix(terrainTurned(leaf), vec3(0.024, 0.044, 0.018), vec3(spruces * 0.8 + 0.06));
        #endif

        // The floor of the woods, in the shade of the trees and as dark a green as they are. It reaches as far
        // as the trees do, so there is little to see of them growing out of it.
        float wooded = smoothstep(0.03, 0.4, forest);
        color = mix(color, trees * 0.45, vec3(wooded * 0.95));

        // up close, the crowns of the trees on it
        float crownDetail = 1.0 - smoothstep(1.2, 3.5, footprint);
        vec2 crownNormal = vec2(0.0);
        if (crownDetail > 0.0 && forest > 0.01) {
            vec3 crownShade;
            float crownShadow;
            vec2 crownKind;

            // where the trees themselves stand on the crowns, all that is left of those is the shade under them
            #ifdef WINTER
                float standing = (1.0 - smoothstep(${TREE_RANGE}.0 * 0.5, ${TREE_RANGE}.0 * 0.72, distance(view_position, pos))) * crownDetail;
            #else
                float standing = (1.0 - smoothstep(${TREE_RANGE}.0 * 0.55, ${TREE_RANGE}.0 * 0.85, distance(view_position, pos))) * crownDetail;
            #endif
            float crownCover = terrainCrowns(p, footprint, forest, standing, crownShade, crownNormal, crownShadow, crownKind);
            color *= 1.0 - (1.0 - crownCover) * crownDetail * crownShadow * (0.55 - 0.3 * wooded);
            #ifdef AUTUMN
            trees = mix(trees, mix(terrainTurned(leaf + (crownKind.y - 0.5) * 0.6), vec3(0.024, 0.044, 0.018), vec3(step(crownKind.x, 0.06 + 0.8 * spruces))), vec3(crownDetail));
            #endif
            trees *= mix(vec3(0.55), crownShade * 0.75, crownDetail);
            forest = mix(forest, crownCover, crownDetail);
            color *= 1.0 - (0.6 - 0.5 * wooded) * forest * standing;
            forest *= 1.0 - 0.9 * standing;
            crownNormal *= crownDetail * (1.0 - standing);
        } else {
            trees *= 0.55;
        }
        color = mix(color, trees, vec3(forest));

        // Scree - loose stone in the runs below the faces.
        float runs = slope + (medium.b - 0.5) * 0.5 + (fine.r - 0.5) * 0.3 - ridge * 0.25;
        float scree = smoothstep(0.62, 0.8, runs) * smoothstep(0.42, 0.62, medium.a * 0.5 + broad.r * 0.5) *
                    smoothstep(60.0, 190.0, pos.y) * (1.0 - max(forest, wooded));
        color = mix(color, mix(vec3(0.11, 0.105, 0.095), vec3(0.2, 0.192, 0.175), vec3(fine.b)), vec3(scree * 0.85));

        // Bare rock, where it is too steep for anything to hold on to it. The grass climbs up the faces
        // along every ledge and gully, so the line between them is ragged at every scale.
        vec2 upright = terrainUpright(N);
        float bare = slope + (broad.b - 0.5) * 0.9 + (medium.g - 0.5) * 0.95 + (fine.r - 0.5) * 0.7 + ridge * 0.9 +
                   smoothstep(250.0, 700.0, pos.y) * 0.3;
        float ledge = 0.0;
        #ifdef WINTER
        if (bare > 0.98 || slope > 0.2) {
        #else
        if (bare > 0.98) {
        #endif
            ledge = terrainLedges(pos, upright, 150.0, footprint);
            bare -= smoothstep(0.52, 0.74, ledge) * 0.75;
        }

        // and the knolls the ice has scraped bare, all over the low land by the sea
        float knoll = smoothstep(0.53, 0.63, medium.g * 0.42 + fine.b * 0.23 + broad.a * 0.35 + ridge * 0.35) *
                    (1.0 - smoothstep(50.0, 150.0, pos.y)) * smoothstep(3.6, 7.0, road) * (1.0 - max(lawn, max(gravel, paving)));
        float rock = max(smoothstep(0.98, 1.2, bare), knoll * 0.9) * (1.0 - lawn) * (1.0 - 0.9 * wooded);
        vec3 stoneTilt = vec3(0.0);
        if (rock > 0.002) {
            vec3 stone = terrainStone(pos, N, upright, broad, medium, fine, footprint, stoneTilt);
            color = mix(color, stone, rock);
        }

        // Snow left over from the winter in the high, shaded gullies.
        float drift = smoothstep(0.25, 0.6, -ridge + (medium.r - 0.5) * 0.5) * smoothstep(430.0, 640.0, pos.y + (broad.a - 0.5) * 260.0);
        #ifdef WINTER
            float snow = 0.0;
        #else
            float snow = smoothstep(0.35, 0.5, drift + (fine.b - 0.5) * 0.3) * (1.0 - smoothstep(1.3, 1.8, slope));
        #endif

        // The shore - slabs of rock washed clean by the waves, dark with weed at the waterline, and in
        // some of the sheltered bays a beach of shell sand. The band widens with the size of a pixel,
        // so a distant shoreline stays a soft band rather than a line too thin to draw.
        float shoreHeight = pos.y + (medium.r - 0.5) * 3.5 + (fine.g - 0.5) * 3.0;
        float washed = mix(1.2, 5.5, smoothstep(0.35, 0.7, broad.b * 0.6 + medium.a * 0.4));
        float shore = 1.0 - smoothstep(washed, washed + 1.6 + footprint * 0.12, shoreHeight + farmed * 2.5);
        float beach = smoothstep(0.57, 0.64, macro_.a * 0.4 + broad.g * 0.6) * (1.0 - smoothstep(0.1, 0.3, slope));
        vec3 shoreColor = mix(vec3(0.12, 0.112, 0.095), vec3(0.225, 0.212, 0.186), vec3(fine.b * 0.6 + medium.g * 0.4));
        shoreColor = mix(shoreColor, vec3(0.38, 0.345, 0.27), beach);
        shoreColor = mix(vec3(0.068, 0.062, 0.042), shoreColor, vec3(smoothstep(0.6, 1.9, shoreHeight + beach)));
        color = mix(color, shoreColor, shore);

        // The stones along the rivers, wide bars of them in some of the bends, wet at the edge of the water.
        #ifdef WILDERNESS
        float stones = 0.0;
        #else
        float bars = mix(1.0, 11.0, smoothstep(0.45, 0.7, medium.a * 0.65 + broad.g * 0.35)) * clamp(riverHalf / 6.0, 0.3, 1.2);
        float stones = (1.0 - smoothstep(bars * 0.6, bars + 0.8 + footprint * 0.3, riverEdge)) * step(0.4, riverHalf) * (1.0 - edge);
        color = mix(color, mix(vec3(0.135, 0.128, 0.112), vec3(0.27, 0.258, 0.23), vec3(fine.b * 0.6 + medium.g * 0.4)) * mix(0.5, 1.0, smoothstep(0.0, 1.6, riverEdge)), vec3(stones * 0.92));
        #endif

        // the pads the enemy bases stand on, which do not overlap
        float pads = 0.0;
        #ifndef WILDERNESS
        for (int s = 0; s < ${MAX_SITES}; s++) {
            vec4 site = terrainSites[s];
            float away = length(p - site.xy);
            if (away < (site.z + 8.0) * site.w) {
                pads = 1.0 - smoothstep(site.z * 0.8, site.z * 0.95, away + (fine.g - 0.5) * 14.0);
                float ring = 1.0 - smoothstep(4.0, 7.0, abs(away - site.z * 0.6));
                color = mix(color, vec3(0.19, 0.175, 0.15) * (0.8 + fine.a * 0.4), pads);
                color = mix(color, vec3(0.1, 0.095, 0.088), vec3(ring * pads * 0.8));
                break;
            }
        }
        #endif

        // How much each of the textured layers covers here, following the same mixes as the color - the trees
        // over the grass, then the scree, the rock, the stones and the sand of the shore, and the pads.
        float slabs = max(shore * (1.0 - beach), stones);
        float sands = shore * beach;
        float overSand = 1.0 - pads;
        float overStones = (1.0 - sands) * overSand;
        float overScree = (1.0 - rock) * (1.0 - slabs) * overStones;
        float overTrees = (1.0 - scree * 0.85) * overScree;
        float grass = (1.0 - forest) * overTrees;
        float treeWeight = forest * overTrees;
        float rockWeight = scree * 0.85 * overScree + (rock * (1.0 - slabs) + slabs) * overStones;
        vec4 weights = vec4((1.0 - dry) * grass, dry * grass, pads, sands * overSand);
        ivec4 indices = ivec4(0, 1, ${SOIL}, ${SAND});

        // the detail of the layers that cover enough of this pixel to show
        vec3 ratio = vec3(0.0);
        vec2 normal = vec2(0.0);
        float total = 0.0;
        for (int i = 0; i < 4; i++) {
            if (weights[i] > 0.03) {
                terrainLayer(indices[i], weights[i], p, dpx, dpy, footprint, 0.0, ratio, normal);
                total += weights[i];
            }
        }
        if (rockWeight > 0.03) {
            terrainRock(rockWeight, pos, N, dposx, dposy, footprint, ratio, normal);
            total += rockWeight;
        }
        if (treeWeight > 0.03) {
            ratio += treeWeight;
            normal += treeWeight * crownNormal;
            total += treeWeight;
        }
        if (total > 0.0) {
            ratio = ratio / total;
            terrainDetailNormal = normal / total;
        } else {
            ratio = vec3(1.0);
            terrainDetailNormal = vec2(0.0);
        }
        terrainRockNormal = terrainRockNormal + stoneTilt * rockWeight;

        color = color * clamp(ratio, vec3(0.2), vec3(3.0));

        // The snow of the winter. It lies on everything that is not too steep to hold it, and on the ledges and
        // in the gullies of what is. The wind blows it off the knolls in places, so stones and heather stick out of
        // it, and the tide keeps the shore clear of it, in a dark band all along the sea, but not around the lakes.
        float cover = 0.0;
        vec3 white = vec3(0.0);
        #ifdef WINTER
        vec4 bits = terrainNoiseLod(p, 8.5, footprint);
        float exposed = smoothstep(0.42, 0.62, macro_.g * 0.4 + broad.r * 0.6);

        // it slides off the faces, along the grooves that run down them, and catches on the edges of the stone
        float faces = smoothstep(0.6, 1.05, slope);
        float grooves = 0.0;
        if (faces > 0.0) {
            grooves = (terrainStreaks(pos, upright, 44.0, footprint) - 0.5) * 1.5 + (0.5 - terrainStreaks(pos, upright, 13.0, footprint)) * 0.6 - clamp(terrainRockNormal.y, -0.4, 0.4) * 0.9;
        }
        float steep = slope + (broad.b - 0.5) * 0.35 + ridge * 0.55 - smoothstep(0.42, 0.7, ledge) * 0.6 - smoothstep(150.0, 500.0, pos.y) * 0.2 +
                    (medium.g - 0.5) * 0.7 * mix(0.55, 1.1, exposed) + mix(((fine.r - 0.5) * 0.6 + (bits.b - 0.5) * 0.5) * mix(0.55, 1.1, exposed), grooves, faces);
        float blown = smoothstep(0.57, 0.73, fine.b * 0.35 + bits.r * 0.4 + medium.g * 0.25 + min(slope, 0.7) * 0.14 + ridge * 0.2 - 0.09 + exposed * 0.11) * (1.0 - 0.85 * faces);
        #ifdef WILDERNESS
        float lake = 0.0;
        #else
        float lake = smoothstep(0.35, 0.6, settlement.b) * terrainOuterLevel.w;
        #endif
        float tide = mix(1.2, 3.2, smoothstep(0.35, 0.7, broad.b * 0.6 + medium.a * 0.4)) - lake * 6.0;

        // under the trees it is strewn with needles and twigs, and their crowns hide it from above
        float strewn = smoothstep(0.35, 0.65, bits.g * 0.55 + fine.b * 0.45);
        cover = (1.0 - smoothstep(1.1, mix(1.5, 1.78, faces), steep)) * (1.0 - blown * 0.85 * (1.0 - max(farmed, lawn))) *
                smoothstep(tide, tide + 0.6 + footprint * 0.08, shoreHeight + farmed * 2.5) * mix(0.3, 1.0, smoothstep(0.0, 2.0, riverEdge)) *
                (1.0 - forest * mix(0.62, 0.86, spruces) * mix(0.75, 1.0, strewn)) * (1.0 - wooded * mix(0.34, 0.72, strewn)) *
                (1.0 - pads * mix(0.58, 0.95, smoothstep(0.25, 0.75, fine.a * 0.45 + bits.a * 0.55)));
        white = mix(vec3(0.62, 0.66, 0.72), vec3(0.8, 0.82, 0.85), vec3(smoothstep(0.3, 0.7, fine.g * 0.4 + bits.g * 0.3 + medium.r * 0.3)));
        color = mix(color, vec3(0.075, 0.074, 0.076) * (0.6 + 4.0 * color.g), vec3(rock * 0.75));
        color = mix(color * (1.0 - 0.4 * shore * (1.0 - lake)), white, vec3(cover));

        // soft drifts cover the grain of whatever is under them
        vec2 drifts = (bits.rb - 0.5) * 0.2 + (fine.ga - 0.5) * 0.26;
        terrainDetailNormal = mix(terrainDetailNormal, drifts, vec2(cover));
        terrainRockNormal = terrainRockNormal * (1.0 - cover * 0.85);

        // the shade is filled with the light from all the snow around
        terrainFill = vec3(1.55, 1.42, 1.22);
        #endif

        // the ground around the houses, of gravel, dug over, or paved
        color = mix(color, vec3(0.2, 0.186, 0.16) * (0.78 + fine.a * 0.44), vec3(gravel * 0.92));
        color = mix(color, vec3(0.058, 0.04, 0.026) * (0.7 + fine.r * 0.6), vec3(soil));
        color = mix(color, vec3(0.115, 0.114, 0.116) * (0.85 + fine.r * 0.3), vec3(paving));

        // and the lines painted on it, which are gravel and paving at once
        #ifndef WINTER
            color = mix(color, vec3(0.5), vec3(smoothstep(0.5, 0.72, min(yard.r, yard.b)) * 0.85));
        #endif

        // trodden down around the houses, and cleared where they park
        float trodden = smoothstep(0.35, 0.65, fine.a * 0.5 + fine.r * 0.5);
        #ifdef WINTER
        color = mix(color, white * 0.85, vec3(max(gravel, soil) * mix(0.6, 0.95, trodden)));
        color = mix(color, white * 0.7, vec3(paving * trodden * 0.6));
        #endif

        // the roads - worn, pale asphalt between shoulders of gravel
        float roadSoft = 0.35 + footprint * 0.6;
        float shoulder = (1.0 - smoothstep(3.9 - roadSoft, 3.9 + roadSoft, road)) * (1.0 - edge);
        float asphalt = (1.0 - smoothstep(2.6 - roadSoft, 2.6 + roadSoft, road)) * (1.0 - edge);
        color = mix(color, vec3(0.19, 0.178, 0.155) * (0.8 + fine.a * 0.4), vec3(shoulder * 0.85));
        color = mix(color, vec3(0.105, 0.105, 0.108) * (0.9 + fine.r * 0.2), asphalt);

        // ploughed in winter, with snow along their sides, and some of it left between the tracks of the wheels
        #ifdef WINTER
        float tracks = 1.0 - smoothstep(0.35, 0.8, abs(road - 1.15));
        float kept = mix(0.2, 0.8, smoothstep(0.38, 0.62, medium.b * 0.4 + broad.r * 0.6));
        color = mix(color, white, vec3(shoulder * (1.0 - asphalt) * 0.95));
        color = mix(color * (1.0 - asphalt * 0.3), white * 0.68, vec3(asphalt * kept * (1.0 - tracks * 0.7)));
        #endif

        color = mix(color, vec3(0.72, 0.75, 0.78), vec3(snow));
        terrainDetailNormal = terrainDetailNormal * (1.0 - snow * 0.8) * (1.0 - max(asphalt, paving) * 0.85) * (1.0 - gravel * 0.5);
        terrainRockNormal = terrainRockNormal * (1.0 - snow * 0.8);

        // the rivers, over all of it, but not over the sea they run into
        #ifndef WILDERNESS
        float riverSoft = 0.3 + footprint * 0.6;
        float wet = (1.0 - smoothstep(-riverSoft, riverSoft, riverEdge)) * (1.0 - edge);
        if (wet > 0.002) {
            vec2 flow = normalize(river.gb * 2.0 - 1.0 + vec2(0.0001, 0.0));
            vec3 streamNormal;
            vec3 stream = terrainRiver(pos, N, flow, clamp(-riverEdge / max(riverHalf, 0.5), 0.0, 1.0), fine, footprint, streamNormal);
            color = mix(color, stream, vec3(wet));
            terrainNormal = normalize(mix(N, streamNormal, vec3(wet)));
            terrainShine = terrainShine * wet;
            terrainDetailNormal = terrainDetailNormal * (1.0 - wet);
            terrainRockNormal = terrainRockNormal * (1.0 - wet);

            // ice grows out from the banks, all the way across where the water is slow
            #ifdef WINTER
            float steepness = max(dot(N.xz, flow) / N.y, 0.0);
            float grown = mix(0.4, 9.0, smoothstep(0.42, 0.62, broad.r * 0.6 + medium.b * 0.4)) + (fine.b - 0.5) * 4.0;
            float frozen = (1.0 - smoothstep(grown - 0.4, grown + 0.4 + footprint * 0.5, -riverEdge)) * (1.0 - smoothstep(0.05, 0.16, steepness)) * wet;
            color = mix(color, mix(vec3(0.24, 0.3, 0.33), white, vec3(smoothstep(0.35, 0.6, fine.g * 0.6 + medium.r * 0.4))), vec3(frozen));
            terrainShine = terrainShine * (1.0 - frozen);
            #endif
        }
        #endif

        // the light from the windows and the lamps, on the snow around them
        #ifdef WINTER
        terrainShine += color * vec3(1.0, 0.5, 0.17) * glow;
        color *= snow_tint;
        snowTinted = snow_tint;
        #endif
        dAlbedo = color;
    }
`;

const normalGLSL = /* glsl */ `
    void getNormal() {
        // the normal maps of the layers, bent around the slope of the ground
        vec3 N = terrainNormal;
        vec3 T = normalize(vec3(1.0, 0.0, 0.0) - N * N.x);
        vec3 B = normalize(vec3(0.0, 0.0, 1.0) - N * N.z);
        dNormalW = normalize(N + (T * terrainDetailNormal.x - B * terrainDetailNormal.y) * 0.9 + terrainRockNormal);
    }
`;

const lightGLSL = /* glsl */ `
    float getLightDiffuse(vec3 worldNormal, vec3 viewDir, vec3 lightDirNorm) {
        return max(dot(worldNormal, -lightDirNorm), 0.0) * terrainSun * cloudShadow(vPositionW);
    }
`;

const emissiveGLSL = /* glsl */ `
    void getEmission() {
        dEmission = terrainShine;
    }
`;

const ambientGLSL = /* glsl */ `
    vec3 modifyAmbient(vec3 ambient, vec3 worldNormal) {
        #ifdef WINTER
            return snowAmbient(ambient) * terrainSky * terrainFill;
        #else
            return ambient * terrainSky;
        #endif
    }

    float getReflectionOcclusion() {
        return terrainSky;
    }
`;

/**
 * The shader chunks of the surface, for the shader chunks of a StandardMaterial.
 */
export const surfaceChunks = {
    glsl: {
        litUserDeclarationPS: declarationGLSL,
        diffusePS: diffuseGLSL,
        normalMapPS: normalGLSL,
        emissivePS: emissiveGLSL,
        lightDiffuseLambertPS: lightGLSL,
        ambientModifierPS: ambientGLSL
    },
    wgsl: {
        litUserDeclarationPS: declarationWGSL,
        diffusePS: diffuseWGSL,
        normalMapPS: normalWGSL,
        emissivePS: emissiveWGSL,
        lightDiffuseLambertPS: lightWGSL,
        ambientModifierPS: ambientWGSL
    }
};
