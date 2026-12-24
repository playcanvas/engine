// The rivers of the Splash One demo, from the mountains down to the sea.
//
// The valleys of the landscape are short, and every one of them drains on its own, so none gathers the
// water of a river. The rivers are laid out on top of that, the way a river finds its own way down: from
// the sea, the ways inland spread along the lowest ground, down the middle of the valleys, and each of the
// points furthest from the sea sends its water back along the way that reached it. Where two ways meet, the
// rivers join, and the one below carries the water of both.
//
// A river then cuts down until it never has to run uphill, and wanders where the ground is flat. The ground
// is leveled to it, and like the roads, its water is not geometry - it comes as a map, which the shader of
// the ground draws it from.

import { math } from 'playcanvas';

import { createNoise } from './landscape.mjs';

/**
 * A point of a river.
 *
 * @typedef {object} RiverPoint
 * @property {number} x - The x coordinate.
 * @property {number} z - The z coordinate.
 * @property {number} y - The height of the water.
 * @property {number} half - Half of its width.
 * @property {number} length - How far the water has run to get here.
 */

/**
 * Where a point is, compared to the nearest river.
 *
 * @typedef {object} RiverPlace
 * @property {number} edge - How far it is from the edge of the water, negative in the water.
 * @property {number} y - The height of the water.
 * @property {number} half - Half of the width of the river.
 * @property {number} x - The x of the way to the middle of the river.
 * @property {number} z - The z of the way to the middle of the river.
 */

// how far to either side of the middle of a river the map still tells how far it is, in meters
export const RIVER_REACH = 48;

// the widest half of a river the map can hold
export const RIVER_HALF = 16;

// the distance between the points of the grid the rivers are planned on
const PLAN_SPACING = 64;

// how far apart the points of a river are
const RIVER_STEP = 10;

// how much of the level the rivers keep to, as it blends into the next one from there on
const USABLE = 0.85;

const MAX_RIVERS = 22;

// how deep a river can have cut into the ground
const MAX_CUT = 44;

/**
 * A queue of grid points, which hands out the one with the lowest cost first (a binary heap).
 */
export class PointQueue {
    costs = [];

    points = [];

    get empty() {
        return this.costs.length === 0;
    }

    /**
     * Adds a point.
     *
     * @param {number} cost - Its cost.
     * @param {number} point - Its index.
     */
    push(cost, point) {
        const { costs, points } = this;
        let at = costs.length;
        while (at > 0) {
            const up = (at - 1) >> 1;
            if (costs[up] <= cost) {
                break;
            }
            costs[at] = costs[up];
            points[at] = points[up];
            at = up;
        }
        costs[at] = cost;
        points[at] = point;
    }

    /**
     * Takes out the point with the lowest cost.
     *
     * @returns {number} The point.
     */
    pop() {
        const { costs, points } = this;
        const first = points[0];
        const cost = /** @type {number} */ (costs.pop());
        const point = /** @type {number} */ (points.pop());
        const size = costs.length;
        if (size > 0) {
            let at = 0;
            for (;;) {
                let down = at * 2 + 1;
                if (down >= size) {
                    break;
                }
                if (down + 1 < size && costs[down + 1] < costs[down]) {
                    down++;
                }
                if (costs[down] >= cost) {
                    break;
                }
                costs[at] = costs[down];
                points[at] = points[down];
                at = down;
            }
            costs[at] = cost;
            points[at] = point;
        }
        return first;
    }
}

/**
 * Smooths a line, leaving its ends where they are.
 *
 * @param {{ x: number, z: number }[]} line - The line.
 * @param {number} rounds - How many times to do it.
 */
export const smoothLine = (line, rounds) => {
    for (let round = 0; round < rounds; round++) {
        let { x: px, z: pz } = line[0];
        for (let i = 1; i < line.length - 1; i++) {
            const { x, z } = line[i];
            line[i].x = x * 0.5 + (px + line[i + 1].x) * 0.25;
            line[i].z = z * 0.5 + (pz + line[i + 1].z) * 0.25;
            px = x;
            pz = z;
        }
    }
};

/**
 * Draws a smooth curve through the points of a line (Catmull-Rom).
 *
 * @param {{ x: number, z: number }[]} line - The line.
 * @param {number} step - The distance between the points of the curve.
 * @returns {{ x: number, z: number }[]} The points of the curve.
 */
export const curveLine = (line, step) => {
    const curve = [];
    for (let i = 0; i < line.length - 1; i++) {
        const a = line[Math.max(i - 1, 0)];
        const b = line[i];
        const c = line[i + 1];
        const d = line[Math.min(i + 2, line.length - 1)];
        const steps = Math.max(Math.round(Math.hypot(c.x - b.x, c.z - b.z) / step), 1);
        for (let k = 0; k < steps; k++) {
            const t = k / steps;
            const spline = (p, q, r, s) =>
                0.5 * (2 * q + (r - p) * t + (2 * p - 5 * q + 4 * r - s) * t * t + (3 * q - p - 3 * r + s) * t * t * t);
            curve.push({ x: spline(a.x, b.x, c.x, d.x), z: spline(a.z, b.z, c.z, d.z) });
        }
    }
    const { x, z } = line[line.length - 1];
    curve.push({ x, z });
    return curve;
};

export class Rivers {
    /**
     * From the source of each down to where it reaches the sea, or the river it joins.
     *
     * @type {RiverPoint[][]}
     */
    rivers = [];

    /**
     * Lays out the rivers, and levels the ground to them.
     *
     * @param {import('./landscape.mjs').LandscapeLevel} landscape - The finest level of the landscape.
     * @param {number} seed - The seed.
     */
    constructor(landscape, seed) {
        this.landscape = landscape;
        this._noise = createNoise(seed + 606);

        for (const { path, joins } of this._route()) {
            this._addRiver(path, joins);
        }
        this._carve();
    }

    /**
     * The height of the land at a point.
     *
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @returns {number} The height.
     * @private
     */
    _height(x, z) {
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
     * Finds the ways the rivers take on a coarse grid.
     *
     * @returns {{ path: { x: number, z: number }[], joins: boolean }[]} The ways, from the source down, and
     * whether each ends at another river rather than at the sea.
     * @private
     */
    _route() {
        const { heights, count, spacing, extent } = this.landscape;
        const stride = Math.round(PLAN_SPACING / spacing);
        const size = (count - 1) / stride + 1;
        const total = size * size;
        const plan = new Float32Array(total);
        for (let j = 0, o = 0; j < size; j++) {
            for (let i = 0; i < size; i++, o++) {
                plan[o] = heights[(j * count + i) * stride];
            }
        }
        const usable = new Uint8Array(total);
        const margin = Math.ceil((size * (1 - USABLE)) / 2);
        for (let j = margin; j < size - margin; j++) {
            usable.fill(1, j * size + margin, (j + 1) * size - margin);
        }
        const around = [1, -1, size, -size, size + 1, size - 1, -size + 1, -size - 1];

        // the open sea, but not the lagoons, which a river can run through
        const sea = new Uint8Array(total);
        const stack = [];
        for (let o = 0; o < total; o++) {
            if (plan[o] > -1 || sea[o]) {
                continue;
            }
            sea[o] = 1;
            stack.length = 0;
            stack.push(o);
            for (let k = 0; k < stack.length; k++) {
                for (let n = 0; n < 4; n++) {
                    const to = stack[k] + around[n];
                    if (to >= 0 && to < total && plan[to] <= -1 && !sea[to]) {
                        sea[to] = 1;
                        stack.push(to);
                    }
                }
            }
            if (stack.length < 250) {
                stack.forEach((at) => {
                    sea[at] = 2;
                });
            }
        }

        // The ways inland from the sea, each point reached the easiest way (Dijkstra). It is easiest along
        // the bottom of a valley, hard over the ridges, and hardest downhill, which is uphill for the river.
        const cost = new Float32Array(total).fill(Infinity);
        const length = new Float32Array(total);
        const from = new Int32Array(total).fill(-1);
        const queue = new PointQueue();
        for (let o = 0; o < total; o++) {
            if (sea[o] === 1 && usable[o]) {
                cost[o] = 0;
                queue.push(0, o);
            }
        }
        const done = new Uint8Array(total);
        while (!queue.empty) {
            const o = queue.pop();
            if (done[o]) {
                continue;
            }
            done[o] = 1;
            for (let k = 0; k < 8; k++) {
                const n = o + around[k];
                if (done[n] || sea[n] === 1 || !usable[n]) {
                    continue;
                }
                const distance = PLAN_SPACING * (k < 4 ? 1 : Math.SQRT2);
                const sides = (plan[n - 1] + plan[n + 1] + plan[n - size] + plan[n + size]) * 0.25;
                const ridge = math.clamp((plan[n] - sides) / 7, -0.8, 2);
                const wobble = this._noise((n % size) * 0.21, Math.floor(n / size) * 0.21);
                const c =
                    cost[o] +
                    distance * (1.3 + ridge + wobble * 0.8 + Math.max(plan[n], 0) * 0.004) +
                    Math.max(Math.max(plan[o], 0) - Math.max(plan[n], 0), 0) * 45;
                if (c < cost[n]) {
                    cost[n] = c;
                    length[n] = length[o] + distance;
                    from[n] = o;
                    queue.push(c, n);
                }
            }
        }

        // the sources, the furthest inland first, and those up in the mountains
        const sources = [];
        for (let o = 0; o < total; o++) {
            if (length[o] > 800 && plan[o] > 22 && plan[o] < 420) {
                const luck = this._noise((o % size) * 0.37 + 50, Math.floor(o / size) * 0.37);
                sources.push({ o, score: length[o] * (0.8 + Math.min(plan[o], 260) / 260) + luck * 500 });
            }
        }
        sources.sort((a, b) => b.score - a.score);

        const taken = new Uint8Array(total);
        const starts = [];
        const routes = [];
        const point = (o) => ({
            x: (o % size) * PLAN_SPACING - extent,
            z: Math.floor(o / size) * PLAN_SPACING - extent
        });
        for (const { o: source } of sources) {
            if (routes.length === MAX_RIVERS) {
                break;
            }
            const start = point(source);
            if (starts.some((other) => Math.hypot(other.x - start.x, other.z - start.z) < 750)) {
                continue;
            }
            const cells = [];
            let o = source;
            while (o >= 0 && !taken[o]) {
                cells.push(o);
                o = from[o];
            }

            // one that would run right beside another the whole way is not worth it
            const joins = o >= 0;
            const own = length[source] - (joins ? length[o] : 0);
            const crowded = cells.filter((at) => around.some((step) => taken[at + step])).length;
            if (own < 600 || crowded > 4) {
                continue;
            }
            cells.forEach((at) => {
                taken[at] = 1;
            });
            if (joins) {
                cells.push(o);
            }
            starts.push(start);
            routes.push({ path: cells.map(point), joins });
        }
        return routes;
    }

    /**
     * Turns the rough way of a river into the river itself.
     *
     * @param {{ x: number, z: number }[]} path - The way.
     * @param {boolean} joins - Whether it ends at another river.
     * @private
     */
    _addRiver(path, joins) {
        // it settles into the lowest ground across its way, first of all of the valley, then of its bed
        this._sink(path, 56, 0.002);
        this._sink(path, 40, 0.002);

        // one that joins another ends in the middle of it
        let trunk = null;
        let junction = 0;
        if (joins) {
            const last = path.length - 1;
            const end = path[last];
            let nearest = Infinity;
            for (const river of this.rivers) {
                for (let i = 0; i < river.length; i++) {
                    const d = Math.hypot(river[i].x - end.x, river[i].z - end.z);
                    if (d < nearest) {
                        nearest = d;
                        trunk = river;
                        junction = i;
                    }
                }
            }
            if (nearest > 120) {
                return;
            }
            path[last] = { x: trunk[junction].x, z: trunk[junction].z };
        }
        const rough = curveLine(path, 26);
        for (let round = 0; round < 3; round++) {
            this._sink(rough, 24, 0.006);
        }
        const line = curveLine(rough, RIVER_STEP);

        // The further it has come, the more water it carries. One that joins another adds its own to it.
        const width = (/** @type {number} */ length) => Math.min(1.5 + 4.4 * Math.sqrt(length / 1000), RIVER_HALF - 2);
        const lengths = line.map((_, i) => i * RIVER_STEP);

        // it wanders from side to side where the ground is flat
        const seed = this.rivers.length * 17.3;
        let phase = seed;
        const ends = Math.min(line.length * 0.25, 14);
        let river = line.map(({ x, z }, i) => {
            const a = line[Math.max(i - 1, 0)];
            const b = line[Math.min(i + 1, line.length - 1)];
            const scale = 1 / Math.max(Math.hypot(b.x - a.x, b.z - a.z), 1e-3);
            const half = width(lengths[i]);
            const up = line[Math.max(i - 9, 0)];
            const down = line[Math.min(i + 9, line.length - 1)];
            const slope = Math.abs(this._height(up.x, up.z) - this._height(down.x, down.z)) / (18 * RIVER_STEP);
            phase += (RIVER_STEP / (half * 22)) * Math.PI * 2 * (1 + this._noise(i * 0.06, seed) * 0.5);
            const flat = 1 - math.smoothstep(0.02, 0.13, slope);
            const fade = math.clamp(Math.min(i, line.length - 1 - i) / ends, 0, 1);
            const swing =
                Math.sin(phase) * (half * 2.6 + 9) * (0.6 + this._noise(i * 0.03, seed + 9) * 0.8) * flat * fade;
            return {
                x: x - (b.z - a.z) * scale * swing,
                z: z + (b.x - a.x) * scale * swing,
                y: 0,
                half,
                length: lengths[i]
            };
        });
        smoothLine(river, 1);

        // it starts below whatever is too high to cut through
        const cut = this._grade(river, trunk ? trunk[junction].y : null);
        if (cut > 0) {
            river = river.slice(cut);
            if (river.length < 45) {
                return;
            }
            this._grade(river, trunk ? trunk[junction].y : null);
        }
        const slopes = river.map((_, i) => {
            const a = river[Math.max(i - 4, 0)];
            const b = river[Math.min(i + 4, river.length - 1)];
            return (a.y - b.y) / (8 * RIVER_STEP);
        });
        river.forEach((point, i) => {
            point.half *= Math.min(0.35 + i / 25, 1) * (1 - 0.55 * math.smoothstep(0.08, 0.45, slopes[i]));
        });

        if (trunk) {
            const added = river[river.length - 1].length;
            for (let i = junction; i < trunk.length; i++) {
                trunk[i].length += added * math.clamp((i - junction) / 6, 0, 1);
                trunk[i].half = width(trunk[i].length);
            }
        }
        this.rivers.push(river);
    }

    /**
     * Moves the points of a line to the lowest ground to either side of it.
     *
     * @param {{ x: number, z: number }[]} line - The line, whose ends stay where they are.
     * @param {number} reach - How far to either side to look.
     * @param {number} hold - How much lower it has to be to move there, for the distance squared.
     * @private
     */
    _sink(line, reach, hold) {
        for (let i = 1; i < line.length - 1; i++) {
            const a = line[i - 1];
            const b = line[i + 1];
            const scale = 1 / Math.max(Math.hypot(b.x - a.x, b.z - a.z), 1);
            const nx = -(b.z - a.z) * scale;
            const nz = (b.x - a.x) * scale;
            const { x, z } = line[i];
            let lowest = Infinity;
            for (let d = -reach; d <= reach; d += reach / 4) {
                const h = Math.max(this._height(x + nx * d, z + nz * d), 0) + d * d * hold;
                if (h < lowest) {
                    lowest = h;
                    line[i].x = x + nx * d;
                    line[i].z = z + nz * d;
                }
            }
        }
        smoothLine(line, 1);
    }

    /**
     * Works out how high the water is along a river - it never runs uphill, so it cuts through whatever is in
     * its way.
     *
     * @param {RiverPoint[]} river - The river.
     * @param {number|null} joined - The height of the river it joins, if it does not end at the sea.
     * @returns {number} The first point below the last of the ridges too high for that, or zero.
     * @private
     */
    _grade(river, joined) {
        const ground = river.map(({ x, z }) => this._height(x, z));
        const lowest = joined ?? -2.5;
        let y = Infinity;
        river.forEach((point, i) => {
            y = Math.min(y - 0.03, ground[i] - 0.5 - point.half * 0.1);
            point.y = Math.max(y, lowest);
        });

        // the steps in it are left steep, but not upright
        for (let i = river.length - 2; i >= 0; i--) {
            river[i].y = Math.min(river[i].y, river[i + 1].y + RIVER_STEP * 2.4);
        }

        // and one that reaches the sea widens on its last stretch
        if (joined === null) {
            const wide = 16;
            for (let i = 0; i < wide && i < river.length; i++) {
                const point = river[river.length - 1 - i];
                point.half = Math.min(point.half * (1 + 0.6 * (1 - i / wide) ** 2), RIVER_HALF);
            }
        }

        for (let i = river.length - 1; i >= 0; i--) {
            if (ground[i] - river[i].y > MAX_CUT) {
                return i + 1;
            }
        }
        return 0;
    }

    /**
     * Works out where every point near a river is compared to it, and levels the ground to the water.
     *
     * @private
     */
    _carve() {
        const { heights, count, spacing, extent } = this.landscape;
        const total = count * count;
        const distance = new Float32Array(total).fill(Infinity);
        const wayX = new Float32Array(total);
        const wayZ = new Float32Array(total);
        const flowX = new Float32Array(total);
        const flowZ = new Float32Array(total);
        const half = new Float32Array(total);
        const level = new Float32Array(total);
        const reach = RIVER_REACH + spacing * 1.5;

        for (const river of this.rivers) {
            for (let k = 0; k < river.length - 1; k++) {
                const a = river[k];
                const b = river[k + 1];
                const ex = b.x - a.x;
                const ez = b.z - a.z;
                const inverse = 1 / Math.max(Math.hypot(ex, ez), 1e-3);
                const scale = inverse * inverse;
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
                        const w = math.lerp(a.half, b.half, t);
                        const d = Math.hypot(dx, dz);
                        const o = j * count + i;

                        // the nearest is the one with the nearest edge, not the nearest middle
                        if (d - w < distance[o] - half[o]) {
                            distance[o] = d;
                            half[o] = w;
                            wayX[o] = dx;
                            wayZ[o] = dz;
                            flowX[o] = ex * inverse;
                            flowZ[o] = ez * inverse;
                            level[o] = math.lerp(a.y, b.y, t);
                        }
                    }
                }
            }
        }

        // flat across the water, and up the banks to where the ground was
        for (let o = 0; o < total; o++) {
            const d = distance[o];
            if (d < reach) {
                const inner = Math.max(half[o] + spacing * 0.35, spacing * 0.75);
                const amount = 1 - math.smoothstep(inner, inner + spacing * 2.2, d);
                if (heights[o] > level[o]) {
                    heights[o] = math.lerp(heights[o], level[o], amount);
                } else if (d < inner && heights[o] > 0) {
                    heights[o] = Math.min(level[o], heights[o] + 9);
                }
            }
        }
        this._map = { distance, wayX, wayZ, flowX, flowZ, half, level };
    }

    /**
     * Where a point is, compared to the nearest river.
     *
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @returns {RiverPlace|null} Where it is, or nothing when there is no river near.
     */
    at(x, z) {
        const { count, spacing, extent } = this.landscape;
        const i = math.clamp(Math.round((x + extent) / spacing), 0, count - 1);
        const j = math.clamp(Math.round((z + extent) / spacing), 0, count - 1);
        const o = j * count + i;
        const { distance, wayX, wayZ, half, level } = this._map;
        if (distance[o] === Infinity) {
            return null;
        }
        const dx = i * spacing - extent + wayX[o] - x;
        const dz = j * spacing - extent + wayZ[o] - z;
        return { edge: Math.hypot(dx, dz) - half[o], y: level[o], half: half[o], x: dx, z: dz };
    }

    /**
     * The map of the rivers, for the shader of the ground.
     *
     * @returns {Uint8Array} How far it is to the middle of the river in red, up to RIVER_REACH to its left
     * and to its right, the direction it flows in in green and blue, and half of its width in alpha, up to
     * RIVER_HALF, or nothing away from the water.
     */
    createMap() {
        const { count, spacing } = this.landscape;
        const size = count - 1;
        const { distance, wayX, wayZ, flowX, flowZ, half } = this._map;

        // to the left it is negative, so it runs evenly from one bank to the other
        const total = count * count;
        const signed = new Float32Array(total).fill(RIVER_REACH);
        const wide = new Float32Array(total);
        for (let o = 0; o < total; o++) {
            if (distance[o] < Infinity) {
                signed[o] = wayX[o] * flowZ[o] - wayZ[o] * flowX[o] > 0 ? distance[o] : -distance[o];

                // every point beside one in the water has to know how wide it is
                wide[o] = distance[o] < half[o] + spacing * 1.45 ? half[o] : 0;
            }
        }

        // Between two rivers the sides change over as well, but there is no water there.
        for (let j = 0, o = 0; j < size; j++) {
            for (let i = 0; i < size; i++, o++) {
                if (wide[o] > 0) {
                    for (const n of [o + 1, o + count, o + count + 1, o + count - 1]) {
                        if (wide[n] > 0 && signed[o] * signed[n] < 0 && distance[o] + distance[n] > spacing * 1.5) {
                            for (const at of [o, n]) {
                                if (distance[at] > half[at]) {
                                    wide[at] = 0;
                                }
                            }
                        }
                    }
                }
            }
        }

        const pixels = new Uint8Array(size * size * 4);
        for (let j = 0, o = 0; j < size; j++) {
            for (let i = 0; i < size; i++, o += 4) {
                const at = j * count + i;
                pixels[o] = Math.round(127.5 + math.clamp(signed[at] / RIVER_REACH, -1, 1) * 127.5);
                pixels[o + 1] = Math.round(127.5 + flowX[at] * 127.5);
                pixels[o + 2] = Math.round(127.5 + flowZ[at] * 127.5);
                pixels[o + 3] = Math.round((Math.min(wide[at], RIVER_HALF) / RIVER_HALF) * 255);
            }
        }
        return pixels;
    }
}
