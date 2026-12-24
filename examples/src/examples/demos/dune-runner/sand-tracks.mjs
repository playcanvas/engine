// The tracks driven into the sand.
//
// The ruts are drawn into two square maps which move along with what makes them - a fine one of the ground
// close by, and a coarse one reaching much further. A place in the world always lands on the same texel of a
// map, which repeats, so moving on only means clearing the strips which come into view. Every stretch a wheel
// has rolled since the last frame is stamped as a strip: a rut whose walls have slumped to the slope dry sand
// can hold, the bank pushed up on either side of it, and how churned up it all is, which wipes out the
// ripples. The stamps are combined by their maximum, so driving over old tracks just works.
//
// The shaders of the ground read it through `sandTrackChunks`.

import {
    BLENDEQUATION_MAX,
    BLENDMODE_ONE,
    BlendState,
    PIXELFORMAT_RGBA16F,
    RenderPassShaderQuad,
    RenderTarget,
    SEMANTIC_POSITION,
    ShaderUtils
} from 'playcanvas';

import { createMap } from './gpu-bake.mjs';

/**
 * @import { GraphicsDevice } from 'playcanvas'
 */

// the size of the maps, in texels, and how wide the ground they cover is, in meters
const SIZE = 2048;
const NEAR = 40.96;
const FAR = 327.68;

// the maps move in blocks of this many texels
const BLOCK = 32;

// the most strips drawn at once, and the vectors each takes up
const MAX_STAMPS = 48;
const STAMP_VECTORS = 5;

// how far a strip reaches past the edge of what makes it, in meters
const REACH = 0.55;

// how far it takes a rut to get to its full depth, and to end, in meters
const EASE = 0.45;

// shorter stretches than this wait for the next frame, and longer jumps are not joined up, in meters
const SHORTEST = 0.035;
const LONGEST = 4;

const stampVertexGLSL = /* glsl */ `
    attribute vec2 aPosition;

    // from and to, in the map - half the width, the depth, the bank, how churned up - how far along it starts
    // and ends, how much is pushed to the side, how much the wheel spins - the way across at both ends - the second
    // one again, where it starts
    uniform vec4 uStamps[${MAX_STAMPS * STAMP_VECTORS}];
    uniform float uWindow;

    varying vec4 vShape;
    varying vec4 vPlace;

    void main(void) {
        int i = gl_InstanceID * ${STAMP_VECTORS};
        vec4 ends = uStamps[i];
        vec4 shape = uStamps[i + 1];
        vec4 along = uStamps[i + 2];
        vec4 across = uStamps[i + 3];
        float t = aPosition.y * 0.5 + 0.5;
        float side = aPosition.x * (shape.x + ${REACH});
        vec2 at = mix(ends.xy, ends.zw, t) + mix(across.xy, across.zw, t) * side;
        vShape = mix(uStamps[i + 4], shape, t);
        vPlace = vec4(side, mix(along.x, along.y, t), along.zw);
        gl_Position = vec4(at / uWindow * 2.0 - 1.0, 0.0, 1.0);
    }
`;

const stampFragmentGLSL = /* glsl */ `
    varying vec4 vShape;
    varying vec4 vPlace;

    float stampHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }

    float stampNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(stampHash(i), stampHash(i + vec2(1.0, 0.0)), f.x),
                   mix(stampHash(i + vec2(0.0, 1.0)), stampHash(i + vec2(1.0, 1.0)), f.x), f.y);
    }

    void main(void) {
        float churn = vPlace.w;
        vec2 p = vec2(vPlace.x * 9.0 + (vPlace.x > 0.0 ? 40.0 : 0.0), vPlace.y * 7.0);
        float rough = stampNoise(p) - 0.5;
        float fine = stampNoise(p * 3.1 + 7.0) - 0.5;
        float at = abs(vPlace.x) + (rough * 0.09 + fine * 0.035) * (0.4 + churn);

        // the walls slump to the slope sand can hold
        float depth = vShape.y;
        float inside = clamp(1.0 - abs(vPlace.x) / vShape.x, 0.0, 1.0);
        float rut = max(depth * (0.86 + 0.14 * inside) - max(at - vShape.x * 0.86, 0.0) * 0.72, 0.0);

        // the print of the tread, unless the wheel spins and digs it all up
        float bar = abs(fract(vPlace.y / 0.17 + abs(vPlace.x) * 1.1) - 0.5) * 2.0;
        float print = smoothstep(0.35, 0.6, bar) * smoothstep(0.0, 0.12, inside) * 0.016 * (1.0 - churn);
        rut += (print + (rough + fine) * 0.05 * churn) * smoothstep(0.0, 0.03, rut);

        // the bank, more of it on the side the wheel slides to
        float lean = max(1.0 + sign(vPlace.x) * vPlace.z, 0.0);
        float bank = (at - vShape.x - depth * 0.55 - 0.05) / (0.1 + vShape.z * (0.5 + lean));
        float pile = vShape.z * lean * exp(-bank * bank) * (0.85 + rough * 0.9 + fine * 0.6);
        float churned = vShape.w * (1.0 - smoothstep(vShape.x + 0.12, vShape.x + ${REACH - 0.04}, at + rough * 0.12));
        gl_FragColor = vec4(max(rut, 0.0), max(pile, 0.0), churned, 1.0);
    }
`;

const stampVertexWGSL = /* wgsl */ `
    attribute aPosition: vec2f;

    // from and to, in the map - half the width, the depth, the bank, how churned up - how far along it starts
    // and ends, how much is pushed to the side, how much the wheel spins - the way across at both ends - the second
    // one again, where it starts
    uniform uStamps: array<vec4f, ${MAX_STAMPS * STAMP_VECTORS}>;
    uniform uWindow: f32;

    varying vShape: vec4f;
    varying vPlace: vec4f;

    @vertex
    fn vertexMain(input: VertexInput) -> VertexOutput {
        var output: VertexOutput;
        let i = i32(pcInstanceIndex) * ${STAMP_VECTORS};
        let ends = uniform.uStamps[i];
        let shape = uniform.uStamps[i + 1];
        let along = uniform.uStamps[i + 2];
        let across = uniform.uStamps[i + 3];
        let t = input.aPosition.y * 0.5 + 0.5;
        let side = input.aPosition.x * (shape.x + ${REACH});
        let at = mix(ends.xy, ends.zw, t) + mix(across.xy, across.zw, t) * side;
        output.vShape = mix(uniform.uStamps[i + 4], shape, t);
        output.vPlace = vec4f(side, mix(along.x, along.y, t), along.zw);
        let clip = at / uniform.uWindow * 2.0 - 1.0;
        output.position = vec4f(clip.x, -clip.y, 0.0, 1.0);
        return output;
    }
`;

const stampFragmentWGSL = /* wgsl */ `
    varying vShape: vec4f;
    varying vPlace: vec4f;

    fn stampHash(p: vec2f) -> f32 {
        return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453);
    }

    fn stampNoise(p: vec2f) -> f32 {
        let i = floor(p);
        var f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(stampHash(i), stampHash(i + vec2f(1.0, 0.0)), f.x),
                   mix(stampHash(i + vec2f(0.0, 1.0)), stampHash(i + vec2f(1.0, 1.0)), f.x), f.y);
    }

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let shape = input.vShape;
        let place = input.vPlace;
        let churn = place.w;
        let p = vec2f(place.x * 9.0 + select(0.0, 40.0, place.x > 0.0), place.y * 7.0);
        let rough = stampNoise(p) - 0.5;
        let fine = stampNoise(p * 3.1 + 7.0) - 0.5;
        let at = abs(place.x) + (rough * 0.09 + fine * 0.035) * (0.4 + churn);

        // the walls slump to the slope sand can hold
        let depth = shape.y;
        let inside = clamp(1.0 - abs(place.x) / shape.x, 0.0, 1.0);
        var rut = max(depth * (0.86 + 0.14 * inside) - max(at - shape.x * 0.86, 0.0) * 0.72, 0.0);

        // the print of the tread, unless the wheel spins and digs it all up
        let bar = abs(fract(place.y / 0.17 + abs(place.x) * 1.1) - 0.5) * 2.0;
        let print = smoothstep(0.35, 0.6, bar) * smoothstep(0.0, 0.12, inside) * 0.016 * (1.0 - churn);
        rut += (print + (rough + fine) * 0.05 * churn) * smoothstep(0.0, 0.03, rut);

        // the bank, more of it on the side the wheel slides to
        let lean = max(1.0 + sign(place.x) * place.z, 0.0);
        let bank = (at - shape.x - depth * 0.55 - 0.05) / (0.1 + shape.z * (0.5 + lean));
        let pile = shape.z * lean * exp(-bank * bank) * (0.85 + rough * 0.9 + fine * 0.6);
        let churned = shape.w * (1.0 - smoothstep(shape.x + 0.12, shape.x + ${REACH - 0.04}, at + rough * 0.12));
        output.color = vec4f(max(rut, 0.0), max(pile, 0.0), churned, 1.0);
        return output;
    }
`;

const clearVertexGLSL = /* glsl */ `
    attribute vec2 aPosition;
    uniform vec4 uStamps[${MAX_STAMPS * STAMP_VECTORS}];

    void main(void) {
        vec4 box = uStamps[gl_InstanceID];
        gl_Position = vec4(mix(box.xy, box.zw, aPosition * 0.5 + 0.5) * 2.0 - 1.0, 0.0, 1.0);
    }
`;

const clearFragmentGLSL = /* glsl */ `
    void main(void) {
        gl_FragColor = vec4(0.0);
    }
`;

const clearVertexWGSL = /* wgsl */ `
    attribute aPosition: vec2f;
    uniform uStamps: array<vec4f, ${MAX_STAMPS * STAMP_VECTORS}>;

    @vertex
    fn vertexMain(input: VertexInput) -> VertexOutput {
        var output: VertexOutput;
        let box = uniform.uStamps[pcInstanceIndex];
        let clip = mix(box.xy, box.zw, input.aPosition * 0.5 + 0.5) * 2.0 - 1.0;
        output.position = vec4f(clip.x, -clip.y, 0.0, 1.0);
        return output;
    }
`;

const clearFragmentWGSL = /* wgsl */ `
    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        output.color = vec4f(0.0);
        return output;
    }
`;

const readGLSL = /* glsl */ `
    uniform sampler2D sandTrackNear;
    uniform sampler2D sandTrackFar;

    // the middle of both maps
    uniform vec4 sandTrackCenter;

    // how much of the fine and of the coarse map there is at a place
    vec2 sandTrackReach(vec2 p) {
        vec2 near = abs(p - sandTrackCenter.xy) / ${NEAR.toFixed(2)};
        vec2 far = abs(p - sandTrackCenter.zw) / ${FAR.toFixed(2)};
        return 1.0 - smoothstep(vec2(0.4), vec2(0.47), vec2(max(near.x, near.y), max(far.x, far.y)));
    }

    float sandTrackRise(vec4 track) {
        return track.g * (1.0 - smoothstep(0.0, 0.05, track.r)) - track.r;
    }

    // how much higher the ground is because of the tracks
    float sandTrackHeight(vec2 p) {
        vec2 reach = sandTrackReach(p);
        if (reach.y <= 0.0) {
            return 0.0;
        }
        float far = sandTrackRise(textureLod(sandTrackFar, p / ${FAR.toFixed(2)}, 0.0)) * reach.y;
        float near = sandTrackRise(textureLod(sandTrackNear, p / ${NEAR.toFixed(2)}, 0.0));
        return mix(far, near, reach.x);
    }
`;

const readWGSL = /* wgsl */ `
    var sandTrackNear: texture_2d<f32>;
    var sandTrackNearSampler: sampler;
    var sandTrackFar: texture_2d<f32>;
    var sandTrackFarSampler: sampler;

    // the middle of both maps
    uniform sandTrackCenter: vec4f;

    // how much of the fine and of the coarse map there is at a place
    fn sandTrackReach(p: vec2f) -> vec2f {
        let near = abs(p - uniform.sandTrackCenter.xy) / ${NEAR.toFixed(2)};
        let far = abs(p - uniform.sandTrackCenter.zw) / ${FAR.toFixed(2)};
        return 1.0 - smoothstep(vec2f(0.4), vec2f(0.47), vec2f(max(near.x, near.y), max(far.x, far.y)));
    }

    fn sandTrackRise(track: vec4f) -> f32 {
        return track.g * (1.0 - smoothstep(0.0, 0.05, track.r)) - track.r;
    }

    // how much higher the ground is because of the tracks
    fn sandTrackHeight(p: vec2f) -> f32 {
        let reach = sandTrackReach(p);
        if (reach.y <= 0.0) {
            return 0.0;
        }
        let far = sandTrackRise(textureSampleLevel(sandTrackFar, sandTrackFarSampler, p / ${FAR.toFixed(2)}, 0.0)) * reach.y;
        let near = sandTrackRise(textureSampleLevel(sandTrackNear, sandTrackNearSampler, p / ${NEAR.toFixed(2)}, 0.0));
        return mix(far, near, reach.x);
    }
`;

/**
 * The tracks in the shaders: the two maps, with the depth of the ruts in red, the height of the banks in
 * green and how churned up the sand is in blue, `sandTrackReach`, which tells where each of them is there,
 * and `sandTrackHeight`, how much higher the ground is because of them.
 */
export const sandTrackChunks = { glsl: readGLSL, wgsl: readWGSL };

export const TRACK_NEAR = NEAR;
export const TRACK_FAR = FAR;
export const TRACK_SIZE = SIZE;

/**
 * One of the two maps.
 */
class TrackWindow {
    /**
     * @param {GraphicsDevice} device - The graphics device.
     * @param {string} name - Its name.
     * @param {number} width - How wide the ground it covers is, in meters.
     */
    constructor(device, name, width) {
        this.width = width;
        this.cell = width / SIZE;
        this.map = createMap(device, name, SIZE, PIXELFORMAT_RGBA16F, { mipmaps: true, anisotropy: 8 });
        this.target = new RenderTarget({ name, colorBuffer: this.map, depth: false, mipLevel: 0 });
        this.pass = new RenderPassShaderQuad(device);
        this.pass.name = name;
        this.pass.init(this.target);
        this.data = new Float32Array(MAX_STAMPS * STAMP_VECTORS * 4);

        // the corner of the window, in texels of the world, none until it is first placed
        this.x = NaN;
        this.z = NaN;
        this.dirty = false;
    }

    /**
     * Calls back with every copy of a box which overlaps the map, as it repeats.
     *
     * @param {number} x0 - The left edge, in meters.
     * @param {number} z0 - The near edge.
     * @param {number} x1 - The right edge.
     * @param {number} z1 - The far edge.
     * @param {(x: number, z: number) => void} callback - Receives what to take off the position.
     */
    copies(x0, z0, x1, z1, callback) {
        const { width } = this;
        for (let j = Math.floor(z0 / width); j <= Math.floor(z1 / width); j++) {
            for (let i = Math.floor(x0 / width); i <= Math.floor(x1 / width); i++) {
                callback(i * width, j * width);
            }
        }
    }
}

/**
 * What makes a track, and where it was the last time.
 *
 * @typedef {object} Maker
 * @property {boolean} down - Whether it was in the sand.
 * @property {number} x - The x coordinate.
 * @property {number} z - The z coordinate.
 * @property {number} rightX - The x of the direction across it.
 * @property {number} rightZ - The z of the direction across it.
 * @property {number} along - How far it has come in the sand, in meters.
 * @property {number} since - How far it has come since it came down, in meters.
 * @property {number[]} shape - Half the width, the depth, the bank, and how churned up it left the sand.
 * @property {Float32Array|null} stamp - The last strip, if the track goes on from there.
 */

/**
 * How a wheel, or anything else, presses into the sand at a moment.
 *
 * @typedef {object} Imprint
 * @property {number} x - The x coordinate.
 * @property {number} z - The z coordinate.
 * @property {number} rightX - The x of the direction across it.
 * @property {number} rightZ - The z of the direction across it.
 * @property {number} width - How wide it is, in meters.
 * @property {number} depth - How deep, in meters. Nothing is drawn for 0.
 * @property {number} bank - The height of the banks, in meters.
 * @property {number} churn - How much it spins or slides, from 0 to 1.
 * @property {number} side - How much more is pushed up on its right, from -1 to 1.
 */

/**
 * The tracks.
 */
export class SandTracks {
    /**
     * @param {GraphicsDevice} device - The graphics device.
     * @param {number} makers - How many wheels there are.
     */
    constructor(device, makers) {
        this.device = device;
        this._windows = [new TrackWindow(device, 'SandTrackNear', NEAR), new TrackWindow(device, 'SandTrackFar', FAR)];
        this._center = new Float32Array(4);

        /** @type {Maker[]} */
        this._makers = Array.from({ length: makers }, () => ({
            down: false,
            x: 0,
            z: 0,
            rightX: 0,
            rightZ: 0,
            along: Math.random() * 10,
            since: 0,
            shape: [0, 0, 0, 0],
            stamp: null
        }));

        /** @type {Float32Array[]} */
        this._stamps = [];

        const attributes = { aPosition: SEMANTIC_POSITION };
        this._stampShader = ShaderUtils.createShader(device, {
            uniqueName: 'SandTrackStamp',
            attributes,
            vertexGLSL: stampVertexGLSL,
            fragmentGLSL: stampFragmentGLSL,
            vertexWGSL: stampVertexWGSL,
            fragmentWGSL: stampFragmentWGSL
        });
        this._clearShader = ShaderUtils.createShader(device, {
            uniqueName: 'SandTrackClear',
            attributes,
            vertexGLSL: clearVertexGLSL,
            fragmentGLSL: clearFragmentGLSL,
            vertexWGSL: clearVertexWGSL,
            fragmentWGSL: clearFragmentWGSL
        });
        this._deepest = new BlendState(true, BLENDEQUATION_MAX, BLENDMODE_ONE, BLENDMODE_ONE);

        const { scope } = device;
        this._dataId = scope.resolve('uStamps[0]');
        this._windowId = scope.resolve('uWindow');
        scope.resolve('sandTrackNear').setValue(this._windows[0].map);
        scope.resolve('sandTrackFar').setValue(this._windows[1].map);
        scope.resolve('sandTrackCenter').setValue(this._center);
    }

    /**
     * Presses something into the sand, joining it up with where it was the last time.
     *
     * @param {number} maker - Which wheel it is.
     * @param {Imprint} imprint - How it presses.
     */
    press(maker, imprint) {
        const last = this._makers[maker];
        if (imprint.depth <= 0.002) {
            this._end(last);
            return;
        }
        const dx = imprint.x - last.x;
        const dz = imprint.z - last.z;
        const length = Math.hypot(dx, dz);
        if (last.down && length < SHORTEST) {
            return;
        }
        // the strip lies across the way it moves, with its right on the right of the wheel
        let rightX = imprint.rightX;
        let rightZ = imprint.rightZ;
        if (length > SHORTEST) {
            const flip = dx * imprint.rightZ - dz * imprint.rightX < 0 ? -1 : 1;
            rightX = (-dz / length) * flip;
            rightZ = (dx / length) * flip;
        }
        if (last.down && length < LONGEST) {
            last.since += length;
            const ease = Math.min(last.since / EASE, 1);
            const shape = [imprint.width * 0.5, imprint.depth * ease, imprint.bank * ease, ease];
            const stamp = new Float32Array(STAMP_VECTORS * 4);
            stamp.set([last.x, last.z, imprint.x, imprint.z]);
            stamp.set(shape, 4);
            stamp.set([last.along, last.along + length, imprint.side, imprint.churn], 8);
            stamp.set([last.rightX, last.rightZ, rightX, rightZ], 12);
            stamp.set(last.shape, 16);
            this._stamps.push(stamp);
            last.along += length;
            last.shape = shape;
            last.stamp = stamp;
        } else {
            last.since = 0;
            last.shape = [imprint.width * 0.5, 0, 0, 0];
            last.stamp = null;
        }
        last.down = true;
        last.x = imprint.x;
        last.z = imprint.z;
        last.rightX = rightX;
        last.rightZ = rightZ;
    }

    /**
     * Lets a track run out, a little further on the way it went.
     *
     * @param {Maker} last - What made it.
     * @private
     */
    _end(last) {
        if (last.down && last.stamp) {
            const [ax, az, bx, bz] = last.stamp;
            const scale = EASE / Math.max(Math.hypot(bx - ax, bz - az), 1e-3);
            const stamp = last.stamp.slice();
            stamp.set([bx, bz, bx + (bx - ax) * scale, bz + (bz - az) * scale]);
            stamp.set([last.shape[0], 0, 0, 0], 4);
            stamp.set([last.along, last.along + EASE], 8);
            stamp.set([last.rightX, last.rightZ], 12);
            stamp.set(last.shape, 16);
            this._stamps.push(stamp);
            last.along += EASE;
        }
        last.down = false;
        last.stamp = null;
    }

    /**
     * Draws the quads of a window.
     *
     * @param {TrackWindow} window - The window.
     * @param {number} count - How many.
     * @param {boolean} clear - Whether they clear the map rather than stamp it.
     * @private
     */
    _draw(window, count, clear) {
        if (count === 0) {
            return;
        }
        const { pass } = window;
        pass.shader = clear ? this._clearShader : this._stampShader;
        pass.blendState = clear ? BlendState.NOBLEND : this._deepest;
        pass.numInstances = count;
        this._dataId.setValue(window.data);
        this._windowId.setValue(window.width);
        pass.render();
        window.dirty = true;
    }

    /**
     * Moves a window, and clears what comes into it.
     *
     * @param {TrackWindow} window - The window.
     * @param {number} x - The x coordinate of its middle.
     * @param {number} z - The z coordinate of its middle.
     * @private
     */
    _move(window, x, z) {
        const cellX = Math.round(x / window.cell / BLOCK) * BLOCK - SIZE / 2;
        const cellZ = Math.round(z / window.cell / BLOCK) * BLOCK - SIZE / 2;
        if (cellX === window.x && cellZ === window.z) {
            return;
        }
        let count = 0;
        const clear = (/** @type {number[]} */ box) => {
            const [x0, z0, x1, z1] = box.map((value) => value * window.cell);
            const inset = window.cell * 0.01;
            window.copies(x0 + inset, z0 + inset, x1 - inset, z1 - inset, (ox, oz) => {
                window.data.set(
                    [x0 - ox, z0 - oz, x1 - ox, z1 - oz].map((value) => value / window.width),
                    count * 4
                );
                count++;
            });
        };
        const dx = cellX - window.x;
        const dz = cellZ - window.z;
        if (!(Math.abs(dx) < SIZE && Math.abs(dz) < SIZE)) {
            clear([cellX, cellZ, cellX + SIZE, cellZ + SIZE]);
        } else {
            if (dx !== 0) {
                const from = dx > 0 ? window.x + SIZE : cellX;
                clear([from, cellZ, from + Math.abs(dx), cellZ + SIZE]);
            }
            if (dz !== 0) {
                const from = dz > 0 ? window.z + SIZE : cellZ;
                clear([cellX, from, cellX + SIZE, from + Math.abs(dz)]);
            }
        }
        window.x = cellX;
        window.z = cellZ;
        this._draw(window, count, true);
    }

    /**
     * Draws the new tracks.
     *
     * @param {number} x - The x coordinate of what the maps follow.
     * @param {number} z - The z coordinate of it.
     */
    update(x, z) {
        this._windows.forEach((window, index) => {
            this._move(window, x, z);
            this._center[index * 2] = (window.x + SIZE / 2) * window.cell;
            this._center[index * 2 + 1] = (window.z + SIZE / 2) * window.cell;

            let count = 0;
            this._stamps.forEach((stamp) => {
                const reach = stamp[4] + REACH;
                const [ax, az, bx, bz] = stamp;
                window.copies(
                    Math.min(ax, bx) - reach,
                    Math.min(az, bz) - reach,
                    Math.max(ax, bx) + reach,
                    Math.max(az, bz) + reach,
                    (ox, oz) => {
                        if (count < MAX_STAMPS) {
                            const o = count * STAMP_VECTORS * 4;
                            window.data.set(stamp, o);
                            window.data[o] -= ox;
                            window.data[o + 1] -= oz;
                            window.data[o + 2] -= ox;
                            window.data[o + 3] -= oz;
                            count++;
                        }
                    }
                );
            });
            this._draw(window, count, false);
            if (window.dirty) {
                window.map.generateMipmaps();
                window.dirty = false;
            }
        });
        this._stamps.length = 0;
    }

    /**
     * Lifts every wheel, so what comes next is not joined up with what was.
     */
    lift() {
        this._makers.forEach((maker) => this._end(maker));
    }

    destroy() {
        this._windows.forEach((window) => {
            window.pass.destroy();
            window.target.destroy();
            window.map.destroy();
        });
    }
}
