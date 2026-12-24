// The buildings of the Splash One demo, and everything else people have left around them - the shapes they
// are put together from, and the paint on their walls.
//
// All of it is boxes, gables and a few cones, merged into large meshes. What makes a wooden house out of a
// box is mostly its trim, so the walls and the roofs share a texture of boards, windows, doors and tiles,
// which knows what is painted in the color of the house, and what is white on every one of them.

import {
    ADDRESS_CLAMP_TO_EDGE,
    ADDRESS_REPEAT,
    FILTER_LINEAR,
    FILTER_LINEAR_MIPMAP_LINEAR,
    Mesh,
    PIXELFORMAT_SRGBA8,
    PRIMITIVE_TRIANGLES,
    Texture
} from 'playcanvas';

/**
 * @import { GraphicsDevice } from 'playcanvas'
 */

/**
 * A building.
 *
 * @typedef {object} Building
 * @property {number} x - The x coordinate of its center.
 * @property {number} z - The z coordinate of its center.
 * @property {number} yaw - The direction its ridge runs in, in radians.
 * @property {number} length - Its size along the ridge.
 * @property {number} width - Its size across the ridge.
 * @property {number} height - The height of its walls.
 * @property {number[]} wall - The color of its walls.
 * @property {number[]} roof - The color of its roof.
 * @property {number} [pitch] - How steep its roof is.
 * @property {'house'|'shed'|'works'|'church'} [kind] - What it is, which decides what its walls look like.
 * @property {number} [deck] - The height of its floor, for those that stand on stilts over the water.
 * @property {number} [porch] - The side the porch is on, 1 or -1, if it has one.
 * @property {number} [chimney] - Where along the ridge its chimney is, from -1 to 1, if it has one.
 * @property {boolean} [part] - Whether it is a wing of another one, whose floor it shares.
 */

/**
 * A plain box, turned around the vertical.
 *
 * @typedef {object} Block
 * @property {number} x - The x coordinate of its center.
 * @property {number} y - The height of its top.
 * @property {number} z - The z coordinate of its center.
 * @property {number} yaw - The direction of its length, in radians.
 * @property {number} length - Its length.
 * @property {number} width - Its width.
 * @property {number} height - Its height.
 * @property {number[]} color - Its color.
 * @property {number} [rise] - How much higher its far end is than its near one.
 * @property {number} [taper] - How much its far end narrows, from 0 to 1.
 * @property {boolean} [ground] - Whether y is above the ground there, rather than above the sea.
 * @property {boolean} [fine] - Whether it is too small to see from afar.
 * @property {boolean} [planks] - Whether it is made of planks.
 * @property {number} [snow] - How much of the snow of the winter stays on it, from 0 to 1.
 */

/**
 * A tree.
 *
 * @typedef {object} Tree
 * @property {number} x - The x coordinate.
 * @property {number} z - The z coordinate.
 * @property {number} height - How tall it is.
 * @property {boolean} conifer - Whether it is a spruce, rather than a birch.
 * @property {number} tint - What sets its color apart from the others, from 0 to 1.
 */

// the paints, in sRGB
export const WHITE = [226, 224, 216];
export const RED = [142, 42, 33];
export const CONCRETE = [150, 148, 142];
export const TIMBER = [132, 118, 100];
const STONE = [128, 124, 116];
const GLASS = [40, 48, 58];

// the texture of the walls has a row for each kind of surface, and eight different pieces of each, next to
// each other - the size of a piece in pixels, and on the wall, in meters
const CELL = 64;
const CELLS = 8;
const PIECE = 3.4;
const ROW = { ground: 0, upper: 1, shed: 2, works: 3, tiles: 4, metal: 5, planks: 6, plain: 7 };

/**
 * Paints the texture of the walls and roofs. Its alpha tells how much of the paint of the building shows -
 * all of it on the boards, none of it on the windows, the doors and their white frames. A second texture
 * has the light in some of the windows, for the night.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @returns {{ walls: Texture, lights: Texture }} The textures.
 */
export const createWallTextures = (device) => {
    const size = CELL * CELLS;
    const walls = new Uint8Array(size * size * 4);
    const lights = new Uint8Array(size * size * 4);
    const hash = (x, y) => {
        const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
        return h - Math.floor(h);
    };

    // a window or door in a white frame - what is at a pixel of it, if anything
    const opening = (x, y, x0, x1, y0, y1, panes, rows) => {
        if (x < x0 - 3 || x > x1 + 3 || y < y0 - 3 || y > y1 + 3) {
            return null;
        }
        const inside = x >= x0 && x <= x1 && y >= y0 && y <= y1;
        const bar = (x - x0) % ((x1 - x0) / panes) < 1.5 || (y - y0) % ((y1 - y0) / rows) < 1.5;
        return inside && !bar ? 'glass' : 'frame';
    };

    for (let y = 0, o = 0; y < size; y++) {
        for (let x = 0; x < size; x++, o += 4) {
            const row = Math.floor(y / CELL);
            const column = Math.floor(x / CELL);
            const u = x % CELL;
            const v = y % CELL;
            let shade = 0.94 + hash(x, y) * 0.06;
            let paint = 255;
            let color = null;
            let part = null;
            let lit = false;

            if (row === ROW.ground || row === ROW.upper) {
                shade *= v % 7 === 0 ? 0.8 : 1;
                const door = row === ROW.ground && column % 4 === 2;
                const wide = (column + row * 3) % 5 === 1;
                part = door
                    ? opening(u, v, 22, 41, 0, 40, 1, 1)
                    : wide
                      ? opening(u, v, 12, 51, 22, 45, 3, 1)
                      : opening(u, v, 21, 42, 20, 46, 2, 2);
                if (door && part === 'glass') {
                    part = v > 26 ? 'glass' : null;
                    color = [
                        [74, 46, 34],
                        [58, 72, 66]
                    ][column >> 2];
                    paint = 0;
                }
                lit = hash(column * 3.1, row * 7.7 + 0.4) < 0.5;
            } else if (row === ROW.shed) {
                shade *= u % 6 === 0 ? 0.76 : 1;
                if (column % 4 === 1) {
                    part = opening(u, v, 24, 40, 26, 40, 2, 2);
                } else if (column % 4 === 3 && u >= 6 && u <= 58 && v <= 48) {
                    // a double door, braced with white boards
                    const half = u <= 32 ? u - 6 : 58 - u;
                    const brace = Math.abs(half / 26 - v / 48) < 0.06 || half < 3 || v > 45 || Math.abs(u - 32) < 2;
                    if (brace) {
                        part = 'frame';
                    }
                }
            } else if (row === ROW.works) {
                shade *= u % 5 < 2 ? 0.84 : 1;
                if (column % 4 === 2 && u >= 7 && u <= 57 && v <= 46) {
                    color = v % 9 === 0 ? [128, 130, 132] : [176, 178, 178];
                    paint = 0;
                } else if (column % 4 !== 0) {
                    part = v > 46 ? opening(u, v, 6, 57, 50, 59, 4, 1) : null;
                }
                lit = column % 3 === 1;
            } else if (row === ROW.tiles) {
                shade *=
                    (v % 6 === 0 ? 0.68 : 1) *
                    (0.9 + hash(Math.floor((x + (Math.floor(v / 6) % 2) * 3) / 6), Math.floor(y / 6)) * 0.12);
            } else if (row === ROW.metal) {
                shade *= u % 9 === 0 ? 0.72 : 1;
            } else if (row === ROW.planks) {
                shade *= (u % 5 === 0 ? 0.6 : 1) * (0.8 + hash(Math.floor(x / 5), 3) * 0.2);
            } else {
                shade = 1;
            }

            if (part) {
                color = part === 'glass' ? GLASS : [236, 234, 228];
                paint = 0;
            }
            const base = color ?? [255, 255, 255];
            for (let c = 0; c < 3; c++) {
                walls[o + c] = base[c] * shade;
            }
            walls[o + 3] = paint;
            if (part === 'glass' && lit) {
                lights.set([255, 186, 104], o);
            }
            lights[o + 3] = 255;
        }
    }

    const create = (name, pixels) => {
        const texture = new Texture(device, {
            name,
            width: size,
            height: size,
            format: PIXELFORMAT_SRGBA8,
            mipmaps: true,
            minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
            magFilter: FILTER_LINEAR,
            addressU: ADDRESS_REPEAT,
            addressV: ADDRESS_CLAMP_TO_EDGE,
            anisotropy: 8,
            levels: [pixels]
        });
        return texture;
    };
    return { walls: create('SettlementWalls', walls), lights: create('SettlementLights', lights) };
};

/**
 * Collects the triangles of the buildings of one part of the map.
 */
export class Builder {
    positions = [];

    normals = [];

    colors = [];

    uvs = [];

    indices = [];

    /**
     * Adds a flat quad.
     *
     * @param {number[][]} corners - Its corners, counterclockwise.
     * @param {number[]} color - Its color.
     * @param {number} [row] - The row of the texture of the walls it shows.
     * @param {number} [start] - The piece of that row it starts at.
     * @param {number} [pieces] - How many pieces of it it is wide.
     * @param {number} [snow] - How much of the snow of the winter stays on it, from 0 to 1.
     */
    quad(corners, color, row = ROW.plain, start = 0.5, pieces = 0, snow = 0.8) {
        const [a, b, , d] = corners;
        const ux = b[0] - a[0];
        const uy = b[1] - a[1];
        const uz = b[2] - a[2];
        const vx = d[0] - a[0];
        const vy = d[1] - a[1];
        const vz = d[2] - a[2];
        const nx = uy * vz - uz * vy;
        const ny = uz * vx - ux * vz;
        const nz = ux * vy - uy * vx;
        const scale = 1 / Math.max(Math.hypot(nx, ny, nz), 1e-6);
        const base = this.positions.length / 3;
        for (let i = 0; i < 4; i++) {
            this.positions.push(corners[i][0], corners[i][1], corners[i][2]);
            this.normals.push(nx * scale, ny * scale, nz * scale);
            this.colors.push(color[0], color[1], color[2], snow * 255);
            this.uvs.push(
                (start + (i === 1 || i === 2 ? pieces : 0)) / CELLS,
                (row + (pieces === 0 ? 0.5 : i > 1 ? 0.985 : 0.015)) / CELLS
            );
        }
        this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }

    /**
     * Adds a box, without its underside.
     *
     * @param {Block} block - The box.
     */
    block({ x, y, z, yaw, length, width, height, color, rise = 0, taper = 0, planks = false, snow = 0.8 }) {
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        const at = (along, across, h) => [x + c * along - s * across, h, z + s * along + c * across];
        const l = length / 2;
        const near = width / 2;
        const far = near * (1 - taper);
        const top = [at(-l, near, y), at(l, far, y + rise), at(l, -far, y + rise), at(-l, -near, y)];
        const bottom = top.map((p) => [p[0], p[1] - height, p[2]]);
        if (planks) {
            this.quad(top, color, ROW.planks, 0, length / PIECE, snow);
        } else {
            this.quad(top, color, ROW.plain, 0.5, 0, snow);
        }
        for (let i = 0; i < 4; i++) {
            const n = (i + 1) % 4;
            this.quad([bottom[i], bottom[n], top[n], top[i]], color);
        }
    }

    /**
     * Adds an upright cylinder, with a flat top or a pointed one.
     *
     * @param {number} x - The x coordinate of its center.
     * @param {number} z - The z coordinate of its center.
     * @param {number} bottom - The height of its bottom.
     * @param {number} top - The height of its top.
     * @param {number} radius - Its radius.
     * @param {number[]} color - Its color.
     * @param {number} [tip] - How much higher the middle of its top is.
     */
    cylinder(x, z, bottom, top, radius, color, tip = 0) {
        const sides = 10;
        const middle = [x, top + tip, z];
        for (let i = 0; i < sides; i++) {
            const a = (i / sides) * Math.PI * 2;
            const b = ((i + 1) / sides) * Math.PI * 2;
            const p = [x + Math.cos(b) * radius, bottom, z + Math.sin(b) * radius];
            const q = [x + Math.cos(a) * radius, bottom, z + Math.sin(a) * radius];
            this.quad([p, q, [q[0], top, q[2]], [p[0], top, p[2]]], color);
            this.quad([[p[0], top, p[2]], [q[0], top, q[2]], middle, middle], color);
        }
    }

    /**
     * Adds a building with a gable roof.
     *
     * @param {Building} building - The building.
     * @param {number} floor - The height of its floor.
     * @param {number} ground - The height of the lowest ground under it, which its base reaches down to.
     * @param {number} shift - Picks the pieces of its walls, from 0 to 1, so not every one is the same.
     */
    house({ x, z, yaw, length, width, height, wall, roof, pitch = 0.85, kind = 'house', deck }, floor, ground, shift) {
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        const at = (along, across, h) => [x + c * along - s * across, h, z + s * along + c * across];
        const l = length / 2;
        const w = width / 2;
        const eaves = floor + height;
        const ridge = eaves + w * pitch;

        // the walls, a row of pieces for each floor, on a base of stone, or on stilts
        const walls = [at(-l, w, 0), at(l, w, 0), at(l, -w, 0), at(-l, -w, 0)];
        const floors = kind === 'house' ? Math.max(Math.round(height / 2.9), 1) : 1;
        const rows =
            kind === 'house'
                ? [ROW.ground, ROW.upper, ROW.upper]
                : [kind === 'works' ? ROW.works : kind === 'church' ? ROW.upper : ROW.shed];
        for (let i = 0; i < 4; i++) {
            const p = walls[i];
            const q = walls[(i + 1) % 4];
            const pieces = Math.max(Math.round((i % 2 ? width : length) / (PIECE * (kind === 'works' ? 1.5 : 1))), 1);
            const start = Math.floor(shift * 97 + i * 3) % CELLS;
            for (let k = 0; k < floors; k++) {
                const low = floor + (height * k) / floors;
                const high = floor + (height * (k + 1)) / floors;
                this.quad(
                    [
                        [p[0], low, p[2]],
                        [q[0], low, q[2]],
                        [q[0], high, q[2]],
                        [p[0], high, p[2]]
                    ],
                    wall,
                    rows[k],
                    start,
                    pieces
                );
            }
            if (deck === undefined) {
                this.quad(
                    [
                        [p[0], ground, p[2]],
                        [q[0], ground, q[2]],
                        [q[0], floor, q[2]],
                        [p[0], floor, p[2]]
                    ],
                    STONE
                );
            }
        }
        if (deck !== undefined) {
            for (let along = -l + 0.4; along < l; along += (length - 0.8) / 3) {
                for (const across of [w - 0.3, 0.3 - w]) {
                    const [px, , pz] = at(along, across, 0);
                    this.block({
                        x: px,
                        y: floor,
                        z: pz,
                        yaw,
                        length: 0.35,
                        width: 0.35,
                        height: floor - ground,
                        color: [78, 68, 58]
                    });
                }
            }
        }

        // the gables, and the roof over them, which reaches out past the walls, edged with white boards
        const over = kind === 'works' ? 0.25 : 0.5;
        const drop = (ridge - eaves) * (over / w);
        const thick = 0.24;
        const trim = kind === 'house' || kind === 'church' ? WHITE : roof;
        const covering = kind === 'house' || kind === 'church' ? ROW.tiles : ROW.metal;
        const pieces = length / PIECE;
        for (const side of [1, -1]) {
            const top = at(l * side, 0, ridge);
            this.quad([at(l * side, w * side, eaves), at(l * side, -w * side, eaves), top, top], wall);

            const low = [
                at(-(l + over) * side, (w + over) * side, eaves - drop + thick),
                at((l + over) * side, (w + over) * side, eaves - drop + thick)
            ];
            const high = [at((l + over) * side, 0, ridge + thick), at(-(l + over) * side, 0, ridge + thick)];
            const under = (/** @type {number[]} */ p) => [p[0], p[1] - thick - 0.06, p[2]];
            this.quad(
                [low[0], low[1], high[0], high[1]],
                roof,
                covering,
                shift * 8,
                pieces,
                Math.min(0.55 + ((shift * 53 + side * 0.13 + 1) % 1) * 0.9, 1)
            );
            this.quad([under(low[0]), under(low[1]), low[1], low[0]], trim);
            this.quad([under(low[1]), under(high[0]), high[0], low[1]], trim);
            this.quad([under(high[1]), under(low[0]), low[0], high[1]], trim);
        }

        if (kind === 'church') {
            const tower = at(l + 2.4, 0, 0);
            const top = ridge + 5;
            this.block({
                x: tower[0],
                y: top,
                z: tower[2],
                yaw,
                length: 5,
                width: 5,
                height: top - ground,
                color: wall
            });
            const tip = [tower[0], top + 13, tower[2]];
            const base = [at(l - 0.3, 2.7, top), at(l + 5.1, 2.7, top), at(l + 5.1, -2.7, top), at(l - 0.3, -2.7, top)];
            for (let i = 0; i < 4; i++) {
                this.quad([base[i], base[(i + 1) % 4], tip, tip], roof);
            }
        }
    }

    /**
     * Adds what sets a house apart close up - the white boards down its corners, its chimney and its porch.
     *
     * @param {Building} building - The house.
     * @param {number} floor - The height of its floor.
     */
    trim({ x, z, yaw, length, width, height, wall, roof, pitch = 0.85, porch, chimney }, floor) {
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        const at = (along, across, h) => [x + c * along - s * across, h, z + s * along + c * across];
        const l = length / 2 + 0.07;
        const w = width / 2 + 0.07;
        const eaves = floor + height;
        if (wall !== WHITE) {
            for (const [i, j] of [
                [1, 1],
                [1, -1],
                [-1, -1],
                [-1, 1]
            ]) {
                const turn = i * j;
                const corner = [at(l * i, w * j, 0), at((l - 0.24) * i, w * j, 0), at(l * i, (w - 0.24) * j, 0)];
                const upright = (p, q) =>
                    this.quad(
                        [
                            [p[0], floor, p[2]],
                            [q[0], floor, q[2]],
                            [q[0], eaves, q[2]],
                            [p[0], eaves, p[2]]
                        ],
                        WHITE
                    );
                if (turn > 0) {
                    upright(corner[1], corner[0]);
                    upright(corner[0], corner[2]);
                } else {
                    upright(corner[0], corner[1]);
                    upright(corner[2], corner[0]);
                }
            }
        }
        for (const side of height > 3 ? [1, -1] : []) {
            const window = (/** @type {number} */ reach, /** @type {number} */ out, /** @type {number[]} */ color) => {
                const middle = eaves + (width / 2) * pitch * 0.36;
                const corner = (across, up) => at((l + out) * side, across * reach * side, middle + up * reach * 1.15);
                this.quad([corner(1, -1), corner(-1, -1), corner(-1, 1), corner(1, 1)], color);
            };
            window(0.62, 0, WHITE);
            window(0.46, 0.03, GLASS);
        }
        if (chimney !== undefined) {
            const [cx, , cz] = at(chimney * (length / 2 - 1.2), 0.5, 0);
            const top = eaves + (width / 2) * pitch + 0.9;
            this.block({ x: cx, y: top, z: cz, yaw, length: 0.9, width: 0.8, height: 1.8, color: [118, 74, 60] });
        }
        if (porch) {
            const [px, , pz] = at(0.6, (w + 0.8) * porch, 0);
            this.block({ x: px, y: floor + 2.35, z: pz, yaw, length: 2.3, width: 1.7, height: 2.7, color: wall });
            this.block({ x: px, y: floor + 2.6, z: pz, yaw, length: 2.9, width: 2.3, height: 0.25, color: roof });
            const [sx, , sz] = at(0.6, (w + 2.2) * porch, 0);
            this.block({ x: sx, y: floor - 0.1, z: sz, yaw, length: 2.2, width: 1.2, height: 1.4, color: CONCRETE });
        }
    }

    /**
     * Adds what a building casts a shadow with - its outline, without anything standing out from it, as
     * the shadows of whatever does would add up where they overlap.
     *
     * @param {Building} building - The building.
     * @param {number} floor - The height of its floor.
     * @param {number} ground - The height of the ground under it.
     */
    outline({ x, z, yaw, length, width, height, pitch = 0.85, kind }, floor, ground) {
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        const at = (along, across, h) => [x + c * along - s * across, h, z + s * along + c * across];
        const l = length / 2 + 0.3;
        const w = width / 2 + 0.3;
        const eaves = floor + height;
        const ridge = eaves + (width / 2) * pitch;
        for (const side of [1, -1]) {
            const top = [at(-l * side, 0, ridge), at(l * side, 0, ridge)];
            const low = [at(-l * side, w * side, eaves), at(l * side, w * side, eaves)];
            const end = at(l * side, -w * side, eaves);
            const under = (/** @type {number[]} */ p) => [p[0], ground, p[2]];
            this.quad([low[0], low[1], top[1], top[0]], WHITE);
            this.quad([under(low[0]), under(low[1]), low[1], low[0]], WHITE);
            this.quad([under(low[1]), under(end), end, low[1]], WHITE);
            this.quad([low[1], end, top[1], top[1]], WHITE);
        }
        if (kind === 'church') {
            const [tx, , tz] = at(length / 2 + 2.4, 0, 0);
            this.block({
                x: tx,
                y: ridge + 5,
                z: tz,
                yaw,
                length: 5,
                width: 5,
                height: ridge + 5 - ground,
                color: WHITE
            });
            this.cylinder(tx, tz, ridge + 5, ridge + 5.01, 2.6, WHITE, 13);
        }
    }

    /**
     * Adds a tree, in plain colors - what the shadow of one is cast with.
     *
     * @param {Tree} tree - The tree.
     * @param {number} y - The height of the ground it stands on.
     * @param {{ positions: number[], normals: number[], indices: number[] }} shape - Its shape, one meter tall.
     */
    tree({ x, z, height, tint }, y, shape) {
        const base = this.positions.length / 3;
        const c = Math.cos(tint * 40);
        const s = Math.sin(tint * 40);
        const { positions, normals, indices } = shape;
        for (let i = 0; i < positions.length; i += 3) {
            const px = positions[i] * height;
            const pz = positions[i + 2] * height;
            this.positions.push(x + px * c - pz * s, y + positions[i + 1] * height, z + px * s + pz * c);
            this.normals.push(normals[i] * c - normals[i + 2] * s, normals[i + 1], normals[i] * s + normals[i + 2] * c);
            this.colors.push(0, 0, 0, 255);
            this.uvs.push(0.5 / CELLS, (ROW.plain + 0.5) / CELLS);
        }
        for (const index of indices) {
            this.indices.push(base + index);
        }
    }

    /**
     * Creates the mesh.
     *
     * @param {GraphicsDevice} device - The graphics device.
     * @returns {Mesh|null} The mesh, if there is anything in it.
     */
    createMesh(device) {
        if (this.indices.length === 0) {
            return null;
        }
        const mesh = new Mesh(device);
        mesh.setPositions(this.positions);
        mesh.setNormals(this.normals);
        mesh.setColors32(this.colors);
        mesh.setUvs(0, this.uvs);
        mesh.setIndices(this.indices);
        mesh.update(PRIMITIVE_TRIANGLES);
        return mesh;
    }
}
