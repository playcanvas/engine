// The haze in the desert - fine dust which hangs in the air, dense near the ground and thinning out above it.
//
// How much light gets through it has an exact solution, so only the light it scatters towards the camera is
// added up along the way, a step at a time, in half of the resolution. What makes it worth the steps is that
// the dunes throw their shadows through it, which shows as shafts of light over the crests. Dust scatters most
// of the light onward, so looking towards the sun everything drowns in its glow, while the other way the
// desert is clear.
//
// What is drawn after it, such as the dust of the wheels, hazes itself with `hazeChunks`.

import {
    ADDRESS_CLAMP_TO_EDGE,
    BLENDEQUATION_ADD,
    BLENDMODE_ONE,
    BLENDMODE_SRC_ALPHA,
    BLENDMODE_ZERO,
    BlendState,
    CameraFrameEffect,
    Color,
    FILTER_LINEAR,
    FRAMERESOURCE_DEPTH,
    FRAMERESOURCE_SCENETARGET,
    PIXELFORMAT_RGBA16F,
    PIXELFORMAT_RGBA32F,
    PIXELFORMAT_RGBA8,
    RenderPassShaderQuad,
    RenderTarget,
    SEMANTIC_POSITION,
    ShaderUtils,
    Texture
} from 'playcanvas';

import { desertLightChunks } from './desert-light.mjs';
import { duneFieldChunks } from './dune-field.mjs';

/**
 * @import { CameraFrameEffectPasses, CameraFrameEffectResources, GraphicsDevice } from 'playcanvas'
 */

// the number of steps along the way, and how far they reach, in meters
const STEPS = 24;
const REACH = 4000;

const hazeGLSL = /* glsl */ `
    // how much light a meter of it takes out at the ground, how high the ground is, one over the height it
    // thins out by, and how much of it there is at any height
    uniform vec4 hazeAmount;

    // its color, and how strongly the light goes on ahead
    uniform vec4 hazeColor;

    // how thick it is between two places, as an optical depth
    float hazeDepth(vec3 from, vec3 to) {
        float reach = distance(from, to);
        float y0 = max(from.y - hazeAmount.y, -20.0) * hazeAmount.z;
        float climb = (to.y - from.y) * hazeAmount.z;
        float mean = abs(climb) < 0.001 ? 1.0 - climb * 0.5 : (1.0 - exp(-climb)) / climb;
        return reach * (hazeAmount.x * exp(-y0) * mean + hazeAmount.w);
    }

    float hazeLobe(float c, float g) {
        float d = 1.0 + g * g - 2.0 * g * c;
        return (1.0 - g * g) / (4.0 * d * sqrt(d));
    }

    // the light it sends on in a direction. sun: how much of the sun gets to it
    vec3 hazeLight(vec3 dir, float sun) {
        float c = dot(dir, desertSunDirection);
        float phase = 0.55 * hazeLobe(c, hazeColor.w) + 0.3 * hazeLobe(c, 0.35) + 0.15 * hazeLobe(c, -0.25);
        return (desertSunColor * phase * sun + desertSkyColor) * hazeColor.rgb;
    }

    // hazes a color multiplied by its alpha
    vec3 addHaze(vec3 color, float alpha, vec3 eye, vec3 p) {
        float through = exp(-hazeDepth(eye, p));
        return color * through + hazeLight(normalize(p - eye), 0.8) * (1.0 - through) * alpha;
    }
`;

const hazeWGSL = /* wgsl */ `
    // how much light a meter of it takes out at the ground, how high the ground is, one over the height it
    // thins out by, and how much of it there is at any height
    uniform hazeAmount: vec4f;

    // its color, and how strongly the light goes on ahead
    uniform hazeColor: vec4f;

    // how thick it is between two places, as an optical depth
    fn hazeDepth(from_: vec3f, to: vec3f) -> f32 {
        let amount = uniform.hazeAmount;
        let reach = distance(from_, to);
        let y0 = max(from_.y - amount.y, -20.0) * amount.z;
        let climb = (to.y - from_.y) * amount.z;
        let mean = select((1.0 - exp(-climb)) / climb, 1.0 - climb * 0.5, abs(climb) < 0.001);
        return reach * (amount.x * exp(-y0) * mean + amount.w);
    }

    fn hazeLobe(c: f32, g: f32) -> f32 {
        let d = 1.0 + g * g - 2.0 * g * c;
        return (1.0 - g * g) / (4.0 * d * sqrt(d));
    }

    // the light it sends on in a direction. sun: how much of the sun gets to it
    fn hazeLight(dir: vec3f, sun: f32) -> vec3f {
        let c = dot(dir, uniform.desertSunDirection);
        let phase = 0.55 * hazeLobe(c, uniform.hazeColor.w) + 0.3 * hazeLobe(c, 0.35) + 0.15 * hazeLobe(c, -0.25);
        return (uniform.desertSunColor * phase * sun + uniform.desertSkyColor) * uniform.hazeColor.rgb;
    }

    // hazes a color multiplied by its alpha
    fn addHaze(color: vec3f, alpha: f32, eye: vec3f, p: vec3f) -> vec3f {
        let through = exp(-hazeDepth(eye, p));
        return color * through + hazeLight(normalize(p - eye), 0.8) * (1.0 - through) * alpha;
    }
`;

/**
 * The haze in the shaders: `hazeDepth`, how thick it is between two places, `hazeLight`, the light it scatters
 * in a direction, and `addHaze`, which applies both to a color. It comes after the chunks of the light.
 */
export const hazeChunks = { glsl: hazeGLSL, wgsl: hazeWGSL };

const marchGLSL = /* glsl */ `
    ${duneFieldChunks.glsl}
    ${desertLightChunks.glsl}
    ${hazeGLSL}
    #include "screenDepthPS"

    varying vec2 uv0;
    uniform mat4 hazeView;
    uniform vec4 hazeLens;

    // a quarter of a pixel of the haze, which picks one of the four pixels of the scene in it
    uniform vec2 hazeTexel;

    void main(void) {
        // the way from the camera, one meter deep
        vec3 eye = hazeView[3].xyz;
        vec3 ray = (hazeView * vec4((uv0 * 2.0 - 1.0) * hazeLens.xy, -1.0, 0.0)).xyz;
        float depth = getLinearScreenDepth(uv0 - hazeTexel);
        float deep = length(ray);
        vec3 dir = ray / deep;
        float end = depth > hazeLens.z * 0.98 ? 60000.0 : depth * deep;
        float reach = min(end, ${REACH.toFixed(1)});

        // the light with and without the sun is the same all the way
        vec3 sunny = hazeLight(dir, 1.0);
        vec3 shaded = hazeLight(dir, 0.0);

        // the steps get longer with the distance
        float jitter = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
        float through = 1.0;
        float sun = 0.0;
        float sum = 0.0;
        for (int i = 0; i < ${STEPS}; i++) {
            float t1 = (exp(${Math.log(200).toFixed(4)} * float(i + 1) / ${STEPS}.0) - 1.0) / 199.0 * reach;
            float t0 = (exp(${Math.log(200).toFixed(4)} * float(i) / ${STEPS}.0) - 1.0) / 199.0 * reach;
            float next = exp(-hazeDepth(eye, eye + dir * t1));
            sun += duneSun(eye + dir * mix(t0, t1, jitter)) * (through - next);
            sum += through - next;
            through = next;
        }
        vec3 light = mix(shaded, sunny, sun / max(sum, 1e-5)) * sum;

        // and what is left of the way to the sky, with the glare right around the sun
        if (end > reach) {
            float next = exp(-hazeDepth(eye, eye + dir * end));
            light += (sunny + desertSunColor * hazeLobe(dot(dir, desertSunDirection), 0.982) * 0.004) * (through - next);
            through = next;
        }
        gl_FragColor = vec4(light, through);
    }
`;

const marchWGSL = /* wgsl */ `
    ${duneFieldChunks.wgsl}
    ${desertLightChunks.wgsl}
    ${hazeWGSL}
    #include "screenDepthPS"

    varying uv0: vec2f;
    uniform hazeView: mat4x4f;
    uniform hazeLens: vec4f;

    // a quarter of a pixel of the haze, which picks one of the four pixels of the scene in it
    uniform hazeTexel: vec2f;

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;

        // the way from the camera, one meter deep
        let eye = uniform.hazeView[3].xyz;
        let ndc = vec2f(input.uv0.x * 2.0 - 1.0, 1.0 - input.uv0.y * 2.0);
        let ray = (uniform.hazeView * vec4f(ndc * uniform.hazeLens.xy, -1.0, 0.0)).xyz;
        let depth = getLinearScreenDepth(input.uv0 - uniform.hazeTexel);
        let deep = length(ray);
        let dir = ray / deep;
        let end = select(depth * deep, 60000.0, depth > uniform.hazeLens.z * 0.98);
        let reach = min(end, ${REACH.toFixed(1)});

        // the light with and without the sun is the same all the way
        let sunny = hazeLight(dir, 1.0);
        let shaded = hazeLight(dir, 0.0);

        // the steps get longer with the distance
        let jitter = fract(52.9829189 * fract(dot(floor(pcPosition.xy), vec2f(0.06711056, 0.00583715))));
        var through = 1.0;
        var sun = 0.0;
        var sum = 0.0;
        for (var i = 0; i < ${STEPS}; i++) {
            let t1 = (exp(${Math.log(200).toFixed(4)} * f32(i + 1) / ${STEPS}.0) - 1.0) / 199.0 * reach;
            let t0 = (exp(${Math.log(200).toFixed(4)} * f32(i) / ${STEPS}.0) - 1.0) / 199.0 * reach;
            let next = exp(-hazeDepth(eye, eye + dir * t1));
            sun += duneSun(eye + dir * mix(t0, t1, jitter)) * (through - next);
            sum += through - next;
            through = next;
        }
        var light = mix(shaded, sunny, sun / max(sum, 1e-5)) * sum;

        // and what is left of the way to the sky, with the glare right around the sun
        if (end > reach) {
            let next = exp(-hazeDepth(eye, eye + dir * end));
            let glare = uniform.desertSunColor * hazeLobe(dot(dir, uniform.desertSunDirection), 0.982) * 0.004;
            light += (sunny + glare) * (through - next);
            through = next;
        }
        output.color = vec4f(light, through);
        return output;
    }
`;

// The haze over the scene, in full resolution. Each pixel takes the 16 around it which are at about the same
// distance, which also takes out the noise of the steps, whose pattern evens out over 4 by 4 pixels.
const combineGLSL = /* glsl */ `
    #include "screenDepthPS"

    varying vec2 uv0;
    uniform sampler2D hazeMap;
    uniform vec4 hazeMapSize;

    void main(void) {
        float depth = getLinearScreenDepth(uv0);
        vec2 texel = uv0 * hazeMapSize.xy - 0.5;
        vec2 base = floor(texel);
        vec2 f = texel - base;
        vec4 sum = vec4(0.0);
        float total = 0.0;
        for (int j = -1; j <= 2; j++) {
            for (int i = -1; i <= 2; i++) {
                vec2 at = (base + vec2(i, j) + 0.5) * hazeMapSize.zw;
                vec2 off = 1.0 - abs(vec2(i, j) - f) * 0.45;
                float other = getLinearScreenDepth(at - hazeMapSize.zw * 0.25);
                float weight = off.x * off.y / (1.0 + 24.0 * abs(other - depth) / max(min(depth, other), 0.001));
                sum += texture2DLod(hazeMap, at, 0.0) * weight;
                total += weight;
            }
        }
        gl_FragColor = sum / max(total, 1e-5);
    }
`;

const combineWGSL = /* wgsl */ `
    #include "screenDepthPS"

    varying uv0: vec2f;
    var hazeMap: texture_2d<f32>;
    var hazeMapSampler: sampler;
    uniform hazeMapSize: vec4f;

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let depth = getLinearScreenDepth(input.uv0);
        let texel = input.uv0 * uniform.hazeMapSize.xy - 0.5;
        let base = floor(texel);
        let f = texel - base;
        var sum = vec4f(0.0);
        var total = 0.0;
        for (var j = -1; j <= 2; j++) {
            for (var i = -1; i <= 2; i++) {
                let step_ = vec2f(f32(i), f32(j));
                let at = (base + step_ + 0.5) * uniform.hazeMapSize.zw;
                let off = 1.0 - abs(step_ - f) * 0.45;
                let other = getLinearScreenDepth(at - uniform.hazeMapSize.zw * 0.25);
                let weight = off.x * off.y / (1.0 + 24.0 * abs(other - depth) / max(min(depth, other), 0.001));
                sum += textureSampleLevel(hazeMap, hazeMapSampler, at, 0.0) * weight;
                total += weight;
            }
        }
        output.color = sum / max(total, 1e-5);
        return output;
    }
`;

/**
 * Works out the light of the haze.
 */
class HazeMarchPass extends RenderPassShaderQuad {
    /** @param {HazeEffect} effect - The effect. */
    constructor(effect) {
        super(effect.device);
        this.effect = effect;
        const { scope } = effect.device;
        this._viewId = scope.resolve('hazeView');
        this._lensId = scope.resolve('hazeLens');
        this._lens = new Float32Array(4);
        this._texelId = scope.resolve('hazeTexel');
        this._texel = new Float32Array(2);
    }

    execute() {
        const camera = /** @type {import('playcanvas').CameraComponent} */ (this.effect.cameraFrame?.cameraComponent);
        const projection = camera.projectionMatrix.data;
        this._lens[0] = 1 / projection[0];
        this._lens[1] = 1 / projection[5];
        this._lens[2] = camera.farClip;
        this._viewId.setValue(camera.entity.getWorldTransform().data);
        this._lensId.setValue(this._lens);
        const { width, height } = /** @type {RenderTarget} */ (this.renderTarget);
        this._texel.set([0.25 / width, 0.25 / height]);
        this._texelId.setValue(this._texel);
        super.execute();
    }
}

/**
 * Lays the haze over the scene.
 */
class HazeCombinePass extends RenderPassShaderQuad {
    /**
     * @param {GraphicsDevice} device - The graphics device.
     * @param {Texture} map - The haze.
     */
    constructor(device, map) {
        super(device);
        this.map = map;
        this._mapId = device.scope.resolve('hazeMap');
        this._sizeId = device.scope.resolve('hazeMapSize');
        this._size = new Float32Array(4);

        // what is behind the haze times how much gets through it, and its light on top
        this.blendState = new BlendState(
            true,
            BLENDEQUATION_ADD,
            BLENDMODE_ONE,
            BLENDMODE_SRC_ALPHA,
            BLENDEQUATION_ADD,
            BLENDMODE_ZERO,
            BLENDMODE_ONE
        );
    }

    execute() {
        const { width, height } = this.map;
        this._size.set([width, height, 1 / width, 1 / height]);
        this._mapId.setValue(this.map);
        this._sizeId.setValue(this._size);
        super.execute();
    }
}

/**
 * The haze, as an effect of the camera frame.
 */
export class HazeEffect extends CameraFrameEffect {
    /** How much of the light a meter of it takes out at the ground, for a small amount. */
    density = 1 / 1050;

    /** How high the ground is, in meters. */
    base = 0;

    /** How far up it gets thinner by a factor of e, in meters. */
    height = 60;

    /** How much of the light a meter of it takes out no matter how high. */
    background = 1 / 60000;

    /** Its color, linear. */
    color = new Color(1, 0.72, 0.5);

    /** How strongly it glows around the sun, from 0 to 1. */
    glow = 0.62;

    /** @param {GraphicsDevice} device - The graphics device. */
    constructor(device) {
        super(device, 'desertHaze', { requires: [FRAMERESOURCE_DEPTH, FRAMERESOURCE_SCENETARGET] });
        this._amount = new Float32Array(4);
        this._color = new Float32Array(4);

        /** @type {RenderPassShaderQuad[]} */
        this._passes = [];

        /** @type {RenderTarget|null} */
        this._target = null;
        this.apply();
    }

    /**
     * Passes the settings on to the shaders, after any of them has changed.
     */
    apply() {
        const { density, base, height, background, color, glow, device } = this;
        this._amount.set([density, base, 1 / height, background]);
        this._color.set([color.r, color.g, color.b, glow]);
        device.scope.resolve('hazeAmount').setValue(this._amount);
        device.scope.resolve('hazeColor').setValue(this._color);
    }

    /**
     * @param {CameraFrameEffectResources} resources - What there is of the frame.
     * @param {CameraFrameEffectPasses} passes - Receives the passes.
     */
    createPasses(resources, passes) {
        const { device } = this;
        const { depth, sceneTarget } = resources;
        const format = device.getRenderableHdrFormat([PIXELFORMAT_RGBA16F, PIXELFORMAT_RGBA32F], true, 1);
        const map = new Texture(device, {
            name: 'Haze',
            width: 4,
            height: 4,
            format: format ?? PIXELFORMAT_RGBA8,
            mipmaps: false,
            minFilter: FILTER_LINEAR,
            magFilter: FILTER_LINEAR,
            addressU: ADDRESS_CLAMP_TO_EDGE,
            addressV: ADDRESS_CLAMP_TO_EDGE
        });
        this._target = new RenderTarget({ name: 'Haze', colorBuffer: map, depth: false });

        const shader = (/** @type {string} */ name, /** @type {string} */ glsl, /** @type {string} */ wgsl) =>
            ShaderUtils.createShader(device, {
                uniqueName: `${name}${depth.key}`,
                attributes: { aPosition: SEMANTIC_POSITION },
                vertexChunk: 'quadVS',
                fragmentGLSL: glsl,
                fragmentWGSL: wgsl,
                fragmentDefines: new Map(depth.defines)
            });

        const march = new HazeMarchPass(this);
        march.name = 'HazeMarch';
        march.shader = shader('HazeMarch', marchGLSL, marchWGSL);
        march.init(this._target, { resizeSource: sceneTarget.colorBuffer, scaleX: 0.5, scaleY: 0.5 });

        const combine = new HazeCombinePass(device, map);
        combine.name = 'HazeCombine';
        combine.shader = shader('HazeCombine', combineGLSL, combineWGSL);
        combine.init(sceneTarget);

        this._passes = [march, combine];
        passes.postOpaque.push(march, combine);
    }

    destroyPasses() {
        this._passes.forEach((pass) => pass.destroy());
        this._passes.length = 0;
        this._target?.destroyTextureBuffers();
        this._target?.destroy();
        this._target = null;
    }
}
