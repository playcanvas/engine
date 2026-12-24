// The shape of the land of the Splash One demo - steep, craggy mountains rising straight out of the sea,
// cut by fjords, with low green islands and skerries at their feet, after the Lofoten islands.
//
// Noise alone makes hills, not mountains. What makes real ones read as mountains is water - every ridge
// is the divide between two streams, and every valley leads on down to the sea. So noise only decides
// where there is land, and how hard its rock is, and the height follows from how it drains. In a
// landscape that has been eroding for long enough, the slope of a stream falls with the area it drains
// (the stream power law), up to the steepest slope the rock can hold - so once it is known which way
// every point drains, the height of every point is that of the next one down, plus that slope. Solving
// for that, and then draining the new landscape again, settles in a few rounds.
//
// The solution starts out coarse and is refined, from the mountains out at the horizon, tens of
// kilometers away, down to every gully in the combat area. Then the sea rises over the lower ends of the
// valleys, which is what makes a coast of fjords, headlands and islands.

/**
 * A square grid of heights, centered on the origin.
 *
 * @typedef {object} LandscapeLevel
 * @property {number} count - The number of points along each side.
 * @property {number} spacing - The distance between them, in meters.
 * @property {number} extent - The distance from the center to the edge, in meters.
 * @property {Float32Array} heights - The height of every point, row by row along x.
 */

const GRADIENTS = new Float32Array([
    1, 0, -1, 0, 0, 1, 0, -1, 0.7071, 0.7071, -0.7071, 0.7071, 0.7071, -0.7071, -0.7071, -0.7071
]);

/**
 * Creates seeded 2D gradient noise.
 *
 * @param {number} seed - The seed.
 * @returns {(x: number, y: number, period?: number) => number} Noise between roughly minus one and
 * one, which repeats every `period` units when a period is given.
 */
export const createNoise = (seed) => {
    const hash = (x, y) => {
        let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(seed, 0x2545f491);
        h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
        h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
        return (h ^ (h >>> 16)) & 7;
    };

    return (x, y, period = 0) => {
        const xi = Math.floor(x);
        const yi = Math.floor(y);
        const xf = x - xi;
        const yf = y - yi;
        const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
        const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);

        // wrapping the lattice makes the noise tile
        const x0 = period ? ((xi % period) + period) % period : xi;
        const y0 = period ? ((yi % period) + period) % period : yi;
        const x1 = period ? (x0 + 1) % period : xi + 1;
        const y1 = period ? (y0 + 1) % period : yi + 1;

        const g00 = hash(x0, y0) * 2;
        const g10 = hash(x1, y0) * 2;
        const g01 = hash(x0, y1) * 2;
        const g11 = hash(x1, y1) * 2;

        const n00 = GRADIENTS[g00] * xf + GRADIENTS[g00 + 1] * yf;
        const n10 = GRADIENTS[g10] * (xf - 1) + GRADIENTS[g10 + 1] * yf;
        const n01 = GRADIENTS[g01] * xf + GRADIENTS[g01 + 1] * (yf - 1);
        const n11 = GRADIENTS[g11] * (xf - 1) + GRADIENTS[g11 + 1] * (yf - 1);

        const a = n00 + (n10 - n00) * u;
        const b = n01 + (n11 - n01) * u;
        return (a + (b - a) * v) * 1.6;
    };
};

// the points along each side of the square of crags
const CRAG_SIZE = 320;

// the points along each side of the square of bends
const BEND_SIZE = 128;

const clamp = (v, low, high) => (v < low ? low : v > high ? high : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (low, high, v) => {
    const t = clamp((v - low) / (high - low), 0, 1);
    return t * t * (3 - 2 * t);
};

/**
 * A random number in 0..1 for a pair of integers.
 *
 * @param {number} x - The first integer.
 * @param {number} y - The second integer.
 * @returns {number} The number.
 */
const hash2 = (x, y) => {
    let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/**
 * What the landscape is made of, everywhere - where there is land, and how mountainous it is.
 */
class Geology {
    constructor(seed, start) {
        this.coast = createNoise(seed);
        this.massifs = createNoise(seed + 101);
        this.warp = createNoise(seed + 202);
        this.rock = createNoise(seed + 303);
        this.start = start;
    }

    /**
     * Samples the geology at a point.
     *
     * @param {number} x - The x coordinate.
     * @param {number} z - The z coordinate.
     * @param {number} spacing - The distance to the next sample, which decides how much detail is worked out.
     * @param {Float32Array} out - Receives the land, positive where there is some, how mountainous it is, in 0..1,
     * and how hard the rock is, around one.
     */
    sample(x, z, spacing, out) {
        // the coasts wander, warped by a smooth noise, rather than lining up along the noise's own lattice
        const wx = x + this.warp(x / 3700 + 3.1, z / 3700 - 1.7) * 1100;
        const wz = z + this.warp(x / 3700 - 5.3, z / 3700 + 2.9) * 1100;

        let land =
            this.coast(wx / 11500, wz / 11500) * 0.55 +
            this.coast(wx / 5200 + 7.3, wz / 5200 - 2.1) * 0.5 +
            this.coast(wx / 2300 - 3.7, wz / 2300 + 5.9) * 0.27;
        if (spacing < 400) {
            land +=
                this.coast(wx / 960 + 1.3, wz / 960 + 8.2) * 0.15 + this.coast(wx / 410 - 6.1, wz / 410 + 2.2) * 0.09;
        }
        if (spacing < 80) {
            land += this.coast(wx / 190 + 4.4, wz / 190 - 9.7) * 0.04;
        }

        // the fjords - long, winding cuts through the land, along the zero line of a noise
        const cut = Math.abs(
            this.warp(wx / 7900 + 11.9, wz / 7900 - 6.3) + this.warp(wx / 2600, wz / 2600 + 17.7) * 0.22
        );
        land -= (1 - smoothstep(0.015, 0.15, cut)) * 0.55;

        const distance = Math.hypot(x, z);
        const far = smoothstep(9000, 20000, distance);
        const mountains =
            this.massifs(wx / 7400 + 2.7, wz / 7400 + 4.1) * 0.75 + this.massifs(wx / 3300, wz / 3300) * 0.35;

        // low ground where the player comes in, which the jet circles over during the briefing
        const clear = smoothstep(1900, 3800, Math.hypot(x - this.start.x, z - this.start.z));
        out[0] = land + 0.05 + far * 0.12;
        out[1] = smoothstep(-0.27, 0.12, mountains + land * 0.3 + far * 0.15) * clear;
        out[2] = 1 + this.rock(x / 900, z / 900) * 0.45 + this.rock(x / 330 + 4.2, z / 330) * 0.4;
    }
}

/**
 * Solves for the heights of one level, starting from an estimate of them.
 *
 * @param {number} count - The number of points along each side.
 * @param {number} spacing - The distance between them.
 * @param {Float32Array} h - The estimate, which receives the heights.
 * @param {Float32Array} land - Where there is land - everything at or below zero is sea, and stays as it is.
 * @param {Float32Array} hardness - How steep the rock holds, relative to the usual.
 * @param {Float32Array} mountains - How mountainous it is.
 * @param {number} rounds - The number of rounds.
 */
const erode = (count, spacing, h, land, hardness, mountains, rounds) => {
    const total = count * count;
    const receiver = new Int32Array(total);
    const distance = new Float32Array(total);
    const area = new Float32Array(total);
    const firstDonor = new Int32Array(total);
    const nextDonor = new Int32Array(total);
    const order = new Int32Array(total);
    const cell = spacing * spacing;

    // The distances to the neighbors, as if the points were scattered at random around those of the grid
    // - on an even grid the water runs along its rows and diagonals, and so do the ridges. One over the
    // distance to the next point along the row, along the column, and along either diagonal.
    const jitter = new Float32Array(total * 2);
    for (let j = 0, i = 0; j < count; j++) {
        for (let k = 0; k < count; k++, i++) {
            const r = hash2(k, j) * 1024;
            const whole = Math.floor(r);
            jitter[i * 2] = (whole / 1024 - 0.5) * 0.7;
            jitter[i * 2 + 1] = (r - whole - 0.5) * 0.7;
        }
    }
    const edges = (dx, dz) => {
        const inverse = new Float32Array(total);
        const offset = dz * count + dx;
        for (let i = 0; i < total - offset; i++) {
            const o = i + offset;
            const ex = dx + jitter[o * 2] - jitter[i * 2];
            const ez = dz + jitter[o * 2 + 1] - jitter[i * 2 + 1];
            inverse[i] = 1 / (Math.sqrt(ex * ex + ez * ez) * spacing);
        }
        return inverse;
    };
    const right = edges(1, 0);
    const down = edges(0, 1);
    const downRight = edges(1, 1);
    const downLeft = edges(-1, 1);

    // the slope the rock holds, and one over the area past which a valley flattens out
    const hold = new Float32Array(total);
    const flatten = new Float32Array(total);
    const cliff = new Float32Array(total);
    for (let i = 0; i < total; i++) {
        const m = mountains[i];
        const rock = clamp(hardness[i], 0.55, 1.4);
        const reach = lerp(240, 400, m);
        flatten[i] = 1 / (reach * reach);

        // the lowland is flat in places, with knolls of harder rock in others
        hold[i] = 0.03 + 0.11 * rock * rock * rock * (1 - m) + m * 0.46 * rock;
        cliff[i] = m * 0.95 * rock;
    }

    // Lets go of everything steeper than the rock holds - where a valley has cut into high ground which
    // still drains the long way around, it would be left with a wall along it. A sweep each way takes the
    // limit all the way across.
    const slump = () => {
        const straight = spacing * 1.15;
        const diagonal = straight * Math.SQRT2;
        for (let sweep = 0; sweep < 2; sweep++) {
            const dir = sweep ? -1 : 1;
            for (let j = 1; j < count - 1; j++) {
                let i = sweep ? (count - 1 - j) * count + count - 2 : j * count + 1;
                for (let k = 1; k < count - 1; k++, i += dir) {
                    if (land[i] <= 0) {
                        continue;
                    }
                    const rise = (h[i] - 30) * 0.0034;
                    const steep = hold[i] + cliff[i] * (rise < 0 ? 0 : rise > 1 ? 1 : rise);
                    const behind = i - dir * count;
                    const side = Math.min(h[i - dir], h[behind]) + steep * straight;
                    const corner = Math.min(h[behind - 1], h[behind + 1]) + steep * diagonal;
                    const limit = side < corner ? side : corner;
                    if (h[i] > limit) {
                        h[i] = limit;
                    }
                }
            }
        }
    };

    for (let round = 0; round < rounds; round++) {
        if (round === rounds - 2) {
            slump();
        }

        // every point drains to its steepest neighbor
        firstDonor.fill(-1);
        let filled = 0;
        for (let j = 0, i = 0; j < count; j++) {
            for (let k = 0; k < count; k++, i++) {
                area[i] = cell;
                if (land[i] <= 0 || j === 0 || k === 0 || j === count - 1 || k === count - 1) {
                    receiver[i] = -1;
                    order[filled++] = i;
                    continue;
                }
                const hi = h[i];
                const up = i - count;
                const below = i + count;
                let best = 0;
                let inverse = 0;
                let to = -1;

                let slope = (hi - h[i + 1]) * right[i];
                if (slope > best) {
                    best = slope;
                    inverse = right[i];
                    to = i + 1;
                }
                slope = (hi - h[i - 1]) * right[i - 1];
                if (slope > best) {
                    best = slope;
                    inverse = right[i - 1];
                    to = i - 1;
                }
                slope = (hi - h[below]) * down[i];
                if (slope > best) {
                    best = slope;
                    inverse = down[i];
                    to = below;
                }
                slope = (hi - h[up]) * down[up];
                if (slope > best) {
                    best = slope;
                    inverse = down[up];
                    to = up;
                }
                slope = (hi - h[below + 1]) * downRight[i];
                if (slope > best) {
                    best = slope;
                    inverse = downRight[i];
                    to = below + 1;
                }
                slope = (hi - h[up - 1]) * downRight[up - 1];
                if (slope > best) {
                    best = slope;
                    inverse = downRight[up - 1];
                    to = up - 1;
                }
                slope = (hi - h[below - 1]) * downLeft[i];
                if (slope > best) {
                    best = slope;
                    inverse = downLeft[i];
                    to = below - 1;
                }
                slope = (hi - h[up + 1]) * downLeft[up + 1];
                if (slope > best) {
                    best = slope;
                    inverse = downLeft[up + 1];
                    to = up + 1;
                }

                receiver[i] = to;
                if (to < 0) {
                    // a hollow the refinement left behind - filled up, so the water can leave it
                    h[i] =
                        Math.min(
                            h[i + 1],
                            h[i - 1],
                            h[below],
                            h[up],
                            h[below + 1],
                            h[up - 1],
                            h[below - 1],
                            h[up + 1]
                        ) +
                        spacing * 0.02;
                    order[filled++] = i;
                } else {
                    distance[i] = 1 / inverse;
                    nextDonor[i] = firstDonor[to];
                    firstDonor[to] = i;
                }
            }
        }

        // from the sea up, every point after the one it drains to
        for (let n = 0; n < filled; n++) {
            for (let donor = firstDonor[order[n]]; donor >= 0; donor = nextDonor[donor]) {
                order[filled++] = donor;
            }
        }

        // the area gathers on the way down
        for (let n = filled - 1; n >= 0; n--) {
            const i = order[n];
            const to = receiver[i];
            if (to >= 0) {
                area[to] += area[i];
            }
        }

        // And the height on the way up. The feet of the mountains are gentle aprons, with cliffs above
        // them, up to where the frost has rounded off the summits. The valleys flatten out quickly once
        // they gather enough water, as those a glacier has scoured do.
        for (let n = 0; n < filled; n++) {
            const i = order[n];
            const to = receiver[i];
            if (to >= 0) {
                const rise = (h[i] - 30) * 0.0034;
                const summit = (h[i] - 480) * 0.0016;
                let steep = hold[i] + cliff[i] * (rise < 0 ? 0 : rise > 1 ? 1 : rise);
                steep *= 1 - 0.62 * (summit < 0 ? 0 : summit > 1 ? 1 : summit);
                const drained = area[i] * flatten[i];
                h[i] = h[to] + (distance[i] * steep) / (1 + drained * Math.sqrt(Math.sqrt(drained)));
            }
        }
    }
    slump();
};

/**
 * Makes sure there is a way down to the sea from everywhere on land, by letting the sea rise inland from
 * the coast, always over the lowest ground first (Barnes et al., Priority-Flood). Any hollow the water
 * would be trapped in is filled up to where it spills over.
 *
 * @param {number} count - The number of points along each side.
 * @param {Float32Array} h - The heights.
 * @param {Float32Array} land - Where there is land.
 * @param {number} rise - How much each point is at least above the one it drains to.
 * @param {number} scatter - Up to how much more, at random, which decides the way where nothing else does.
 */
const flood = (count, h, land, rise, scatter) => {
    const total = count * count;
    const last = count - 1;

    // a binary heap of points, the lowest first
    const heap = new Int32Array(total + 1);
    let size = 0;
    const push = (i) => {
        const height = h[i];
        let at = size++;
        while (at > 0) {
            const up = (at - 1) >> 1;
            if (h[heap[up]] <= height) {
                break;
            }
            heap[at] = heap[up];
            at = up;
        }
        heap[at] = i;
    };
    const pop = () => {
        if (size === 0) {
            return -1;
        }
        const top = heap[0];
        const moved = heap[--size];
        const height = h[moved];
        let at = 0;
        for (;;) {
            let down = at * 2 + 1;
            if (down >= size) {
                break;
            }
            if (down + 1 < size && h[heap[down + 1]] < h[heap[down]]) {
                down++;
            }
            if (h[heap[down]] >= height) {
                break;
            }
            heap[at] = heap[down];
            at = down;
        }
        heap[at] = moved;
        return top;
    };

    // it starts from the coast, and from the edge
    const reached = new Uint8Array(total);
    for (let y = 0, i = 0; y < count; y++) {
        for (let x = 0; x < count; x++, i++) {
            const edge = x === 0 || y === 0 || x === last || y === last;
            if (edge || land[i] <= 0) {
                reached[i] = 1;
                if (
                    edge ||
                    land[i - 1] > 0 ||
                    land[i + 1] > 0 ||
                    land[i - count] > 0 ||
                    land[i + count] > 0 ||
                    land[i - count - 1] > 0 ||
                    land[i - count + 1] > 0 ||
                    land[i + count - 1] > 0 ||
                    land[i + count + 1] > 0
                ) {
                    push(i);
                }
            }
        }
    }
    for (let i = pop(); i >= 0; i = pop()) {
        const x = i % count;
        const y = (i - x) / count;
        for (let j = y > 0 ? y - 1 : 0; j <= (y < last ? y + 1 : last); j++) {
            for (let k = x > 0 ? x - 1 : 0; k <= (x < last ? x + 1 : last); k++) {
                const o = j * count + k;
                if (!reached[o]) {
                    reached[o] = 1;
                    h[o] = Math.max(h[o], h[i] + rise + (scatter ? hash2(k, j) * scatter : 0));
                    push(o);
                }
            }
        }
    }
};

/**
 * Fills the creases at the bottom of the valleys with sediment, which leaves them round, while the
 * ridges between them stay as sharp as they are.
 *
 * @param {number} count - The number of points along each side.
 * @param {Float32Array} h - The heights.
 * @param {Float32Array} land - Where there is land.
 * @param {number} rounds - How many times to do it.
 */
const settle = (count, h, land, rounds) => {
    for (let round = 0; round < rounds; round++) {
        for (let j = 1; j < count - 1; j++) {
            for (let i = 1, o = j * count + 1; i < count - 1; i++, o++) {
                if (land[o] > 0) {
                    const around = (h[o - 1] + h[o + 1] + h[o - count] + h[o + count]) * 0.25;
                    if (around > h[o]) {
                        h[o] += (around - h[o]) * 0.8;
                    }
                }
            }
        }
    }
};

/**
 * Wears the lowland smooth, which the ice did, leaving the mountains alone.
 *
 * @param {number} count - The number of points along each side.
 * @param {Float32Array} h - The heights.
 * @param {Float32Array} land - Where there is land.
 * @param {Float32Array} mountains - How mountainous it is.
 * @param {number} rounds - How many times to do it.
 */
const soften = (count, h, land, mountains, rounds) => {
    for (let round = 0; round < rounds; round++) {
        for (let j = 1; j < count - 1; j++) {
            for (let i = 1, o = j * count + 1; i < count - 1; i++, o++) {
                const amount = 0.9 - mountains[o] * 2.5;
                if (land[o] > 0 && amount > 0) {
                    h[o] += ((h[o - 1] + h[o + 1] + h[o - count] + h[o + count]) * 0.25 - h[o]) * amount;
                }
            }
        }
    }
};

/**
 * Creates a square of crags and knolls that repeats without a seam, to roughen up the land with - rock
 * breaks into crests with sharp edges and rounded hollows between them.
 *
 * @param {number} seed - The seed.
 * @param {number} size - The number of points along each side.
 * @returns {Float32Array} The heights, in about -1..1.
 */
const createCrags = (seed, size) => {
    const noise = createNoise(seed);
    const crags = new Float32Array(size * size);
    for (let j = 0, o = 0; j < size; j++) {
        for (let i = 0; i < size; i++, o++) {
            let sum = 0;
            let amplitude = 1;
            let weight = 1;
            for (let period = size / 20; period <= size / 2.5; period *= 2) {
                const n = 1 - Math.abs(noise((i / size) * period, (j / size) * period, period));
                const ridge = n * n * weight;
                sum += ridge * amplitude;
                weight = clamp(ridge * 1.6, 0, 1);
                amplitude *= 0.52;
            }
            crags[o] = sum - 0.95;
        }
    }
    return crags;
};

/**
 * Creates a square of bends that repeats without a seam. A valley a coarser grid has solved for runs
 * straight from point to point of it. Shifted by these, it wanders, and so does everything that forms along
 * it on the next, finer grid.
 *
 * @param {number} seed - The seed.
 * @returns {Float32Array} The shifts along x and z, as a part of the spacing of the coarser grid.
 */
const createBends = (seed) => {
    const noise = createNoise(seed);
    const bends = new Float32Array(BEND_SIZE * BEND_SIZE * 2);
    for (let j = 0, o = 0; j < BEND_SIZE; j++) {
        for (let i = 0; i < BEND_SIZE; i++, o += 2) {
            const x = i / BEND_SIZE;
            const z = j / BEND_SIZE;
            for (let axis = 0; axis < 2; axis++) {
                const shift = axis * 7.31;
                bends[o + axis] =
                    noise(x * 24 + shift, z * 24, 24) * 0.75 + noise(x * 55 + shift, z * 55 + 0.5, 55) * 0.3;
            }
        }
    }
    return bends;
};

/**
 * Samples a grid between its points.
 *
 * @param {Float32Array} grid - The grid.
 * @param {number} count - The number of points along each side.
 * @param {number} x - Where to sample it, in points.
 * @param {number} y - Where to sample it, in points.
 * @returns {number} The value.
 */
const bilinear = (grid, count, x, y) => {
    const xi = clamp(Math.floor(x), 0, count - 2);
    const yi = clamp(Math.floor(y), 0, count - 2);
    const fx = x - xi;
    const fy = y - yi;
    const o = yi * count + xi;
    const a = grid[o] + (grid[o + 1] - grid[o]) * fx;
    const b = grid[o + count] + (grid[o + count + 1] - grid[o + count]) * fx;
    return a + (b - a) * fy;
};

/**
 * Generates the landscape.
 *
 * @param {object} options - The options.
 * @param {number} options.seed - The seed.
 * @param {{ x: number, z: number }} options.start - Where the player starts, which is kept clear of mountains.
 * @param {{ count: number, spacing: number }[]} options.levels - The levels to generate, from the widest to the finest.
 * @returns {LandscapeLevel[]} The levels.
 */
export const generateLandscape = ({ seed, start, levels }) => {
    const geology = new Geology(seed, start);
    const bends = createBends(seed + 404);
    const crags = createCrags(seed + 505, CRAG_SIZE);
    const sample = new Float32Array(3);

    /** @type {{ count: number, spacing: number, heights: Float32Array }|null} */
    let parent = null;
    const result = [];

    for (const { count, spacing } of levels) {
        // solved on half, or a quarter of the points first, where the shape of the valleys is worked out
        const steps = parent ? [2, 1] : [4, 2, 1];

        // the geology is smooth enough to be sampled further apart than the points of the finer levels
        const extent = ((count - 1) / 2) * spacing;
        const between = spacing < 50 ? 64 : spacing * 2;
        const cn = (extent * 2) / between + 1;
        const coarse = [0, 1, 2].map(() => new Float32Array(cn * cn));
        for (let j = 0, o = 0; j < cn; j++) {
            for (let i = 0; i < cn; i++, o++) {
                geology.sample(i * between - extent, j * between - extent, between, sample);
                coarse[0][o] = sample[0];
                coarse[1][o] = sample[1];
                coarse[2][o] = sample[2];
            }
        }

        /** @type {{ count: number, spacing: number, heights: Float32Array }|null} */
        let previous = null;

        for (const step of steps) {
            const n = (count - 1) / step + 1;
            const s = spacing * step;
            const total = n * n;
            const h = new Float32Array(total);
            const land = new Float32Array(total);
            const hardness = new Float32Array(total);
            const mountains = new Float32Array(total);

            const from = previous ?? parent;
            const reach = from ? ((from.count - 1) / 2) * from.spacing : 0;
            for (let j = 0; j < n; j++) {
                const z = j * s - extent;
                for (let i = 0; i < n; i++) {
                    const x = i * s - extent;
                    const o = j * n + i;
                    const u = (i * s) / between;
                    const v = (j * s) / between;
                    const l = bilinear(coarse[0], cn, u, v);
                    const m = bilinear(coarse[1], cn, u, v);
                    land[o] = l;
                    mountains[o] = m;
                    hardness[o] = bilinear(coarse[2], cn, u, v);

                    // the ground the land rises from is below the sea, deeper under the mountains, which
                    // drowns the lower ends of their valleys
                    const floor = -3 - m * 34 + Math.min(l, 0) * 420;
                    if (l <= 0) {
                        h[o] = floor;
                    } else if (from) {
                        const b = ((j % BEND_SIZE) * BEND_SIZE + (i % BEND_SIZE)) * 2;
                        const height = bilinear(
                            from.heights,
                            from.count,
                            (x + reach) / from.spacing + bends[b],
                            (z + reach) / from.spacing + bends[b + 1]
                        );

                        // land the coarser grid was too coarse to have starts out as a ramp up from the
                        // sea, rather than as a hollow at the depth of the sea there
                        h[o] = Math.max(height, floor + l * 60);
                    } else {
                        h[o] = floor;
                    }
                }
            }

            if (!from) {
                flood(n, h, land, 1, 60);
            } else if (step > 1) {
                flood(n, h, land, s * 0.001, 0);
            }
            const rounds = from ? (s < 20 ? 2 : 4) : 24;
            erode(n, s, h, land, hardness, mountains, rounds);
            if (step === 1) {
                settle(n, h, land, 2);
                soften(n, h, land, mountains, 4);

                // the crags, from the finest level on, too small for the water to have shaped
                if (s < 50) {
                    for (let j = 0, o = 0; j < n; j++) {
                        for (let i = 0; i < n; i++, o++) {
                            const height = h[o];
                            if (height > 1) {
                                const crag = crags[(j % CRAG_SIZE) * CRAG_SIZE + (i % CRAG_SIZE)];
                                h[o] += crag * (5 + mountains[o] * 9) * smoothstep(1, 26, height);
                            }
                        }
                    }
                }
            }
            previous = { count: n, spacing: s, heights: h };
        }

        // blended into the level around it at the edge
        const heights = previous.heights;
        if (parent) {
            const reach = ((parent.count - 1) / 2) * parent.spacing;
            for (let j = 0; j < count; j++) {
                const z = j * spacing - extent;
                for (let i = 0; i < count; i++) {
                    const x = i * spacing - extent;
                    const edge = smoothstep(0.86, 1, Math.max(Math.abs(x), Math.abs(z)) / extent);
                    if (edge > 0) {
                        const o = j * count + i;
                        const outer = bilinear(
                            parent.heights,
                            parent.count,
                            (x + reach) / parent.spacing,
                            (z + reach) / parent.spacing
                        );
                        heights[o] = lerp(heights[o], outer, edge);
                    }
                }
            }
        }

        parent = { count, spacing, heights };
        result.push({ count, spacing, extent, heights });
    }

    return result;
};
