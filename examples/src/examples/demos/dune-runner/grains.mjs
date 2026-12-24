// Grains and small clods of sand, thrown through the air one by one.
//
// The graphics card works out where each of them is from how it was thrown, so all the application does is to
// write down the new ones, over the oldest. They are drawn as short streaks, as an eye or a film would see
// them, and are gone once they are back in the sand.

import {
    BLEND_PREMULTIPLIED,
    BUFFER_DYNAMIC,
    CULLFACE_NONE,
    Entity,
    Mesh,
    MeshInstance,
    PRIMITIVE_TRIANGLES,
    SEMANTIC_ATTR10,
    SEMANTIC_ATTR11,
    SEMANTIC_POSITION,
    ShaderMaterial,
    TYPE_FLOAT32,
    Vec3,
    VertexBuffer,
    VertexFormat
} from 'playcanvas';

import { desertLightChunks } from './desert-light.mjs';
import { duneFieldChunks } from './dune-field.mjs';
import { hazeChunks } from './haze-effect.mjs';

/**
 * @import { AppBase, CameraComponent, Color } from 'playcanvas'
 */

// how much the air slows them down, how fast they fall, and how long they are drawn, in seconds of their way
const DRAG = 0.7;
const FALL = 9.81;
const SHUTTER = 0.0035;

const vertexGLSL = /* glsl */ `
    ${duneFieldChunks.glsl}
    ${desertLightChunks.glsl}
    ${hazeChunks.glsl}

    attribute vec3 vertex_position;

    // where it was thrown and when, and how fast and how large it is, with the time it lasts before the point
    attribute vec4 aThrown;
    attribute vec4 aSpeed;

    uniform mat4 matrix_viewProjection;
    uniform vec3 view_position;
    uniform vec4 grainCamera;
    uniform float grainTime;
    uniform vec3 grainColor;

    varying vec4 vGrain;
    varying vec2 vQuad;

    void main(void) {
        float t = grainTime - aThrown.w;
        float lasts = floor(aSpeed.w) * 0.1;
        float size = fract(aSpeed.w) * 0.1;
        float slowed = exp(-${DRAG.toFixed(2)} * t);
        float most = ${(FALL / DRAG).toFixed(3)};
        vec3 p = aThrown.xyz + vec3(aSpeed.x, aSpeed.y + most, aSpeed.z) * (1.0 - slowed) / ${DRAG.toFixed(2)};
        p.y -= most * t;
        vec3 v = vec3(aSpeed.x, aSpeed.y + most, aSpeed.z) * slowed - vec3(0.0, most, 0.0);

        gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
        vGrain = vec4(0.0);
        vQuad = vertex_position.xy;
        vec3 toCamera = view_position - p;
        float away = length(toCamera);
        if (t >= 0.0 && t < lasts && away > 2.2 && away < 120.0 && p.y > duneHeight(p.xz) - 0.06) {
            toCamera /= away;

            // its streak, as seen from the camera, which moves as well
            vec3 way = (v - grainCamera.xyz) * ${SHUTTER.toFixed(4)};
            way -= toCamera * dot(way, toCamera);
            float far = length(way);
            vec3 up = far > 0.0005 ? way / far : normalize(cross(toCamera, vec3(0.3, 0.1, 0.9)));
            vec3 right = normalize(cross(up, toCamera));

            // no thinner than a pixel, but fainter instead
            float wide = max(size, away * grainCamera.w * 0.7);
            float cover = size / wide * sqrt(size / (size + far));
            p += right * vertex_position.x * wide + up * vertex_position.y * (wide + far);
            gl_Position = matrix_viewProjection * vec4(p, 1.0);

            float ahead = max(-dot(toCamera, desertSunDirection), 0.0);
            vec3 light = desertSunColor * desertSun(p) * (0.5 + 1.6 * pow(ahead, 6.0)) + desertSkyColor * 1.2;
            float alpha = clamp(cover, 0.0, 1.0) * (1.0 - smoothstep(lasts * 0.7, lasts, t));
            float through = exp(-hazeDepth(view_position, p));
            vGrain = vec4(grainColor * light * through + hazeLight(-toCamera, 0.8) * (1.0 - through), alpha);
        }
    }
`;

const fragmentGLSL = /* glsl */ `
    #include "gammaPS"

    varying vec4 vGrain;
    varying vec2 vQuad;

    void main(void) {
        float alpha = vGrain.a * (1.0 - smoothstep(0.25, 1.0, dot(vQuad, vQuad)));
        gl_FragColor = vec4(gammaCorrectOutput(vGrain.rgb * alpha), alpha);
    }
`;

const vertexWGSL = /* wgsl */ `
    ${duneFieldChunks.wgsl}
    ${desertLightChunks.wgsl}
    ${hazeChunks.wgsl}

    attribute vertex_position: vec3f;

    // where it was thrown and when, and how fast and how large it is, with the time it lasts before the point
    attribute aThrown: vec4f;
    attribute aSpeed: vec4f;

    uniform matrix_viewProjection: mat4x4f;
    uniform view_position: vec3f;
    uniform grainCamera: vec4f;
    uniform grainTime: f32;
    uniform grainColor: vec3f;

    varying vGrain: vec4f;
    varying vQuad: vec2f;

    @vertex
    fn vertexMain(input: VertexInput) -> VertexOutput {
        var output: VertexOutput;
        let speed = input.aSpeed;
        let t = uniform.grainTime - input.aThrown.w;
        let lasts = floor(speed.w) * 0.1;
        let size = fract(speed.w) * 0.1;
        let slowed = exp(-${DRAG.toFixed(2)} * t);
        let most = ${(FALL / DRAG).toFixed(3)};
        var p = input.aThrown.xyz + vec3f(speed.x, speed.y + most, speed.z) * (1.0 - slowed) / ${DRAG.toFixed(2)};
        p.y -= most * t;
        let v = vec3f(speed.x, speed.y + most, speed.z) * slowed - vec3f(0.0, most, 0.0);

        output.position = vec4f(0.0, 0.0, 2.0, 1.0);
        output.vGrain = vec4f(0.0);
        output.vQuad = input.vertex_position.xy;
        var toCamera = uniform.view_position - p;
        let away = length(toCamera);
        if (t >= 0.0 && t < lasts && away > 2.2 && away < 120.0 && p.y > duneHeight(p.xz) - 0.06) {
            toCamera /= away;

            // its streak, as seen from the camera, which moves as well
            var way = (v - uniform.grainCamera.xyz) * ${SHUTTER.toFixed(4)};
            way -= toCamera * dot(way, toCamera);
            let far = length(way);
            var up = normalize(cross(toCamera, vec3f(0.3, 0.1, 0.9)));
            if (far > 0.0005) {
                up = way / far;
            }
            let right = normalize(cross(up, toCamera));

            // no thinner than a pixel, but fainter instead
            let wide = max(size, away * uniform.grainCamera.w * 0.7);
            let cover = size / wide * sqrt(size / (size + far));
            p += right * input.vertex_position.x * wide + up * input.vertex_position.y * (wide + far);
            output.position = uniform.matrix_viewProjection * vec4f(p, 1.0);

            let ahead = max(-dot(toCamera, uniform.desertSunDirection), 0.0);
            let light = uniform.desertSunColor * desertSun(p) * (0.5 + 1.6 * pow(ahead, 6.0)) + uniform.desertSkyColor * 1.2;
            let alpha = clamp(cover, 0.0, 1.0) * (1.0 - smoothstep(lasts * 0.7, lasts, t));
            let through = exp(-hazeDepth(uniform.view_position, p));
            output.vGrain = vec4f(uniform.grainColor * light * through + hazeLight(-toCamera, 0.8) * (1.0 - through), alpha);
        }
        return output;
    }
`;

const fragmentWGSL = /* wgsl */ `
    #include "gammaPS"

    varying vGrain: vec4f;
    varying vQuad: vec2f;

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let alpha = input.vGrain.a * (1.0 - smoothstep(0.25, 1.0, dot(input.vQuad, input.vQuad)));
        output.color = vec4f(gammaCorrectOutput(input.vGrain.rgb * alpha), alpha);
        return output;
    }
`;

const FLOATS = 8;

const _last = new Vec3();

/**
 * The grains in the air.
 */
export class Grains {
    /**
     * @param {AppBase} app - The application.
     * @param {Color} color - The color of the sand, linear.
     * @param {number} capacity - The most of them there can be.
     */
    constructor(app, color, capacity = 9000) {
        const device = app.graphicsDevice;
        this.capacity = capacity;

        // The time of the shader starts over now and then, as it would get too coarse. No grain is that old.
        this._time = 100;
        this._next = 0;
        this._new = 0;
        this._data = new Float32Array(capacity * FLOATS);
        for (let i = 0; i < capacity; i++) {
            this._data[i * FLOATS + 3] = -1000;
        }
        const format = new VertexFormat(device, [
            { semantic: SEMANTIC_ATTR10, components: 4, type: TYPE_FLOAT32 },
            { semantic: SEMANTIC_ATTR11, components: 4, type: TYPE_FLOAT32 }
        ]);
        this._buffer = new VertexBuffer(device, format, capacity, { usage: BUFFER_DYNAMIC, data: this._data });

        const quad = new Mesh(device);
        quad.setPositions(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]));
        quad.setIndices([0, 1, 2, 0, 2, 3]);
        quad.update(PRIMITIVE_TRIANGLES);

        this.material = new ShaderMaterial({
            uniqueName: 'DesertGrains',
            vertexGLSL,
            fragmentGLSL,
            vertexWGSL,
            fragmentWGSL,
            attributes: {
                vertex_position: SEMANTIC_POSITION,
                aThrown: SEMANTIC_ATTR10,
                aSpeed: SEMANTIC_ATTR11
            }
        });
        this.material.blendType = BLEND_PREMULTIPLIED;
        this.material.depthWrite = false;
        this.material.cull = CULLFACE_NONE;
        this.material.setParameter('grainColor', [color.r, color.g, color.b]);
        this.material.setParameter('grainTime', this._time);
        this.material.setParameter('grainCamera', [0, 0, 0, 0.001]);
        this.material.update();

        const meshInstance = new MeshInstance(quad, this.material);
        meshInstance.setInstancing(this._buffer);
        meshInstance.instancingCount = capacity;
        meshInstance.cull = false;
        this.entity = new Entity('Grains');
        this.entity.addComponent('render', {
            meshInstances: [meshInstance],
            castShadows: false,
            receiveShadows: false
        });
        app.root.addChild(this.entity);

        this._camera = new Vec3();
        this._cameraData = new Float32Array(4);
    }

    /**
     * Throws a grain.
     *
     * @param {number} x - The x coordinate.
     * @param {number} y - The y coordinate.
     * @param {number} z - The z coordinate.
     * @param {number} vx - The velocity along x.
     * @param {number} vy - The velocity along y.
     * @param {number} vz - The velocity along z.
     * @param {number} size - Its radius, in meters, up to 0.09.
     * @param {number} [age] - How long ago it was thrown, in seconds.
     */
    emit(x, y, z, vx, vy, vz, size, age = 0) {
        const { _data: data } = this;
        const o = this._next * FLOATS;
        data[o] = x;
        data[o + 1] = y;
        data[o + 2] = z;
        data[o + 3] = this._time - age;
        data[o + 4] = vx;
        data[o + 5] = vy;
        data[o + 6] = vz;
        data[o + 7] = 14 + Math.floor(Math.random() * 14) + Math.min(size * 10, 0.95);
        this._next = (this._next + 1) % this.capacity;
        this._new++;
    }

    /**
     * Moves on by a frame. The grains of the frame have to be thrown before it.
     *
     * @param {number} dt - The time since the last frame, in seconds.
     * @param {CameraComponent} camera - The camera they are seen from.
     */
    update(dt, camera) {
        const { _data: data, capacity, material } = this;
        if (this._time > 600) {
            for (let i = 0; i < capacity; i++) {
                data[i * FLOATS + 3] -= 500;
            }
            this._time -= 500;
            this._new = capacity;
        }

        // the new ones, which can go around the end
        const count = Math.min(this._new, capacity);
        if (count > 0) {
            const first = this._next - count;
            const stride = FLOATS * 4;
            if (first >= 0) {
                this._buffer.unlock(first * stride, count * stride);
            } else {
                this._buffer.unlock((first + capacity) * stride, -first * stride);
                if (this._next > 0) {
                    this._buffer.unlock(0, this._next * stride);
                }
            }
        }
        this._new = 0;
        this._time += dt;

        // how fast the camera moves, unless it has jumped, and the size of a pixel a meter away
        const position = camera.entity.getPosition();
        _last.sub2(position, this._camera).mulScalar(1 / Math.max(dt, 0.001));
        if (_last.length() > 120) {
            _last.set(0, 0, 0);
        }
        this._camera.copy(position);
        const pixel = 2 / (camera.projectionMatrix.data[5] * Math.max(camera.system.app.graphicsDevice.height, 1));
        this._cameraData.set([_last.x, _last.y, _last.z, pixel]);
        material.setParameter('grainCamera', this._cameraData);
        material.setParameter('grainTime', this._time);
    }

    destroy() {
        this.entity.destroy();
        this.material.destroy();
        this._buffer.destroy();
    }
}
