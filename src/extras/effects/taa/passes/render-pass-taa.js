import { Mat4 } from '../../../../core/math/mat4.js';
import {
    FILTER_LINEAR,
    ADDRESS_CLAMP_TO_EDGE,
    PIXELFORMAT_RGBA16F,
    PIXELFORMAT_RGBA32F,
    PIXELFORMAT_RGBA8,
    SEMANTIC_POSITION,
    SHADERLANGUAGE_GLSL,
    SHADERLANGUAGE_WGSL
} from '../../../../platform/graphics/constants.js';
import { Texture } from '../../../../platform/graphics/texture.js';
import { RenderPassShaderQuad } from '../../../../scene/graphics/render-pass-shader-quad.js';
import { RenderTarget } from '../../../../platform/graphics/render-target.js';
import { TONEMAP_LINEAR, TONEMAP_NONE } from '../../../../scene/constants.js';
import { ShaderUtils } from '../../../../scene/shader-lib/shader-utils.js';
import glslSampleCatmullRomPS from '../glsl/sample-catmull-rom-ps.js';
import wgslSampleCatmullRomPS from '../wgsl/sample-catmull-rom-ps.js';
import glsltaaResolvePS from '../glsl/resolve-ps.js';
import wgsltaaResolvePS from '../wgsl/resolve-ps.js';
import { ShaderChunks } from '../../../../scene/shader-lib/shader-chunks.js';

/**
 * @import { CameraComponent } from '../../../../framework/components/camera/component.js'
 * @import { CameraFrameEffectDepth } from '../../../render-passes/camera-frame-effect.js'
 * @import { GraphicsDevice } from '../../../../platform/graphics/graphics-device.js'
 */

// the inverse of the view projection of the current frame, in double precision
const _inverse = new Float64Array(16);

/**
 * Computes the matrix the resolve reprojects the history with: the view projection of the
 * previous frame times the inverse of the view projection of the current frame. It takes the
 * normalized device coordinates of a pixel of the current frame to the clip space of the previous
 * frame.
 *
 * The matrices are multiplied in double precision from the float32 matrices the frames rendered
 * with, and the result is rounded to float32 once. The inverse alone holds terms of about the
 * camera's distance from the origin divided by the near clip, which cancel when a shader multiplies
 * by it in float32: tens of meters from the origin, that fetches the history a fraction of a pixel
 * or more off, differently every frame. The product holds only the change of the camera between
 * the frames.
 *
 * @param {Mat4} previous - The view projection of the previous frame.
 * @param {Mat4} current - The view projection of the current frame.
 * @param {boolean} reverseDepth - Whether the matrix reverses the depth the resolve gives it: the
 * standard depth it rebuilds from a linear depth map, when the current frame rendered with
 * reverse-z.
 * @param {Mat4} out - Receives the matrix.
 * @returns {Mat4} The out matrix.
 */
const computeReprojection = (previous, current, reverseDepth, out) => {
    const s = current.data;

    const a00 = s[0];
    const a01 = s[1];
    const a02 = s[2];
    const a03 = s[3];
    const a10 = s[4];
    const a11 = s[5];
    const a12 = s[6];
    const a13 = s[7];
    const a20 = s[8];
    const a21 = s[9];
    const a22 = s[10];
    const a23 = s[11];
    const a30 = s[12];
    const a31 = s[13];
    const a32 = s[14];
    const a33 = s[15];

    const b00 = a00 * a11 - a01 * a10;
    const b01 = a00 * a12 - a02 * a10;
    const b02 = a00 * a13 - a03 * a10;
    const b03 = a01 * a12 - a02 * a11;
    const b04 = a01 * a13 - a03 * a11;
    const b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30;
    const b07 = a20 * a32 - a22 * a30;
    const b08 = a20 * a33 - a23 * a30;
    const b09 = a21 * a32 - a22 * a31;
    const b10 = a21 * a33 - a23 * a31;
    const b11 = a22 * a33 - a23 * a32;

    const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    const t = _inverse;
    if (det === 0) {
        t.fill(0);
        t[0] = t[5] = t[10] = t[15] = 1;
    } else {
        const invDet = 1 / det;
        t[0] = (a11 * b11 - a12 * b10 + a13 * b09) * invDet;
        t[1] = (-a01 * b11 + a02 * b10 - a03 * b09) * invDet;
        t[2] = (a31 * b05 - a32 * b04 + a33 * b03) * invDet;
        t[3] = (-a21 * b05 + a22 * b04 - a23 * b03) * invDet;
        t[4] = (-a10 * b11 + a12 * b08 - a13 * b07) * invDet;
        t[5] = (a00 * b11 - a02 * b08 + a03 * b07) * invDet;
        t[6] = (-a30 * b05 + a32 * b02 - a33 * b01) * invDet;
        t[7] = (a20 * b05 - a22 * b02 + a23 * b01) * invDet;
        t[8] = (a10 * b10 - a11 * b08 + a13 * b06) * invDet;
        t[9] = (-a00 * b10 + a01 * b08 - a03 * b06) * invDet;
        t[10] = (a30 * b04 - a31 * b02 + a33 * b00) * invDet;
        t[11] = (-a20 * b04 + a21 * b02 - a23 * b00) * invDet;
        t[12] = (-a10 * b09 + a11 * b07 - a12 * b06) * invDet;
        t[13] = (a00 * b09 - a01 * b07 + a02 * b06) * invDet;
        t[14] = (-a30 * b03 + a31 * b01 - a32 * b00) * invDet;
        t[15] = (a20 * b03 - a21 * b01 + a22 * b00) * invDet;
    }

    // With reverse-z, the current frame rendered the depth 1 - z of the standard depth z the
    // resolve rebuilds from a linear depth map (reverse-z only exists with the WebGPU depth range
    // of 0 to 1). Taking z to 1 - z before the inverse negates its third column and adds that
    // column to the fourth.
    if (reverseDepth) {
        for (let i = 8; i < 12; i++) {
            t[i + 4] += t[i];
            t[i] = -t[i];
        }
    }

    // the previous view projection times the inverse, rounded to float32 when stored
    const p = previous.data;
    const r = out.data;
    for (let col = 0; col < 16; col += 4) {
        const c0 = t[col];
        const c1 = t[col + 1];
        const c2 = t[col + 2];
        const c3 = t[col + 3];
        for (let row = 0; row < 4; row++) {
            r[col + row] = p[row] * c0 + p[row + 4] * c1 + p[row + 8] * c2 + p[row + 12] * c3;
        }
    }

    return out;
};

/**
 * A render pass implementation of Temporal Anti-Aliasing (TAA).
 *
 * @category Graphics
 * @ignore
 */
class RenderPassTAA extends RenderPassShaderQuad {
    /**
     * The index of the history texture to render to.
     */
    historyIndex = 0;

    /**
     * @type {Texture}
     */
    historyTexture = null;

    /**
     * @type {Texture[]}
     */
    historyTextures = [];

    /**
     * @type {RenderTarget[]}
     */
    historyRenderTargets = [];

    /**
     * The texture the pass resolves, the scene of the frame. Use
     * {@link RenderPassTAA#setSourceTexture} to change it, which also sizes the history from it
     * when not upscaling.
     *
     * @type {Texture|null}
     */
    sourceTexture = null;

    /**
     * Whether the history has the resolution of the camera's render target rather than of the
     * source texture, accumulating the jittered frames rendered at a lower resolution into it.
     *
     * @type {boolean}
     */
    upscale = false;

    /**
     * The tone mapping the composition displays the resolved scene with. The history and the
     * current frame are blended at the exposure the scene is displayed with, and without tone
     * mapping, the composition applies no exposure.
     *
     * @type {number}
     */
    toneMapping = TONEMAP_LINEAR;

    /**
     * The matrix the resolve reprojects the history with, from the normalized device coordinates of
     * the current frame to the clip space of the previous frame, computed each frame from the view
     * projections of the camera in double precision.
     *
     * @type {Mat4}
     * @private
     */
    reprojection = new Mat4();

    /**
     * Whether the resolve reads a linear depth map, from which it rebuilds the standard depth of a
     * pixel, which the reprojection reverses when the camera renders with reverse-z. A raw depth
     * buffer gives back the depth as it was rendered, reversed or not.
     *
     * @type {boolean}
     * @private
     */
    linearDepth = false;

    /**
     * @param {GraphicsDevice} device - The graphics device.
     * @param {CameraComponent} cameraComponent - The camera, whose jitter and matrices the
     * resolve reprojects the history with.
     * @param {object} [options] - The options.
     * @param {boolean} [options.upscale] - Whether the history has the resolution of the camera's
     * render target, see {@link RenderPassTAA#upscale}. Defaults to false.
     * @param {number} [options.format] - The format of the history on a device which cannot render
     * to a half float format, normally the format of the scene. Defaults to
     * {@link PIXELFORMAT_RGBA8}.
     * @param {CameraFrameEffectDepth|null} [options.depth] - The scene depth the resolve reads. When
     * not given, the defines describing how it is stored are taken from the camera.
     */
    constructor(device, cameraComponent, options = {}) {
        super(device);
        this.cameraComponent = cameraComponent;
        this.upscale = options.upscale ?? false;

        // register shader chunks
        ShaderChunks.get(device, SHADERLANGUAGE_GLSL).set('sampleCatmullRomPS', glslSampleCatmullRomPS);
        ShaderChunks.get(device, SHADERLANGUAGE_WGSL).set('sampleCatmullRomPS', wgslSampleCatmullRomPS);
        ShaderChunks.get(device, SHADERLANGUAGE_GLSL).set('taaResolvePS', glsltaaResolvePS);
        ShaderChunks.get(device, SHADERLANGUAGE_WGSL).set('taaResolvePS', wgsltaaResolvePS);

        const defines = new Map();
        defines.set('QUALITY_HIGH', true);
        if (this.upscale) {
            defines.set('TAA_UPSCALE', true);
        }

        // add defines needed for correct use of screenDepthPS chunk
        const { depth } = options;
        let depthKey;
        if (depth) {
            depth.defines.forEach((value, key) => defines.set(key, value));
            depthKey = depth.key;
        } else {
            depthKey = ShaderUtils.addScreenDepthChunkDefines(cameraComponent.shaderParams, defines);
        }
        this.linearDepth = defines.has('SCENE_DEPTHMAP_LINEAR');

        this.shader = ShaderUtils.createShader(device, {
            uniqueName: `TaaResolveShader${this.upscale ? 'Upscale' : ''}${depthKey}`,
            attributes: { aPosition: SEMANTIC_POSITION },
            vertexChunk: 'quadVS',
            fragmentChunk: 'taaResolvePS',
            fragmentDefines: defines
        });

        const { scope } = device;
        this.sourceTextureId = scope.resolve('sourceTexture');
        this.textureSizeId = scope.resolve('textureSize');
        this.textureSize = new Float32Array(2);
        this.historySizeId = scope.resolve('historySize');
        this.historySize = new Float32Array(2);
        this.historyTextureId = scope.resolve('historyTexture');
        this.reprojectionId = scope.resolve('matrix_reprojection');
        this.jittersId = scope.resolve('jitters');
        this.cameraParams = new Float32Array(4);
        this.cameraParamsId = scope.resolve('camera_params');
        this.exposureId = scope.resolve('exposure');
        this.taaExposureId = scope.resolve('taaExposure');

        this.setup(options.format ?? PIXELFORMAT_RGBA8);
    }

    destroy() {

        // both history buffers, the one rendered to this frame and the one read
        this.historyRenderTargets.forEach((renderTarget) => {
            renderTarget.destroyTextureBuffers();
            renderTarget.destroy();
        });
        this.historyRenderTargets.length = 0;
        this.historyTextures.length = 0;
        this.historyTexture = null;
        this.renderTarget = null;
        this.sourceTexture = null;

        super.destroy();
    }

    /**
     * @param {number} fallbackFormat - The format of the history when the device cannot render to
     * a half float format.
     * @private
     */
    setup(fallbackFormat) {

        // The history accumulates each frame with a small weight, and so needs at least half float
        // precision - in a lower precision format, such as the RG11B10 the scene often renders to,
        // the small steps towards the converged value round away, and the history stops converging.
        const format = this.device.getRenderableHdrFormat([PIXELFORMAT_RGBA16F, PIXELFORMAT_RGBA32F], true) ??
            fallbackFormat;

        // double buffered history render target
        for (let i = 0; i < 2; ++i) {
            this.historyTextures[i] = new Texture(this.device, {
                name: `TAA-History-${i}`,
                width: 4,
                height: 4,
                format,
                mipmaps: false,
                minFilter: FILTER_LINEAR,
                magFilter: FILTER_LINEAR,
                addressU: ADDRESS_CLAMP_TO_EDGE,
                addressV: ADDRESS_CLAMP_TO_EDGE
            });

            this.historyRenderTargets[i] = new RenderTarget({
                colorBuffer: this.historyTextures[i],
                depth: false
            });
        }

        // the history has the resolution of the source, set with setSourceTexture, or when
        // upscaling, of the render target the camera renders to - the back buffer when it has none
        this.historyTexture = this.historyTextures[0];
        this.init(this.historyRenderTargets[0], {
            resizeSource: this.upscale ? this.cameraComponent.renderTarget : null
        });
    }

    /**
     * Sets the texture the pass resolves, which changes when the scene is resolved by another pass
     * before this one. Unless upscaling, the history is sized from it.
     *
     * @param {Texture} texture - The texture.
     */
    setSourceTexture(texture) {
        this.sourceTexture = texture;
        if (!this.upscale) {
            this.resizeSource = texture;
        }
    }

    before() {
        const history = this.historyTextures[1 - this.historyIndex];
        this.sourceTextureId.setValue(this.sourceTexture);
        this.historyTextureId.setValue(history);

        this.textureSize[0] = this.sourceTexture.width;
        this.textureSize[1] = this.sourceTexture.height;
        this.textureSizeId.setValue(this.textureSize);

        // the size of the history read, which can differ from the one written on a frame it resizes
        this.historySize[0] = history.width;
        this.historySize[1] = history.height;
        this.historySizeId.setValue(this.historySize);

        // until the camera stores its matrices, both are the identity, as is the reprojection
        const camera = this.cameraComponent.camera;
        const current = camera._viewProjCurrent ?? camera._viewProjPrevious;
        const reverseDepth = this.linearDepth && camera.reverseZActive;
        computeReprojection(camera._viewProjPrevious, current, reverseDepth, this.reprojection);
        this.reprojectionId.setValue(this.reprojection.data);
        this.jittersId.setValue(camera._jitters);

        this.cameraParamsId.setValue(camera.fillShaderParams(this.cameraParams));

        // the exposure the renderer set up for the camera, unless the composition applies none
        this.taaExposureId.setValue(this.toneMapping === TONEMAP_NONE ? 1 : (this.exposureId.value ?? 1));
    }

    /**
     * Swaps the history textures, once per frame before the pass renders.
     *
     * @returns {Texture} The history texture the pass renders to this frame.
     */
    update() {

        // swap source and destination history texture
        this.historyIndex = 1 - this.historyIndex;
        this.historyTexture = this.historyTextures[this.historyIndex];
        this.renderTarget = this.historyRenderTargets[this.historyIndex];

        return this.historyTexture;
    }
}

export { RenderPassTAA };
