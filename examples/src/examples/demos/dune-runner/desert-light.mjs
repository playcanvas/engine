// The light in the desert, low in the evening.
//
// The sun is a directional light, whose color comes from how much air and dust its rays cross at its height.
// Its color, its direction and the light of the sky are set for all shaders, so the sand, the dust, the haze
// and whatever else is lit without a material of the engine agree on them. Next to the shadows of the dunes,
// there is one for the dust hanging in the air. It is a small picture of the dust, as the sun sees it - how
// dense it is, and how far away - which `Dust` draws, and which is empty without it.

import {
    ADDRESS_CLAMP_TO_EDGE,
    Color,
    Entity,
    FILTER_LINEAR,
    Mat4,
    PIXELFORMAT_RGBA8,
    SHADOW_PCF3_32F,
    Texture,
    Vec3,
    math
} from 'playcanvas';

/**
 * @import { AppBase } from 'playcanvas'
 * @import { DuneField } from './dune-field.mjs'
 */

// How much of the red, the green and the blue of the sun a bit of air as thick as straight up takes out. The
// dust in it makes for a deeper color than that of clean air.
const EXTINCTION = [0.045, 0.125, 0.3];

/** The densest dust the picture of it can hold, as an optical depth. */
export const DUST_DEPTH = 4;

const lightGLSL = /* glsl */ `
    // the direction towards the sun, the color of its light, and that of the sky
    uniform vec3 desertSunDirection;
    uniform vec3 desertSunColor;
    uniform vec3 desertSkyColor;

    // the dust as the sun sees it, with how dense it is in red, and how far away in green
    uniform sampler2D dustShadowMap;
    uniform mat4 dustShadowMatrix;

    // how much of the sun gets through the dust to a place. soft: how thick the dust is taken to be
    float dustSun(vec3 p, float soft) {
        vec3 at = (dustShadowMatrix * vec4(p, 1.0)).xyz;
        vec2 edge = abs(at.xy - 0.5);
        if (max(edge.x, edge.y) >= 0.5) {
            return 1.0;
        }
        vec2 dust = textureLod(dustShadowMap, at.xy, 0.0).rg;
        float behind = smoothstep(-soft, soft, at.z - dust.g);
        float inside = 1.0 - smoothstep(0.42, 0.5, max(edge.x, edge.y));
        return exp(-dust.r * ${DUST_DEPTH.toFixed(1)} * behind * inside);
    }

    // how much of the sun gets to a place
    float desertSun(vec3 p) {
        return duneSun(p) * dustSun(p, 0.03);
    }
`;

const lightWGSL = /* wgsl */ `
    // the direction towards the sun, the color of its light, and that of the sky
    uniform desertSunDirection: vec3f;
    uniform desertSunColor: vec3f;
    uniform desertSkyColor: vec3f;

    // the dust as the sun sees it, with how dense it is in red, and how far away in green
    var dustShadowMap: texture_2d<f32>;
    var dustShadowMapSampler: sampler;
    uniform dustShadowMatrix: mat4x4f;

    // how much of the sun gets through the dust to a place. soft: how thick the dust is taken to be
    fn dustSun(p: vec3f, soft: f32) -> f32 {
        let at = (uniform.dustShadowMatrix * vec4f(p, 1.0)).xyz;
        let edge = abs(at.xy - 0.5);
        if (max(edge.x, edge.y) >= 0.5) {
            return 1.0;
        }
        let dust = textureSampleLevel(dustShadowMap, dustShadowMapSampler, at.xy, 0.0).rg;
        let behind = smoothstep(-soft, soft, at.z - dust.g);
        let inside = 1.0 - smoothstep(0.42, 0.5, max(edge.x, edge.y));
        return exp(-dust.r * ${DUST_DEPTH.toFixed(1)} * behind * inside);
    }

    // how much of the sun gets to a place
    fn desertSun(p: vec3f) -> f32 {
        return duneSun(p) * dustSun(p, 0.03);
    }
`;

/**
 * The light of the desert in the shaders: `desertSunDirection`, `desertSunColor` and `desertSkyColor`, and
 * `desertSun`, how much of the sun a place gets past the dunes and the dust. It comes after the chunks of the
 * dunes, see `duneFieldChunks`.
 */
export const desertLightChunks = { glsl: lightGLSL, wgsl: lightWGSL };

/**
 * The light of the desert.
 */
export class DesertLight {
    /** The direction towards the sun. */
    direction = new Vec3(0, 1, 0);

    /** The color of the light of the sun, linear, with its intensity. */
    sunColor = new Color();

    /** The color of the light of the sky, averaged over all of it, linear. */
    skyColor = new Color();

    /**
     * @param {AppBase} app - The application.
     * @param {DuneField} field - The desert.
     */
    constructor(app, field) {
        this._scope = app.graphicsDevice.scope;
        this._field = field;

        /** The directional light. Only what is close casts a shadow with it, as the dunes have their own. */
        this.entity = new Entity('Sun');
        this.entity.addComponent('light', {
            type: 'directional',
            castShadows: true,
            shadowType: SHADOW_PCF3_32F,
            shadowDistance: 60,
            shadowResolution: 2048,
            shadowBias: 0.15,
            normalOffsetBias: 0.04
        });
        app.root.addChild(this.entity);

        // no dust
        this._noDust = new Texture(app.graphicsDevice, {
            name: 'NoDust',
            width: 1,
            height: 1,
            format: PIXELFORMAT_RGBA8,
            mipmaps: false,
            minFilter: FILTER_LINEAR,
            magFilter: FILTER_LINEAR,
            addressU: ADDRESS_CLAMP_TO_EDGE,
            addressV: ADDRESS_CLAMP_TO_EDGE,
            levels: [new Uint8Array(4)]
        });
        this._scope.resolve('dustShadowMap').setValue(this._noDust);
        this._scope.resolve('dustShadowMatrix').setValue(new Mat4().data);
    }

    /**
     * Moves the sun.
     *
     * @param {number} elevation - How high it is, in degrees.
     * @param {number} azimuth - The compass direction it is in, in degrees, with 0 along +Z and 90 along +X.
     * @param {number} intensity - How strong its light would be without any air.
     */
    setSun(elevation, azimuth, intensity) {
        const up = elevation * math.DEG_TO_RAD;
        const around = azimuth * math.DEG_TO_RAD;
        const flat = Math.cos(up);
        this.direction.set(Math.sin(around) * flat, Math.sin(up), Math.cos(around) * flat);

        // how much air its light comes through, after Kasten and Young
        const air = 1 / (Math.sin(up) + 0.50572 * Math.pow(elevation + 6.07995, -1.6364));
        const [r, g, b] = EXTINCTION.map((value) => Math.exp(-value * air));
        this.sunColor.set(r * intensity, g * intensity, b * intensity);

        // a directional light shines along its negative Z axis
        const { entity } = this;
        entity.setLocalEulerAngles(0, 0, 0);
        entity.lookAt(-this.direction.x, -this.direction.y, -this.direction.z);
        const light = /** @type {import('playcanvas').LightComponent} */ (entity.light);
        light.color = new Color(1, g / r, b / r).gamma();
        light.intensity = r * intensity;

        this._field.setSun(this.direction);
        const { x, y, z } = this.direction;
        this._scope.resolve('desertSunDirection').setValue([x, y, z]);
        this._scope.resolve('desertSunColor').setValue([r * intensity, g * intensity, b * intensity]);
    }

    /**
     * Sets the light of the sky, which nothing hides.
     *
     * @param {Color} color - Its color averaged over all of the sky, linear.
     */
    setSky(color) {
        this.skyColor.copy(color);
        this._scope.resolve('desertSkyColor').setValue([color.r, color.g, color.b]);
    }

    destroy() {
        this._noDust.destroy();
        this.entity.destroy();
    }
}
