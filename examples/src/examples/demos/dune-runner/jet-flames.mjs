// The flames of a jet.
//
// A flame is a row of round glows along its way, laid over each other, so it can be looked at from anywhere,
// also right into the nozzle. The gas leaves faster than sound, which makes for the row of bright diamonds in
// it, blue where it is hottest and orange where it mixes with the air.

import {
    BLEND_ADDITIVE,
    CULLFACE_NONE,
    Color,
    Entity,
    Mesh,
    MeshInstance,
    PRIMITIVE_TRIANGLES,
    SEMANTIC_ATTR10,
    SEMANTIC_POSITION,
    ShaderMaterial,
    TYPE_FLOAT32,
    Vec3,
    VertexBuffer,
    VertexFormat
} from 'playcanvas';

/**
 * @import { AppBase } from 'playcanvas'
 */

// the number of glows in a flame
const GLOWS = 56;

const vertexGLSL = /* glsl */ `
    attribute vec3 vertex_position;

    // where along its flame a glow is, and which flame it is of
    attribute vec4 aGlow;

    uniform mat4 matrix_model;
    uniform mat4 matrix_viewProjection;
    uniform mat4 matrix_view;
    uniform vec4 flameState;
    uniform vec3 flameNozzle0;
    uniform vec3 flameNozzle1;

    varying vec2 vQuad;
    varying vec3 vGlow;

    void main(void) {
        float s = aGlow.x;
        float power = flameState.x;
        float time = flameState.y;
        float reach = flameState.z * (0.35 + 0.65 * power);

        // it flickers, more so towards its tip
        float shake = sin(time * 91.0 + s * 9.0 + aGlow.y * 2.0) * sin(time * 57.0 - s * 6.0 + aGlow.y);
        vec3 nozzle = mix(flameNozzle0, flameNozzle1, aGlow.y);
        nozzle.z += s * reach * (1.0 + shake * 0.06);
        nozzle.xy += vec2(shake, sin(time * 73.0 + s * 8.0)) * 0.025 * s;
        vec3 center = (matrix_model * vec4(nozzle, 1.0)).xyz;

        float diamonds = 0.5 + 0.5 * cos((s * 5.2 - 0.1) * 6.2831853);
        diamonds *= diamonds * (1.0 - s) * (1.0 - s);
        float body = (1.0 - s) * (1.0 - s);
        float size = mix(0.13, 0.25, sqrt(s)) * (1.0 - s * 0.45) * (0.85 + 0.2 * diamonds) * (0.8 + 0.2 * power);

        vec3 hot = vec3(0.75, 0.85, 1.6);
        vec3 blue = vec3(0.16, 0.24, 1.1);
        vec3 orange = vec3(1.5, 0.42, 0.1);
        vec3 color = mix(blue, orange, smoothstep(0.03, 0.4, s)) * body + hot * diamonds * 1.5;
        vGlow = color * power * power * flameState.w * (1.0 + shake * 0.12);

        vec3 right = vec3(matrix_view[0][0], matrix_view[1][0], matrix_view[2][0]);
        vec3 up = vec3(matrix_view[0][1], matrix_view[1][1], matrix_view[2][1]);
        vQuad = vertex_position.xy;
        gl_Position = matrix_viewProjection * vec4(center + (right * vQuad.x + up * vQuad.y) * size, 1.0);
    }
`;

const fragmentGLSL = /* glsl */ `
    #include "gammaPS"

    varying vec2 vQuad;
    varying vec3 vGlow;

    void main(void) {
        float r = dot(vQuad, vQuad);
        float glow = exp(-r * 5.0) * (1.0 - smoothstep(0.6, 1.0, r));
        gl_FragColor = vec4(gammaCorrectOutput(vGlow * glow), 0.0);
    }
`;

const vertexWGSL = /* wgsl */ `
    attribute vertex_position: vec3f;

    // where along its flame a glow is, and which flame it is of
    attribute aGlow: vec4f;

    uniform matrix_model: mat4x4f;
    uniform matrix_viewProjection: mat4x4f;
    uniform matrix_view: mat4x4f;
    uniform flameState: vec4f;
    uniform flameNozzle0: vec3f;
    uniform flameNozzle1: vec3f;

    varying vQuad: vec2f;
    varying vGlow: vec3f;

    @vertex
    fn vertexMain(input: VertexInput) -> VertexOutput {
        var output: VertexOutput;
        let s = input.aGlow.x;
        let which = input.aGlow.y;
        let power = uniform.flameState.x;
        let time = uniform.flameState.y;
        let reach = uniform.flameState.z * (0.35 + 0.65 * power);

        // it flickers, more so towards its tip
        let shake = sin(time * 91.0 + s * 9.0 + which * 2.0) * sin(time * 57.0 - s * 6.0 + which);
        var nozzle = mix(uniform.flameNozzle0, uniform.flameNozzle1, which);
        nozzle.z += s * reach * (1.0 + shake * 0.06);
        nozzle.x += shake * 0.025 * s;
        nozzle.y += sin(time * 73.0 + s * 8.0) * 0.025 * s;
        let center = (uniform.matrix_model * vec4f(nozzle, 1.0)).xyz;

        var diamonds = 0.5 + 0.5 * cos((s * 5.2 - 0.1) * 6.2831853);
        diamonds *= diamonds * (1.0 - s) * (1.0 - s);
        let body = (1.0 - s) * (1.0 - s);
        let size = mix(0.13, 0.25, sqrt(s)) * (1.0 - s * 0.45) * (0.85 + 0.2 * diamonds) * (0.8 + 0.2 * power);

        let hot = vec3f(0.75, 0.85, 1.6);
        let blue = vec3f(0.16, 0.24, 1.1);
        let orange = vec3f(1.5, 0.42, 0.1);
        let color = mix(blue, orange, smoothstep(0.03, 0.4, s)) * body + hot * diamonds * 1.5;
        output.vGlow = color * power * power * uniform.flameState.w * (1.0 + shake * 0.12);

        let view = uniform.matrix_view;
        let right = vec3f(view[0][0], view[1][0], view[2][0]);
        let up = vec3f(view[0][1], view[1][1], view[2][1]);
        let quad = input.vertex_position.xy;
        output.vQuad = quad;
        output.position = uniform.matrix_viewProjection * vec4f(center + (right * quad.x + up * quad.y) * size, 1.0);
        return output;
    }
`;

const fragmentWGSL = /* wgsl */ `
    #include "gammaPS"

    varying vQuad: vec2f;
    varying vGlow: vec3f;

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let r = dot(input.vQuad, input.vQuad);
        let glow = exp(-r * 5.0) * (1.0 - smoothstep(0.6, 1.0, r));
        output.color = vec4f(gammaCorrectOutput(input.vGlow * glow), 0.0);
        return output;
    }
`;

/**
 * The flames of the two nozzles of a jet, and their light.
 */
export class JetFlames {
    /** How long they are at full power, in meters, and how bright. */
    reach = 2.4;

    brightness = 0.75;

    /** The color of their light, and how strong it is at full power. */
    lightColor = new Color(1, 0.6, 0.36);

    lightIntensity = 0.8;

    /** How strongly they burn, from 0 to 1, with the flicker of the light in it. */
    power = 0;

    /** Where their light comes from, in the world. */
    position = new Vec3();

    /**
     * @param {AppBase} app - The application.
     * @param {Entity} parent - What they are attached to. The flames go along its Z axis.
     * @param {Vec3[]} nozzles - Where the two of them start.
     */
    constructor(app, parent, nozzles) {
        const device = app.graphicsDevice;
        const data = new Float32Array(GLOWS * 2 * 4);
        for (let i = 0; i < GLOWS * 2; i++) {
            data[i * 4] = Math.floor(i / 2) / (GLOWS - 1);
            data[i * 4 + 1] = i % 2;
        }
        const format = new VertexFormat(device, [{ semantic: SEMANTIC_ATTR10, components: 4, type: TYPE_FLOAT32 }]);
        this._buffer = new VertexBuffer(device, format, GLOWS * 2, { data });

        const quad = new Mesh(device);
        quad.setPositions(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]));
        quad.setIndices([0, 1, 2, 0, 2, 3]);
        quad.update(PRIMITIVE_TRIANGLES);

        this.material = new ShaderMaterial({
            uniqueName: 'JetFlames',
            vertexGLSL,
            fragmentGLSL,
            vertexWGSL,
            fragmentWGSL,
            attributes: { vertex_position: SEMANTIC_POSITION, aGlow: SEMANTIC_ATTR10 }
        });
        this.material.blendType = BLEND_ADDITIVE;
        this.material.depthWrite = false;
        this.material.cull = CULLFACE_NONE;
        nozzles.forEach(({ x, y, z }, i) => this.material.setParameter(`flameNozzle${i}`, [x, y, z]));
        this.material.update();

        this._meshInstance = new MeshInstance(quad, this.material);
        this._meshInstance.setInstancing(this._buffer);
        this._meshInstance.instancingCount = GLOWS * 2;
        this._meshInstance.cull = false;
        this.entity = new Entity('Flames');
        this.entity.addComponent('render', {
            meshInstances: [this._meshInstance],
            castShadows: false,
            receiveShadows: false
        });
        parent.addChild(this.entity);

        this.light = new Entity('Flame light');
        this.light.addComponent('light', { type: 'omni', color: this.lightColor, range: 9, intensity: 0 });
        const [a, b] = nozzles;
        this.light.setLocalPosition((a.x + b.x) / 2, (a.y + b.y) / 2 + 0.1, (a.z + b.z) / 2 + 0.7);
        parent.addChild(this.light);
        this._state = new Float32Array(4);
        this.update(0, 0);
    }

    /**
     * @param {number} thrust - How strongly the jet burns, from 0 to 1.
     * @param {number} time - The time, in seconds.
     */
    update(thrust, time) {
        const lit = thrust > 0.01;
        this._meshInstance.visible = lit;
        this._state.set([thrust, time % 100, this.reach, this.brightness]);
        this.material.setParameter('flameState', this._state);
        this.power = thrust * (0.9 + 0.1 * Math.sin(time * 83) * Math.sin(time * 47));
        const light = /** @type {import('playcanvas').LightComponent} */ (this.light.light);
        light.enabled = lit;
        light.intensity = this.power * this.lightIntensity;
        this.position.copy(this.light.getPosition());
    }

    destroy() {
        this.entity.destroy();
        this.light.destroy();
        this.material.destroy();
        this._buffer.destroy();
    }
}
