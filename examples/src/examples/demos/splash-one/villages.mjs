// The villages of the Splash One demo - how one of them is laid out.
//
// Nobody planned these places, but they are not random either. The boats came first, so there is a quay
// where the water is deep enough, with the fish plant on it, and red cabins on stilts along the shore to
// either side. The street behind it follows the shoreline, and as the village grew, it climbed the slope in
// terraces - each of the streets keeps the same distance to the water, and short, steep lanes join them up.
// The houses line up along the streets, close together by the harbour and further apart towards the ends,
// each on a plot of its own with a lawn, a drive and a shed. The church is on a rise a little to the side,
// and the school and its football pitch wherever there was enough flat ground left for them.
//
// All of it hangs on one thing, the distance to the shore, which is worked out around the village first.

import { math } from 'playcanvas';

import { CONCRETE, RED, TIMBER, WHITE } from './buildings.mjs';
import { SEASON_AUTUMN, SEASON_SUMMER, SEASON_WINTER } from './seasons.mjs';
import { VILLAGE_SIZE } from './terrain-surface.mjs';

/**
 * @import { Block, Building } from './buildings.mjs'
 */

/**
 * @typedef {import('./settlements.mjs').Settlements} Settlements
 * @typedef {import('./settlements.mjs').RoadPoint} RoadPoint
 */

/**
 * A rectangle on the ground.
 *
 * @typedef {object} Plot
 * @property {number} x - The x coordinate of its center.
 * @property {number} z - The z coordinate of its center.
 * @property {number} yaw - The direction of its length, in radians.
 * @property {number} length - Its length.
 * @property {number} width - Its width.
 */

/**
 * Something painted on the ground of a village - a rectangle, or a line.
 *
 * @typedef {object} Paint
 * @property {string} color - Its color, in the channels of the map of the yards.
 * @property {Plot} [plot] - The rectangle.
 * @property {{ x: number, z: number }[]} [line] - The points of the line.
 * @property {number} [width] - The width of the line.
 */

// what the ground is, in the channels of the map of the yards
const GRAVEL = '#ff0000';
const PAVING = '#0000ff';
const SOIL = '#ffff00';
const LAWNS = ['#007000', '#009000', '#00b000', '#00d800'];

// the distance between the points the distance to the shore is known at
const CELL = 8;

// how far from the shore the first of the streets is, and how far apart the ones above it are
const FRONT = 42;
const TERRACE = 54;

const STEP = 16;

// the paints of the houses, the common ones several times
const OCHRE = [198, 152, 72];
const HEDGE_COLORS = { [SEASON_SUMMER]: [58, 78, 38], [SEASON_AUTUMN]: [124, 72, 32], [SEASON_WINTER]: [66, 56, 44] };
const PAINTS = [
    RED,
    RED,
    RED,
    WHITE,
    WHITE,
    WHITE,
    WHITE,
    WHITE,
    OCHRE,
    OCHRE,
    [94, 112, 122],
    [118, 72, 50],
    [204, 196, 172],
    [72, 88, 78],
    [176, 186, 190]
];
const ROOFS = [
    [66, 66, 70],
    [66, 66, 70],
    [84, 82, 82],
    [112, 64, 50],
    [58, 52, 50]
];
const METAL = [138, 142, 144];
const CARS = [
    [196, 198, 200],
    [60, 62, 66],
    [150, 30, 28],
    [34, 56, 96],
    [120, 124, 128],
    [226, 226, 224]
];
const GRANITE = [
    [92, 89, 83],
    [112, 108, 100],
    [76, 74, 70],
    [126, 121, 112]
];

export class VillagePlan {
    /** @type {Paint[]} */
    paints = [];

    /** @type {RoadPoint[][]} */
    streets = [];

    /**
     * @param {Settlements} settlements - The settlements it is one of, which hold what it is made of.
     * @param {number} x - The x coordinate of where it goes.
     * @param {number} z - The z coordinate of where it goes.
     * @param {number} radius - How far it reaches.
     */
    constructor(settlements, x, z, radius) {
        this.settlements = settlements;
        this.x = x;
        this.z = z;
        this.radius = radius;
        this._measureShore();

        // the middle of its first street
        this.front = this._settle(x, z, FRONT);
    }

    _random() {
        return this.settlements.random();
    }

    /**
     * Picks one of a list.
     *
     * @template T
     * @param {T[]} list - The list.
     * @returns {T} The one.
     * @private
     */
    _pick(list) {
        return list[Math.floor(this._random() * list.length)];
    }

    /**
     * Works out how far it is to the shore from every point of a grid over the village, negative over water.
     *
     * @private
     */
    _measureShore() {
        const size = VILLAGE_SIZE / CELL + 1;
        const half = VILLAGE_SIZE / 2;
        const heights = new Float32Array(size * size);
        for (let j = 0, o = 0; j < size; j++) {
            for (let i = 0; i < size; i++, o++) {
                heights[o] = this.settlements.heightAt(this.x - half + i * CELL, this.z - half + j * CELL) - 0.3;
            }
        }

        // where it comes ashore, between the points
        const shore = [];
        for (let j = 0, o = 0; j < size; j++) {
            for (let i = 0; i < size; i++, o++) {
                const h = heights[o];
                if (i + 1 < size && h > 0 !== heights[o + 1] > 0) {
                    shore.push(i + h / (h - heights[o + 1]), j);
                }
                if (j + 1 < size && h > 0 !== heights[o + size] > 0) {
                    shore.push(i, j + h / (h - heights[o + size]));
                }
            }
        }

        let field = new Float32Array(size * size);
        for (let j = 0, o = 0; j < size; j++) {
            for (let i = 0; i < size; i++, o++) {
                let nearest = 1e6;
                for (let k = 0; k < shore.length; k += 2) {
                    const dx = shore[k] - i;
                    const dz = shore[k + 1] - j;
                    nearest = Math.min(nearest, dx * dx + dz * dz);
                }
                field[o] = Math.sqrt(nearest) * CELL * (heights[o] > 0 ? 1 : -1);
            }
        }

        // smoothed, for the streets to run in gentle curves
        for (let round = 0; round < 6; round++) {
            const next = field.slice();
            for (let j = 1; j < size - 1; j++) {
                for (let i = 1; i < size - 1; i++) {
                    const o = j * size + i;
                    next[o] = field[o] * 0.4 + (field[o - 1] + field[o + 1] + field[o - size] + field[o + size]) * 0.15;
                }
            }
            field = next;
        }
        this._field = field;
        this._size = size;
    }

    /**
     * How far it is to the shore.
     *
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @returns {number} The distance, negative over water.
     */
    shore(x, z) {
        const { _field: field, _size: size } = this;
        const u = math.clamp((x - this.x + VILLAGE_SIZE / 2) / CELL, 0, size - 1.001);
        const v = math.clamp((z - this.z + VILLAGE_SIZE / 2) / CELL, 0, size - 1.001);
        const i = Math.floor(u);
        const j = Math.floor(v);
        const o = j * size + i;
        const a = math.lerp(field[o], field[o + 1], u - i);
        const b = math.lerp(field[o + size], field[o + size + 1], u - i);
        return math.lerp(a, b, v - j);
    }

    /**
     * The direction straight away from the shore.
     *
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @returns {{ x: number, z: number }} The direction.
     */
    inland(x, z) {
        const dx = this.shore(x + CELL, z) - this.shore(x - CELL, z);
        const dz = this.shore(x, z + CELL) - this.shore(x, z - CELL);
        const scale = 1 / Math.max(Math.hypot(dx, dz), 1e-3);
        return { x: dx * scale, z: dz * scale };
    }

    /**
     * Moves a point to a distance from the shore.
     *
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @param {number} distance - The distance.
     * @returns {{ x: number, z: number }} The nearest point that is that far from it.
     * @private
     */
    _settle(x, z, distance) {
        for (let round = 0; round < 8; round++) {
            const off = math.clamp(distance - this.shore(x, z), -24, 24);
            const { x: ix, z: iz } = this.inland(x, z);
            x += ix * off * 0.9;
            z += iz * off * 0.9;
        }
        return { x, z };
    }

    /**
     * Follows the shore at a distance.
     *
     * @param {{ x: number, z: number }} start - Where to start.
     * @param {number} distance - The distance to the shore.
     * @param {number} side - Which way to go, 1 or -1.
     * @param {number} length - How far to go.
     * @param {number} step - The distance between the points.
     * @param {(x: number, z: number, line: { x: number, z: number }[]) => boolean} [stop] - Whether to stop
     * short of a point.
     * @returns {{ x: number, z: number }[]} The points.
     * @private
     */
    _follow(start, distance, side, length, step, stop) {
        const line = [];
        let { x, z } = start;
        for (let d = 0; d <= length; d += step) {
            for (let round = 0; round < 3; round++) {
                const off = math.clamp(distance - this.shore(x, z), -step, step);
                const { x: ix, z: iz } = this.inland(x, z);
                x += ix * off;
                z += iz * off;
            }
            const outside = Math.max(Math.abs(x - this.x), Math.abs(z - this.z)) > VILLAGE_SIZE / 2 - 30;
            const around = d > step * 4 && Math.hypot(x - start.x, z - start.z) < step * 1.5;
            const last = line[line.length - 1];
            const stuck = last && Math.hypot(x - last.x, z - last.z) < step * 0.4;
            if (outside || around || stuck || Math.abs(this.shore(x, z) - distance) > 7 || stop?.(x, z, line)) {
                break;
            }
            line.push({ x, z });
            const { x: ix, z: iz } = this.inland(x, z);
            x -= iz * side * step;
            z += ix * side * step;
        }
        return line;
    }

    /**
     * Lays the streets, and picks the places for everything that needs level ground, before any of the
     * ground is leveled.
     */
    layStreets() {
        const { settlements, radius } = this;
        const height = (/** @type {number} */ x, /** @type {number} */ z) => settlements.heightAt(x, z);

        // whether a street can not go on to a point
        const blocked = (x, z, line) => {
            const h = height(x, z);
            const last = line[line.length - 1];
            const river = settlements.rivers.at(x, z);
            return (
                h < 1.6 || h > 85 || (river && river.edge < 12) || (last && Math.abs(h - height(last.x, last.z)) > 4.5)
            );
        };

        // the harbour is where the water gets deep closest to the shore, along the middle of the village
        let deepest = Infinity;
        const waterline = [
            ...this._follow(this.front, FRONT, -1, radius * 0.5, 12).reverse(),
            ...this._follow(this.front, FRONT, 1, radius * 0.5, 12).slice(1)
        ];
        for (const point of waterline) {
            const at = this._settle(point.x, point.z, 0);
            const { x: ix, z: iz } = this.inland(at.x, at.z);
            const river = settlements.rivers.at(at.x, at.z);
            const depth =
                height(at.x - ix * 45, at.z - iz * 45) +
                height(at.x - ix * 100, at.z - iz * 100) * 0.5 +
                Math.abs(height(at.x + ix * 30, at.z + iz * 30) - 3) * 1.5 +
                (river && river.edge < 50 ? 40 : 0);
            if (depth < deepest) {
                deepest = depth;
                this.harbour = at;
            }
        }
        this.quayLength = this.harbour ? radius * 0.42 : 0;

        // the water can be too narrow for a quay
        if (this.harbour && (this._alongQuay(-4).length < 3 || this._alongQuay(16).length < 3)) {
            this.harbour = null;
            this.quayLength = 0;
        }

        // the streets, one above the other
        const terraces = 1 + Math.round(radius / 85);
        let start = this.front;
        for (let k = 0; k < terraces; k++) {
            const distance = FRONT + k * TERRACE;
            start = this._settle(start.x, start.z, distance);
            const reach = () => radius * (1.05 - k * 0.2) * (0.75 + this._random() * 0.45);
            const line = [
                ...this._follow(start, distance, -1, reach(), STEP, blocked).reverse(),
                ...this._follow(start, distance, 1, reach(), STEP, blocked).slice(1)
            ];
            if (line.length * STEP < 95) {
                break;
            }
            this.streets.push(settlements.addRoad(line, 0));
        }
        if (this.streets.length === 0) {
            return;
        }

        // the lanes up the slope between them
        const front = this.streets[0];
        const top = FRONT + (this.streets.length - 1) * TERRACE;
        const spacing = 7 + Math.floor(this._random() * 3);
        const meets = (/** @type {{ x: number, z: number }} */ { x, z }) =>
            this.streets.some(
                (street, k) => k > 0 && street.some((point) => Math.hypot(point.x - x, point.z - z) < STEP * 0.8)
            );
        for (let i = 2 + Math.floor(this._random() * 4); i < front.length - 2; i += spacing) {
            const line = [{ x: front[i].x, z: front[i].z }];
            let { x, z } = front[i];
            const goal = this.streets.length > 1 ? top : FRONT + 50 + this._random() * 50;
            let met = 0;
            let away = this.shore(x, z);
            while (away < goal + 2) {
                const { x: ix, z: iz } = this.inland(x, z);
                x += ix * STEP;
                z += iz * STEP;

                // on a narrow headland the shore on the other side comes closer before the lane is there
                const climbed = this.shore(x, z) - away;
                if (climbed < 1 || blocked(x, z, line)) {
                    break;
                }
                away += climbed;
                line.push({ x, z });
                if (meets({ x, z })) {
                    met = line.length;
                }
            }
            if (this.streets.length > 1) {
                line.length = met;
            }
            if (line.length > 2) {
                settlements.addRoad(line, 26);
            }
        }

        this._placeGreens();
    }

    /**
     * Follows the shore along the whole quay, at a distance from it.
     *
     * @param {number} distance - How far from the shore, negative in the water.
     * @returns {{ x: number, z: number }[]} The line. It is empty where the water or the land is too narrow for it.
     * @private
     */
    _alongQuay(distance) {
        const start = this._settle(this.harbour.x, this.harbour.z, distance);
        const reach = this.quayLength / 2;
        return [
            ...this._follow(start, distance, -1, reach, 8).reverse(),
            ...this._follow(start, distance, 1, reach, 8).slice(1)
        ];
    }

    /**
     * Picks the places for the church, the school and the football pitch, and levels the ground for them and
     * for the quay.
     *
     * @private
     */
    _placeGreens() {
        const { settlements, radius } = this;

        // how level a plot is, and how far it stands out over the ground around it
        const measure = (/** @type {Plot} */ plot) => {
            const c = Math.cos(plot.yaw);
            const s = Math.sin(plot.yaw);
            const at = (along, across) =>
                settlements.heightAt(plot.x + c * along - s * across, plot.z + s * along + c * across);
            const l = plot.length / 2;
            const w = plot.width / 2;
            const corners = [at(l, w), at(l, -w), at(-l, -w), at(-l, w), at(0, 0)];
            const around = (at(l + 40, 0) + at(-l - 40, 0) + at(0, w + 40) + at(0, -w - 40)) / 4;
            return {
                low: Math.min(...corners),
                high: Math.max(...corners),
                mean: corners.reduce((sum, h) => sum + h) / 5,
                around
            };
        };

        // the best place for a plot near the village
        const place = (length, width, nearest, furthest, drop, rate) => {
            let best = null;
            let highest = -Infinity;
            for (let attempt = 0; attempt < 90; attempt++) {
                const a = this._random() * Math.PI * 2;
                const d = nearest + (furthest - nearest) * Math.sqrt(this._random());
                const x = this.front.x + Math.cos(a) * d;
                const z = this.front.z + Math.sin(a) * d;
                const { x: ix, z: iz } = this.inland(x, z);
                const plot = { x, z, yaw: Math.atan2(iz, ix) + Math.PI / 2, length, width };
                const inside = Math.max(Math.abs(x - this.x), Math.abs(z - this.z)) < VILLAGE_SIZE / 2 - length * 0.7;
                if (!inside || this.shore(x, z) < width / 2 + 22) {
                    continue;
                }
                const shape = measure(plot);
                if (
                    shape.low < 3 ||
                    shape.high - shape.low > drop ||
                    !settlements.clearOfRoads(plot, 5) ||
                    !settlements.isFree(plot, 4)
                ) {
                    continue;
                }

                // it has to be within reach of the village, on the same side of the river
                const lane = this._findLane(plot);
                if (!lane) {
                    continue;
                }
                const score = rate(shape, d);
                if (score > highest) {
                    highest = score;
                    best = { ...plot, y: shape.mean, lane };
                }
            }
            if (best) {
                const { y, lane, ...plot } = best;
                settlements.reserve(plot);
                settlements.levelGround(plot, y);
                settlements.addRoad(lane, 26);
            }
            return best;
        };

        const reach = radius + 40;
        this.church =
            radius > 120
                ? place(
                      46,
                      38,
                      60,
                      reach,
                      9,
                      (shape, d) => (shape.mean - shape.around) * 3 - (shape.high - shape.low) - d * 0.02
                  )
                : null;
        this.pitch =
            radius > 170 ? place(76, 50, 70, reach + 40, 9, (shape, d) => -(shape.high - shape.low) - d * 0.03) : null;
        this.school =
            radius > 170 ? place(62, 44, 50, reach + 20, 8, (shape, d) => -(shape.high - shape.low) - d * 0.02) : null;

        // the ground behind the quay
        if (this.harbour) {
            for (const side of [1, -1]) {
                for (const { x, z } of this._follow(this.harbour, 11, side, this.quayLength / 2, 12)) {
                    const { x: ix, z: iz } = this.inland(x, z);
                    settlements.levelGround({ x, z, yaw: Math.atan2(iz, ix), length: 26, width: 14 }, 2, 9);
                }
            }
        }
    }

    /**
     * Finds the way to a plot from the nearest street.
     *
     * @param {Plot} plot - The plot.
     * @returns {{ x: number, z: number }[]|null} The way, from the street to the edge of the plot, if there is
     * one.
     * @private
     */
    _findLane(plot) {
        const { settlements } = this;
        let start = null;
        let nearest = 190;
        for (const { x, z } of this.streets.flat()) {
            const d = Math.hypot(x - plot.x, z - plot.z);
            if (d < nearest) {
                nearest = d;
                start = { x, z };
            }
        }
        if (!start) {
            return null;
        }

        // it comes in from whichever side of the plot is towards the street
        const c = Math.cos(plot.yaw);
        const s = Math.sin(plot.yaw);
        const along = (start.x - plot.x) * c + (start.z - plot.z) * s;
        const across = (start.z - plot.z) * c - (start.x - plot.x) * s;
        const long = Math.abs(along) / plot.length > Math.abs(across) / plot.width;
        const edge = long
            ? [Math.sign(along) * (plot.length / 2 + 2), 0]
            : [0, Math.sign(across) * (plot.width / 2 + 2)];
        const end = { x: plot.x + c * edge[0] - s * edge[1], z: plot.z + s * edge[0] + c * edge[1] };
        const steps = Math.max(Math.round(Math.hypot(end.x - start.x, end.z - start.z) / STEP), 1);
        const line = [];
        for (let k = 0; k <= steps; k++) {
            const x = math.lerp(start.x, end.x, k / steps);
            const z = math.lerp(start.z, end.z, k / steps);
            const h = settlements.heightAt(x, z);
            const last = line[line.length - 1];
            const river = settlements.rivers.at(x, z);
            if (
                h < 2 ||
                (river && river.edge < 12) ||
                (last && Math.abs(h - settlements.heightAt(last.x, last.z)) > 5)
            ) {
                return null;
            }
            line.push({ x, z });
        }
        return line;
    }

    /**
     * Builds everything there is in it, once the ground is as it stays.
     */
    build() {
        this._addHarbour();
        this._addChurch();
        this._addSchool();
        this._addPitch();
        this._addShop();
        this.streets.forEach((street, k) => this._addHouses(street, k === 0));
        this._addRacks();
        this._addPoles();
    }

    /**
     * Adds a house with everything around it.
     *
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @param {number} yaw - The direction of the street.
     * @param {number} side - The side of it the street is on, 1 or -1.
     * @param {number} width - The width of its plot along the street.
     * @param {number} back - How far the middle of the house is from the middle of the street.
     * @param {boolean} gable - Whether its gable is to the street.
     * @returns {boolean} Whether there was room for it.
     * @private
     */
    _addPlot(x, z, yaw, side, width, back, gable) {
        const { settlements } = this;
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);

        // a point of the plot - along the street, and away from the house towards it
        const at = (along, toward) => ({ x: x + c * along - s * toward * side, z: z + s * along + c * toward * side });
        const length = 9 + this._random() * 3.5;
        const shift = (this._random() - 0.5) * 3 - 1.5;
        const house = {
            ...at(shift, 0),
            yaw: yaw + (gable ? Math.PI / 2 : 0) + (this._random() - 0.5) * 0.04,
            length,
            width: 7.2 + this._random() * 1.6
        };
        const plot = { ...at(0, -3), yaw, length: width, width: back * 2 };
        if (!settlements.fits(house, 4) || !settlements.isFree({ ...plot, width: 18, length: width - 2 }, 0)) {
            return false;
        }

        const wall = this._pick(PAINTS);
        const roof = this._pick(ROOFS);
        const height = this._random() < 0.62 ? 5.6 : 3.4;
        const porch = this._random() < 0.7 ? (gable ? (this._random() < 0.5 ? 1 : -1) : side) : 0;
        settlements.addBuilding({
            ...house,
            height,
            wall,
            roof,
            pitch: 0.8 + this._random() * 0.25,
            porch,
            chimney: this._random() * 1.4 - 0.7
        });
        settlements.reserve(plot);

        // a wing at the back
        if (!gable && this._random() < 0.32) {
            const wing = {
                ...at(shift + (this._random() - 0.5) * 3, -5),
                yaw: yaw + Math.PI / 2,
                length: 7,
                width: 5.4
            };
            settlements.addBuilding({ ...wing, height: Math.min(height, 3.2), wall, roof, part: true });
        }

        // the lawn, and the drive to the shed, or garage
        const front = back - 4.2;
        const depth = front + 9 + this._random() * 5;
        this.paints.push({
            color: this._pick(LAWNS),
            plot: { ...at(0, front - depth / 2), yaw, length: width - 1.2, width: depth }
        });
        const edge = (width / 2 - 3) * (this._random() < 0.5 ? 1 : -1);
        const shed = { ...at(edge, -2 - this._random() * 3), yaw: yaw + Math.PI / 2, length: 6.4, width: 4.2 };
        const hasShed = Math.abs(edge - shift) > (gable ? 4 : length / 2) + 2.6;
        const end = hasShed ? 2 : 1;
        this.paints.push({
            color: this._random() < 0.35 ? PAVING : GRAVEL,
            plot: { ...at(edge, (front + end) / 2 + 0.6), yaw, length: 3.6, width: front - end + 2.4 }
        });
        if (hasShed) {
            settlements.addBuilding({
                ...shed,
                height: 2.5,
                wall: this._random() < 0.6 ? wall : RED,
                roof,
                pitch: 0.6,
                kind: 'shed'
            });
        }
        if (this._random() < 0.75) {
            this._addCar(at(edge, end + 3 + this._random() * 1.5), yaw + Math.PI / 2);
        }

        // what is in the garden
        const block = (point, options) =>
            settlements.blocks.push({ yaw, ground: true, fine: true, ...point, ...options });
        if (this._random() < 0.3) {
            this.paints.push({ color: SOIL, plot: { ...at(-edge * 0.7, -8.5), yaw, length: 5.5, width: 3.6 } });
        }
        if (this._random() < 0.42) {
            const hedge = this._random() < 0.6;
            const options = hedge
                ? { y: 1.2, height: 1.6, width: 0.9, color: HEDGE_COLORS[this.settlements.season] }
                : { y: 0.85, height: 0.55, width: 0.08, color: WHITE };
            const gap = edge > 0 ? -2.4 : 2.4;
            block(at(gap, front - 0.4), { ...options, length: width - 6.6 });
            block(
                { ...at(-edge * 1.28, front - depth / 2 + 1) },
                { ...options, yaw: yaw + Math.PI / 2, length: depth - 3 }
            );
        }
        if (this._random() < 0.2) {
            settlements.cylinders.push({
                ...at(-edge * 0.6, front * 0.45),
                y: 9,
                height: 9.5,
                radius: 0.09,
                color: WHITE,
                fine: true
            });
        }
        if (this._random() < 0.16) {
            settlements.cylinders.push({
                ...at(-edge * 0.75, -6.5),
                y: 0.8,
                height: 0.35,
                radius: 1.8,
                color: [34, 40, 52],
                fine: true
            });
        }
        const trees = Math.floor(this._random() * 3.6);
        for (let k = 0; k < trees; k++) {
            const conifer = this._random() < 0.25;
            this._addTree(
                at((this._random() - 0.5) * (width - 3), -7.5 - this._random() * 6),
                conifer,
                4 + this._random() * 5
            );
        }
        return true;
    }

    /**
     * Adds a tree.
     *
     * @param {{ x: number, z: number }} point - Where it goes.
     * @param {boolean} conifer - Whether it is a spruce.
     * @param {number} height - Its height.
     * @private
     */
    _addTree({ x, z }, conifer, height) {
        if (this.settlements.fits({ x, z, yaw: 0, length: 3, width: 3 }, 0.5, false)) {
            this.settlements.trees.push({
                x,
                z,
                height: conifer ? height * 1.3 : height,
                conifer,
                tint: this._random()
            });
        }
    }

    /**
     * Adds a car.
     *
     * @param {{ x: number, z: number }} point - Where it goes.
     * @param {number} yaw - The direction it points in.
     * @private
     */
    _addCar({ x, z }, yaw) {
        const color = this._pick(CARS);
        const { blocks } = this.settlements;
        blocks.push({ x, z, yaw, y: 1, length: 4.3, width: 1.8, height: 0.75, color, ground: true, fine: true });
        blocks.push({
            x: x - Math.cos(yaw) * 0.25,
            z: z - Math.sin(yaw) * 0.25,
            yaw,
            y: 1.5,
            length: 2.3,
            width: 1.6,
            height: 0.5,
            color: [36, 42, 50],
            ground: true,
            fine: true
        });
    }

    /**
     * Adds the houses along a street.
     *
     * @param {RoadPoint[]} street - The street.
     * @param {boolean} front - Whether it is the one by the shore.
     * @private
     */
    _addHouses(street, front) {
        const { radius } = this;
        for (const side of [1, -1]) {
            const setback = 12.5 + this._random() * 2.5;
            const gables = this._random() < 0.3;

            // the way along the street from one plot to the next
            let next = 6 + this._random() * 8;
            let walked = 0;
            for (let i = 0; i < street.length - 1; i++) {
                const a = street[i];
                const b = street[i + 1];
                const length = Math.hypot(b.x - a.x, b.z - a.z);
                while (walked + length > next) {
                    const t = (next - walked) / length;
                    const x = math.lerp(a.x, b.x, t);
                    const z = math.lerp(a.z, b.z, t);
                    const away = Math.hypot(x - this.front.x, z - this.front.z) / radius;
                    const width = (19 + this._random() * 5) * (1 + Math.max(away - 0.4, 0) * 0.7);
                    if (a.bridge || this._random() < 0.04 + Math.max(away - 0.35, 0) * 0.42) {
                        next += width * 0.5;
                        continue;
                    }
                    const yaw = Math.atan2(b.z - a.z, b.x - a.x);
                    const back = setback + (this._random() < 0.15 ? 5 : 0) + this._random();
                    const hx = x - Math.sin(yaw) * side * back;
                    const hz = z + Math.cos(yaw) * side * back;
                    const gable = gables !== this._random() < 0.12;

                    // nothing but the harbour on the side of the shore where it is
                    const seaward = front && this.shore(hx, hz) < FRONT;
                    const added =
                        !(seaward && this.shore(hx, hz) < 16) && this._addPlot(hx, hz, yaw, -side, width, back, gable);
                    next += added ? width : 5;
                }
                walked += length;
            }
        }
    }

    /**
     * Adds the harbour - the quay with the fish plant and its sheds, cabins on stilts, piers, a marina, and
     * the breakwater which shelters them.
     *
     * @private
     */
    _addHarbour() {
        const { harbour, settlements, radius } = this;
        if (!harbour) {
            return;
        }
        const reach = this.quayLength / 2;
        const along = (distance, side, length, step) =>
            this._follow(this._settle(harbour.x, harbour.z, distance), distance, side, length, step);
        const heading = ({ x, z }) => {
            const { x: ix, z: iz } = this.inland(x, z);
            return Math.atan2(iz, ix);
        };

        // the quay, a wall of concrete along the shore, and the ground behind it, which is paved
        const quay = this._alongQuay(-4);
        const deck = 2.5;
        for (let i = 0; i < quay.length - 1; i++) {
            const a = quay[i];
            const b = quay[i + 1];
            const yaw = Math.atan2(b.z - a.z, b.x - a.x);
            const length = Math.hypot(b.x - a.x, b.z - a.z) + 1.6;
            const middle = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, yaw };
            settlements.blocks.push({ ...middle, y: deck, length, width: 16, height: 9, color: CONCRETE, snow: 0.55 });
            const { x: ix, z: iz } = this.inland(middle.x, middle.z);
            settlements.blocks.push({
                yaw,
                x: middle.x - ix * 7.8,
                z: middle.z - iz * 7.8,
                y: deck + 0.35,
                length,
                width: 0.4,
                height: 0.4,
                color: TIMBER,
                fine: true
            });
        }
        const paved = this._alongQuay(16);
        this.paints.push({ color: PAVING, line: paved, width: 25 });

        // the plant and the sheds along it, their gables to the water
        let taken = 0;
        const plant = this._pick([WHITE, [150, 162, 168], [204, 196, 172]]);
        const middle = Math.floor(paved.length / 2);
        const row = [0, 1, -1, 2, -2, 3, -3].map((k) => middle + k * 3).filter((i) => i > 0 && i < paved.length - 1);
        row.forEach((i, k) => {
            const point = this._settle(paved[i].x, paved[i].z, 19);
            const yaw = heading(point);
            if (k === 0) {
                const building = { ...point, yaw: yaw + Math.PI / 2, length: 32, width: 15 };
                if (settlements.fits(building, 1)) {
                    settlements.addBuilding({
                        ...building,
                        height: 7,
                        wall: plant,
                        roof: METAL,
                        pitch: 0.4,
                        kind: 'works'
                    });
                    taken++;
                }
                return;
            }
            const building = { ...point, yaw, length: 16 + this._random() * 5, width: 10 + this._random() * 2.5 };
            if (this._random() < 0.85 && settlements.fits(building, 1.5)) {
                settlements.addBuilding({
                    ...building,
                    height: 4.6 + this._random() * 2,
                    wall: this._pick([RED, RED, WHITE, OCHRE]),
                    roof: this._pick([METAL, ROOFS[0]]),
                    pitch: 0.75,
                    kind: 'shed'
                });
                taken++;
            }
        });
        if (taken > 0) {
            // fish boxes, pallets, and the tanks for the fuel
            for (let k = 0; k < 16; k++) {
                const point = this._pick(quay);
                settlements.blocks.push({
                    ...point,
                    yaw: heading(point) + this._random() * 0.3,
                    y: deck + 1 + this._random() * 1.4,
                    length: 1.4 + this._random() * 2,
                    width: 1.3,
                    height: 2.6,
                    color: this._pick([[190, 122, 48], [58, 96, 128], TIMBER, WHITE]),
                    fine: true
                });
            }
            const end = this._settle(paved[paved.length - 1].x, paved[paved.length - 1].z, 20);
            const { x: ix, z: iz } = this.inland(end.x, end.z);
            const tanks = { x: end.x - iz * 12, z: end.z + ix * 12, yaw: Math.atan2(ix, -iz), length: 17, width: 9 };
            if (settlements.fits(tanks, 1)) {
                settlements.reserve(tanks);
                for (const k of [0, 1]) {
                    settlements.cylinders.push({
                        x: end.x - iz * (8 + k * 8),
                        z: end.z + ix * (8 + k * 8),
                        y: 7,
                        height: 9,
                        radius: 3.2,
                        color: [222, 222, 216],
                        tip: 0.7
                    });
                }
            }
        }

        // a pier of concrete out from the quay, with the larger boats
        const out = (point) => {
            const { x: ix, z: iz } = this.inland(point.x, point.z);
            return { x: -ix, z: -iz };
        };
        const pier = (point, length, width, color, height, boats) => {
            const o = out(point);
            const yaw = Math.atan2(o.z, o.x);
            const at = (d, across) => ({ x: point.x + o.x * d - o.z * across, z: point.z + o.z * d + o.x * across });
            const planks = color === TIMBER;
            settlements.blocks.push({
                ...at(length / 2, 0),
                y: height,
                yaw,
                length,
                width,
                height: planks ? 0.5 : 8,
                color,
                planks
            });
            if (planks) {
                for (let d = 3; d < length; d += 6) {
                    settlements.blocks.push({
                        ...at(d, 0),
                        y: height - 0.4,
                        yaw,
                        length: 0.4,
                        width: width - 0.3,
                        height: 6,
                        color: [84, 74, 64],
                        fine: true
                    });
                }
            }
            for (let d = 14; d < length - 4; d += 12 + this._random() * 6) {
                for (const side of [1, -1]) {
                    if (this._random() < boats) {
                        this._addBoat(
                            at(d, side * (width / 2 + 2.5)),
                            yaw + (this._random() < 0.5 ? 0 : Math.PI),
                            9 + this._random() * 6
                        );
                    }
                }
            }
            return { at, yaw };
        };
        const tip = 40 + this._random() * 30;
        const main = pier(quay[Math.floor(quay.length * 0.3)], tip, 8, CONCRETE, deck, 0.85);
        settlements.blocks.push({
            ...main.at(tip - 4, 12),
            y: deck,
            yaw: main.yaw + Math.PI / 2,
            length: 24,
            width: 8,
            height: 8,
            color: CONCRETE
        });

        // the marina - a floating walkway with a boat on either side of each of its fingers
        const berth = quay[Math.floor(quay.length * 0.78)];
        if (radius > 110) {
            const { at, yaw } = pier(berth, 58, 2.6, TIMBER, 1.1, 0);
            for (let d = 16; d < 58; d += 7) {
                for (const side of [1, -1]) {
                    settlements.blocks.push({
                        ...at(d, side * 5),
                        y: 1,
                        yaw: yaw + Math.PI / 2,
                        length: 8,
                        width: 0.9,
                        height: 0.5,
                        color: TIMBER,
                        fine: true
                    });
                    if (this._random() < 0.8) {
                        this._addBoat(at(d + 3.4, side * 5.4), yaw + (side * Math.PI) / 2, 5.5 + this._random() * 2.5);
                    }
                }
            }
        }

        // the red cabins on stilts along the shore to both sides, sharing a boardwalk
        for (const side of [1, -1]) {
            const line = along(1, side, reach + 30 + this._random() * radius * 0.75, 6);
            const cabins = line.slice(Math.ceil((reach + 12) / 6));
            for (let i = 1; i < cabins.length; i += 2) {
                const { x, z } = cabins[i];
                const river = settlements.rivers.at(x, z);
                if (
                    this._random() < 0.16 ||
                    settlements.heightAt(...this._offset(cabins[i], 18)) > 7 ||
                    (river && river.edge < 14)
                ) {
                    continue;
                }
                const yaw = heading(cabins[i]);
                const cabin = {
                    x,
                    z,
                    yaw: yaw + (this._random() - 0.5) * 0.06,
                    length: 9.5 + this._random() * 2.5,
                    width: 6.8
                };
                if (settlements.isFree(cabin, 2.4)) {
                    settlements.addBuilding({
                        ...cabin,
                        height: 3.2,
                        wall: this._random() < 0.88 ? RED : OCHRE,
                        roof: this._pick(ROOFS),
                        pitch: 0.9,
                        deck: 2.8
                    });
                    const [px, pz] = this._offset(cabins[i], -7.4);
                    settlements.blocks.push({
                        x: px,
                        z: pz,
                        yaw: yaw + Math.PI / 2,
                        y: 2.6,
                        length: 11.4,
                        width: 3.4,
                        height: 0.35,
                        color: TIMBER,
                        planks: true
                    });
                    if (this._random() < 0.35) {
                        const [bx, bz] = this._offset(cabins[i], -12.5);
                        this._addBoat({ x: bx, z: bz }, yaw + Math.PI / 2, 5 + this._random() * 2);
                    }
                }
            }
        }

        this._addBreakwater(quay[quay.length - 1], reach);

        // a few boats at anchor
        for (let k = 0; k < 8; k++) {
            const point = this._pick(quay);
            const [x, z] = this._offset(point, -90 - this._random() * 130);
            if (settlements.heightAt(x, z) < -3 && settlements.isFree({ x, z, yaw: 0, length: 14, width: 14 }, 4)) {
                this._addBoat({ x, z }, heading(point) + (this._random() - 0.5) * 1.2, 7 + this._random() * 8);
            }
        }
    }

    /**
     * A point straight inland from another one.
     *
     * @param {{ x: number, z: number }} point - The other one.
     * @param {number} distance - How far, negative towards the water.
     * @returns {[number, number]} The x and z coordinates.
     * @private
     */
    _offset({ x, z }, distance) {
        const { x: ix, z: iz } = this.inland(x, z);
        return [x + ix * distance, z + iz * distance];
    }

    /**
     * Adds the breakwater - a bank of boulders reaching out from the shore and bending around the harbour,
     * with a beacon at its end.
     *
     * @param {{ x: number, z: number }} from - The end of the quay.
     * @param {number} reach - How far the quay reaches.
     * @private
     */
    _addBreakwater(from, reach) {
        const { settlements } = this;
        const root = this._follow(this._settle(from.x, from.z, 0), 0, 1, 26, 13).pop();
        if (!root) {
            return;
        }
        const { x: ix, z: iz } = this.inland(root.x, root.z);
        let angle = Math.atan2(-iz, -ix);
        let { x, z } = root;
        for (let d = 0; d < reach + 122; d += 4) {
            // out to sea first, and then across the mouth of the harbour
            if (d > 74 && d < 130) {
                angle += 0.105;
            }
            x += Math.cos(angle) * 4;
            z += Math.sin(angle) * 4;
            const bed = settlements.heightAt(x, z);
            if (bed < -26 || (d > 60 && bed > -1)) {
                break;
            }
            const inside = Math.sin(angle);
            const across = -Math.cos(angle);
            settlements.blocks.push({
                x,
                z,
                yaw: angle,
                y: 1.6,
                length: 4.6,
                width: 6.5,
                height: 12,
                color: GRANITE[2],
                snow: 0.2
            });
            for (let k = 0; k < 6; k++) {
                const off = (k - 2.5) * 2 + (this._random() - 0.5) * 1.8;
                const size = 1.3 + this._random() ** 2 * 2.9;
                settlements.blocks.push({
                    x: x + inside * off,
                    z: z + across * off,
                    yaw: this._random() * 3,
                    y: 3 - Math.abs(off) * 0.5 + this._random() * 1.1,
                    length: size,
                    width: size * (0.6 + this._random() * 0.4),
                    height: 3.6,
                    rise: (this._random() - 0.5) * size * 0.7,
                    taper: 0.2 + this._random() * 0.5,
                    color: this._pick(GRANITE),
                    snow: 0.5
                });
            }
        }
        settlements.cylinders.push({
            x,
            z,
            y: 9,
            height: 11,
            radius: 0.9,
            color: [178, 44, 36],
            tip: 1.4,
            absolute: true
        });
        settlements.cylinders.push({ x, z, y: 6.2, height: 2, radius: 0.95, color: WHITE, absolute: true });
    }

    /**
     * Adds a boat - a hull with a pointed bow, a wheelhouse, and a mast on the larger ones.
     *
     * @param {{ x: number, z: number }} point - Where it goes.
     * @param {number} yaw - The direction its bow points in.
     * @param {number} length - Its length.
     * @private
     */
    _addBoat({ x, z }, yaw, length) {
        const { settlements } = this;
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        const hull = this._pick([WHITE, WHITE, WHITE, [42, 72, 106], [150, 48, 36], [52, 92, 78]]);
        const width = length * 0.31;
        const size = length / 10;
        const part = (from, to, options) => {
            const middle = (from + to) / 2;
            settlements.blocks.push({
                x: x + c * middle * length,
                z: z + s * middle * length,
                y: 1.1 * size,
                yaw,
                length: (to - from) * length,
                width,
                height: 1.8,
                color: hull,
                snow: 0.45,
                ...options
            });
        };
        part(-0.5, 0.15, {});
        part(0.15, 0.5, { taper: 0.92, rise: 0.6 * size });
        part(-0.46, 0.14, { y: 1.13 * size, width: width * 0.8, height: 0.05, color: TIMBER, fine: true });
        part(-0.3, 0.02, { y: 3 * size, width: width * 0.66, height: 2.1 * size, color: WHITE });
        part(-0.29, 0.03, { y: 2.7 * size, width: width * 0.68, height: 0.6 * size, color: [40, 48, 58], fine: true });
        if (length > 7) {
            settlements.cylinders.push({
                x: x + c * 0.08 * length,
                z: z + s * 0.08 * length,
                y: length * 0.75,
                height: length * 0.7,
                radius: 0.09,
                color: [210, 206, 196],
                fine: true,
                absolute: true
            });
            settlements.blocks.push({
                x: x - c * 0.12 * length,
                z: z - s * 0.12 * length,
                yaw,
                y: 4.2 * size,
                length: length * 0.4,
                width: 0.12,
                height: 0.12,
                rise: 0.8 * size,
                color: [210, 206, 196],
                fine: true
            });
        }
    }

    /**
     * Adds the church, with its graveyard around it.
     *
     * @private
     */
    _addChurch() {
        const { church, settlements } = this;
        if (!church) {
            return;
        }
        const { x, z, yaw, length, width } = church;
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        const at = (along, across) => ({ x: x + c * along - s * across, z: z + s * along + c * across });
        settlements.addBuilding({
            x,
            z,
            yaw,
            length: 17,
            width: 9.2,
            height: 6.2,
            wall: WHITE,
            roof: ROOFS[0],
            pitch: 1.15,
            kind: 'church'
        });
        this.paints.push({ color: LAWNS[2], plot: { ...church, length: length + 2, width: width + 2 } });
        this.paints.push({ color: GRAVEL, plot: { ...at(length * 0.36, 0), yaw, length: length * 0.4, width: 2.6 } });
        this.paints.push({ color: GRAVEL, plot: { ...at(0, 0), yaw, length: 22, width: 13 } });

        // a wall of stones, and the graves in rows
        const wall = { y: 0.9, height: 1.6, width: 0.8, color: GRANITE[1], ground: true };
        for (const side of [1, -1]) {
            for (const half of [-0.25, 0.25]) {
                settlements.blocks.push({ ...at(half * length, (side * width) / 2), yaw, length: length / 2, ...wall });
            }
            settlements.blocks.push({
                ...at((side * length) / 2, -width * 0.27),
                yaw: yaw + Math.PI / 2,
                length: width * 0.44,
                ...wall
            });
            settlements.blocks.push({
                ...at((side * length) / 2, width * 0.27),
                yaw: yaw + Math.PI / 2,
                length: width * 0.44,
                ...wall
            });
        }
        for (let i = -19; i <= 19; i += 2.4) {
            for (const across of [-16, -12, 9.5, 13]) {
                if (this._random() < 0.72) {
                    settlements.blocks.push({
                        ...at(i, across),
                        yaw,
                        y: 0.9 + this._random() * 0.3,
                        length: 0.25,
                        width: 0.75,
                        height: 1.2,
                        color: this._pick(GRANITE),
                        ground: true,
                        fine: true
                    });
                }
            }
        }
        for (let k = 0; k < 14; k++) {
            const side = k % 2 ? 1 : -1;
            this._addTree(at((k / 13 - 0.5) * length, side * (width / 2 + 3)), false, 8 + this._random() * 4);
        }
    }

    /**
     * Adds a place to park, with cars on it.
     *
     * @param {Plot} plot - Where it is. The cars stand across its length.
     * @param {number} full - How much of it is taken.
     * @private
     */
    _addParking(plot, full) {
        this.paints.push({ color: PAVING, plot });
        const c = Math.cos(plot.yaw);
        const s = Math.sin(plot.yaw);
        for (const side of plot.width > 13 ? [1, -1] : [1]) {
            for (let along = -plot.length / 2 + 2; along < plot.length / 2 - 1; along += 2.8) {
                if (this._random() < full) {
                    const across = side * (plot.width / 2 - 3);
                    this._addCar(
                        { x: plot.x + c * along - s * across, z: plot.z + s * along + c * across },
                        plot.yaw + Math.PI / 2
                    );
                }
            }
        }
    }

    /**
     * Adds the school, with its yard.
     *
     * @private
     */
    _addSchool() {
        const { school, settlements } = this;
        if (!school) {
            return;
        }
        const { x, z, yaw } = school;
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        const at = (along, across) => ({ x: x + c * along - s * across, z: z + s * along + c * across });
        const wall = this._pick([[206, 178, 112], WHITE, [150, 74, 52]]);
        const roof = ROOFS[2];
        this.paints.push({ color: LAWNS[1], plot: school });
        this.paints.push({ color: PAVING, plot: { ...at(4, 6), yaw, length: 34, width: 22 } });
        settlements.addBuilding({ ...at(0, -13), yaw, length: 44, width: 12, height: 6.2, wall, roof, pitch: 0.42 });
        settlements.addBuilding({
            ...at(-18, 0),
            yaw: yaw + Math.PI / 2,
            length: 20,
            width: 11,
            height: 6.2,
            wall,
            roof,
            pitch: 0.42,
            part: true
        });
        this._addParking({ ...at(20, 16), yaw, length: 20, width: 11 }, 0.6);
        for (let k = 0; k < 7; k++) {
            this._addTree(at(-28 + k * 9.5, 24), false, 7 + this._random() * 4);
        }
    }

    /**
     * Adds the football pitch.
     *
     * @private
     */
    _addPitch() {
        const { pitch, settlements } = this;
        if (!pitch) {
            return;
        }
        const { x, z, yaw } = pitch;
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        const at = (along, across) => ({ x: x + c * along - s * across, z: z + s * along + c * across });
        this.paints.push({ color: LAWNS[3], plot: { x, z, yaw, length: 70, width: 45 } });
        const lines = '#ff00ff';
        const box = (from, to, half) => [at(from, -half), at(to, -half), at(to, half), at(from, half), at(from, -half)];
        const circle = [];
        for (let k = 0; k <= 20; k++) {
            circle.push(at(Math.cos((k / 10) * Math.PI) * 7, Math.sin((k / 10) * Math.PI) * 7));
        }
        for (const line of [box(-32, 32, 20), box(-32, -21, 11), box(21, 32, 11), [at(0, -20), at(0, 20)], circle]) {
            this.paints.push({ color: lines, line, width: 1.7 });
        }
        for (const end of [-32, 32]) {
            const post = { yaw: yaw + Math.PI / 2, color: WHITE, ground: true, fine: true };
            settlements.blocks.push({ ...at(end, 0), ...post, y: 2.5, length: 7, width: 0.2, height: 0.2 });
            settlements.blocks.push({ ...at(end, 3.5), ...post, y: 2.5, length: 0.2, width: 0.2, height: 2.6 });
            settlements.blocks.push({ ...at(end, -3.5), ...post, y: 2.5, length: 0.2, width: 0.2, height: 2.6 });
        }
    }

    /**
     * Adds the shop, with a place to park and to fill up in front of it.
     *
     * @private
     */
    _addShop() {
        const { settlements, radius } = this;
        const street = this.streets[0];
        if (radius < 130) {
            return;
        }
        for (let k = 0; k < street.length - 1; k++) {
            const i = Math.floor(street.length / 2) + (k % 2 ? 1 : -1) * Math.ceil(k / 2);
            const a = street[i];
            const b = street[i + 1];
            if (!a || !b) {
                continue;
            }
            const yaw = Math.atan2(b.z - a.z, b.x - a.x);
            const { x: ix, z: iz } = this.inland(a.x, a.z);
            const at = (back, along) => ({ x: a.x + ix * back - iz * along, z: a.z + iz * back + ix * along });
            const whole = { ...at(22, 0), yaw, length: 44, width: 34 };
            if (!settlements.isFree(whole, 1) || !settlements.fits({ ...at(31, -4), yaw, length: 26, width: 13 }, 1)) {
                continue;
            }
            settlements.reserve(whole);
            settlements.addBuilding({
                ...at(31, -4),
                yaw,
                length: 26,
                width: 13,
                height: 4.4,
                wall: [206, 204, 196],
                roof: ROOFS[0],
                pitch: 0.2,
                kind: 'works'
            });
            this._addParking({ ...at(14, 0), yaw, length: 42, width: 18 }, 0.5);
            const canopy = { ...at(14, 15), yaw, ground: true };
            settlements.blocks.push({ ...canopy, y: 5.2, length: 9, width: 6, height: 0.6, color: [178, 44, 36] });
            settlements.blocks.push({ ...canopy, y: 5.25, length: 8.4, width: 5.4, height: 0.05, color: WHITE });
            for (const along of [-3, 3]) {
                settlements.blocks.push({
                    ...at(14, 15 + along),
                    yaw,
                    ground: true,
                    y: 4.8,
                    length: 0.4,
                    width: 0.4,
                    height: 5,
                    color: WHITE,
                    fine: true
                });
                settlements.blocks.push({
                    ...at(14, 15 + along * 0.5),
                    yaw,
                    ground: true,
                    y: 1.6,
                    length: 0.8,
                    width: 0.6,
                    height: 1.7,
                    color: WHITE,
                    fine: true
                });
            }
            return;
        }
    }

    /**
     * Adds the racks the cod is hung on to dry, on the open ground by the shore outside of the village.
     *
     * @private
     */
    _addRacks() {
        const { settlements, radius } = this;
        let added = 0;
        for (let attempt = 0; attempt < 60 && added < 5; attempt++) {
            const side = this._random() < 0.5 ? 1 : -1;
            const line = this._follow(this.front, FRONT, side, radius * (0.75 + this._random() * 0.6), 20);
            const end = line[line.length - 1];
            if (!end) {
                continue;
            }
            const { x, z } = this._settle(end.x, end.z, 18 + this._random() * 46);
            const { x: ix, z: iz } = this.inland(x, z);
            const rack = { x, z, yaw: Math.atan2(iz, ix) + Math.PI / 2, length: 32, width: 8 };
            if (!settlements.fits(rack, 3)) {
                continue;
            }
            added++;
            settlements.reserve(rack);
            this.paints.push({ color: GRAVEL, plot: { ...rack, length: 33, width: 9 } });
            const c = Math.cos(rack.yaw);
            const s = Math.sin(rack.yaw);
            const at = (along, across) => ({ x: x + c * along - s * across, z: z + s * along + c * across });
            const wood = { color: TIMBER, ground: true };
            for (let along = -15; along <= 15; along += 5) {
                for (const edge of [1, -1]) {
                    settlements.blocks.push({
                        ...at(along, edge * 1.9),
                        yaw: rack.yaw - (edge * Math.PI) / 2,
                        y: 0.1,
                        length: 3.8,
                        width: 0.28,
                        height: 0.3,
                        rise: 5.6,
                        ...wood,
                        fine: true
                    });
                }
            }
            for (let k = 0; k < 5; k++) {
                for (const edge of k === 4 ? [0] : [1, -1]) {
                    const across = edge * (3.4 - k * 0.8);
                    settlements.blocks.push({
                        ...at(0, across),
                        yaw: rack.yaw,
                        y: 1.1 + k * 1.2,
                        length: 31,
                        width: 0.4,
                        height: 0.75,
                        ...wood,
                        color: [112, 99, 82]
                    });
                }
            }
        }
    }

    /**
     * Adds the poles of the power line along the first street.
     *
     * @private
     */
    _addPoles() {
        this.settlements.addPoles(this.streets[0], 3, true);
    }
}
