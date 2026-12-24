// Motion blur, for the camera and for things that move on their own.
//
// How far each pixel has moved since the last frame follows from its depth and from where the camera was, so
// there is no need to draw anything a second time. Things that move through the world are told apart by a list
// of boxes and cylinders around them, with where they were in the last frame, which is enough for a car and its
// wheels. The picture is then smeared along these ways. What is in front keeps its edge against what is behind,
// so the car stays sharp while the ground rushes past.

import {
    ADDRESS_CLAMP_TO_EDGE,
    CameraFrameEffect,
    FILTER_LINEAR,
    FILTER_NEAREST,
    FRAMERESOURCE_DEPTH,
    FRAMERESOURCE_SCENETARGET,
    Mat4,
    PIXELFORMAT_RGBA16F,
    PIXELFORMAT_RGBA32F,
    PIXELFORMAT_RGBA8,
    RenderPassShaderQuad,
    RenderTarget,
    SEMANTIC_POSITION,
    ShaderUtils,
    Texture,
    Vec3
} from 'playcanvas';

/**
 * @import {
 *     CameraComponent, CameraFrameEffectContext, CameraFrameEffectPasses, CameraFrameEffectResources,
 *     CameraFrameEffectScene, GraphNode, GraphicsDevice
 * } from 'playcanvas'
 */

/**
 * Something that moves on its own.
 *
 * @typedef {object} MovingBody
 * @property {GraphNode} node - The node it moves with.
 * @property {Vec3} center - The middle of it, in the space of the node.
 * @property {Vec3} size - Half of its size along each axis. A round one has its radius along Y and Z.
 * @property {boolean} [round] - Whether it is a cylinder around the X axis rather than a box.
 */

// the most things that can move, and the number of samples along the way of a pixel
const BODIES = 5;
const SAMPLES = 12;

const wayGLSL = /* glsl */ `
    #include "screenDepthPS"

    varying vec2 uv0;
    uniform mat4 blurView;
    uniform mat4 blurLast;
    uniform vec4 blurLens;

    // for each of the things that move, from the world into it, from there to where it was, and half its size
    uniform mat4 blurInto[${BODIES}];
    uniform mat4 blurBefore[${BODIES}];
    uniform vec4 blurSize[${BODIES}];

    void main(void) {
        float depth = getLinearScreenDepth(uv0);
        vec3 ray = (blurView * vec4((uv0 * 2.0 - 1.0) * blurLens.xy, -1.0, 0.0)).xyz;
        vec4 p = vec4(blurView[3].xyz + ray * depth, 1.0);
        vec4 before = p;
        for (int i = 0; i < ${BODIES}; i++) {
            vec4 size = blurSize[i];
            vec3 at = (blurInto[i] * p).xyz;
            vec3 a = abs(at);
            bool inside = a.x < size.x && (size.w > 0.5 ? dot(at.yz, at.yz) < size.y * size.y : a.y < size.y && a.z < size.z);
            if (inside) {
                before = blurBefore[i] * vec4(at, 1.0);
            }
        }
        vec4 clip = blurLast * before;
        vec2 way = clip.w > 0.01 ? uv0 - (clip.xy / clip.w * 0.5 + 0.5) : vec2(0.0);
        way *= blurLens.z;

        // no further than a part of the screen
        way *= min(1.0, blurLens.w / max(length(way), 1e-6));
        gl_FragColor = vec4(way, depth, 1.0);
    }
`;

const wayWGSL = /* wgsl */ `
    #include "screenDepthPS"

    varying uv0: vec2f;
    uniform blurView: mat4x4f;
    uniform blurLast: mat4x4f;
    uniform blurLens: vec4f;

    // for each of the things that move, from the world into it, from there to where it was, and half its size
    uniform blurInto: array<mat4x4f, ${BODIES}>;
    uniform blurBefore: array<mat4x4f, ${BODIES}>;
    uniform blurSize: array<vec4f, ${BODIES}>;

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let depth = getLinearScreenDepth(input.uv0);
        let ndc = vec2f(input.uv0.x * 2.0 - 1.0, 1.0 - input.uv0.y * 2.0);
        let ray = (uniform.blurView * vec4f(ndc * uniform.blurLens.xy, -1.0, 0.0)).xyz;
        let p = vec4f(uniform.blurView[3].xyz + ray * depth, 1.0);
        var before = p;
        for (var i = 0; i < ${BODIES}; i++) {
            let size = uniform.blurSize[i];
            let at = (uniform.blurInto[i] * p).xyz;
            let a = abs(at);
            let box = (a.y < size.y) && (a.z < size.z);
            let cylinder = dot(at.yz, at.yz) < size.y * size.y;
            if (a.x < size.x && select(box, cylinder, size.w > 0.5)) {
                before = uniform.blurBefore[i] * vec4f(at, 1.0);
            }
        }
        let clip = uniform.blurLast * before;
        var way = vec2f(0.0);
        if (clip.w > 0.01) {
            way = input.uv0 - vec2f(clip.x / clip.w * 0.5 + 0.5, 0.5 - clip.y / clip.w * 0.5);
        }
        way *= uniform.blurLens.z;

        // no further than a part of the screen
        way *= min(1.0, uniform.blurLens.w / max(length(way), 1e-6));
        output.color = vec4f(way, depth, 1.0);
        return output;
    }
`;

// Which of the samples along the way count follows McGuire et al., "A Reconstruction Filter for Plausible
// Motion Blur", 2012: one that is in front does as far as it moves itself, and one that is behind as far as
// the pixel does.
const smearGLSL = /* glsl */ `
    varying vec2 uv0;
    uniform sampler2D blurScene;
    uniform sampler2D blurWays;
    uniform vec4 blurSceneSize;

    void main(void) {
        vec4 color = texture2DLod(blurScene, uv0, 0.0);
        vec4 own = texture2DLod(blurWays, uv0, 0.0);
        float far = length(own.xy * blurSceneSize.xy);
        if (far > 0.6) {
            float jitter = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) - 0.5;
            vec4 sum = color / ${SAMPLES}.0;
            float total = 1.0 / ${SAMPLES}.0;
            for (int i = 0; i < ${SAMPLES}; i++) {
                float t = (float(i) + 0.5 + jitter) / ${SAMPLES}.0 - 0.5;
                vec2 at = uv0 + own.xy * t;
                vec4 other = texture2DLod(blurWays, at, 0.0);
                float off = abs(t) * far;
                float reach = length(other.xy * blurSceneSize.xy) * 0.5;
                float scale = 6.0 / max(min(own.z, other.z), 0.1);
                float front = clamp((own.z - other.z) * scale, 0.0, 1.0);
                float back = clamp(1.0 - (own.z - other.z) * scale, 0.0, 1.0);
                float weight = back + front * clamp(1.0 + reach - off, 0.0, 1.0);
                sum += texture2DLod(blurScene, at, 0.0) * weight;
                total += weight;
            }
            color = sum / total;
        }
        gl_FragColor = color;
    }
`;

const smearWGSL = /* wgsl */ `
    varying uv0: vec2f;
    var blurScene: texture_2d<f32>;
    var blurSceneSampler: sampler;
    var blurWays: texture_2d<uff>;
    uniform blurSceneSize: vec4f;

    fn blurWay(uv: vec2f) -> vec4f {
        let size = vec2i(textureDimensions(blurWays, 0));
        return textureLoad(blurWays, clamp(vec2i(uv * vec2f(size)), vec2i(0), size - 1), 0);
    }

    @fragment
    fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let uv = input.uv0;
        var color = textureSampleLevel(blurScene, blurSceneSampler, uv, 0.0);
        let own = blurWay(uv);
        let far = length(own.xy * uniform.blurSceneSize.xy);
        if (far > 0.6) {
            let jitter = fract(52.9829189 * fract(dot(floor(pcPosition.xy), vec2f(0.06711056, 0.00583715)))) - 0.5;
            var sum = color / ${SAMPLES}.0;
            var total = 1.0 / ${SAMPLES}.0;
            for (var i = 0; i < ${SAMPLES}; i++) {
                let t = (f32(i) + 0.5 + jitter) / ${SAMPLES}.0 - 0.5;
                let at = uv + own.xy * t;
                let other = blurWay(at);
                let off = abs(t) * far;
                let reach = length(other.xy * uniform.blurSceneSize.xy) * 0.5;
                let scale = 6.0 / max(min(own.z, other.z), 0.1);
                let front = clamp((own.z - other.z) * scale, 0.0, 1.0);
                let back = clamp(1.0 - (own.z - other.z) * scale, 0.0, 1.0);
                let weight = back + front * clamp(1.0 + reach - off, 0.0, 1.0);
                sum += textureSampleLevel(blurScene, blurSceneSampler, at, 0.0) * weight;
                total += weight;
            }
            color = sum / total;
        }
        output.color = color;
        return output;
    }
`;

const _view = new Mat4();
const _m = new Mat4();

/**
 * Works out how far every pixel has moved.
 */
class BlurWayPass extends RenderPassShaderQuad {
    /** @param {MotionBlurEffect} effect - The effect. */
    constructor(effect) {
        super(effect.device);
        this.effect = effect;
        const { scope } = effect.device;
        this._ids = ['blurView', 'blurLast', 'blurLens', 'blurInto[0]', 'blurBefore[0]', 'blurSize[0]'].map((name) =>
            scope.resolve(name)
        );
    }

    execute() {
        const { view, last, lens, into, before, sizes } = this.effect;
        [view.data, last.data, lens, into, before, sizes].forEach((value, i) => this._ids[i].setValue(value));
        super.execute();
    }
}

/**
 * Smears the picture.
 */
class BlurSmearPass extends RenderPassShaderQuad {
    /** @param {MotionBlurEffect} effect - The effect. */
    constructor(effect) {
        super(effect.device);
        this.effect = effect;
        const { scope } = effect.device;
        this._sceneId = scope.resolve('blurScene');
        this._waysId = scope.resolve('blurWays');
        this._sizeId = scope.resolve('blurSceneSize');
        this._size = new Float32Array(4);
    }

    execute() {
        const { source, ways } = this.effect;
        const { width, height } = /** @type {Texture} */ (source);
        this._size.set([width, height, 1 / width, 1 / height]);
        this._sceneId.setValue(source);
        this._waysId.setValue(ways);
        this._sizeId.setValue(this._size);
        super.execute();
    }
}

/**
 * Motion blur, as an effect of the camera frame.
 */
export class MotionBlurEffect extends CameraFrameEffect {
    /** For how long the shutter is open, in seconds. */
    shutter = 0.009;

    /** The furthest a pixel is smeared, as a part of the width of the screen. */
    limit = 0.045;

    /** @type {MovingBody[]} */
    bodies = [];

    /** @param {GraphicsDevice} device - The graphics device. */
    constructor(device) {
        super(device, 'motionBlur', { requires: [FRAMERESOURCE_DEPTH, FRAMERESOURCE_SCENETARGET] });

        // the values of the shader
        this.view = new Mat4();
        this.last = new Mat4();
        this.lens = new Float32Array(4);
        this.into = new Float32Array(16 * BODIES);
        this.before = new Float32Array(16 * BODIES);
        this.sizes = new Float32Array(4 * BODIES);

        /** @type {Texture|null} */
        this.source = null;

        /** @type {Texture|null} */
        this.ways = null;

        // where everything is now, and was in the last frame
        this._now = new Mat4();
        this._nodes = Array.from({ length: BODIES }, () => ({ now: new Mat4(), last: new Mat4() }));
        this._eye = new Vec3();
        this._forward = new Vec3();
        this._started = false;

        /** @type {RenderPassShaderQuad[]} */
        this._passes = [];

        /** @type {RenderTarget[]} */
        this._targets = [];
    }

    /**
     * Forgets the last frame, for when the camera or something else has jumped.
     */
    reset() {
        this._started = false;
    }

    /**
     * @param {CameraFrameEffectResources} resources - What there is of the frame.
     * @param {CameraFrameEffectPasses} passes - Receives the passes.
     */
    createPasses(resources, passes) {
        const { device } = this;
        const { depth, sceneTarget } = resources;
        const target = (/** @type {string} */ name, /** @type {boolean} */ linear) => {
            const formats = [PIXELFORMAT_RGBA16F, PIXELFORMAT_RGBA32F];
            const map = new Texture(device, {
                name,
                width: 4,
                height: 4,
                format: device.getRenderableHdrFormat(formats, linear, 1) ?? PIXELFORMAT_RGBA8,
                mipmaps: false,
                minFilter: linear ? FILTER_LINEAR : FILTER_NEAREST,
                magFilter: linear ? FILTER_LINEAR : FILTER_NEAREST,
                addressU: ADDRESS_CLAMP_TO_EDGE,
                addressV: ADDRESS_CLAMP_TO_EDGE
            });
            const result = new RenderTarget({ name, colorBuffer: map, depth: false });
            this._targets.push(result);
            return result;
        };

        const ways = new BlurWayPass(this);
        ways.name = 'BlurWays';
        ways.shader = ShaderUtils.createShader(device, {
            uniqueName: `BlurWays${depth.key}`,
            attributes: { aPosition: SEMANTIC_POSITION },
            vertexChunk: 'quadVS',
            fragmentGLSL: wayGLSL,
            fragmentWGSL: wayWGSL,
            fragmentDefines: new Map(depth.defines)
        });
        const waysTarget = target('BlurWays', false);
        ways.init(waysTarget, { resizeSource: sceneTarget.colorBuffer, scaleX: 0.5, scaleY: 0.5 });
        this.ways = waysTarget.colorBuffer;

        const smear = new BlurSmearPass(this);
        smear.name = 'BlurSmear';
        smear.shader = ShaderUtils.createShader(device, {
            uniqueName: 'BlurSmear',
            attributes: { aPosition: SEMANTIC_POSITION },
            vertexChunk: 'quadVS',
            fragmentGLSL: smearGLSL,
            fragmentWGSL: smearWGSL
        });
        smear.init(target('BlurSmear', true), { resizeSource: sceneTarget.colorBuffer });

        this._passes = [ways, smear];
        passes.resolve.push(ways, smear);
    }

    destroyPasses() {
        this._passes.forEach((pass) => pass.destroy());
        this._passes.length = 0;
        this._targets.forEach((target) => {
            target.destroyTextureBuffers();
            target.destroy();
        });
        this._targets.length = 0;
    }

    /**
     * @param {CameraFrameEffectScene} scene - The picture so far.
     */
    resolveScene(scene) {
        this.source = scene.texture;
        scene.texture = this._targets[1].colorBuffer;
    }

    /**
     * @param {CameraFrameEffectContext} frame - The frame.
     */
    frameUpdate(frame) {
        const camera = /** @type {CameraComponent} */ (this.cameraFrame?.cameraComponent);
        const { entity, projectionMatrix } = camera;
        const { data } = projectionMatrix;
        const { view, last, lens, into, before, sizes, bodies, _now: now } = this;
        const { dt } = frame;

        view.copy(entity.getWorldTransform());
        _view.copy(view).invert();
        last.copy(now);
        now.mul2(projectionMatrix, _view);

        // the camera has jumped when it is somewhere else all of a sudden
        const eye = entity.getPosition();
        const jumped = eye.distance(this._eye) > 12 || entity.forward.dot(this._forward) < 0.85;
        this._eye.copy(eye);
        this._forward.copy(entity.forward);
        const still = !this._started || jumped || dt <= 0;
        if (still) {
            last.copy(now);
        }
        this._started = true;

        lens[0] = 1 / data[0];
        lens[1] = 1 / data[5];
        lens[2] = still ? 0 : this.shutter / dt;
        lens[3] = this.limit;

        sizes.fill(0);
        bodies.slice(0, BODIES).forEach(({ node, center, size, round }, i) => {
            const place = this._nodes[i];
            place.last.copy(place.now);
            place.now.copy(node.getWorldTransform()).mul(_m.setTranslate(center.x, center.y, center.z));
            if (still) {
                place.last.copy(place.now);
            }
            into.set(_m.copy(place.now).invert().data, i * 16);
            before.set(place.last.data, i * 16);
            sizes.set([size.x, size.y, size.z, round ? 1 : 0], i * 4);
        });
    }
}
