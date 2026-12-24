// The terrain of the Splash One demo - mountains and islands rising out of the sea, reaching out to the
// horizon.
//
// The shape of the land comes from landscape.mjs, in three square grids around the origin, each one
// wider and coarser than the one inside it - fine where the player flies, coarse on the mountains at the
// horizon, which are only ever seen through haze. Each is cut into tiles, so the camera only draws the
// parts it can see, and each tile is drawn with fewer triangles further away, as long as the difference
// is smaller than a pixel or so. The parts far under water are not drawn at all.
//
// Every grid also comes as maps, which the shaders of the land and of the water read - the height, the
// normal, and how open to the sky each point is. The sun stands still during a mission, so the shadows
// the mountains cast are worked out once, for all of the land, and kept in the maps too.
//
// Everything in the game that needs to know where the ground is asks heightAt, which interpolates the
// very triangles that are drawn, so wrecks and vehicles sit exactly on the visible surface.

import {
    ADDRESS_CLAMP_TO_EDGE,
    ADDRESS_REPEAT,
    Entity,
    FILTER_LINEAR,
    FILTER_LINEAR_MIPMAP_LINEAR,
    FloatPacking,
    LAYERID_WORLD,
    Mesh,
    MeshInstance,
    PIXELFORMAT_RG16F,
    PIXELFORMAT_RGBA8,
    PIXELFORMAT_SRGBA8,
    PRIMITIVE_TRIANGLES,
    SHADERLANGUAGE_GLSL,
    SHADERLANGUAGE_WGSL,
    StandardMaterial,
    Texture,
    math,
    platform
} from 'playcanvas';

import { applyAtmosphere } from './atmosphere.mjs';
import { createGroundNoise } from './ground-noise.mjs';
import { Icebergs } from './ice.mjs';
import { createNoise, generateLandscape } from './landscape.mjs';
import { Rivers } from './rivers.mjs';
import { SEASON_AUTUMN, SEASON_WINTER } from './seasons.mjs';
import { Settlements, applyMountainShade } from './settlements.mjs';
import { setSnowLight } from './snow.mjs';
import {
    MAX_SITES,
    MAX_VILLAGES,
    ROAD_REACH,
    TERRAIN_LAYERS,
    VILLAGE_SIZE,
    surfaceChunks
} from './terrain-surface.mjs';
import { Trees } from './trees.mjs';
import { Water } from './water.mjs';

/**
 * @import { AppBase, Asset, Color, GraphicsDevice, Layer, Vec3 } from 'playcanvas'
 */

export { TERRAIN_LAYERS };

// the levels of the landscape, from the widest to the finest, which covers the combat area - half as
// fine on mobile
const LEVELS = [
    { count: 385, spacing: 256 },
    { count: 513, spacing: 64 },
    platform.mobile ? { count: 513, spacing: 32 } : { count: 1025, spacing: 16 }
];

// the quads along each side of a tile
const TILE_QUADS = 64;

// how much detail a tile can lose, as a part of its distance
const TILE_ERROR = 0.0011;

// the ground is not drawn deeper than this under water, where it can not be seen
const SEA_BED = -8;

// the combat area, which the finest level covers
export const COMBAT_RADIUS = 8192;

// How far off the nearest road can be for the ground to be on it, as a part of how far its map reaches. Halfway
// between two roads the map blurs the ways to both, and there is no telling how far they are.
const ROAD_LIMIT = (LEVELS[LEVELS.length - 1].spacing * 0.64) / ROAD_REACH;

/**
 * Builds the texture arrays of the ground's layers - their albedo, and their normal maps.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @param {Asset[]} albedo - The albedo texture assets, in the order of TERRAIN_LAYERS.
 * @param {Asset[]} normal - The normal map texture assets, in the same order.
 * @returns {{ albedo: Texture, normal: Texture }} The arrays.
 */
export const createTerrainMaps = (device, albedo, normal) => {
    const array = (name, assets, format) =>
        new Texture(device, {
            name,
            width: 1024,
            height: 1024,
            format,
            arrayLength: assets.length,
            mipmaps: true,
            minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
            magFilter: FILTER_LINEAR,
            addressU: ADDRESS_REPEAT,
            addressV: ADDRESS_REPEAT,
            anisotropy: 8,
            levels: [assets.map((asset) => asset.resource.getSource())]
        });
    return {
        albedo: array('TerrainAlbedo', albedo, PIXELFORMAT_SRGBA8),
        normal: array('TerrainNormal', normal, PIXELFORMAT_RGBA8)
    };
};

/**
 * Creates the texture of a map of the finest level.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @param {string} name - Its name.
 * @param {number} size - The number of pixels along each side.
 * @param {Uint8Array} pixels - The map.
 * @returns {Texture} The texture.
 */
const createMapTexture = (device, name, size, pixels) => {
    const texture = new Texture(device, {
        name,
        width: size,
        height: size,
        format: PIXELFORMAT_RGBA8,
        mipmaps: false,
        minFilter: FILTER_LINEAR,
        magFilter: FILTER_LINEAR,
        addressU: ADDRESS_CLAMP_TO_EDGE,
        addressV: ADDRESS_CLAMP_TO_EDGE,
        levels: [pixels]
    });
    return texture;
};

/**
 * Averages a grid over a square around every point.
 *
 * @param {Float32Array} source - The grid.
 * @param {number} count - The number of points along each side.
 * @param {number} radius - The number of points to each side to average over.
 * @returns {Float32Array} The averages.
 */
const blur = (source, count, radius) => {
    const rows = new Float32Array(source.length);
    const result = new Float32Array(source.length);
    const scale = 1 / (radius * 2 + 1);
    const last = count - 1;
    for (let j = 0; j < count; j++) {
        const row = j * count;
        let sum = source[row] * radius;
        for (let i = 0; i <= radius; i++) {
            sum += source[row + i];
        }
        for (let i = 0; i < count; i++) {
            rows[row + i] = sum * scale;
            sum += source[row + Math.min(i + radius + 1, last)] - source[row + Math.max(i - radius, 0)];
        }
    }
    const sums = new Float64Array(count);
    for (let j = -radius; j <= radius; j++) {
        const row = Math.max(j, 0) * count;
        for (let i = 0; i < count; i++) {
            sums[i] += rows[row + i];
        }
    }
    for (let j = 0; j < count; j++) {
        const row = j * count;
        const add = Math.min(j + radius + 1, last) * count;
        const drop = Math.max(j - radius, 0) * count;
        for (let i = 0; i < count; i++) {
            result[row + i] = sums[i] * scale;
            sums[i] += rows[add + i] - rows[drop + i];
        }
    }
    return result;
};

/**
 * One level of the terrain - a square grid, with its maps.
 */
class Level {
    /**
     * @param {GraphicsDevice} device - The graphics device.
     * @param {import('./landscape.mjs').LandscapeLevel} landscape - The shape of the land.
     * @param {Level|null} outer - The wider level around it.
     */
    constructor(device, { count, spacing, extent, heights }, outer) {
        this.count = count;
        this.spacing = spacing;
        this.extent = extent;
        this.heights = heights;
        this.outer = outer;

        // the maps leave out the last row and column of points, which makes their size a power of two
        const size = count - 1;
        this.size = size;
        this.transform = [1 / (spacing * size), (extent / spacing + 0.5) / size];

        // The ground that is drawn, pushed away from the water level, so it crosses it steeply. A gentle
        // shore leaves the land and the water nearly coplanar over a wide strip, which the depth buffer
        // cannot tell apart at a distance, and the shoreline flickers. How deep the water looks comes
        // from the heights themselves.
        this.ground = new Float32Array(count * count);
        for (let i = 0; i < count * count; i++) {
            const h = heights[i];
            this.ground[i] = (h < 0 ? h * 3 : h) + 1.5 * Math.tanh(h / 3);
        }

        const map = (name, format, levels) =>
            new Texture(device, {
                name,
                width: size,
                height: size,
                format,
                mipmaps: true,
                minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
                magFilter: FILTER_LINEAR,
                addressU: ADDRESS_CLAMP_TO_EDGE,
                addressV: ADDRESS_CLAMP_TO_EDGE,
                anisotropy: 8,
                levels
            });

        // the height of the ground, and how far it is above the shadow of the mountains
        this._relief = new Uint16Array(size * size * 2);
        for (let j = 0, o = 0; j < size; j++) {
            for (let i = 0; i < size; i++, o += 2) {
                this._relief[o] = FloatPacking.float2Half(heights[j * count + i]);
                this._relief[o + 1] = FloatPacking.float2Half(1000);
            }
        }
        this.relief = map('TerrainRelief', PIXELFORMAT_RG16F, [this._relief]);
        this.surfacePixels = this._createSurface();
        this.surface = map('TerrainSurface', PIXELFORMAT_RGBA8, [this.surfacePixels]);
    }

    destroy() {
        this.relief.destroy();
        this.surface.destroy();
    }

    /**
     * Works out the surface map.
     *
     * @returns {Uint8Array} The x and z of the normal, the curvature - above the middle on ridges and below
     * it in hollows - and how open to the sky it is.
     * @private
     */
    _createSurface() {
        const { count, size, spacing, heights } = this;
        const pixels = new Uint8Array(size * size * 4);

        // compared to the average of the land around, near and further away - with the sea at its level
        const land = new Float32Array(heights.length);
        for (let i = 0; i < land.length; i++) {
            land[i] = Math.max(heights[i], 0);
        }
        const near = blur(land, count, 3);
        const far = blur(near, count, 14);

        for (let j = 0, o = 0; j < size; j++) {
            const up = Math.max(j - 1, 0) * count;
            const down = (j + 1) * count;
            for (let i = 0; i < size; i++, o += 4) {
                const at = j * count + i;
                const dx = (heights[at + 1] - heights[Math.max(i - 1, 0) + j * count]) / (spacing * 2);
                const dz = (heights[down + i] - heights[up + i]) / (spacing * 2);
                const scale = 1 / Math.sqrt(dx * dx + 1 + dz * dz);
                const lift = (land[at] - near[at]) / (spacing * 1.6);
                const hollow =
                    Math.max(near[at] - land[at], 0) / (spacing * 5) + Math.max(far[at] - land[at], 0) / (spacing * 26);
                pixels[o] = 127.5 - dx * scale * 127.5 + 0.5;
                pixels[o + 1] = 127.5 - dz * scale * 127.5 + 0.5;
                pixels[o + 2] = math.clamp(127.5 + lift * 127.5, 0, 255);
                pixels[o + 3] = 255 / (1 + hollow * 1.6 + (1 - scale) * 0.5);
            }
        }
        return pixels;
    }

    /**
     * Casts the shadows of the mountains. The shadow is swept across the grid away from the sun, row after
     * row - each point is under the shadow of the one before it towards the sun, or under the shadow that
     * one is under itself, whichever is higher, sunk by how far the sunlight drops from one to the other.
     *
     * @param {Vec3} sun - The direction towards the sun.
     */
    castShadows(sun) {
        const { count, spacing, extent, heights, outer, size } = this;
        const flat = Math.max(Math.hypot(sun.x, sun.z), 1e-4);
        const alongX = Math.abs(sun.x) > Math.abs(sun.z);
        const major = alongX ? sun.x : sun.z;
        const minor = alongX ? sun.z : sun.x;
        const sign = major > 0 ? 1 : -1;
        const shift = minor / Math.max(Math.abs(major), 1e-4);
        const drop = ((spacing * flat) / Math.max(Math.abs(major), 1e-4)) * (Math.max(sun.y, 0.01) / flat);

        // the top of the shadow over every point
        const top = new Float32Array(count * count);
        const majorStride = alongX ? 1 : count;
        const minorStride = alongX ? count : 1;
        const whole = Math.floor(shift);
        const part = shift - whole;
        for (let n = 0; n < count; n++) {
            const a = sign > 0 ? count - 1 - n : n;
            for (let b = 0; b < count; b++) {
                const at = a * majorStride + b * minorStride;
                const c = b + whole;
                if (n === 0 || c < 0 || c + 1 >= count) {
                    // on the edge, the shadow comes in from the level around it
                    const u = a * spacing - extent;
                    const v = b * spacing - extent;
                    top[at] = outer ? outer.shadowAt(alongX ? u : v, alongX ? v : u) : -1e4;
                    continue;
                }
                const from = (a + sign) * majorStride + c * minorStride;
                const next = from + minorStride;
                const h0 = heights[from] > top[from] ? heights[from] : top[from];
                const h1 = heights[next] > top[next] ? heights[next] : top[next];
                top[at] = h0 + (h1 - h0) * part - drop;
            }
        }
        this._shadow = top;

        for (let j = 0, o = 1; j < size; j++) {
            for (let i = 0; i < size; i++, o += 2) {
                const at = j * count + i;
                this._relief[o] = FloatPacking.float2Half(math.clamp(heights[at] - top[at], -2000, 2000));
            }
        }
        this.relief.write(this._relief);
    }

    /**
     * The top of the shadow of the mountains over a point.
     *
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @returns {number} The height below which it is in the shadow.
     */
    shadowAt(x, z) {
        return this._interpolate(this._shadow, x, z);
    }

    /**
     * The height of the ground that is drawn.
     *
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @returns {number} The height.
     */
    heightAt(x, z) {
        return this._interpolate(this.ground, x, z);
    }

    /**
     * Interpolates a grid over the triangles the ground is drawn with.
     *
     * @param {Float32Array} grid - The grid.
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @returns {number} The value.
     * @private
     */
    _interpolate(grid, x, z) {
        const { count, spacing, extent } = this;
        const u = math.clamp((x + extent) / spacing, 0, count - 1);
        const v = math.clamp((z + extent) / spacing, 0, count - 1);
        const i = Math.min(Math.floor(u), count - 2);
        const j = Math.min(Math.floor(v), count - 2);
        const fx = u - i;
        const fz = v - j;
        const o = j * count + i;
        const h10 = grid[o + 1];
        const h01 = grid[o + count];
        if (fx + fz <= 1) {
            const h00 = grid[o];
            return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
        }
        const h11 = grid[o + count + 1];
        return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
    }
}

/**
 * One tile of a level, which picks how finely it is drawn.
 */
class Tile {
    /**
     * @param {GraphicsDevice} device - The graphics device.
     * @param {Level} level - The level it is a part of.
     * @param {StandardMaterial} material - The material.
     * @param {number} ti - Its column.
     * @param {number} tj - Its row.
     */
    constructor(device, level, material, ti, tj) {
        const { count, spacing, extent, ground, heights } = level;
        const side = TILE_QUADS + 1;

        // the points of the tile, and those of a skirt hanging down from its edges, which covers the cracks
        // between it and tiles drawn with fewer triangles than it is
        const positions = new Float32Array((side * side + side * 4) * 3);
        const normals = new Float32Array(positions.length);
        const put = (at, i, j, sink) => {
            const gi = ti * TILE_QUADS + i;
            const gj = tj * TILE_QUADS + j;
            const o = gj * count + gi;
            const dx = ground[gj * count + Math.min(gi + 1, count - 1)] - ground[gj * count + Math.max(gi - 1, 0)];
            const dz = ground[Math.min(gj + 1, count - 1) * count + gi] - ground[Math.max(gj - 1, 0) * count + gi];
            const scale = 1 / Math.hypot(dx, spacing * 2, dz);
            positions[at * 3] = gi * spacing - extent;
            positions[at * 3 + 1] = ground[o] - sink;
            positions[at * 3 + 2] = gj * spacing - extent;
            normals[at * 3] = -dx * scale;
            normals[at * 3 + 1] = spacing * 2 * scale;
            normals[at * 3 + 2] = -dz * scale;
        };
        for (let j = 0; j < side; j++) {
            for (let i = 0; i < side; i++) {
                put(j * side + i, i, j, 0);
            }
        }
        const skirt = side * side;
        for (let k = 0; k < side; k++) {
            put(skirt + k, k, 0, spacing * 2);
            put(skirt + side + k, k, TILE_QUADS, spacing * 2);
            put(skirt + side * 2 + k, 0, k, spacing * 2);
            put(skirt + side * 3 + k, TILE_QUADS, k, spacing * 2);
        }

        // the triangles, from every point, every second and every fourth one, all in one buffer, with the
        // same diagonal heightAt assumes, from the top right to the bottom left corner
        const indices = [];
        this.ranges = [];
        const height = (i, j) => heights[(tj * TILE_QUADS + j) * count + ti * TILE_QUADS + i];
        for (let step = 1; step <= 4; step *= 2) {
            const base = indices.length;
            for (let j = 0; j < TILE_QUADS; j += step) {
                for (let i = 0; i < TILE_QUADS; i += step) {
                    if (
                        height(i, j) < SEA_BED &&
                        height(i + step, j) < SEA_BED &&
                        height(i, j + step) < SEA_BED &&
                        height(i + step, j + step) < SEA_BED
                    ) {
                        continue;
                    }
                    const i0 = j * side + i;
                    const i1 = i0 + step;
                    const i2 = i0 + side * step;
                    const i3 = i2 + step;
                    indices.push(i0, i2, i1, i1, i2, i3);
                }
            }
            for (let k = 0; k < TILE_QUADS; k += step) {
                const n = k + step;
                const last = TILE_QUADS * side;
                indices.push(k, n, skirt + k, n, skirt + n, skirt + k);
                indices.push(last + k, skirt + side + k, last + n, last + n, skirt + side + k, skirt + side + n);
                indices.push(
                    k * side,
                    skirt + side * 2 + k,
                    n * side,
                    n * side,
                    skirt + side * 2 + k,
                    skirt + side * 2 + n
                );
                indices.push(k * side + TILE_QUADS, n * side + TILE_QUADS, skirt + side * 3 + k);
                indices.push(n * side + TILE_QUADS, skirt + side * 3 + n, skirt + side * 3 + k);
            }

            // how far the ground is from what is drawn, at most, at the points left out
            let error = 0;
            if (step > 1) {
                const half = step / 2;
                for (let j = 0; j <= TILE_QUADS; j += half) {
                    for (let i = 0; i <= TILE_QUADS; i += half) {
                        const i0 = i - (i % step);
                        const j0 = j - (j % step);
                        const i1 = i % step ? i0 + step : i0;
                        const j1 = j % step ? j0 + step : j0;
                        error = Math.max(error, Math.abs(height(i, j) - (height(i1, j0) + height(i0, j1)) * 0.5));
                    }
                }
                error += this.ranges[this.ranges.length - 1].error;
            }
            this.ranges.push({
                type: PRIMITIVE_TRIANGLES,
                base,
                baseVertex: 0,
                count: indices.length - base,
                indexed: true,
                error
            });
        }

        const mesh = new Mesh(device);
        mesh.setPositions(positions);
        mesh.setNormals(normals);
        mesh.setIndices(new Uint16Array(indices));
        mesh.update(PRIMITIVE_TRIANGLES);
        this.mesh = mesh;
        this.meshInstance = new MeshInstance(mesh, material);

        this.x = (ti + 0.5) * TILE_QUADS * spacing - extent;
        this.z = (tj + 0.5) * TILE_QUADS * spacing - extent;
        this.radius = TILE_QUADS * spacing * 0.5;
        this.detail = -1;
        this.setDetail(0);
    }

    /**
     * Picks the detail for a distance.
     *
     * @param {Vec3} eye - Where the camera is.
     */
    update(eye) {
        const dx = Math.max(Math.abs(eye.x - this.x) - this.radius, 0);
        const dz = Math.max(Math.abs(eye.z - this.z) - this.radius, 0);
        const distance = Math.sqrt(dx * dx + dz * dz);

        // The near tiles are drawn first, and all of them after everything else that is solid, so little of the
        // ground is worked out only to be covered up again.
        const bucket = Math.max(126 - Math.floor(Math.log2(1 + distance / 512) * 12), 0);
        if (bucket !== this.meshInstance.drawBucket) {
            this.meshInstance.drawBucket = bucket;
        }

        const allowed = distance * TILE_ERROR;
        let detail = 0;
        while (detail + 1 < this.ranges.length && this.ranges[detail + 1].error < allowed) {
            detail++;
        }
        this.setDetail(detail);
    }

    /**
     * Sets the detail.
     *
     * @param {number} detail - The index of the range of triangles to draw.
     */
    setDetail(detail) {
        if (detail !== this.detail) {
            this.detail = detail;
            this.mesh.primitive[0] = this.ranges[detail];
        }
    }
}

/**
 * A flattened pad where an enemy base stands.
 *
 * @typedef {object} Site
 * @property {number} x - The x coordinate of its center.
 * @property {number} z - The z coordinate of its center.
 * @property {number} y - The height of the pad.
 * @property {number} radius - The radius of the pad.
 */

// the light on the rivers, as uniform values, with the time in the last one
// how bright the light from the windows and the lamps is on the snow around them
const LAMP_LIGHT = 0.21;

const _sunDir = new Float32Array(3);
const _sunColor = new Float32Array(4);

export class Terrain {
    /**
     * Generates the terrain.
     *
     * @param {AppBase} app - The application.
     * @param {object} options - The options.
     * @param {number} options.seed - The seed of the landscape.
     * @param {string} options.season - The season, one of the SEASON_ constants.
     * @param {number} options.siteCount - How many base sites to find and flatten.
     * @param {Vec3} options.start - Where the player starts, which the sites are placed in front of.
     * @param {Vec3} options.forward - The direction the player starts flying in.
     * @param {Layer} options.waterLayer - The layer the water is drawn in, after the depth of the scene
     * has been rendered.
     * @param {{ albedo: Texture, normal: Texture }} options.maps - The texture arrays of the ground's
     * layers, from createTerrainMaps, shared by every terrain.
     */
    constructor(app, { seed, season, siteCount, start, forward, waterLayer, maps }) {
        this.app = app;
        this.seed = seed;
        this.season = season;
        const winter = season === SEASON_WINTER;
        this.winter = winter;
        const device = app.graphicsDevice;

        const landscape = generateLandscape({ seed, start, levels: LEVELS });

        // the rivers, the bases, and the villages and roads, which all level the ground under them
        const finest = landscape[landscape.length - 1];
        const mapSize = finest.count - 1;
        this.rivers = new Rivers(finest, seed);
        /** @type {Site[]} */
        this.sites = [];
        this._findSites(finest, siteCount, start, forward);
        this.settlements = new Settlements(finest, this.sites, this.rivers, seed, season);
        const settlementPixels = this.settlements.createMap();
        const shelter = winter ? this._findShelter(finest) : null;
        const settledPixels = shelter ? this._addLakes(settlementPixels, shelter) : settlementPixels;
        this.settlementMap = createMapTexture(device, 'TerrainSettlements', mapSize, settledPixels);
        this._shelter = shelter;
        this.shelterMap = shelter && createMapTexture(device, 'TerrainShelter', shelter.size, shelter.pixels);

        // the ice further out
        const middle = landscape[landscape.length - 2];
        this.driftMap = winter
            ? createMapTexture(
                  device,
                  'TerrainDrift',
                  middle.count - 1,
                  new Uint8Array(new Uint32Array(this._findDrift(middle, middle.count - 1)).buffer)
              )
            : null;
        const riverPixels = this.rivers.createMap();
        this.riverMap = createMapTexture(device, 'TerrainRivers', mapSize, riverPixels);

        // and what the wider levels have instead of those maps
        this.wildernessMap = createMapTexture(device, 'TerrainWilderness', 1, new Uint8Array([255, 127, 255, 0]));

        // from the finest level to the widest
        /** @type {Level[]} */
        this.levels = [];
        for (const level of landscape) {
            this.levels.unshift(new Level(device, level, this.levels[0] ?? null));
        }
        this._wild = this._findWild(settledPixels, riverPixels, mapSize);

        const noise = createGroundNoise(device, seed);
        this.noiseTexture = noise.texture;
        this.villageMaps = this.settlements.createVillageMaps(device);
        this._createEntity(maps);
        this.settlements.createEntity(app, this.levels[0], waterLayer, this.noiseTexture);
        this.trees = new Trees(
            device,
            /** @type {Layer} */ (app.scene.layers.getLayerById(LAYERID_WORLD)),
            {
                level: this.levels[0],
                noise: noise.pixels,
                map: settlementPixels,
                rivers: this.rivers,
                settlements: this.settlements,
                season
            },
            this.noiseTexture,
            (material) => applyMountainShade(material, this.levels[0], winter)
        );
        this.water = new Water(app, {
            seed,
            shelter: this.shelterMap,
            drift: this.driftMap,
            extent: this.levels[this.levels.length - 1].extent * 1.05,
            layer: waterLayer,
            noise: this.noiseTexture,
            levels: this.levels
        });
        this.icebergs = winter
            ? new Icebergs(device, {
                  seed,
                  layer: /** @type {Layer} */ (app.scene.layers.getLayerById(LAYERID_WORLD)),
                  waterLayer,
                  level: this.levels[0],
                  settlements: this.settlements,
                  driftAt: (x, z) => this.driftAt(x, z),
                  noise: this.noiseTexture,
                  applyShade: (material) => applyMountainShade(material, this.levels[0], winter)
              })
            : null;
    }

    /**
     * Picks flat, dry ground for the enemy bases, spread out in front of the player, and levels it.
     *
     * @param {import('./landscape.mjs').LandscapeLevel} landscape - The landscape.
     * @param {number} count - How many sites to find.
     * @param {Vec3} start - Where the player starts.
     * @param {Vec3} forward - The direction the player starts flying in.
     * @private
     */
    _findSites({ heights, count: points, spacing, extent }, count, start, forward) {
        const heading = Math.atan2(forward.x, forward.z);
        let attempts = 0;
        let random = this.seed * 9301 + 49297;
        const next = () => {
            random = (random * 9301 + 49297) % 233280;
            return random / 233280;
        };
        const height = (x, z) =>
            heights[Math.round((z + extent) / spacing) * points + Math.round((x + extent) / spacing)];
        const radius = 120;

        while (this.sites.length < count && attempts < 6000) {
            attempts++;

            // in a wide arc ahead of the start, between four and nine kilometers out
            const angle = heading + (next() - 0.5) * Math.PI * 1.2;
            const distance = 4000 + next() * 5000;
            const x = start.x + Math.sin(angle) * distance;
            const z = start.z + Math.cos(angle) * distance;
            if (Math.hypot(x, z) > COMBAT_RADIUS * 0.85) {
                continue;
            }

            const y = height(x, z);
            if (y < 9 || y > 420) {
                continue;
            }

            // reasonably flat across the whole pad, and clear of the rivers
            let flat = !this.rivers.at(x, z);
            for (let k = 0; k < 8 && flat; k++) {
                const a = (k / 8) * Math.PI * 2;
                const dx = Math.cos(a) * radius;
                const dz = Math.sin(a) * radius;
                const s = height(x + dx, z + dz);
                flat =
                    Math.abs(s - y) < 30 &&
                    s > 4 &&
                    !this.rivers.at(x + dx, z + dz) &&
                    !this.rivers.at(x + dx * 1.7, z + dz * 1.7);
            }
            if (!flat || this.sites.some((site) => Math.hypot(site.x - x, site.z - z) < 1600)) {
                continue;
            }
            this.sites.push({ x, z, y, radius });
        }

        for (const site of this.sites) {
            const reach = site.radius * 2.2;
            const i0 = Math.max(Math.floor((site.x - reach + extent) / spacing), 0);
            const i1 = Math.min(Math.ceil((site.x + reach + extent) / spacing), points - 1);
            const j0 = Math.max(Math.floor((site.z - reach + extent) / spacing), 0);
            const j1 = Math.min(Math.ceil((site.z + reach + extent) / spacing), points - 1);
            for (let j = j0; j <= j1; j++) {
                for (let i = i0; i <= i1; i++) {
                    const o = j * points + i;
                    const d = Math.hypot(i * spacing - extent - site.x, j * spacing - extent - site.z);

                    // the shore around it stays where it is
                    if (heights[o] > 0) {
                        heights[o] = math.lerp(site.y, heights[o], math.smoothstep(site.radius * 0.95, reach, d));
                    }
                }
            }
        }
    }

    /**
     * Finds how sheltered the water is, where the ice of the winter grows - the more land there is around it the
     * better, and best of all in the lakes, which the sea does not reach. The harbours are kept open.
     *
     * @param {import('./landscape.mjs').LandscapeLevel} landscape - The finest level of the landscape.
     * @returns {{ size: number, pixels: Uint8Array, lakes: Float32Array }} The shelter as a map, with how much ice
     * drifts there in its green, and how near a lake each point of it is.
     * @private
     */
    _findShelter(landscape) {
        const { heights, count, spacing, extent } = landscape;
        const stride = 2;
        const size = (count - 1) / stride;
        const cell = spacing * stride;
        const land = new Float32Array(size * size);
        const low = new Uint8Array(size * size);
        for (let j = 0, o = 0; j < size; j++) {
            for (let i = 0; i < size; i++, o++) {
                const at = (j * count + i) * stride;
                land[o] = heights[at] > -0.5 ? 1 : 0;
                low[o] =
                    Math.min(heights[at], heights[at + 1], heights[at + count], heights[at + count + 1]) < 1 ? 1 : 0;
            }
        }

        // the sea reaches in from the edges of the map, as far as the tide does
        const sea = new Uint8Array(size * size);
        const queue = [];
        const visit = (/** @type {number} */ o) => {
            if (!sea[o] && low[o]) {
                sea[o] = 1;
                queue.push(o);
            }
        };
        for (let k = 0; k < size; k++) {
            visit(k);
            visit((size - 1) * size + k);
            visit(k * size);
            visit(k * size + size - 1);
        }
        while (queue.length > 0) {
            const o = /** @type {number} */ (queue.pop());
            const i = o % size;
            if (i > 0) visit(o - 1);
            if (i < size - 1) visit(o + 1);
            if (o >= size) visit(o - size);
            if (o < (size - 1) * size) visit(o + size);
        }

        const around = blur(land, size, Math.round(420 / cell));

        // a lake is any water it does not reach, however small, and its shore is as wide as this
        const near = blur(
            land.map((_, o) => (low[o] && !sea[o] ? 1 : 0)),
            size,
            Math.round(50 / cell)
        );
        const lakes = blur(
            near.map((value) => (value > 1e-4 ? 1 : 0)),
            size,
            1
        );
        const drift = this._findDrift(landscape, size);
        const pixels = new Uint8Array(size * size * 4);
        for (let o = 0; o < size * size; o++) {
            const lake = low[o] && !sea[o];
            pixels[o * 4] = (lake ? 1 : math.smoothstep(0.35, 0.85, around[o])) * 255;
            pixels[o * 4 + 1] = lake ? 0 : drift[o];
        }
        for (const { harbour } of this.settlements.villages) {
            if (!harbour) {
                continue;
            }
            const reach = 460;
            const x = (harbour.x + extent) / cell;
            const z = (harbour.z + extent) / cell;
            const n = Math.ceil(reach / cell);
            for (let j = Math.max(Math.floor(z) - n, 0); j <= Math.min(Math.floor(z) + n, size - 1); j++) {
                for (let i = Math.max(Math.floor(x) - n, 0); i <= Math.min(Math.floor(x) + n, size - 1); i++) {
                    const o = (j * size + i) * 4;
                    const away = Math.hypot(i - x, j - z) * cell;
                    pixels[o] *= math.smoothstep(210, 420, away);
                    pixels[o + 1] *= math.smoothstep(100, reach, away);
                }
            }
        }
        return { size, pixels, lakes };
    }

    /**
     * Finds how much ice drifts on the water. It gathers along the shores, most of all in the narrow fjords, but not
     * on all of them alike, as the wind and the currents take it with them.
     *
     * @param {import('./landscape.mjs').LandscapeLevel} landscape - A level of the landscape.
     * @param {number} size - The number of points along each side of the result.
     * @returns {Uint8Array} How much there is, from 0 to 255.
     * @private
     */
    _findDrift({ heights, count, spacing, extent }, size) {
        const stride = (count - 1) / size;
        const cell = spacing * stride;
        const land = new Float32Array(size * size);
        for (let j = 0, o = 0; j < size; j++) {
            for (let i = 0; i < size; i++, o++) {
                land[o] = heights[(j * count + i) * stride] > -0.5 ? 1 : 0;
            }
        }

        // twice, which makes them round
        const spread = (/** @type {number} */ radius) =>
            blur(blur(land, size, Math.round(radius / cell)), size, Math.round(radius / cell));
        const shore = spread(190);
        const fjord = spread(620);
        const noise = createNoise(this.seed * 3 + 77);
        const drift = new Uint8Array(size * size);
        for (let j = 0, o = 0; j < size; j++) {
            const z = j * cell - extent;
            for (let i = 0; i < size; i++, o++) {
                const near = math.smoothstep(0, 0.4, shore[o]) * 0.55 + math.smoothstep(0.01, 0.5, fjord[o]) * 0.68;
                if (near > 0) {
                    const x = i * cell - extent;
                    const patches = 0.85 + noise(x / 2900, z / 2900) * 1.1 + noise(x / 760, z / 760) * 0.55;
                    drift[o] = math.clamp(near * math.clamp(patches, 0.4, 1.4), 0, 1) * 255;
                }
            }
        }
        return drift;
    }

    /**
     * How much ice drifts at a point of the finest level.
     *
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @returns {number} How much, from 0 to 1.
     */
    driftAt(x, z) {
        if (!this._shelter) {
            return 0;
        }
        const { size, pixels } = this._shelter;
        const { extent } = this.levels[0];
        const i = Math.floor(((x + extent) / (2 * extent)) * size);
        const j = Math.floor(((z + extent) / (2 * extent)) * size);
        return i < 0 || j < 0 || i >= size || j >= size ? 0 : pixels[(j * size + i) * 4 + 1] / 255;
    }

    /**
     * Adds the lakes to the map of the settlements. They share its blue with how far it is to the nearest road,
     * which gets the lowest quarter of it.
     *
     * @param {Uint8Array} settlements - The map of the settlements.
     * @param {{ size: number, lakes: Float32Array }} shelter - Where the lakes are.
     * @returns {Uint8Array} The map with the lakes.
     * @private
     */
    _addLakes(settlements, { size, lakes }) {
        const pixels = settlements.slice();
        const count = Math.sqrt(pixels.length / 4);
        const stride = count / size;
        for (let j = 0, o = 2; j < count; j++) {
            for (let i = 0; i < count; i++, o += 4) {
                const lake = math.smoothstep(0, 0.12, lakes[Math.floor(j / stride) * size + Math.floor(i / stride)]);
                pixels[o] = pixels[o] * 0.25 + lake * 191;
            }
        }
        return pixels;
    }

    /**
     * Finds the tiles of the finest level which are all wilderness, with no river, road, village, lake or base.
     * They are drawn without the parts of the shader for those, as it is slower for having them even where there
     * is none.
     *
     * @param {Uint8Array} settled - The pixels of the map of the settlements.
     * @param {Uint8Array} rivers - The pixels of the map of the rivers.
     * @param {number} size - The size of the maps.
     * @returns {Uint8Array} For each tile whether it is all wilderness.
     * @private
     */
    _findWild(settled, rivers, size) {
        const { spacing, extent } = this.levels[0];
        const tiles = size / TILE_QUADS;
        const wild = new Uint8Array(tiles * tiles).fill(1);

        // the maps are blurred in the distance, so what is just outside of a tile counts as well
        const margin = 6;
        const mark = (i0, i1, j0, j1) => {
            for (
                let tj = Math.max(Math.floor(j0 / TILE_QUADS), 0);
                tj <= Math.min(Math.floor(j1 / TILE_QUADS), tiles - 1);
                tj++
            ) {
                for (
                    let ti = Math.max(Math.floor(i0 / TILE_QUADS), 0);
                    ti <= Math.min(Math.floor(i1 / TILE_QUADS), tiles - 1);
                    ti++
                ) {
                    wild[tj * tiles + ti] = 0;
                }
            }
        };
        const road = Math.ceil(255 * ROAD_LIMIT * (this.winter ? 0.25 : 1)) + 1;
        for (let j = 0, o = 0; j < size; j++) {
            for (let i = 0; i < size; i++, o += 4) {
                const river = rivers[o + 3] > 0 || Math.abs(rivers[o] - 127.5) < 118;
                const lake = this.winter && settled[o + 2] > 64;
                if (river || lake || settled[o + 2] < road || settled[o + 3] > 0) {
                    mark(i - margin, i + margin, j - margin, j + margin);
                }
            }
        }
        for (const { x, z, radius } of this.sites) {
            const reach = radius / spacing + margin;
            const i = (x + extent) / spacing;
            const j = (z + extent) / spacing;
            mark(i - reach, i + reach, j - reach, j + reach);
        }
        return wild;
    }

    /**
     * Builds the tiles and their materials.
     *
     * @param {{ albedo: Texture, normal: Texture }} maps - The texture arrays of the ground's layers.
     * @private
     */
    _createEntity(maps) {
        const device = this.app.graphicsDevice;

        const layers = new Float32Array(TERRAIN_LAYERS.length * 4);
        TERRAIN_LAYERS.forEach(({ mean, size }, i) => {
            layers.set([...mean, size], i * 4);
        });
        const sites = new Float32Array(MAX_SITES * 4);
        this.sites.forEach((site, i) => {
            sites.set([site.x, site.z, site.radius, 1], i * 4);
        });
        const villages = new Float32Array(MAX_VILLAGES * 4);
        this.settlements.villages.forEach((village, i) => {
            villages.set([village.x, village.z, 1 / VILLAGE_SIZE, 1], i * 4);
        });

        // a material for each level, with its maps and those of the level around it, and one more for the
        // wilderness of the finest level, as all of the others are
        this.materials = [...this.levels, this.levels[0]].map((level, k) => {
            const i = k % this.levels.length;
            const outer = this.levels[i + 1] ?? level;
            const material = new StandardMaterial();
            applyAtmosphere(material);
            for (const [name, code] of Object.entries(surfaceChunks.glsl)) {
                material.getShaderChunks(SHADERLANGUAGE_GLSL).set(name, code);
            }
            for (const [name, code] of Object.entries(surfaceChunks.wgsl)) {
                material.getShaderChunks(SHADERLANGUAGE_WGSL).set(name, code);
            }
            const fades = outer === level ? [1e6, 2e6] : [level.extent * 0.86, level.extent * 0.985];
            material.setParameter('terrainNoiseMap', this.noiseTexture);
            material.setParameter('terrainAlbedoMaps', maps.albedo);
            material.setParameter('terrainNormalMaps', maps.normal);
            material.setParameter('terrainReliefMap', level.relief);
            material.setParameter('terrainSurfaceMap', level.surface);
            material.setParameter('terrainOuterReliefMap', outer.relief);
            material.setParameter('terrainOuterSurfaceMap', outer.surface);
            material.setParameter('terrainSettlementMap', i === 0 ? this.settlementMap : this.wildernessMap);
            material.setParameter('terrainRiverMap', i === 0 ? this.riverMap : this.wildernessMap);
            material.setParameter('terrainVillageMaps', this.villageMaps);
            material.setParameter('terrainVillages[0]', villages);
            material.setParameter('terrainSunDir', _sunDir);
            material.setParameter('terrainSunColor', _sunColor);
            if (k > 0) {
                material.setDefine('WILDERNESS', true);
            }
            if (this.winter) {
                material.setDefine('WINTER', true);
                material.setParameter('terrainLamps', 0);
            }
            if (this.season === SEASON_AUTUMN) {
                material.setDefine('AUTUMN', true);
            }
            material.setParameter('terrainLevel', [...level.transform, ...fades]);
            material.setParameter('terrainOuterLevel', [
                ...outer.transform,
                i === 0 ? ROAD_LIMIT * (this.winter ? 0.25 : 1) : 0,
                i === 0 && this.winter ? 1 : 0
            ]);
            material.setParameter('terrainLayers[0]', layers);
            material.setParameter('terrainSites[0]', sites);
            material.update();
            return material;
        });

        // the tiles of every level, but for those the finer level inside it covers, and those out at sea
        /** @type {Tile[]} */
        this.tiles = [];
        this.levels.forEach((level, k) => {
            const tiles = (level.count - 1) / TILE_QUADS;
            const inner = k > 0 ? this.levels[k - 1].extent : 0;
            for (let tj = 0; tj < tiles; tj++) {
                for (let ti = 0; ti < tiles; ti++) {
                    const size = TILE_QUADS * level.spacing;
                    const x = Math.abs((ti + 0.5) * size - level.extent);
                    const z = Math.abs((tj + 0.5) * size - level.extent);
                    if (Math.max(x, z) < inner) {
                        continue;
                    }
                    let highest = -Infinity;
                    for (let j = tj * TILE_QUADS; j <= (tj + 1) * TILE_QUADS; j++) {
                        for (let i = ti * TILE_QUADS; i <= (ti + 1) * TILE_QUADS; i++) {
                            highest = Math.max(highest, level.heights[j * level.count + i]);
                        }
                    }
                    if (highest > SEA_BED) {
                        const wild = k === 0 && this._wild[tj * tiles + ti] === 1;
                        this.tiles.push(new Tile(device, level, this.materials[wild ? this.levels.length : k], ti, tj));
                    }
                }
            }
        });

        // the ground only receives shadows - the player's jet is the one thing that casts them
        this.entity = new Entity('Terrain');
        this.entity.addComponent('render', {
            meshInstances: this.tiles.map((tile) => tile.meshInstance),
            castShadows: false,
            receiveShadows: true
        });
        this.app.root.addChild(this.entity);
    }

    /**
     * Removes the terrain and the water, and frees their resources.
     */
    destroy() {
        this.entity.destroy();
        this.water.destroy();
        this.settlements.destroy();
        this.trees.destroy();
        this.icebergs?.destroy();
        this.settlementMap.destroy();
        this.riverMap.destroy();
        this.villageMaps.destroy();
        this.shelterMap?.destroy();
        this.driftMap?.destroy();
        this.wildernessMap.destroy();
        this.noiseTexture.destroy();
        this.levels.forEach((level) => level.destroy());
        this.materials.forEach((material) => material.destroy());
    }

    /**
     * Drifts the waves on the water and in the rivers, and picks how finely to draw the land for where it is seen from.
     *
     * @param {number} time - The current time.
     * @param {Vec3} eye - Where the camera is.
     */
    update(time, eye) {
        this.water.update(time);
        this.settlements.update(eye);
        this.trees.update(eye);
        this.icebergs?.update(eye);
        _sunColor[3] = time;
        this.materials[0].setParameter('terrainSunColor', _sunColor);
        for (let i = 0; i < this.tiles.length; i++) {
            this.tiles[i].update(eye);
        }
    }

    /**
     * Sets the wind the waves are raised by.
     *
     * @param {number} x - The x of the wind's velocity, in meters per second.
     * @param {number} z - The z of the wind's velocity.
     */
    setWind(x, z) {
        this.water.setWind(x, z);
        this.icebergs?.setWind(Math.hypot(x, z));
    }

    /**
     * Sets the light on the land and the water. The shadows of the mountains are only cast again when the
     * sun has moved.
     *
     * @param {Vec3} sunDir - The direction towards the sun.
     * @param {Color} sunColor - The color of the sunlight, scaled by its intensity.
     * @param {Color} skyColor - The light coming from the sky.
     * @param {number} elevation - How high the sun is, in degrees.
     */
    setLighting(sunDir, sunColor, skyColor, elevation) {
        const snowLight = setSnowLight(this.app.graphicsDevice, this.winter, elevation, sunColor, skyColor);
        this.water.setLighting(sunDir, sunColor, skyColor);
        this.icebergs?.setLighting(sunDir, sunColor, skyColor, snowLight);
        _sunDir[0] = sunDir.x;
        _sunDir[1] = sunDir.y;
        _sunDir[2] = sunDir.z;
        _sunColor[0] = sunColor.r;
        _sunColor[1] = sunColor.g;
        _sunColor[2] = sunColor.b;
        this.materials[0].setParameter('terrainSunDir', _sunDir);
        const lamps = this.settlements.setLighting(sunDir, sunColor, skyColor, snowLight);
        if (this.winter) {
            this.materials[0].setParameter('terrainLamps', lamps * LAMP_LIGHT);
        }
        if (!this._sun || this._sun.distance(sunDir) > 0.002) {
            this._sun = sunDir.clone();
            for (let i = this.levels.length - 1; i >= 0; i--) {
                this.levels[i].castShadows(sunDir);
            }
        }
    }

    /**
     * The height of the visible ground at a point.
     *
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @returns {number} The height of the ground.
     */
    heightAt(x, z) {
        const reach = Math.max(Math.abs(x), Math.abs(z));
        const levels = this.levels;
        const level = reach < levels[0].extent ? levels[0] : reach < levels[1].extent ? levels[1] : levels[2];
        return level.heightAt(x, z);
    }

    /**
     * The height of the ground, the water, or the ice on it, whichever is higher.
     *
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @returns {number} The height of the surface.
     */
    surfaceAt(x, z) {
        const height = this.heightAt(x, z);
        return height > 0 ? height : (this.icebergs?.heightAt(x, z) ?? 0);
    }

    /**
     * Whether there is open water at a point, rather than land or an iceberg.
     *
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @returns {boolean} Whether there is.
     */
    isWater(x, z) {
        return this.heightAt(x, z) < 0 && !this.icebergs?.heightAt(x, z);
    }

    /**
     * The normal of the ground at a point.
     *
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @param {Vec3} out - Receives the normal.
     * @returns {Vec3} The normal.
     */
    normalAt(x, z, out) {
        const e = 6;
        const dx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
        const dz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
        return out.set(-dx, 2 * e, -dz).normalize();
    }
}
