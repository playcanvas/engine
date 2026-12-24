// Dust and sand in the air.
//
// Every puff is worked out one by one: it is thrown, slowed down by the air, carried along by the wind and
// curled by its swirls, grows as it thins out, and rolls over the ground rather than sinking into it. They are
// drawn from the furthest to the closest, as cards with a picture of a puff lit from six sides, see
// `dust-atlas.mjs`. Dust lets most of the light on in the direction it came from, so it is a dull brown with
// the sun behind the camera, and lights up when it is between the camera and the sun.
//
// A picture of all of it as the sun sees it goes to the light of the desert, see `desert-light.mjs`. It throws
// a shadow on the sand and on the car, and the far side of a cloud is darker than the one towards the sun.

import {
    ADDRESS_CLAMP_TO_EDGE,
    BLEND_PREMULTIPLIED,
    BUFFER_DYNAMIC,
    CULLFACE_NONE,
    Color,
    Entity,
    FILTER_LINEAR,
    Mat4,
    Mesh,
    MeshInstance,
    PIXELFORMAT_RGBA8,
    PRIMITIVE_TRIANGLES,
    SEMANTIC_ATTR10,
    SEMANTIC_ATTR11,
    SEMANTIC_ATTR12,
    SEMANTIC_POSITION,
    ShaderMaterial,
    TYPE_FLOAT32,
    Texture,
    Vec3,
    VertexBuffer,
    VertexFormat,
    math
} from 'playcanvas';

import { DUST_DEPTH, desertLightChunks } from './desert-light.mjs';
import { duneFieldChunks } from './dune-field.mjs';
import { DUST_CELLS, DUST_SAND, createDustAtlas } from './dust-atlas.mjs';
import { hazeChunks } from './haze-effect.mjs';

/**
 * @import { AppBase, CameraComponent } from 'playcanvas'
 * @import { DesertLight } from './desert-light.mjs'
 * @import { Ground } from './vehicle-physics.mjs'
 */

/**
 * What a kind of puff is like.
 *
 * @typedef {object} DustKind
 * @property {[number, number]} life - The least and the most time it lasts, in seconds.
 * @property {[number, number]} size - Its radius as it appears and as it is gone, in meters.
 * @property {number} growth - How early it grows, with 1 for evenly.
 * @property {number} drag - How fast the air slows it down.
 * @property {number} fall - How fast it falls, in meters per second squared.
 * @property {number} swirl - How much the swirls of the air move it.
 * @property {number} wind - How much of the wind it takes on.
 * @property {number} alpha - How much of what is behind it it hides.
 * @property {number} fadeIn - How long it takes to show, as a part of its life.
 * @property {number} erode - How much of it is eaten away by its end.
 * @property {number} stretch - How far it is drawn out along its way, in seconds.
 * @property {number} sand - How much it is made of sand rather than of dust, which is brighter.
 */

/**
 * Sand thrown up by a wheel, which falls back down.
 *
 * @type {DustKind}
 */
export const DUST_SPRAY = {
    life: [0.35, 1],
    size: [0.1, 0.62],
    growth: 1.7,
    drag: 1.5,
    fall: 8.5,
    swirl: 1.5,
    wind: 0.2,
    alpha: 0.8,
    fadeIn: 0.03,
    erode: 0.85,
    stretch: 0.035,
    sand: 1
};

/**
 * The dust that comes off it, which hangs in the air.
 *
 * @type {DustKind}
 */
export const DUST_CLOUD = {
    life: [2.2, 6.5],
    size: [0.4, 3.3],
    growth: 2.4,
    drag: 2.1,
    fall: 0.12,
    swirl: 1.9,
    wind: 1,
    alpha: 0.34,
    fadeIn: 0.05,
    erode: 0.75,
    stretch: 0,
    sand: 0
};

/**
 * Sand the wind carries along close to the ground.
 *
 * @type {DustKind}
 */
export const DUST_WISP = {
    life: [1.6, 3.6],
    size: [0.35, 1.1],
    growth: 1.2,
    drag: 0.6,
    fall: 0,
    swirl: 0.8,
    wind: 1,
    alpha: 0.13,
    fadeIn: 0.3,
    erode: 0.5,
    stretch: 0.3,
    sand: 0.3
};

const KINDS = [DUST_SPRAY, DUST_CLOUD, DUST_WISP];

const vertexGLSL = /* glsl */ `
    ${duneFieldChunks.glsl}
    ${desertLightChunks.glsl}
    ${hazeChunks.glsl}

    attribute vec3 vertex_position;
    attribute vec4 aPlace;
    attribute vec4 aLook;
    attribute vec4 aStretch;

    uniform mat4 matrix_viewProjection;
    uniform mat4 matrix_view;
    uniform vec3 view_position;
    uniform vec4 dustLamp;

    varying vec4 vPicture;
    varying vec4 vShape;
    varying vec4 vSun;
    varying vec4 vSky;
    varying vec4 vHaze;

    void main(void) {
        vec3 camRight = vec3(matrix_view[0][0], matrix_view[1][0], matrix_view[2][0]);
        vec3 camUp = vec3(matrix_view[0][1], matrix_view[1][1], matrix_view[2][1]);
        vec3 center = aPlace.xyz;
        float size = aPlace.w;
        vec2 corner = vertex_position.xy;
        vec3 toCamera = normalize(view_position - center);

        // drawn out along its way as seen on the screen, or turned
        vec3 way = aStretch.xyz - toCamera * dot(aStretch.xyz, toCamera);
        float far = length(way);
        vec3 turned = camUp * cos(aLook.y) - camRight * sin(aLook.y);
        vec3 up = normalize(mix(turned, way / max(far, 0.0001), step(0.02, far)));
        vec3 right = normalize(cross(up, toCamera));
        vec3 p = center + right * corner.x * size + up * corner.y * (size + far);
        gl_Position = matrix_viewProjection * vec4(p, 1.0);

        float frame = aLook.z;
        vec2 cell = vec2(mod(frame, ${DUST_CELLS}.0), floor(frame / ${DUST_CELLS}.0));
        vPicture = vec4((cell + corner * 0.5 + 0.5) / ${DUST_CELLS}.0, aLook.w, aStretch.w);
        float deep = -(matrix_view * vec4(p, 1.0)).z;
        vShape = vec4(deep, size, aLook.x, 0.0);

        // The sun and the sky as the puff sees them, which turns with its picture. The dunes hide the sun from
        // all of it alike, while the dust does so bit by bit.
        float sun = duneSun(center + vec3(0.0, size * 0.3, 0.0)) * dustSun(p, 0.045);
        vSun = vec4(dot(desertSunDirection, right), dot(desertSunDirection, up), dot(desertSunDirection, toCamera), sun);
        vec3 lamp = dustLamp.xyz - p;
        vSky = vec4(right.y, up.y, toCamera.y, dustLamp.w / (1.0 + dot(lamp, lamp) * 0.8));

        float through = exp(-hazeDepth(view_position, center));
        vHaze = vec4(hazeLight(-toCamera, 0.8) * (1.0 - through), through);
    }
`;

const fragmentGLSL = /* glsl */ `
    #include "gammaPS"
    #include "screenDepthPS"

    uniform sampler2D dustFrontMap;
    uniform sampler2D dustBackMap;
    uniform vec3 dustColor;
    uniform vec3 dustSandColor;
    uniform vec3 dustLampColor;
    uniform vec3 desertSunColor;
    uniform vec3 desertSkyColor;

    varying vec4 vPicture;
    varying vec4 vShape;
    varying vec4 vSun;
    varying vec4 vSky;
    varying vec4 vHaze;

    // how brightly it is lit from a direction, out of the pictures of it lit from six sides
    float dustLit(vec3 dir, vec4 front, vec4 back) {
        vec3 w = dir * dir;
        return dot(w, mix(back.xyz, front.xyz, step(0.0, dir))) / max(w.x + w.y + w.z, 0.001);
    }

    void main(void) {
        vec4 front = texture2D(dustFrontMap, vPicture.xy);
        vec4 back = texture2D(dustBackMap, vPicture.xy);

        // soft where it cuts into something, and gone before the camera is in the middle of it
        float fade = clamp((getLinearScreenDepth() - vShape.x) / (vShape.y * 1.1), 0.0, 1.0) *
            clamp((vShape.x - 0.4) / (vShape.y * 0.9 + 0.3), 0.0, 1.0);

        // an old puff is not just fainter, it is eaten away from its edges and its hollows
        float gone = vPicture.z;
        float density = clamp((front.w - gone * (0.35 + back.w * 0.9)) / mix(1.0, 0.45, gone), 0.0, 1.0);
        float alpha = density * vShape.z * fade;
        if (alpha < 0.003) {
            discard;
        }

        // most of the light goes on ahead, the more of it the thinner the puff
        float ahead = max(-vSun.z, 0.0);
        float thin = 1.0 - density * 0.65;
        float glow = (pow(ahead, 5.0) * 0.9 + pow(ahead, 40.0) * 2.2) * thin * mix(1.0, 0.45, vPicture.w);
        float sun = dustLit(vSun.xyz, front, back) * 0.42 + glow;
        vec3 albedo = mix(dustColor, dustSandColor, vPicture.w);
        vec3 light = desertSunColor * sun * vSun.w;
        light += desertSkyColor * (0.45 + 0.9 * dustLit(vSky.xyz, front, back));
        light += dustLampColor * vSky.w;
        vec3 color = (albedo * light * vHaze.w + vHaze.rgb) * alpha;
        gl_FragColor = vec4(gammaCorrectOutput(color), alpha);
    }
`;

const vertexWGSL = /* wgsl */ `
    ${duneFieldChunks.wgsl}
    ${desertLightChunks.wgsl}
    ${hazeChunks.wgsl}

    attribute vertex_position: vec3f;
    attribute aPlace: vec4f;
    attribute aLook: vec4f;
    attribute aStretch: vec4f;

    uniform matrix_viewProjection: mat4x4f;
    uniform matrix_view: mat4x4f;
    uniform view_position: vec3f;
    uniform dustLamp: vec4f;

    varying vPicture: vec4f;
    varying vShape: vec4f;
    varying vSun: vec4f;
    varying vSky: vec4f;
    varying vHaze: vec4f;

    @vertex
    fn vertexMain(input: VertexInput) -> VertexOutput {
        var output: VertexOutput;
        let view = uniform.matrix_view;
        let camRight = vec3f(view[0][0], view[1][0], view[2][0]);
        let camUp = vec3f(view[0][1], view[1][1], view[2][1]);
        let center = input.aPlace.xyz;
        let size = input.aPlace.w;
        let corner = input.vertex_position.xy;
        let toCamera = normalize(uniform.view_position - center);

        // drawn out along its way as seen on the screen, or turned
        let way = input.aStretch.xyz - toCamera * dot(input.aStretch.xyz, toCamera);
        let far = length(way);
        let turned = camUp * cos(input.aLook.y) - camRight * sin(input.aLook.y);
        let up = normalize(mix(turned, way / max(far, 0.0001), step(0.02, far)));
        let right = normalize(cross(up, toCamera));
        let p = center + right * corner.x * size + up * corner.y * (size + far);
        output.position = uniform.matrix_viewProjection * vec4f(p, 1.0);

        let frame = input.aLook.z;
        let row = floor(frame / ${DUST_CELLS}.0);
        let cell = vec2f(frame - row * ${DUST_CELLS}.0, row);
        output.vPicture = vec4f((cell + corner * 0.5 + 0.5) / ${DUST_CELLS}.0, input.aLook.w, input.aStretch.w);
        let deep = -(view * vec4f(p, 1.0)).z;
        output.vShape = vec4f(deep, size, input.aLook.x, 0.0);

        // The sun and the sky as the puff sees them, which turns with its picture. The dunes hide the sun from
        // all of it alike, while the dust does so bit by bit.
        let sunDir = uniform.desertSunDirection;
        let sun = duneSun(center + vec3f(0.0, size * 0.3, 0.0)) * dustSun(p, 0.045);
        output.vSun = vec4f(dot(sunDir, right), dot(sunDir, up), dot(sunDir, toCamera), sun);
        let lamp = uniform.dustLamp.xyz - p;
        output.vSky = vec4f(right.y, up.y, toCamera.y, uniform.dustLamp.w / (1.0 + dot(lamp, lamp) * 0.8));

        let through = exp(-hazeDepth(uniform.view_position, center));
        output.vHaze = vec4f(hazeLight(-toCamera, 0.8) * (1.0 - through), through);
        return output;
    }
`;

const fragmentWGSL = /* wgsl */ `
    #include "gammaPS"
    #include "screenDepthPS"

    var dustFrontMap: texture_2d<f32>;
    var dustFrontMapSampler: sampler;
    var dustBackMap: texture_2d<f32>;
    var dustBackMapSampler: sampler;
    uniform dustColor: vec3f;
    uniform dustSandColor: vec3f;
    uniform dustLampColor: vec3f;
    uniform desertSunColor: vec3f;
    uniform desertSkyColor: vec3f;

    varying vPicture: vec4f;
    varying vShape: vec4f;
    varying vSun: vec4f;
    varying vSky: vec4f;
    varying vHaze: vec4f;

    // how brightly it is lit from a direction, out of the pictures of it lit from six sides
    fn dustLit(dir: vec3f, front: vec4f, back: vec4f) -> f32 {
        let w = dir * dir;
        return dot(w, mix(back.xyz, front.xyz, step(vec3f(0.0), dir))) / max(w.x + w.y + w.z, 0.001);
    }

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let front = textureSample(dustFrontMap, dustFrontMapSampler, input.vPicture.xy);
        let back = textureSample(dustBackMap, dustBackMapSampler, input.vPicture.xy);
        let shape = input.vShape;

        // soft where it cuts into something, and gone before the camera is in the middle of it
        let fade = clamp((getLinearScreenDepthFrag() - shape.x) / (shape.y * 1.1), 0.0, 1.0) *
            clamp((shape.x - 0.4) / (shape.y * 0.9 + 0.3), 0.0, 1.0);

        // an old puff is not just fainter, it is eaten away from its edges and its hollows
        let gone = input.vPicture.z;
        let density = clamp((front.w - gone * (0.35 + back.w * 0.9)) / mix(1.0, 0.45, gone), 0.0, 1.0);
        let alpha = density * shape.z * fade;
        if (alpha < 0.003) {
            discard;
        }

        // most of the light goes on ahead, the more of it the thinner the puff
        let ahead = max(-input.vSun.z, 0.0);
        let thin = 1.0 - density * 0.65;
        let glow = (pow(ahead, 5.0) * 0.9 + pow(ahead, 40.0) * 2.2) * thin * mix(1.0, 0.45, input.vPicture.w);
        let sun = dustLit(input.vSun.xyz, front, back) * 0.42 + glow;
        let albedo = mix(uniform.dustColor, uniform.dustSandColor, input.vPicture.w);
        var light = uniform.desertSunColor * sun * input.vSun.w;
        light += uniform.desertSkyColor * (0.45 + 0.9 * dustLit(input.vSky.xyz, front, back));
        light += uniform.dustLampColor * input.vSky.w;
        let color = (albedo * light * input.vHaze.w + input.vHaze.rgb) * alpha;
        output.color = vec4f(gammaCorrectOutput(color), alpha);
        return output;
    }
`;

// the numbers of a puff in the vertex buffer
const FLOATS = 12;

// The swirls of the air - a push in some direction for every cell of a grid, which repeats.
const SWIRL = 16;
const SWIRL_SIZE = 1.6;

// The picture of the dust from the sun: its size in texels, and in meters across, up and away from the sun.
const SHADOW_WIDTH = 128;
const SHADOW_HEIGHT = 48;
const SHADOW_SIZE = new Vec3(110, 30, 130);

/**
 * All the dust in the air.
 */
export class Dust {
    /** The wind, in meters per second. */
    wind = new Vec3(2.2, 0, 1.1);

    /** The color of dust, and of sand, linear. */
    color = new Color(0.62, 0.42, 0.26);

    sandColor = new Color(0.56, 0.32, 0.15);

    /** Something which shines on it from close by, how strongly it does, and its color. */
    lamp = new Vec3();

    lampPower = 0;

    lampColor = new Color(1, 0.55, 0.25);

    /** How much of the dust is left between the camera and what it looks at, to keep that in sight. */
    clear = 0.12;

    /** The number of puffs there are. */
    count = 0;

    /**
     * @param {AppBase} app - The application.
     * @param {Ground} ground - The ground.
     * @param {DesertLight} light - The light of the desert.
     * @param {number} capacity - The most puffs there can be, up to 65536.
     */
    constructor(app, ground, light, capacity = 1500) {
        const device = app.graphicsDevice;
        this.capacity = capacity;
        this._ground = ground;
        this._light = light;
        this._scope = device.scope;

        // everything about the puffs, with those there are always first
        const column = () => new Float32Array(capacity);
        this._columns = {
            x: column(),
            y: column(),
            z: column(),
            vx: column(),
            vy: column(),
            vz: column(),
            age: column(),
            life: column(),
            turn: column(),
            spin: column(),
            scale: column(),
            alpha: column(),
            frame: column(),
            kind: column()
        };
        this._list = Object.values(this._columns);
        this._size = column();
        this._cover = column();
        this._keys = new Uint32Array(capacity);

        this._swirl = new Float32Array(SWIRL ** 3 * 3);
        for (let i = 0; i < this._swirl.length; i++) {
            this._swirl[i] = Math.random() * 2 - 1;
        }

        this._data = new Float32Array(capacity * FLOATS);
        const format = new VertexFormat(device, [
            { semantic: SEMANTIC_ATTR10, components: 4, type: TYPE_FLOAT32 },
            { semantic: SEMANTIC_ATTR11, components: 4, type: TYPE_FLOAT32 },
            { semantic: SEMANTIC_ATTR12, components: 4, type: TYPE_FLOAT32 }
        ]);
        this._buffer = new VertexBuffer(device, format, capacity, { usage: BUFFER_DYNAMIC, data: this._data });

        const quad = new Mesh(device);
        quad.setPositions(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]));
        quad.setIndices([0, 1, 2, 0, 2, 3]);
        quad.update(PRIMITIVE_TRIANGLES);

        const material = new ShaderMaterial({
            uniqueName: 'DesertDust',
            vertexGLSL,
            fragmentGLSL,
            vertexWGSL,
            fragmentWGSL,
            attributes: {
                vertex_position: SEMANTIC_POSITION,
                aPlace: SEMANTIC_ATTR10,
                aLook: SEMANTIC_ATTR11,
                aStretch: SEMANTIC_ATTR12
            }
        });
        material.blendType = BLEND_PREMULTIPLIED;
        material.depthWrite = false;
        material.cull = CULLFACE_NONE;
        this._atlas = createDustAtlas(device);
        material.setParameter('dustFrontMap', this._atlas.front);
        material.setParameter('dustBackMap', this._atlas.back);
        this.material = material;
        this.apply();

        this._meshInstance = new MeshInstance(quad, material);
        this._meshInstance.setInstancing(this._buffer);
        this._meshInstance.instancingCount = 0;
        this._meshInstance.cull = false;
        this.entity = new Entity('Dust');
        this.entity.addComponent('render', {
            meshInstances: [this._meshInstance],
            castShadows: false,
            receiveShadows: false
        });
        app.root.addChild(this.entity);

        // the dust as the sun sees it
        const texels = SHADOW_WIDTH * SHADOW_HEIGHT;
        this._depth = new Float32Array(texels);
        this._far = new Float32Array(texels);
        this._shadowPixels = new Uint8Array(texels * 4);
        this._shadow = new Texture(device, {
            name: 'DustShadow',
            width: SHADOW_WIDTH,
            height: SHADOW_HEIGHT,
            format: PIXELFORMAT_RGBA8,
            mipmaps: false,
            minFilter: FILTER_LINEAR,
            magFilter: FILTER_LINEAR,
            addressU: ADDRESS_CLAMP_TO_EDGE,
            addressV: ADDRESS_CLAMP_TO_EDGE,
            levels: [this._shadowPixels]
        });
        this._matrix = new Mat4();
        this._lampData = new Float32Array(4);
    }

    /**
     * Passes the colors on to the shaders, after any of them has changed.
     */
    apply() {
        const { material, color, sandColor, lampColor } = this;
        material.setParameter('dustColor', [color.r, color.g, color.b]);
        material.setParameter('dustSandColor', [sandColor.r, sandColor.g, sandColor.b]);
        material.setParameter('dustLampColor', [lampColor.r, lampColor.g, lampColor.b]);
        material.update();
    }

    /**
     * Adds a puff.
     *
     * @param {DustKind} kind - The kind of it, one of the DUST_ constants.
     * @param {number} x - The x coordinate.
     * @param {number} y - The y coordinate.
     * @param {number} z - The z coordinate.
     * @param {number} vx - The velocity along x.
     * @param {number} vy - The velocity along y.
     * @param {number} vz - The velocity along z.
     * @param {number} [scale] - How much larger than usual it is.
     * @param {number} [alpha] - How much denser than usual it is.
     * @param {number} [age] - How long ago it appeared, in seconds.
     */
    emit(kind, x, y, z, vx, vy, vz, scale = 1, alpha = 1, age = 0) {
        if (this.count >= this.capacity) {
            return;
        }
        const c = this._columns;
        const i = this.count++;
        c.x[i] = x + vx * age;
        c.y[i] = y + vy * age;
        c.z[i] = z + vz * age;
        c.vx[i] = vx;
        c.vy[i] = vy;
        c.vz[i] = vz;
        c.age[i] = age;
        c.life[i] = math.lerp(kind.life[0], kind.life[1], Math.random() ** 1.5);
        c.turn[i] = Math.random() * Math.PI * 2;
        c.spin[i] = (Math.random() * 2 - 1) * 0.5;
        c.scale[i] = scale * (0.75 + Math.random() * 0.5);
        c.alpha[i] = alpha;
        c.frame[i] =
            kind.sand > 0.5 ? DUST_SAND + Math.floor(Math.random() * 4) : Math.floor(Math.random() * DUST_SAND);
        c.kind[i] = KINDS.indexOf(kind);
    }

    /**
     * Moves the puffs, and gets them ready to be drawn.
     *
     * @param {number} dt - The time since the last frame, in seconds.
     * @param {CameraComponent} camera - The camera they are seen from.
     * @param {Vec3} center - What the shadow of the dust is worked out around.
     */
    update(dt, camera, center) {
        this._move(dt);
        this._draw(camera, center);
        this._shade(center);
        this._lampData.set([this.lamp.x, this.lamp.y, this.lamp.z, this.lampPower]);
        this._scope.resolve('dustLamp').setValue(this._lampData);
    }

    /**
     * @param {number} dt - The time, in seconds.
     * @private
     */
    _move(dt) {
        const { x, y, z, vx, vy, vz, age, life, turn, spin, kind, scale, alpha } = this._columns;
        const { wind, _ground: ground, _swirl: swirl, _size: size, _cover: cover } = this;
        const mask = SWIRL - 1;
        let i = 0;
        while (i < this.count) {
            age[i] += dt;
            if (age[i] >= life[i]) {
                const last = --this.count;
                for (const column of this._list) {
                    column[i] = column[last];
                }
                continue;
            }
            const { drag, fall, swirl: push, wind: carried, size: sizes, growth, alpha: most, fadeIn } = KINDS[kind[i]];

            // slowed down to the speed of the wind
            const keep = Math.exp(-drag * dt);
            const wx = wind.x * carried;
            const wz = wind.z * carried;
            vx[i] = wx + (vx[i] - wx) * keep;
            vy[i] = vy[i] * keep - fall * dt;
            vz[i] = wz + (vz[i] - wz) * keep;

            // the swirls drift along with the wind
            const cx = Math.floor((x[i] - wind.x * 0.5 * age[i]) / SWIRL_SIZE) & mask;
            const cy = Math.floor(y[i] / SWIRL_SIZE + age[i] * 0.4) & mask;
            const cz = Math.floor((z[i] - wind.z * 0.5 * age[i]) / SWIRL_SIZE) & mask;
            const o = ((cz * SWIRL + cy) * SWIRL + cx) * 3;
            vx[i] += swirl[o] * push * dt;
            vy[i] += swirl[o + 1] * push * 0.7 * dt;
            vz[i] += swirl[o + 2] * push * dt;

            x[i] += vx[i] * dt;
            y[i] += vy[i] * dt;
            z[i] += vz[i] * dt;
            turn[i] += spin[i] * dt;

            const t = age[i] / life[i];
            size[i] = math.lerp(sizes[0], sizes[1], 1 - (1 - t) ** growth) * scale[i];
            cover[i] = most * alpha[i] * Math.min(t / fadeIn, 1) * (1 - t) ** 1.3;

            // it rolls over the ground
            const low = ground.heightAt(x[i], z[i]) + size[i] * 0.3;
            if (y[i] < low) {
                y[i] += (low - y[i]) * Math.min(dt * 12, 1);
                vy[i] = Math.max(vy[i], 0);
                const rub = Math.exp(-1.5 * dt);
                vx[i] *= rub;
                vz[i] *= rub;
            }
            i++;
        }
    }

    /**
     * @param {CameraComponent} camera - The camera.
     * @param {Vec3} center - What it looks at.
     * @private
     */
    _draw(camera, center) {
        const { count, _data: data, _keys: keys, _size: size, _cover: cover } = this;
        const { x, y, z, vx, vy, vz, age, life, turn, frame, kind } = this._columns;
        const { x: ex, y: ey, z: ez } = camera.entity.getPosition();
        const { x: fx, y: fy, z: fz } = camera.entity.forward;

        const clearTo = Math.max((center.x - ex) * fx + (center.y - ey) * fy + (center.z - ez) * fz, 0.1);

        // from far to near, by a number with the distance in front and which one it is behind
        let shown = 0;
        for (let i = 0; i < count; i++) {
            const depth = (x[i] - ex) * fx + (y[i] - ey) * fy + (z[i] - ez) * fz;
            if (depth > -size[i]) {
                keys[shown++] = (((65535 - math.clamp(Math.floor(depth * 64), 0, 65535)) << 16) | i) >>> 0;
            }
        }
        const sorted = keys.subarray(0, shown).sort();
        for (let s = 0; s < shown; s++) {
            const i = sorted[s] & 0xffff;
            const { erode, stretch, sand } = KINDS[kind[i]];
            const t = age[i] / life[i];
            const o = s * FLOATS;
            data[o] = x[i];
            data[o + 1] = y[i];
            data[o + 2] = z[i];
            data[o + 3] = size[i];
            const depth = (x[i] - ex) * fx + (y[i] - ey) * fy + (z[i] - ez) * fz;
            const near = math.smoothstep(clearTo * 0.35, clearTo * 1.1, depth);
            data[o + 4] = cover[i] * math.lerp(this.clear, 1, near);
            data[o + 5] = turn[i];
            data[o + 6] = frame[i];
            data[o + 7] = erode * t;
            data[o + 8] = vx[i] * stretch;
            data[o + 9] = vy[i] * stretch;
            data[o + 10] = vz[i] * stretch;
            data[o + 11] = sand;
        }
        if (shown > 0) {
            this._buffer.unlock(0, shown * FLOATS * 4);
        }
        this._meshInstance.instancingCount = shown;
        this._meshInstance.visible = shown > 0;
    }

    /**
     * Works out the picture of the dust as the sun sees it.
     *
     * @param {Vec3} center - The middle of it.
     * @private
     */
    _shade(center) {
        const { count, _depth: depth, _far: far, _size: size, _cover: cover } = this;
        const { x, y, z } = this._columns;
        const { x: sx, y: sy, z: sz } = this._light.direction;

        // the directions across and up, seen from the sun
        const flat = Math.hypot(sx, sz) || 1;
        const rx = sz / flat;
        const rz = -sx / flat;
        const ux = -(sx * sy) / flat;
        const uy = flat;
        const uz = -(sz * sy) / flat;

        depth.fill(0);
        far.fill(0);
        const toU = SHADOW_WIDTH / SHADOW_SIZE.x;
        const toV = SHADOW_HEIGHT / SHADOW_SIZE.y;
        for (let i = 0; i < count; i++) {
            if (cover[i] < 0.01) {
                continue;
            }
            const dx = x[i] - center.x;
            const dy = y[i] - center.y;
            const dz = z[i] - center.z;
            const u = (dx * rx + dz * rz) * toU + SHADOW_WIDTH / 2;
            const v = (dx * ux + dy * uy + dz * uz) * toV + SHADOW_HEIGHT / 2;
            const away = -(dx * sx + dy * sy + dz * sz) / SHADOW_SIZE.z + 0.5;
            if (away < 0 || away > 1) {
                continue;
            }

            // spread over a disc, which is at least about a texel wide, with as much in it as there is
            const ru = Math.max(size[i] * 0.75 * toU, 1);
            const rv = Math.max(size[i] * 0.75 * toV, 1);
            const thick = (-Math.log(1 - Math.min(cover[i], 0.95)) * size[i] * size[i] * 0.56 * toU * toV) / (ru * rv);
            const u0 = Math.max(Math.ceil(u - ru - 0.5), 1);
            const u1 = Math.min(Math.floor(u + ru - 0.5), SHADOW_WIDTH - 2);
            const v0 = Math.max(Math.ceil(v - rv - 0.5), 1);
            const v1 = Math.min(Math.floor(v + rv - 0.5), SHADOW_HEIGHT - 2);
            for (let b = v0; b <= v1; b++) {
                const fv = (b + 0.5 - v) / rv;
                for (let a = u0; a <= u1; a++) {
                    const fu = (a + 0.5 - u) / ru;
                    const add = thick * Math.max(1 - fu * fu - fv * fv, 0);
                    const o = b * SHADOW_WIDTH + a;
                    depth[o] += add;
                    far[o] += add * away;
                }
            }
        }

        const pixels = this._shadowPixels;
        for (let i = 0; i < depth.length; i++) {
            pixels[i * 4] = Math.min((depth[i] / DUST_DEPTH) * 255, 255);
            pixels[i * 4 + 1] = depth[i] > 1e-5 ? (far[i] / depth[i]) * 255 : pixels[i * 4 + 1];
        }
        this._shadow.write(pixels);

        // from the world to the picture
        const { x: w, y: h, z: d } = SHADOW_SIZE;
        const m = this._matrix.data;
        m.set([rx / w, ux / h, -sx / d, 0, 0, uy / h, -sy / d, 0, rz / w, uz / h, -sz / d, 0, 0, 0, 0, 1]);
        for (let i = 0; i < 3; i++) {
            m[12 + i] = 0.5 - (m[i] * center.x + m[4 + i] * center.y + m[8 + i] * center.z);
        }
        this._scope.resolve('dustShadowMap').setValue(this._shadow);
        this._scope.resolve('dustShadowMatrix').setValue(m);
    }

    destroy() {
        this.entity.destroy();
        this.material.destroy();
        this._buffer.destroy();
        this._shadow.destroy();
        this._atlas.front.destroy();
        this._atlas.back.destroy();
    }
}
