import { math } from '../../../core/math/math.js';
import { Debug } from '../../../core/debug.js';
import { platform } from '../../../core/platform.js';
import { Color } from '../../../core/math/color.js';
import {
    CLEARFLAG_COLOR, CLEARFLAG_DEPTH, CLEARFLAG_STENCIL,
    CULLFACE_NONE,
    isFloat32PixelFormat, isIntegerPixelFormat, pixelFormatInfo,
    FILTER_NEAREST, FILTER_LINEAR, FILTER_NEAREST_MIPMAP_NEAREST, FILTER_NEAREST_MIPMAP_LINEAR,
    FILTER_LINEAR_MIPMAP_NEAREST, FILTER_LINEAR_MIPMAP_LINEAR,
    FUNC_ALWAYS,
    MIPMAPFILTER_GAUSSIAN,
    PIXELFORMAT_R8, PIXELFORMAT_RG8, PIXELFORMAT_RGB8, PIXELFORMAT_RGBA8,
    PIXELFORMAT_R32F, PIXELFORMAT_RG32F, PIXELFORMAT_RGBA32F,
    STENCILOP_KEEP,
    UNIFORMTYPE_BOOL, UNIFORMTYPE_INT, UNIFORMTYPE_FLOAT, UNIFORMTYPE_VEC2, UNIFORMTYPE_VEC3,
    UNIFORMTYPE_VEC4, UNIFORMTYPE_IVEC2, UNIFORMTYPE_IVEC3, UNIFORMTYPE_IVEC4, UNIFORMTYPE_BVEC2,
    UNIFORMTYPE_BVEC3, UNIFORMTYPE_BVEC4, UNIFORMTYPE_MAT2, UNIFORMTYPE_MAT3, UNIFORMTYPE_MAT4,
    UNIFORMTYPE_TEXTURE2D, UNIFORMTYPE_TEXTURECUBE, UNIFORMTYPE_FLOATARRAY, UNIFORMTYPE_TEXTURE2D_SHADOW,
    UNIFORMTYPE_TEXTURECUBE_SHADOW, UNIFORMTYPE_TEXTURE3D, UNIFORMTYPE_VEC2ARRAY, UNIFORMTYPE_VEC3ARRAY, UNIFORMTYPE_VEC4ARRAY,
    UNIFORMTYPE_UINT, UNIFORMTYPE_UVEC2, UNIFORMTYPE_UVEC3, UNIFORMTYPE_UVEC4, UNIFORMTYPE_ITEXTURE2D, UNIFORMTYPE_UTEXTURE2D,
    UNIFORMTYPE_ITEXTURECUBE, UNIFORMTYPE_UTEXTURECUBE, UNIFORMTYPE_ITEXTURE3D, UNIFORMTYPE_UTEXTURE3D, UNIFORMTYPE_ITEXTURE2D_ARRAY,
    UNIFORMTYPE_UTEXTURE2D_ARRAY, UNIFORMTYPE_INTARRAY, UNIFORMTYPE_UINTARRAY, UNIFORMTYPE_BOOLARRAY, UNIFORMTYPE_IVEC2ARRAY,
    UNIFORMTYPE_BVEC2ARRAY, UNIFORMTYPE_UVEC2ARRAY, UNIFORMTYPE_IVEC3ARRAY, UNIFORMTYPE_BVEC3ARRAY, UNIFORMTYPE_UVEC3ARRAY,
    UNIFORMTYPE_IVEC4ARRAY, UNIFORMTYPE_BVEC4ARRAY, UNIFORMTYPE_UVEC4ARRAY, UNIFORMTYPE_MAT4ARRAY,
    semanticToLocation, getPixelFormatArrayType,
    UNIFORMTYPE_TEXTURE2D_ARRAY,
    DEVICETYPE_WEBGL2, DEVICETYPE_WEBGL2_BARE,
    TEXPROPERTY_MIN_FILTER, TEXPROPERTY_MAG_FILTER, TEXPROPERTY_ADDRESS_U, TEXPROPERTY_ADDRESS_V,
    TEXPROPERTY_ADDRESS_W, TEXPROPERTY_COMPARE_ON_READ, TEXPROPERTY_COMPARE_FUNC, TEXPROPERTY_ANISOTROPY
} from '../constants.js';
import { GraphicsDevice } from '../graphics-device.js';
import { getPrimitiveCount } from '../primitive-utils.js';
import { RenderTarget } from '../render-target.js';
import { Texture } from '../texture.js';
import { TextureView } from '../texture-view.js';
import { DebugGraphics } from '../debug-graphics.js';
import { webglChunksGLSL } from '../shader-chunks/webgl-chunks-glsl.js';
import { WebglVertexBuffer } from './webgl-vertex-buffer.js';
import { WebglIndexBuffer } from './webgl-index-buffer.js';
import { WebglShader } from './webgl-shader.js';
import { WebglUniformBuffer } from './webgl-uniform-buffer.js';
import { WebglBindGroup } from './webgl-bind-group.js';
import { WebglBindGroupFormat } from './webgl-bind-group-format.js';
import { SceneColorMapHandle } from '../scene-color-map-handle.js';
import { SceneDepthMapHandle } from '../scene-depth-map-handle.js';
import { WebglDynamicBuffers } from './webgl-dynamic-buffers.js';
import { WebglDrawCommands } from './webgl-draw-commands.js';
import { WebglTexture } from './webgl-texture.js';
import { WebglRenderTarget } from './webgl-render-target.js';
import { WebglUploadStream } from './webgl-upload-stream.js';
import { WebglXrBridge } from './webgl-xr-bridge.js';
import { WebglXrMsaaCopy } from './webgl-xr-msaa-copy.js';
import { WebglMipmapRenderer } from './webgl-mipmap-renderer.js';
import { BlendState } from '../blend-state.js';
import { validateClearValues } from '../render-pass.js';
import { DepthState } from '../depth-state.js';
import { StencilParameters } from '../stencil-parameters.js';
import { WebglGpuProfiler } from './webgl-gpu-profiler.js';
import { TextureUtils } from '../texture-utils.js';

/**
 * @import { BindGroup } from '../bind-group.js'
 * @import { RenderPass } from '../render-pass.js'
 * @import { Shader } from '../shader.js'
 * @import { VertexBuffer } from '../vertex-buffer.js'
 */

// reused destination for BlendState#getAttachment, to avoid allocations
const _attachmentBlendState = new BlendState();

// maximum number of color attachments a BlendState can describe
const maxBlendAttachments = 8;

// reused storage for the clear color of an individual attachment, to avoid allocations. The typed
// array matching the format class of the attachment is used.
const _attachmentClearValue = new Float32Array(4);
const _attachmentClearValueInt = new Int32Array(4);
const _attachmentClearValueUint = new Uint32Array(4);

// reused options for the render pass clears, to avoid allocations. The fields not covered by the
// flags are ignored by the clear call.
const _clearOptions = {
    flags: 0,
    color: [0, 0, 0, 1],
    depth: 1,
    stencil: 0
};

/**
 * Returns the number of channels for 8-bit normalized formats that require RGBA readback.
 * WebGL2's readPixels only guarantees RGBA/UNSIGNED_BYTE support, so these formats
 * need to be read as RGBA and have their channels extracted.
 *
 * @param {number} format - The pixel format constant.
 * @returns {number} Number of channels (1, 2, or 3), or 0 if format doesn't require RGBA readback.
 * @ignore
 */
const getPixelFormatChannelsForRgbaReadback = (format) => {
    switch (format) {
        case PIXELFORMAT_R8:
            return 1;
        case PIXELFORMAT_RG8:
            return 2;
        default:
            return 0;
    }
};

const invalidateAttachments = [];

// blend factors of the WEBGL_blend_func_extended extension, defined here as the extension is only
// fetched when a blend state uses them
const SRC1_COLOR_WEBGL = 0x88F9;
const SRC1_ALPHA_WEBGL = 0x8589;
const ONE_MINUS_SRC1_COLOR_WEBGL = 0x88FA;
const ONE_MINUS_SRC1_ALPHA_WEBGL = 0x88FB;

// formats which can only be filtered when the device supports OES_texture_float_linear
const float32Formats = new Set([PIXELFORMAT_R32F, PIXELFORMAT_RG32F, PIXELFORMAT_RGBA32F]);

// The extensions a bare device (DEVICETYPE_WEBGL2_BARE) keeps exposed - only those
// available on 99%+ of devices, as reported by https://web3dsurvey.com/webgl2. Everything else the
// device queries is hidden, so the engine takes the same code paths it would on a device without
// it. Note that WEBGL_debug_renderer_info is kept because the renderer string it provides drives
// device blocklists, which are about device identity rather than the feature level.
const bareExtensions = new Set([
    'EXT_color_buffer_float',           // 99.93%
    'EXT_texture_filter_anisotropic',   // 99.43%
    'WEBGL_debug_renderer_info'         // 99.99%
]);

// The capabilities a bare device reports, being the values 99%+ of devices report, as per
// https://web3dsurvey.com/webgl2. Real limits smaller than these are left alone - bare simulates
// the least capable devices, it does not lift any restriction.
const bareCapabilities = {
    maxTextureSize: 4096,           // 4232 on 97%
    maxCubeMapSize: 4096,           // 8192 on 97%
    maxRenderBufferSize: 8192,      // 16383 on 95%
    maxTextures: 16,                // 24 on 14%
    maxCombinedTextures: 32,        // 48 on 24%
    maxVertexTextures: 16,          // 24 on 14%
    vertexUniformsCount: 256,       // 300 on 96%
    fragmentUniformsCount: 256,     // 300 on 96%
    maxColorAttachments: 4,         // 6 on 98%
    maxVolumeSize: 2048,            // 4096 on 8%
    maxAnisotropy: 16,              // no device reports more
    maxSamples: 4                   // 8 on 63%
};

// How long a pixel buffer copy waits for the start of the next frame before going ahead without it,
// long enough that a frame arriving at a badly degraded rate still counts as arriving.
const READBACK_FRAME_START_WAIT = 100;

/**
 * WebglGraphicsDevice extends the base {@link GraphicsDevice} to provide rendering capabilities
 * utilizing the WebGL 2.0 specification.
 *
 * @category Graphics
 */
class WebglGraphicsDevice extends GraphicsDevice {
    /**
     * The WebGL2 context managed by the graphics device.
     *
     * @type {WebGL2RenderingContext}
     * @ignore
     */
    gl;

    /**
     * The render targets of the precompile passes, by the formats of their attachments and their
     * number of samples.
     *
     * @type {Map<string, RenderTarget>}
     * @private
     */
    _precompileRenderTargets = new Map();

    /**
     * WebGLFramebuffer object that represents the backbuffer of the device for a rendering frame.
     * When null, this is a framebuffer created when the device was created, otherwise it is a
     * framebuffer supplied by the XR session.
     *
     * @ignore
     */
    _defaultFramebuffer = null;

    /**
     * True if the default framebuffer has changed since the last frame.
     *
     * @ignore
     */
    _defaultFramebufferChanged = false;

    /**
     * Helper for resolving MSAA color into the XR framebuffer via a blit-to-scratch + fullscreen
     * quad copy on visionOS. Created lazily; null on all other platforms.
     *
     * @type {import('./webgl-xr-msaa-copy.js').WebglXrMsaaCopy|null}
     * @private
     */
    _xrMsaaCopy = null;

    /**
     * Helper generating mipmaps with the Gaussian filter, which WebGL does not provide. Created
     * lazily.
     *
     * @type {WebglMipmapRenderer|null}
     * @private
     */
    _mipmapRenderer = null;

    /**
     * Copies out of a pixel buffer waiting to run at the start of the next frame, for the reads
     * which asked for that, see {@link WebglGraphicsDevice#readPixelsAsync}. Drained by
     * {@link WebglGraphicsDevice#frameStart}, and on device destruction and context loss.
     *
     * @type {Set<{ run: () => void, abandon: () => void, fail: () => void }>}
     * @private
     */
    _readbackCopies = new Set();

    /**
     * The EXT_color_buffer_float extension, which makes float textures renderable, or null if
     * unsupported.
     *
     * @type {EXT_color_buffer_float|null}
     * @ignore
     */
    extColorBufferFloat = null;

    /**
     * The WEBGL_debug_renderer_info extension, or null if unsupported.
     *
     * @type {WEBGL_debug_renderer_info|null}
     * @ignore
     */
    extDebugRendererInfo = null;

    /**
     * The EXT_float_blend extension, which allows blending into float render targets, or null if
     * unsupported.
     *
     * @type {EXT_float_blend|null}
     * @ignore
     */
    extFloatBlend = null;

    /**
     * The EXT_texture_filter_anisotropic extension, or null if unsupported.
     *
     * @type {EXT_texture_filter_anisotropic|null}
     * @ignore
     */
    extTextureFilterAnisotropic = null;

    /**
     * The KHR_parallel_shader_compile extension, or null if unsupported.
     *
     * @type {KHR_parallel_shader_compile|null}
     * @ignore
     */
    extParallelShaderCompile = null;

    /**
     * The WEBGL_provoking_vertex extension, or null if unsupported. Untyped, as the DOM library has
     * no interface for it.
     *
     * @type {any}
     * @ignore
     */
    extProvokingVertex = null;

    /**
     * The extensions fetched from the context so far, keyed by name, see
     * {@link WebglGraphicsDevice#getExtension}.
     *
     * @type {Map<string, object>}
     * @private
     */
    _extensions = new Map();

    /**
     * Creates a new WebglGraphicsDevice instance.
     *
     * @param {HTMLCanvasElement} canvas - The canvas to which the graphics device will render.
     * @param {object} [options] - Options passed when creating the WebGL context.
     * @param {boolean} [options.alpha] - Boolean that indicates if the canvas contains an
     * alpha buffer. Defaults to true.
     * @param {boolean} [options.depth] - Boolean that indicates that the drawing buffer is
     * requested to have a depth buffer of at least 16 bits. Defaults to true.
     * @param {boolean} [options.stencil] - Boolean that indicates that the drawing buffer is
     * requested to have a stencil buffer of at least 8 bits. Defaults to true.
     * @param {boolean} [options.antialias] - Boolean that indicates whether or not to perform
     * anti-aliasing if possible. Defaults to true.
     * @param {boolean} [options.premultipliedAlpha] - Boolean that indicates that the page
     * compositor will assume the drawing buffer contains colors with pre-multiplied alpha.
     * Defaults to true.
     * @param {boolean} [options.preserveDrawingBuffer] - If the value is true the buffers will not
     * be cleared and will preserve their values until cleared or overwritten by the author.
     * Defaults to false.
     * @param {'default'|'high-performance'|'low-power'} [options.powerPreference] - A hint to the
     * user agent indicating what configuration of GPU is suitable for the WebGL context. Possible
     * values are:
     *
     * - 'default': Let the user agent decide which GPU configuration is most suitable. This is the
     * default value.
     * - 'high-performance': Prioritizes rendering performance over power consumption.
     * - 'low-power': Prioritizes power saving over rendering performance.
     *
     * Defaults to 'default'.
     * @param {boolean} [options.failIfMajorPerformanceCaveat] - Boolean that indicates if a
     * context will be created if the system performance is low or if no hardware GPU is available.
     * Defaults to false.
     * @param {boolean} [options.desynchronized] - Boolean that hints the user agent to reduce the
     * latency by desynchronizing the canvas paint cycle from the event loop. Defaults to false.
     * @param {boolean} [options.xrCompatible] - Boolean that hints to the user agent to use a
     * compatible graphics adapter for an immersive XR device.
     * @param {WebGL2RenderingContext} [options.gl] - The rendering context
     * to use. If not specified, a new context will be created.
     */
    constructor(canvas, options = {}) {
        super(canvas, options);
        options = this.initOptions;

        // initialize this before registering lost context handlers to avoid undefined access when the device is created lost.
        this.initTextureUnits();

        // Add handlers for when the WebGL context is lost or restored
        this.contextLost = false;

        this._contextLostHandler = (event) => {
            event.preventDefault();
            this.loseContext();
        };

        this._contextRestoredHandler = () => {
            this.restoreContext();
        };

        // #4136 - turn off antialiasing on AppleWebKit browsers 15.4
        const ua = (typeof navigator !== 'undefined') && navigator.userAgent;
        this.forceDisableMultisampling = ua && ua.includes('AppleWebKit') && (ua.includes('Version/15.4') || ua.includes('OS 15_4'));
        if (this.forceDisableMultisampling) {
            options.antialias = false;
            Debug.log('Antialiasing has been turned off due to rendering issues on AppleWebKit 15.4');
        }

        // #5856 - turn off antialiasing on Firefox running on Windows / Android
        if (platform.browserName === 'firefox') {
            const ua = (typeof navigator !== 'undefined') ? navigator.userAgent : '';
            const match = ua.match(/Firefox\/(\d+(\.\d+)*)/);
            const firefoxVersion = match ? match[1] : null;
            if (firefoxVersion) {
                const version = parseFloat(firefoxVersion);
                const disableAntialias = (platform.name === 'windows' && (version >= 120 || version === 115)) ||
                                         (platform.name === 'android' && version >= 132);
                if (disableAntialias) {
                    options.antialias = false;
                    Debug.log(`Antialiasing has been turned off due to rendering issues on Firefox ${platform.name} platform version ${firefoxVersion}`);
                }
            }
        }

        // we always allocate the default framebuffer without antialiasing, so remove that option
        this.backBufferAntialias = options.antialias ?? false;
        options.antialias = false;

        // Retrieve the WebGL context
        /** @type {WebGL2RenderingContext} */
        const gl = options.gl ?? canvas.getContext('webgl2', options);

        if (!gl) {
            throw new Error('WebGL not supported');
        }

        this.gl = gl;
        this.isWebGL2 = true;
        this._deviceType = DEVICETYPE_WEBGL2;
        this.platformChunksGLSL = webglChunksGLSL;

        // the browser can finish compiling a shader only at its first draw, see precompileNeedsWarmup
        this.precompileNeedsWarmup = true;

        // pixel format of the framebuffer
        this.updateBackbufferFormat(null);

        const isSafari = platform.browserName === 'safari';

        canvas.addEventListener('webglcontextlost', this._contextLostHandler, false);
        canvas.addEventListener('webglcontextrestored', this._contextRestoredHandler, false);

        this.initializeExtensions();
        this.initializeCapabilities();
        this.initializeRenderState();
        this.initializeContextCaches();

        this.createBackbuffer(null);

        // dynamic uniform buffer support (whole-buffer pool, see WebglDynamicBuffers)
        this.dynamicBuffers = new WebglDynamicBuffers(this);

        // only enable ImageBitmap on chrome
        this.supportsImageBitmap = !isSafari && typeof ImageBitmap !== 'undefined';

        // supported sampler types
        this._samplerTypes = new Set([
            gl.SAMPLER_2D,
            gl.SAMPLER_CUBE,
            gl.UNSIGNED_INT_SAMPLER_2D,
            gl.INT_SAMPLER_2D,
            gl.SAMPLER_2D_SHADOW,
            gl.SAMPLER_CUBE_SHADOW,
            gl.SAMPLER_3D,
            gl.INT_SAMPLER_3D,
            gl.UNSIGNED_INT_SAMPLER_3D,
            gl.SAMPLER_2D_ARRAY,
            gl.INT_SAMPLER_2D_ARRAY,
            gl.UNSIGNED_INT_SAMPLER_2D_ARRAY
        ]);

        this.glAddress = [
            gl.REPEAT,
            gl.CLAMP_TO_EDGE,
            gl.MIRRORED_REPEAT
        ];

        this.glBlendEquation = [
            gl.FUNC_ADD,
            gl.FUNC_SUBTRACT,
            gl.FUNC_REVERSE_SUBTRACT,
            gl.MIN,
            gl.MAX
        ];

        this.glBlendFunctionColor = [
            gl.ZERO,
            gl.ONE,
            gl.SRC_COLOR,
            gl.ONE_MINUS_SRC_COLOR,
            gl.DST_COLOR,
            gl.ONE_MINUS_DST_COLOR,
            gl.SRC_ALPHA,
            gl.SRC_ALPHA_SATURATE,
            gl.ONE_MINUS_SRC_ALPHA,
            gl.DST_ALPHA,
            gl.ONE_MINUS_DST_ALPHA,
            gl.CONSTANT_COLOR,
            gl.ONE_MINUS_CONSTANT_COLOR,
            SRC1_COLOR_WEBGL,
            ONE_MINUS_SRC1_COLOR_WEBGL,
            SRC1_ALPHA_WEBGL,
            ONE_MINUS_SRC1_ALPHA_WEBGL
        ];

        this.glBlendFunctionAlpha = [
            gl.ZERO,
            gl.ONE,
            gl.SRC_COLOR,
            gl.ONE_MINUS_SRC_COLOR,
            gl.DST_COLOR,
            gl.ONE_MINUS_DST_COLOR,
            gl.SRC_ALPHA,
            gl.SRC_ALPHA_SATURATE,
            gl.ONE_MINUS_SRC_ALPHA,
            gl.DST_ALPHA,
            gl.ONE_MINUS_DST_ALPHA,
            gl.CONSTANT_ALPHA,
            gl.ONE_MINUS_CONSTANT_ALPHA,
            SRC1_COLOR_WEBGL,
            ONE_MINUS_SRC1_COLOR_WEBGL,
            SRC1_ALPHA_WEBGL,
            ONE_MINUS_SRC1_ALPHA_WEBGL
        ];

        this.glComparison = [
            gl.NEVER,
            gl.LESS,
            gl.EQUAL,
            gl.LEQUAL,
            gl.GREATER,
            gl.NOTEQUAL,
            gl.GEQUAL,
            gl.ALWAYS
        ];

        this.glStencilOp = [
            gl.KEEP,
            gl.ZERO,
            gl.REPLACE,
            gl.INCR,
            gl.INCR_WRAP,
            gl.DECR,
            gl.DECR_WRAP,
            gl.INVERT
        ];

        this.glClearFlag = [
            0,
            gl.COLOR_BUFFER_BIT,
            gl.DEPTH_BUFFER_BIT,
            gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT,
            gl.STENCIL_BUFFER_BIT,
            gl.STENCIL_BUFFER_BIT | gl.COLOR_BUFFER_BIT,
            gl.STENCIL_BUFFER_BIT | gl.DEPTH_BUFFER_BIT,
            gl.STENCIL_BUFFER_BIT | gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT
        ];

        this.glCull = [
            0,
            gl.BACK,
            gl.FRONT,
            gl.FRONT_AND_BACK
        ];

        this.glFrontFace = [
            gl.CCW,
            gl.CW
        ];

        this.glFilter = [
            gl.NEAREST,
            gl.LINEAR,
            gl.NEAREST_MIPMAP_NEAREST,
            gl.NEAREST_MIPMAP_LINEAR,
            gl.LINEAR_MIPMAP_NEAREST,
            gl.LINEAR_MIPMAP_LINEAR
        ];

        this.glPrimitive = [
            gl.POINTS,
            gl.LINES,
            gl.LINE_LOOP,
            gl.LINE_STRIP,
            gl.TRIANGLES,
            gl.TRIANGLE_STRIP,
            gl.TRIANGLE_FAN
        ];

        this.glType = [
            gl.BYTE,
            gl.UNSIGNED_BYTE,
            gl.SHORT,
            gl.UNSIGNED_SHORT,
            gl.INT,
            gl.UNSIGNED_INT,
            gl.FLOAT,
            gl.HALF_FLOAT
        ];

        this.pcUniformType = {};
        this.pcUniformType[gl.BOOL]         = UNIFORMTYPE_BOOL;
        this.pcUniformType[gl.INT]          = UNIFORMTYPE_INT;
        this.pcUniformType[gl.FLOAT]        = UNIFORMTYPE_FLOAT;
        this.pcUniformType[gl.FLOAT_VEC2]   = UNIFORMTYPE_VEC2;
        this.pcUniformType[gl.FLOAT_VEC3]   = UNIFORMTYPE_VEC3;
        this.pcUniformType[gl.FLOAT_VEC4]   = UNIFORMTYPE_VEC4;
        this.pcUniformType[gl.INT_VEC2]     = UNIFORMTYPE_IVEC2;
        this.pcUniformType[gl.INT_VEC3]     = UNIFORMTYPE_IVEC3;
        this.pcUniformType[gl.INT_VEC4]     = UNIFORMTYPE_IVEC4;
        this.pcUniformType[gl.BOOL_VEC2]    = UNIFORMTYPE_BVEC2;
        this.pcUniformType[gl.BOOL_VEC3]    = UNIFORMTYPE_BVEC3;
        this.pcUniformType[gl.BOOL_VEC4]    = UNIFORMTYPE_BVEC4;
        this.pcUniformType[gl.FLOAT_MAT2]   = UNIFORMTYPE_MAT2;
        this.pcUniformType[gl.FLOAT_MAT3]   = UNIFORMTYPE_MAT3;
        this.pcUniformType[gl.FLOAT_MAT4]   = UNIFORMTYPE_MAT4;
        this.pcUniformType[gl.SAMPLER_2D]   = UNIFORMTYPE_TEXTURE2D;
        this.pcUniformType[gl.SAMPLER_CUBE] = UNIFORMTYPE_TEXTURECUBE;
        this.pcUniformType[gl.UNSIGNED_INT]         = UNIFORMTYPE_UINT;
        this.pcUniformType[gl.UNSIGNED_INT_VEC2]    = UNIFORMTYPE_UVEC2;
        this.pcUniformType[gl.UNSIGNED_INT_VEC3]    = UNIFORMTYPE_UVEC3;
        this.pcUniformType[gl.UNSIGNED_INT_VEC4]    = UNIFORMTYPE_UVEC4;

        this.pcUniformType[gl.SAMPLER_2D_SHADOW]   = UNIFORMTYPE_TEXTURE2D_SHADOW;
        this.pcUniformType[gl.SAMPLER_CUBE_SHADOW] = UNIFORMTYPE_TEXTURECUBE_SHADOW;
        this.pcUniformType[gl.SAMPLER_2D_ARRAY]    = UNIFORMTYPE_TEXTURE2D_ARRAY;
        this.pcUniformType[gl.SAMPLER_3D]          = UNIFORMTYPE_TEXTURE3D;

        this.pcUniformType[gl.INT_SAMPLER_2D]           = UNIFORMTYPE_ITEXTURE2D;
        this.pcUniformType[gl.UNSIGNED_INT_SAMPLER_2D]  = UNIFORMTYPE_UTEXTURE2D;

        this.pcUniformType[gl.INT_SAMPLER_CUBE]         = UNIFORMTYPE_ITEXTURECUBE;
        this.pcUniformType[gl.UNSIGNED_INT_SAMPLER_2D]  = UNIFORMTYPE_UTEXTURECUBE;

        this.pcUniformType[gl.INT_SAMPLER_3D]           = UNIFORMTYPE_ITEXTURE3D;
        this.pcUniformType[gl.UNSIGNED_INT_SAMPLER_3D]  = UNIFORMTYPE_UTEXTURE3D;

        this.pcUniformType[gl.INT_SAMPLER_2D_ARRAY]     = UNIFORMTYPE_ITEXTURE2D_ARRAY;
        this.pcUniformType[gl.UNSIGNED_INT_SAMPLER_2D_ARRAY] = UNIFORMTYPE_UTEXTURE2D_ARRAY;

        this.targetToSlot = {};
        this.targetToSlot[gl.TEXTURE_2D] = 0;
        this.targetToSlot[gl.TEXTURE_CUBE_MAP] = 1;
        this.targetToSlot[gl.TEXTURE_3D] = 2;
        this.targetToSlot[gl.TEXTURE_2D_ARRAY] = 3;

        // Define the uniform commit functions
        let scopeX, scopeY, scopeZ, scopeW;
        let uniformValue;
        this.commitFunction = [];
        this.commitFunction[UNIFORMTYPE_BOOL] = function (uniform, value) {
            if (uniform.value !== value) {
                gl.uniform1i(uniform.locationId, value);
                uniform.value = value;
            }
        };
        this.commitFunction[UNIFORMTYPE_INT] = this.commitFunction[UNIFORMTYPE_BOOL];
        this.commitFunction[UNIFORMTYPE_FLOAT] = function (uniform, value) {
            if (uniform.value !== value) {
                gl.uniform1f(uniform.locationId, value);
                uniform.value = value;
            }
        };
        this.commitFunction[UNIFORMTYPE_VEC2]  = function (uniform, value) {
            uniformValue = uniform.value;
            scopeX = value[0];
            scopeY = value[1];
            if (uniformValue[0] !== scopeX || uniformValue[1] !== scopeY) {
                gl.uniform2fv(uniform.locationId, value);
                uniformValue[0] = scopeX;
                uniformValue[1] = scopeY;
            }
        };
        this.commitFunction[UNIFORMTYPE_VEC3]  = function (uniform, value) {
            uniformValue = uniform.value;
            scopeX = value[0];
            scopeY = value[1];
            scopeZ = value[2];
            if (uniformValue[0] !== scopeX || uniformValue[1] !== scopeY || uniformValue[2] !== scopeZ) {
                gl.uniform3fv(uniform.locationId, value);
                uniformValue[0] = scopeX;
                uniformValue[1] = scopeY;
                uniformValue[2] = scopeZ;
            }
        };
        this.commitFunction[UNIFORMTYPE_VEC4]  = function (uniform, value) {
            uniformValue = uniform.value;
            scopeX = value[0];
            scopeY = value[1];
            scopeZ = value[2];
            scopeW = value[3];
            if (uniformValue[0] !== scopeX || uniformValue[1] !== scopeY || uniformValue[2] !== scopeZ || uniformValue[3] !== scopeW) {
                gl.uniform4fv(uniform.locationId, value);
                uniformValue[0] = scopeX;
                uniformValue[1] = scopeY;
                uniformValue[2] = scopeZ;
                uniformValue[3] = scopeW;
            }
        };
        this.commitFunction[UNIFORMTYPE_IVEC2] = function (uniform, value) {
            uniformValue = uniform.value;
            scopeX = value[0];
            scopeY = value[1];
            if (uniformValue[0] !== scopeX || uniformValue[1] !== scopeY) {
                gl.uniform2iv(uniform.locationId, value);
                uniformValue[0] = scopeX;
                uniformValue[1] = scopeY;
            }
        };
        this.commitFunction[UNIFORMTYPE_BVEC2] = this.commitFunction[UNIFORMTYPE_IVEC2];
        this.commitFunction[UNIFORMTYPE_IVEC3] = function (uniform, value) {
            uniformValue = uniform.value;
            scopeX = value[0];
            scopeY = value[1];
            scopeZ = value[2];
            if (uniformValue[0] !== scopeX || uniformValue[1] !== scopeY || uniformValue[2] !== scopeZ) {
                gl.uniform3iv(uniform.locationId, value);
                uniformValue[0] = scopeX;
                uniformValue[1] = scopeY;
                uniformValue[2] = scopeZ;
            }
        };
        this.commitFunction[UNIFORMTYPE_BVEC3] = this.commitFunction[UNIFORMTYPE_IVEC3];
        this.commitFunction[UNIFORMTYPE_IVEC4] = function (uniform, value) {
            uniformValue = uniform.value;
            scopeX = value[0];
            scopeY = value[1];
            scopeZ = value[2];
            scopeW = value[3];
            if (uniformValue[0] !== scopeX || uniformValue[1] !== scopeY || uniformValue[2] !== scopeZ || uniformValue[3] !== scopeW) {
                gl.uniform4iv(uniform.locationId, value);
                uniformValue[0] = scopeX;
                uniformValue[1] = scopeY;
                uniformValue[2] = scopeZ;
                uniformValue[3] = scopeW;
            }
        };
        this.commitFunction[UNIFORMTYPE_BVEC4] = this.commitFunction[UNIFORMTYPE_IVEC4];
        this.commitFunction[UNIFORMTYPE_MAT2]  = function (uniform, value) {
            gl.uniformMatrix2fv(uniform.locationId, false, value);
        };
        this.commitFunction[UNIFORMTYPE_MAT3]  = function (uniform, value) {
            gl.uniformMatrix3fv(uniform.locationId, false, value);
        };
        this.commitFunction[UNIFORMTYPE_MAT4]  = function (uniform, value) {
            gl.uniformMatrix4fv(uniform.locationId, false, value);
        };
        this.commitFunction[UNIFORMTYPE_FLOATARRAY] = function (uniform, value) {
            gl.uniform1fv(uniform.locationId, value);
        };
        this.commitFunction[UNIFORMTYPE_VEC2ARRAY]  = function (uniform, value) {
            gl.uniform2fv(uniform.locationId, value);
        };
        this.commitFunction[UNIFORMTYPE_VEC3ARRAY]  = function (uniform, value) {
            gl.uniform3fv(uniform.locationId, value);
        };
        this.commitFunction[UNIFORMTYPE_VEC4ARRAY]  = function (uniform, value) {
            gl.uniform4fv(uniform.locationId, value);
        };

        this.commitFunction[UNIFORMTYPE_UINT] = function (uniform, value) {
            if (uniform.value !== value) {
                gl.uniform1ui(uniform.locationId, value);
                uniform.value = value;
            }
        };
        this.commitFunction[UNIFORMTYPE_UVEC2]  = function (uniform, value) {
            uniformValue = uniform.value;
            scopeX = value[0];
            scopeY = value[1];
            if (uniformValue[0] !== scopeX || uniformValue[1] !== scopeY) {
                gl.uniform2uiv(uniform.locationId, value);
                uniformValue[0] = scopeX;
                uniformValue[1] = scopeY;
            }
        };
        this.commitFunction[UNIFORMTYPE_UVEC3]  = function (uniform, value) {
            uniformValue = uniform.value;
            scopeX = value[0];
            scopeY = value[1];
            scopeZ = value[2];
            if (uniformValue[0] !== scopeX || uniformValue[1] !== scopeY || uniformValue[2] !== scopeZ) {
                gl.uniform3uiv(uniform.locationId, value);
                uniformValue[0] = scopeX;
                uniformValue[1] = scopeY;
                uniformValue[2] = scopeZ;
            }
        };
        this.commitFunction[UNIFORMTYPE_UVEC4] = function (uniform, value) {
            uniformValue = uniform.value;
            scopeX = value[0];
            scopeY = value[1];
            scopeZ = value[2];
            scopeW = value[3];
            if (uniformValue[0] !== scopeX || uniformValue[1] !== scopeY || uniformValue[2] !== scopeZ || uniformValue[3] !== scopeW) {
                gl.uniform4uiv(uniform.locationId, value);
                uniformValue[0] = scopeX;
                uniformValue[1] = scopeY;
                uniformValue[2] = scopeZ;
                uniformValue[3] = scopeW;
            }
        };

        this.commitFunction[UNIFORMTYPE_INTARRAY] = function (uniform, value) {
            gl.uniform1iv(uniform.locationId, value);
        };
        this.commitFunction[UNIFORMTYPE_UINTARRAY] = function (uniform, value) {
            gl.uniform1uiv(uniform.locationId, value);
        };
        this.commitFunction[UNIFORMTYPE_BOOLARRAY] = this.commitFunction[UNIFORMTYPE_INTARRAY];

        this.commitFunction[UNIFORMTYPE_IVEC2ARRAY]  = function (uniform, value) {
            gl.uniform2iv(uniform.locationId, value);
        };
        this.commitFunction[UNIFORMTYPE_UVEC2ARRAY]  = function (uniform, value) {
            gl.uniform2uiv(uniform.locationId, value);
        };
        this.commitFunction[UNIFORMTYPE_BVEC2ARRAY] = this.commitFunction[UNIFORMTYPE_IVEC2ARRAY];

        this.commitFunction[UNIFORMTYPE_IVEC3ARRAY]  = function (uniform, value) {
            gl.uniform3iv(uniform.locationId, value);
        };
        this.commitFunction[UNIFORMTYPE_UVEC3ARRAY]  = function (uniform, value) {
            gl.uniform3uiv(uniform.locationId, value);
        };
        this.commitFunction[UNIFORMTYPE_BVEC3ARRAY] = this.commitFunction[UNIFORMTYPE_IVEC3ARRAY];

        this.commitFunction[UNIFORMTYPE_IVEC4ARRAY]  = function (uniform, value) {
            gl.uniform4iv(uniform.locationId, value);
        };
        this.commitFunction[UNIFORMTYPE_UVEC4ARRAY]  = function (uniform, value) {
            gl.uniform4uiv(uniform.locationId, value);
        };
        this.commitFunction[UNIFORMTYPE_BVEC4ARRAY] = this.commitFunction[UNIFORMTYPE_IVEC4ARRAY];

        this.commitFunction[UNIFORMTYPE_MAT4ARRAY]  = function (uniform, value) {
            gl.uniformMatrix4fv(uniform.locationId, false, value);
        };

        this.constantTexSource = this.scope.resolve('source');

        this.postInit();
    }

    postInit() {
        super.postInit();

        this.gpuProfiler = new WebglGpuProfiler(this);
    }

    /**
     * Destroy the graphics device.
     */
    destroy() {
        super.destroy();

        // rendering stops here, so a copy still waiting for the start of a frame would never run,
        // and the read it belongs to would never settle
        for (const copy of [...this._readbackCopies]) {
            copy.abandon();
        }
        const gl = this.gl;

        if (this.feedback) {
            gl.deleteTransformFeedback(this.feedback);
        }

        this.clearVertexArrayObjectCache();

        this._xrMsaaCopy?.destroy();
        this._xrMsaaCopy = null;

        this._mipmapRenderer?.destroy();
        this._mipmapRenderer = null;

        this._precompileRenderTargets.forEach((rt) => {
            rt.destroyTextureBuffers();
            rt.destroy();
        });
        this._precompileRenderTargets.clear();

        this.canvas.removeEventListener('webglcontextlost', this._contextLostHandler, false);
        this.canvas.removeEventListener('webglcontextrestored', this._contextRestoredHandler, false);

        this._contextLostHandler = null;
        this._contextRestoredHandler = null;

        this.gl = null;

        super.postDestroy();
    }

    createBackbuffer(frameBuffer) {
        this.supportsStencil = this.initOptions.stencil;

        this.backBuffer = new RenderTarget({
            name: 'WebglFramebuffer',
            graphicsDevice: this,
            depth: this.initOptions.depth,
            stencil: this.supportsStencil,
            samples: this.samples
        });

        // use the default WebGL framebuffer for rendering
        this.backBuffer.impl.suppliedColorFramebuffer = frameBuffer;
    }

    // Update framebuffer format based on the current framebuffer, as this is use to create matching multi-sampled framebuffer
    updateBackbufferFormat(framebuffer) {
        const gl = this.gl;
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        const alphaBits = this.gl.getParameter(this.gl.ALPHA_BITS);
        this.backBufferFormat = alphaBits ? PIXELFORMAT_RGBA8 : PIXELFORMAT_RGB8;
    }

    updateBackbuffer() {

        const resolutionChanged = this.canvas.width !== this.backBufferSize.x || this.canvas.height !== this.backBufferSize.y;
        if (this._defaultFramebufferChanged || resolutionChanged) {

            // if the default framebuffer changes (entering or exiting XR for example)
            if (this._defaultFramebufferChanged) {
                this.updateBackbufferFormat(this._defaultFramebuffer);
            }

            this._defaultFramebufferChanged = false;
            this.backBufferSize.set(this.canvas.width, this.canvas.height);

            // recreate the backbuffer with newly supplied framebuffer
            this.backBuffer.destroy();
            this.createBackbuffer(this._defaultFramebuffer);
        }
    }

    // provide webgl implementation for the vertex buffer
    createVertexBufferImpl(vertexBuffer, format) {
        return new WebglVertexBuffer();
    }

    // provide webgl implementation for the index buffer
    createIndexBufferImpl(indexBuffer) {
        return new WebglIndexBuffer(indexBuffer);
    }

    createShaderImpl(shader) {
        return new WebglShader(shader);
    }

    createUniformBufferImpl(uniformBuffer) {
        return new WebglUniformBuffer();
    }

    createBindGroupFormatImpl(bindGroupFormat) {
        return new WebglBindGroupFormat();
    }

    createBindGroupImpl(bindGroup) {
        return new WebglBindGroup();
    }

    /**
     * @param {number} index - Index of the bind group slot
     * @param {BindGroup} bindGroup - Bind group to attach
     * @param {Uint32Array} [offsets] - Byte offsets for all uniform buffers in the bind group. Unused
     * on WebGL: every uniform buffer is bound as a whole buffer from offset zero (see below).
     */
    setBindGroup(index, bindGroup, offsets) {

        // WebGL2 has no bind group object, so we bind each of the bind group's uniform buffers to a
        // uniform buffer binding point directly. The bind group index is used as the binding point,
        // matching the uniform block linking done in WebglShader, and relies on a single uniform
        // buffer per bind group (the case in the engine's view / mesh bind group layout). Each
        // uniform buffer is a whole buffer - persistent, or a whole dynamic buffer from the pool -
        // so it is always bound from offset zero with bindBufferBase, and the offsets are not used.
        // The buffers were captured by WebglBindGroup.update (not read from the uniform buffer's
        // live allocation here), so a uniform buffer re-allocated several times in a frame (e.g. the
        // shared view UB across XR multiview eyes) binds the buffer this bind group was built for.
        const gl = this.gl;
        const buffers = bindGroup.impl.buffers;

        // all uniform buffers in the group would bind to the same point (index), so only a single
        // uniform buffer per bind group is supported (matches the uniform block linking in WebglShader)
        Debug.assert(buffers.length <= 1, `Bind group at index ${index} has ${buffers.length} uniform buffers, but WebGL2 supports a single uniform buffer per bind group.`, bindGroup);

        for (let i = 0; i < buffers.length; i++) {
            gl.bindBufferBase(gl.UNIFORM_BUFFER, index, buffers[i].bufferId);
        }
    }

    createDrawCommandImpl(drawCommands) {
        return new WebglDrawCommands(drawCommands.indexSizeBytes);
    }

    createTextureImpl(texture) {
        this.textures.add(texture);
        return new WebglTexture(texture);
    }

    createXrBridgeImpl(xrBridge) {
        return new WebglXrBridge(xrBridge);
    }

    createRenderTargetImpl(renderTarget) {
        return new WebglRenderTarget();
    }

    createUploadStreamImpl(uploadStream) {
        return new WebglUploadStream(uploadStream);
    }

    // #if _DEBUG
    pushMarker(name) {
        if (platform.browser && window.spector) {
            const label = DebugGraphics.toString();
            window.spector.setMarker(`${label} #`);
        }
    }

    popMarker() {
        if (platform.browser && window.spector) {
            const label = DebugGraphics.toString();
            if (label.length) {
                window.spector.setMarker(`${label} #`);
            } else {
                window.spector.clearMarker();
            }
        }
    }
    // #endif

    /**
     * Query the precision supported by ints and floats in vertex and fragment shaders. Note that
     * getShaderPrecisionFormat is not guaranteed to be present (such as some instances of the
     * default Android browser). In this case, assume highp is available.
     *
     * @returns {"highp"|"mediump"|"lowp"} The highest precision supported by the WebGL context.
     * @ignore
     */
    getPrecision() {
        const gl = this.gl;
        let precision = 'highp';

        if (gl.getShaderPrecisionFormat) {
            const vertexShaderPrecisionHighpFloat = gl.getShaderPrecisionFormat(gl.VERTEX_SHADER, gl.HIGH_FLOAT);
            const vertexShaderPrecisionMediumpFloat = gl.getShaderPrecisionFormat(gl.VERTEX_SHADER, gl.MEDIUM_FLOAT);

            const fragmentShaderPrecisionHighpFloat = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
            const fragmentShaderPrecisionMediumpFloat = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.MEDIUM_FLOAT);

            if (vertexShaderPrecisionHighpFloat && vertexShaderPrecisionMediumpFloat && fragmentShaderPrecisionHighpFloat && fragmentShaderPrecisionMediumpFloat) {

                const highpAvailable = vertexShaderPrecisionHighpFloat.precision > 0 && fragmentShaderPrecisionHighpFloat.precision > 0;
                const mediumpAvailable = vertexShaderPrecisionMediumpFloat.precision > 0 && fragmentShaderPrecisionMediumpFloat.precision > 0;

                if (!highpAvailable) {
                    if (mediumpAvailable) {
                        precision = 'mediump';
                        Debug.warn('WARNING: highp not supported, using mediump');
                    } else {
                        precision = 'lowp';
                        Debug.warn('WARNING: highp and mediump not supported, using lowp');
                    }
                }
            }
        }

        return precision;
    }

    /**
     * Returns the first of the named extensions that the device supports. The first call for an
     * extension enables it, which in Chrome blocks until the GPU process has handled the work
     * queued before it. Extensions many applications do not use are therefore only fetched when
     * something needs them, and `supportedExtensions` is used to test for them without enabling
     * them.
     *
     * @param {...string} names - The names of the extension, in order of preference.
     * @returns {object|null} The extension, or null if none of the names is supported, or if the
     * extension has not been fetched before the context was lost.
     * @ignore
     */
    getExtension(...names) {
        for (let i = 0; i < names.length; i++) {
            const name = names[i];
            if (this.supportedExtensions.indexOf(name) !== -1) {
                let extension = this._extensions.get(name);
                if (!extension) {
                    extension = this.gl.getExtension(name);
                    this._extensions.set(name, extension);
                }
                return extension;
            }
        }
        return null;
    }

    /**
     * The EXT_color_buffer_half_float extension, or null if unsupported.
     *
     * @type {EXT_color_buffer_half_float|null}
     * @ignore
     */
    get extColorBufferHalfFloat() {
        return this.getExtension('EXT_color_buffer_half_float');
    }

    /**
     * The OES_texture_float_linear extension, which makes float textures filterable, or null if
     * unsupported.
     *
     * @type {OES_texture_float_linear|null}
     * @ignore
     */
    get extTextureFloatLinear() {
        return this.getExtension('OES_texture_float_linear');
    }

    /**
     * The WEBGL_blend_func_extended extension, which enables dual source blending, or null if
     * unsupported. Untyped, as the DOM library has no interface for it.
     *
     * @type {any}
     * @ignore
     */
    get extBlendFuncExtended() {
        return this.getExtension('WEBGL_blend_func_extended');
    }

    /**
     * The OES_draw_buffers_indexed extension, which enables blending per render target, or null if
     * unsupported.
     *
     * @type {OES_draw_buffers_indexed|null}
     * @ignore
     */
    get extDrawBuffersIndexed() {
        return this.getExtension('OES_draw_buffers_indexed');
    }

    /**
     * The WEBGL_multi_draw extension, or null if unsupported.
     *
     * @type {WEBGL_multi_draw|null}
     * @ignore
     */
    get extMultiDraw() {
        return this.getExtension('WEBGL_multi_draw');
    }

    /**
     * The WEBGL_compressed_texture_etc1 extension, or null if unsupported.
     *
     * @type {WEBGL_compressed_texture_etc1|null}
     * @ignore
     */
    get extCompressedTextureETC1() {
        return this.getExtension('WEBGL_compressed_texture_etc1');
    }

    /**
     * The WEBGL_compressed_texture_etc extension, or null if unsupported.
     *
     * @type {WEBGL_compressed_texture_etc|null}
     * @ignore
     */
    get extCompressedTextureETC() {
        return this.getExtension('WEBGL_compressed_texture_etc');
    }

    /**
     * The WEBGL_compressed_texture_pvrtc extension, or null if unsupported.
     *
     * @type {WEBGL_compressed_texture_pvrtc|null}
     * @ignore
     */
    get extCompressedTexturePVRTC() {
        return this.getExtension(
            'WEBGL_compressed_texture_pvrtc',
            'WEBKIT_WEBGL_compressed_texture_pvrtc'
        );
    }

    /**
     * The WEBGL_compressed_texture_s3tc extension, or null if unsupported.
     *
     * @type {WEBGL_compressed_texture_s3tc|null}
     * @ignore
     */
    get extCompressedTextureS3TC() {
        return this.getExtension(
            'WEBGL_compressed_texture_s3tc',
            'WEBKIT_WEBGL_compressed_texture_s3tc'
        );
    }

    /**
     * The WEBGL_compressed_texture_s3tc_srgb extension, or null if unsupported.
     *
     * @type {WEBGL_compressed_texture_s3tc_srgb|null}
     * @ignore
     */
    get extCompressedTextureS3TC_SRGB() {
        return this.getExtension('WEBGL_compressed_texture_s3tc_srgb');
    }

    /**
     * The WEBGL_compressed_texture_atc extension, or null if unsupported. Untyped, as the DOM
     * library has no interface for it.
     *
     * @type {any}
     * @ignore
     */
    get extCompressedTextureATC() {
        return this.getExtension('WEBGL_compressed_texture_atc');
    }

    /**
     * The WEBGL_compressed_texture_astc extension, or null if unsupported.
     *
     * @type {WEBGL_compressed_texture_astc|null}
     * @ignore
     */
    get extCompressedTextureASTC() {
        return this.getExtension('WEBGL_compressed_texture_astc');
    }

    /**
     * The EXT_texture_compression_bptc extension, or null if unsupported.
     *
     * @type {EXT_texture_compression_bptc|null}
     * @ignore
     */
    get extTextureCompressionBPTC() {
        return this.getExtension('EXT_texture_compression_bptc');
    }

    /**
     * The disjoint timer query extension, or null if unsupported. Untyped, as the DOM library has
     * no interface for it.
     *
     * @type {any}
     * @ignore
     */
    get extDisjointTimerQuery() {
        // Note that Firefox exposes EXT_disjoint_timer_query under WebGL2 rather than
        // EXT_disjoint_timer_query_webgl2
        return this.getExtension('EXT_disjoint_timer_query_webgl2', 'EXT_disjoint_timer_query');
    }

    /**
     * True when the device was created as {@link DEVICETYPE_WEBGL2_BARE}, and so reports only the
     * extensions and capabilities available on almost all devices. A getter rather than a field,
     * as the extensions are initialized from the constructor of this class.
     *
     * @type {boolean}
     * @ignore
     */
    get bare() {
        return this.initOptions.deviceType === DEVICETYPE_WEBGL2_BARE;
    }

    /**
     * Initialize the extensions provided by the WebGL context. Only those the device needs from the
     * start are fetched here, see {@link WebglGraphicsDevice#getExtension}.
     *
     * @ignore
     */
    initializeExtensions() {
        const gl = this.gl;
        this.supportedExtensions = gl.getSupportedExtensions() ?? [];

        // the extensions of a lost context cannot be used with the restored one
        this._extensions = new Map();

        // a bare device only exposes the extensions available on almost all devices
        if (this.bare) {
            this.supportedExtensions = this.supportedExtensions.filter(name => bareExtensions.has(name));
        }

        const supports = name => this.supportedExtensions.includes(name);

        // In WebGL2 float texture renderability is dictated by the EXT_color_buffer_float extension
        this.extColorBufferFloat = this.getExtension('EXT_color_buffer_float');
        this.textureFloatRenderable = !!this.extColorBufferFloat;

        // R11F_G11F_B10F is color-renderable in WebGL2 only with EXT_color_buffer_float as well
        this.textureRG11B10Renderable = this.textureFloatRenderable;

        // Render to half float buffers support - either of these two extensions. The half float one
        // is only fetched without the other, which covers the same formats. iOS exposes it for half
        // precision render targets on WebGL2 from iOS v 14.5beta.
        this.textureHalfFloatRenderable =
            this.textureFloatRenderable || !!this.extColorBufferHalfFloat;

        this.extDebugRendererInfo = this.getExtension('WEBGL_debug_renderer_info');

        this.textureFloatFilterable = supports('OES_texture_float_linear');

        // blending into 32-bit float render targets requires this extension
        this.extFloatBlend = this.getExtension('EXT_float_blend');
        this.textureFloatBlendable = !!this.extFloatBlend;

        this.supportsDualSourceBlending = supports('WEBGL_blend_func_extended');
        this.supportsIndependentBlending = supports('OES_draw_buffers_indexed');
        this.supportsMultiDraw = supports('WEBGL_multi_draw');

        this.extTextureFilterAnisotropic = this.getExtension('EXT_texture_filter_anisotropic', 'WEBKIT_EXT_texture_filter_anisotropic');
        this.extProvokingVertex = this.getExtension('WEBGL_provoking_vertex');

        // Needed before the first shader is linked, so not fetched on first use: Chrome can only
        // test a shader for completion without blocking if this was enabled when the shader was
        // linked, and Safari does not compile shaders in parallel without it.
        this.extParallelShaderCompile = this.getExtension('KHR_parallel_shader_compile');

        // HTML-in-Canvas support (texElementSubImage2D, or texElementImage2D before Chrome 155).
        // Not an extension, so it needs hiding explicitly on a bare device.
        this.supportsHtmlTextures = !this.bare && (typeof gl.texElementSubImage2D === 'function' ||
            typeof gl.texElementImage2D === 'function');
    }

    /**
     * Query the capabilities of the WebGL context.
     *
     * @ignore
     */
    initializeCapabilities() {
        const gl = this.gl;
        let ext;

        const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '';

        this.maxPrecision = this.precision = this.getPrecision();

        // Query parameter values from the WebGL context
        this.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
        this.maxCubeMapSize = gl.getParameter(gl.MAX_CUBE_MAP_TEXTURE_SIZE);
        this.maxRenderBufferSize = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE);
        this.maxTextures = gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS);
        this.maxCombinedTextures = gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS);
        this.maxVertexTextures = gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS);
        this.vertexUniformsCount = gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS);
        this.fragmentUniformsCount = gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS);
        this.maxColorAttachments = gl.getParameter(gl.MAX_COLOR_ATTACHMENTS);
        this.maxVolumeSize = gl.getParameter(gl.MAX_3D_TEXTURE_SIZE);

        ext = this.extDebugRendererInfo;
        this.unmaskedRenderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '';
        this.unmaskedVendor = ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : '';

        // Mali-G52 has rendering issues with GPU particles including
        // SM-A225M, M2003J15SC and KFRAWI (Amazon Fire HD 8 2022)
        const maliRendererRegex = /\bMali-G52+/;

        // Samsung devices with Exynos (ARM) either crash or render incorrectly when using GPU for particles. See:
        // https://github.com/playcanvas/engine/issues/3967
        // https://github.com/playcanvas/engine/issues/3415
        // https://github.com/playcanvas/engine/issues/4514
        // Example UA matches: Starting 'SM' and any combination of letters or numbers:
        // Mozilla/5.0 (Linux, Android 12; SM-G970F Build/SP1A.210812.016; wv)
        const samsungModelRegex = /SM-[a-zA-Z0-9]+/;
        this.supportsGpuParticles = !(this.unmaskedVendor === 'ARM' && userAgent.match(samsungModelRegex)) &&
            !(this.unmaskedRenderer.match(maliRendererRegex));

        ext = this.extTextureFilterAnisotropic;
        this.maxAnisotropy = ext ? gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT) : 1;

        const antialiasSupported = !this.forceDisableMultisampling;
        this.maxSamples = antialiasSupported ? gl.getParameter(gl.MAX_SAMPLES) : 1;

        // some devices incorrectly report max samples larger than 4
        this.maxSamples = Math.min(this.maxSamples, 4);

        // a bare device reports no more than the least capable devices do
        if (this.bare) {
            for (const name in bareCapabilities) {
                this[name] = Math.min(this[name], bareCapabilities[name]);
            }
        }

        // we handle anti-aliasing internally by allocating multi-sampled backbuffer
        this.samples = antialiasSupported && this.backBufferAntialias ? this.maxSamples : 1;

        // Don't allow area lights on old android devices, they often fail to compile the shader, run it incorrectly or are very slow.
        this.supportsAreaLights = !platform.android;

        // Also do not allow them when we only have small number of texture units
        if (this.maxTextures <= 8) {
            this.supportsAreaLights = false;
        }

        this.initCapsDefines();
    }

    /**
     * Set the initial render state on the WebGL context.
     *
     * @ignore
     */
    initializeRenderState() {
        super.initializeRenderState();

        const gl = this.gl;

        // Initialize render state to a known start state

        // The extension is exposed when the first-vertex convention is more efficient.
        const ext = this.extProvokingVertex;
        if (ext) {
            ext.provokingVertexWEBGL(ext.FIRST_VERTEX_CONVENTION_WEBGL);
        }

        // default blend state
        gl.disable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ZERO);
        gl.blendEquation(gl.FUNC_ADD);
        gl.colorMask(true, true, true, true);

        gl.blendColor(0, 0, 0, 0);

        gl.enable(gl.CULL_FACE);

        this.cullFace = gl.BACK;
        gl.cullFace(gl.BACK);

        // default depth state
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LEQUAL);
        gl.depthMask(true);

        this.stencil = false;
        gl.disable(gl.STENCIL_TEST);

        this.stencilFuncFront = this.stencilFuncBack = FUNC_ALWAYS;
        this.stencilRefFront = this.stencilRefBack = 0;
        this.stencilMaskFront = this.stencilMaskBack = 0xFF;
        gl.stencilFunc(gl.ALWAYS, 0, 0xFF);

        this.stencilFailFront = this.stencilFailBack = STENCILOP_KEEP;
        this.stencilZfailFront = this.stencilZfailBack = STENCILOP_KEEP;
        this.stencilZpassFront = this.stencilZpassBack = STENCILOP_KEEP;
        this.stencilWriteMaskFront = 0xFF;
        this.stencilWriteMaskBack = 0xFF;
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
        gl.stencilMask(0xFF);

        this.alphaToCoverage = false;
        this.raster = true;
        gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
        gl.disable(gl.RASTERIZER_DISCARD);

        this.depthBiasEnabled = false;
        gl.disable(gl.POLYGON_OFFSET_FILL);

        this.clearDepth = 1;
        gl.clearDepth(1);

        this.clearColor = new Color(0, 0, 0, 0);
        gl.clearColor(0, 0, 0, 0);

        this.clearStencil = 0;
        gl.clearStencil(0);

        gl.hint(gl.FRAGMENT_SHADER_DERIVATIVE_HINT, gl.NICEST);

        gl.enable(gl.SCISSOR_TEST);

        this.textureUnit = 0;
        gl.activeTexture(gl.TEXTURE0);

        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);

        this.unpackFlipY = false;
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

        this.unpackPremultiplyAlpha = false;
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

        this.unpackAlignment = 1;
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    }

    initTextureUnits(count = 16) {
        this.textureUnits = [];
        for (let i = 0; i < count; i++) {
            this.textureUnits.push([null, null, null, null]);
        }
    }

    initializeContextCaches() {
        super.initializeContextCaches();

        this.boundVao = null;
        this.activeFramebuffer = null;
        this.feedback = null;

        /** @type {VertexBuffer[]|null} */
        this.transformFeedbackBuffers = null;

        this.textureUnit = 0;
        this.initTextureUnits(this.maxCombinedTextures);
    }

    /** @ignore */
    isContextLost() {
        return super.isContextLost() || (this.gl?.isContextLost() ?? true);
    }

    /**
     * Called when the WebGL context was lost. It releases all context related resources.
     *
     * @ignore
     */
    loseContext() {

        super.loseContext();

        // The pixel buffers these copies would read went with the context, and rendering stops
        // while it is lost, so nothing is coming to run them. Failed rather than settled, so a read
        // cannot come back holding whatever its destination was last filled with - a caller reusing
        // a buffer between reads would have no way to tell that from a fresh result.
        for (const copy of [...this._readbackCopies]) {
            copy.fail();
        }

        // release shaders
        for (const shader of this.shaders) {
            shader.loseContext();
        }

        // release dynamic uniform buffers (their GL buffers are gone with the context)
        this.dynamicBuffers.loseContext();

        this._mipmapRenderer?.loseContext();

        this.fire('devicelost');
    }

    /**
     * Called when the WebGL context is restored. It reinitializes all context related resources.
     *
     * @ignore
     */
    restoreContext() {

        this.initializeExtensions();
        this.initializeCapabilities();

        super.restoreContext();

        // Recompile all shaders
        for (const shader of this.shaders) {
            shader.restoreContext();
        }

        // Restore the supplied framebuffer before callbacks or update-time rendering (such as
        // transform feedback) can use the backbuffer, without waiting for frameStart.
        this.updateBackbuffer();

        this.fire('devicerestored');
    }

    /**
     * Set the active rectangle for rendering on the specified device.
     *
     * @param {number} x - The pixel space x-coordinate of the bottom left corner of the viewport.
     * @param {number} y - The pixel space y-coordinate of the bottom left corner of the viewport.
     * @param {number} w - The width of the viewport in pixels.
     * @param {number} h - The height of the viewport in pixels.
     */
    setViewport(x, y, w, h) {
        // the warm-up of a precompile renders a single pixel, see startPrecompilePass
        if (this.precompileWarmup) {
            x = 0;
            y = 0;
            w = 1;
            h = 1;
        }
        if ((this.vx !== x) || (this.vy !== y) || (this.vw !== w) || (this.vh !== h)) {
            this.gl.viewport(x, y, w, h);
            this.vx = x;
            this.vy = y;
            this.vw = w;
            this.vh = h;
        }
    }

    /**
     * Set the active scissor rectangle on the specified device.
     *
     * @param {number} x - The pixel space x-coordinate of the bottom left corner of the scissor rectangle.
     * @param {number} y - The pixel space y-coordinate of the bottom left corner of the scissor rectangle.
     * @param {number} w - The width of the scissor rectangle in pixels.
     * @param {number} h - The height of the scissor rectangle in pixels.
     */
    setScissor(x, y, w, h) {
        // the warm-up of a precompile renders a single pixel, see startPrecompilePass
        if (this.precompileWarmup) {
            x = 0;
            y = 0;
            w = 1;
            h = 1;
        }
        if ((this.sx !== x) || (this.sy !== y) || (this.sw !== w) || (this.sh !== h)) {
            this.gl.scissor(x, y, w, h);
            this.sx = x;
            this.sy = y;
            this.sw = w;
            this.sh = h;
        }
    }

    /**
     * Binds the specified framebuffer object.
     *
     * @param {WebGLFramebuffer | null} fb - The framebuffer to bind.
     * @ignore
     */
    setFramebuffer(fb) {
        if (this.activeFramebuffer !== fb) {
            const gl = this.gl;
            gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
            this.activeFramebuffer = fb;
        }
    }

    /**
     * Resolve multisampled color into the WebXR session framebuffer by first blitting MSAA into
     * an internal scratch texture, then copying that texture into the XR FBO with a single
     * fullscreen textured quad. Used on visionOS / Apple Vision Pro where direct
     * `blitFramebuffer` into the XR opaque framebuffer does not produce correct results.
     *
     * @param {WebGLFramebuffer} msaaReadFbo - Multisampled source framebuffer.
     * @param {WebGLFramebuffer} xrDrawFbo - XR base layer framebuffer.
     * @param {number} width - Full SBS framebuffer width in pixels.
     * @param {number} height - Framebuffer height in pixels.
     * @ignore
     */
    resolveMsaaColorToXrFramebufferViaQuads(msaaReadFbo, xrDrawFbo, width, height) {
        this._xrMsaaCopy ??= new WebglXrMsaaCopy(this);
        this._xrMsaaCopy.copy(msaaReadFbo, xrDrawFbo, width, height);
    }

    /**
     * Copies source render target into destination render target. Mostly used by post-effects.
     *
     * @param {RenderTarget} [source] - The source render target. Defaults to frame buffer.
     * @param {RenderTarget} [dest] - The destination render target. Defaults to frame buffer.
     * @param {boolean} [color] - If true, will copy the color buffer. Defaults to false.
     * @param {boolean} [depth] - If true, will copy the depth buffer. Defaults to false.
     * @returns {boolean} True if the copy was successful, false otherwise.
     */
    copyRenderTarget(source, dest, color, depth) {
        const gl = this.gl;

        // if copying from the backbuffer
        if (source === this.backBuffer) {
            source = null;
        }

        if (color) {
            if (!dest) {
                // copying to backbuffer
                if (!source._colorBuffer) {
                    Debug.error('Can\'t copy empty color buffer to backbuffer');
                    return false;
                }
            } else if (source) {
                // copying to render target
                if (!source._colorBuffer || !dest._colorBuffer) {
                    Debug.error('Can\'t copy color buffer, because one of the render targets doesn\'t have it');
                    return false;
                }
                if (source._colorBuffer._format !== dest._colorBuffer._format) {
                    Debug.error('Can\'t copy render targets of different color formats');
                    return false;
                }
            }
        }
        if (depth && source) {
            if (!source._depth) {   // when depth is automatic, we cannot test the buffer nor its format
                if (!source._depthBuffer || !dest._depthBuffer) {
                    Debug.error('Can\'t copy depth buffer, because one of the render targets doesn\'t have it');
                    return false;
                }
                if (source._depthBuffer._format !== dest._depthBuffer._format) {
                    Debug.error('Can\'t copy render targets of different depth formats');
                    return false;
                }
            }
        }

        DebugGraphics.pushGpuMarker(this, 'COPY-RT');

        const prevRt = this.renderTarget;
        this.renderTarget = dest;
        this.updateBegin();

        // copy from single sampled framebuffer
        const src = source ? source.impl._glFrameBuffer : this.backBuffer?.impl._glFrameBuffer;
        const dst = dest ? dest.impl._glFrameBuffer : this.backBuffer?.impl._glFrameBuffer;

        Debug.assert(src !== dst, 'Source and destination framebuffers must be different when blitting.');

        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, src);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dst);
        const w = source ? source.width : dest ? dest.width : this.width;
        const h = source ? source.height : dest ? dest.height : this.height;

        gl.blitFramebuffer(0, 0, w, h,
            0, 0, w, h,
            (color ? gl.COLOR_BUFFER_BIT : 0) | (depth ? gl.DEPTH_BUFFER_BIT : 0),
            gl.NEAREST);

        // TODO: not sure we need to restore the prev target, as this only should run in-between render passes
        this.renderTarget = prevRt;
        gl.bindFramebuffer(gl.FRAMEBUFFER, prevRt ? prevRt.impl._glFrameBuffer : null);

        DebugGraphics.popGpuMarker(this);

        return true;
    }

    /**
     * Copies a region of a source texture into a destination texture. The destination is written
     * via `copyTexSubImage2D` as a bound texture, so only the source needs a framebuffer. This is
     * the WebGL texture-copy primitive used by {@link Texture#copy}.
     *
     * @param {Texture} source - The source texture.
     * @param {Texture} dest - The destination texture.
     * @param {object} [options] - The copy options (see {@link Texture#copy}).
     * @returns {boolean} True if the copy was successful.
     * @ignore
     */
    copyTextureToTexture(source, dest, options = {}) {
        const gl = this.gl;

        const sourceMipLevel = options.sourceMipLevel ?? 0;
        const destMipLevel = options.destMipLevel ?? 0;

        // the cubemap face or array layer, or the depth slices of volume textures - a single slice,
        // or all slices of the source mip level
        const layer = source.volume ? (options.slice ?? 0) : (options.layer ?? options.face ?? 0);
        const layerCount = source.volume && options.slice === undefined ? TextureUtils.calcLevelDimension(source.depth, sourceMipLevel) : 1;

        const sx = options.sourceX ?? 0;
        const sy = options.sourceY ?? 0;
        const dx = options.destX ?? 0;
        const dy = options.destY ?? 0;
        const w = options.width ?? Math.max(1, source.width >> sourceMipLevel);
        const h = options.height ?? Math.max(1, source.height >> sourceMipLevel);

        DebugGraphics.pushGpuMarker(this, 'COPY-TEX');

        // wrap the source in a render target so it can be read from a framebuffer (mip level and
        // face / layer are selected by the render target). Reuse a caller-supplied one if provided, as an
        // optimization for high-frequency copies.
        const sourceRenderTarget = options.sourceRenderTarget ?? new RenderTarget({
            name: 'TextureCopySource',
            colorBuffer: source,
            depth: false,
            layer: layer,
            mipLevel: sourceMipLevel
        });

        const prevRt = this.renderTarget;

        this.setRenderTarget(sourceRenderTarget);
        this.initRenderTarget(sourceRenderTarget);
        this.setFramebuffer(sourceRenderTarget.impl._glFrameBuffer);

        // ensure the destination texture is created / uploaded and bound on a texture unit
        this.setTexture(dest, 0);

        // copy the source framebuffer region into the bound destination texture - into a layer of
        // a texture array, the depth slices of a volume texture, a cubemap face, or a 2D texture
        if (dest.volume) {

            // each depth slice of the source is attached to the framebuffer in turn, and the first
            // one is attached back after, for a render target the caller reuses
            for (let i = 0; i < layerCount; i++) {
                if (i > 0) {
                    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, source.impl._glTexture, sourceMipLevel, layer + i);
                }
                gl.copyTexSubImage3D(gl.TEXTURE_3D, destMipLevel, dx, dy, layer + i, sx, sy, w, h);
            }
            if (layerCount > 1) {
                gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, source.impl._glTexture, sourceMipLevel, layer);
            }
        } else if (dest.array) {
            gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, destMipLevel, dx, dy, layer, sx, sy, w, h);
        } else {
            const destTarget = dest.cubemap ? gl.TEXTURE_CUBE_MAP_POSITIVE_X + layer : gl.TEXTURE_2D;
            gl.copyTexSubImage2D(destTarget, destMipLevel, dx, dy, sx, sy, w, h);
        }

        // destroy the temporary render target if we created it
        if (!options.sourceRenderTarget) {
            sourceRenderTarget.destroy();
        }

        // restore the previous render target binding
        this.setRenderTarget(prevRt);
        this.setFramebuffer(prevRt ? prevRt.impl._glFrameBuffer : this.backBuffer?.impl._glFrameBuffer);

        DebugGraphics.popGpuMarker(this);

        return true;
    }

    startPrecompilePass(renderTarget) {
        Debug.assert(!this.insideRenderPass, 'A precompile pass cannot be started inside a render pass.');

        // the pass renders to a small render target of its own with the same formats, so that
        // nothing renders visibly. The exception is the warm-up of the back buffer, whose actual
        // format the browser does not expose: it renders to the back buffer itself, right before the
        // frame renders over it, as the warm-up runs in the same frame, and the browser only
        // presents the back buffer once the frame ends
        const target = renderTarget ?? this.backBuffer;
        const toBackBuffer = this.precompileWarmup && target === this.backBuffer;
        this.renderTarget = toBackBuffer ? target : this.getPrecompileRenderTarget(target);
        this.updateBegin();

        // during the warm-up, setViewport and setScissor keep the rendering to a single pixel, which
        // is all a draw needs to set up its state, and which limits the warm-up of the back buffer
        // to a pixel
        this.setViewport(0, 0, 1, 1);
        this.setScissor(0, 0, 1, 1);

        // a shader compiles when it is created, and the draws are skipped, see setShader, as they
        // would only wait for it. Once compiled, the warm-up draws them, as the browser may complete
        // the compilation only at the first draw - ANGLE on Metal creates the pipeline state, which
        // runs the final compilation, at the first draw with each combination of the state
        this.shader = null;
        this.insideRenderPass = true;
        this._precompilePass = !this.precompileWarmup;
    }

    /**
     * Returns a small render target with the same formats of the attachments and the same number
     * of samples as a render target, as they take part in the pipeline state of a draw, see
     * {@link WebglGraphicsDevice#startPrecompilePass}. For the back buffer, which is only used for
     * this while nothing draws, the format is the one reported for it.
     *
     * @param {RenderTarget} target - The render target.
     * @returns {RenderTarget} The render target to precompile with.
     * @private
     */
    getPrecompileRenderTarget(target) {
        const colorFormats = target === this.backBuffer ? [this.backBufferFormat] :
            (target._colorBuffers?.map(colorBuffer => colorBuffer.format) ?? []);
        const depthFormat = target.depthBuffer?.format;
        const { depth, stencil, samples } = target;
        const key = `${colorFormats.join(',')}|${depthFormat ?? (depth ? (stencil ? 'depthstencil' : 'depth') : 'none')}|${samples}`;

        let rt = this._precompileRenderTargets.get(key);
        if (!rt) {
            const createTexture = format => new Texture(this, {
                name: 'PrecompileTarget',
                width: 1,
                height: 1,
                format,
                mipmaps: false
            });
            rt = new RenderTarget({
                name: 'PrecompileTarget',
                graphicsDevice: this,
                colorBuffers: colorFormats.length > 0 ? colorFormats.map(createTexture) : undefined,
                depthBuffer: depthFormat !== undefined ? createTexture(depthFormat) : undefined,
                depth: depthFormat === undefined && depth,
                stencil: depthFormat === undefined && stencil,
                samples
            });
            this._precompileRenderTargets.set(key, rt);
        }
        return rt;
    }

    endPrecompilePass() {
        this.unbindVertexArray();
        this.renderTarget = null;
        this.shader = null;
        this.insideRenderPass = false;
        this._precompilePass = false;
    }

    getPrecompilePendingCount() {

        // the shaders start compiling and linking when they are created, and are pending until
        // linked. Without the parallel shader compile extension a shader cannot be tested for
        // completion and is not pending, and the first draw using it waits for it
        let count = 0;
        const shaders = this.shaders;
        for (let i = 0; i < shaders.length; i++) {
            const shader = shaders[i];
            if (!shader.ready && !shader.failed && shader.impl?.glProgram && !shader.impl.isLinked(this)) {
                count++;
            }
        }
        return count;
    }

    frameStart() {
        super.frameStart();

        // pixel buffer copies run here, ahead of the rendering this frame queues for them to wait
        // on - though after whatever the update phase issued, this being the start of the render
        if (this._readbackCopies.size > 0) {
            for (const copy of [...this._readbackCopies]) {
                copy.run();
            }
        }

        this.updateBackbuffer();

        this.gpuProfiler.frameStart();
    }

    frameEnd() {
        super.frameEnd();
        this.gpuProfiler.frameEnd();
        this.gpuProfiler.request();

        // recycle dynamic uniform buffers used this frame back to the free pool
        this.dynamicBuffers.onFrameEnd();
    }

    /**
     * Start a render pass.
     *
     * @param {RenderPass} renderPass - The render pass to start.
     * @ignore
     */
    startRenderPass(renderPass) {

        // set up render target
        const rt = renderPass.renderTarget ?? this.backBuffer;
        this.renderTarget = rt;
        Debug.assert(rt);

        DebugGraphics.pushGpuMarker(this, `Pass:${renderPass.name} RT:${rt.name}`);
        DebugGraphics.pushGpuMarker(this, 'START-PASS');

        this.updateBegin();

        // the pass always start using full size of the target
        const { width, height } = rt;
        this.setViewport(0, 0, width, height);
        this.setScissor(0, 0, width, height);

        // set up the clear of the depth and stencil, which are shared by all color attachments
        const depthStencilOps = renderPass.depthStencilOps;
        let clearFlags = 0;

        if (depthStencilOps.clearDepth) {
            clearFlags |= CLEARFLAG_DEPTH;
            _clearOptions.depth = depthStencilOps.clearDepthValue;
        }

        if (depthStencilOps.clearStencil) {
            clearFlags |= CLEARFLAG_STENCIL;
            _clearOptions.stencil = depthStencilOps.clearStencilValue;
        }

        // A single color attachment of a float / normalized format is cleared by the same clear
        // call. Integer formats cannot be cleared by gl.clear (the results are undefined), and use
        // the per-attachment path below instead.
        const colorBufferCount = rt._colorBuffers?.length ?? 0;
        const colorOps = renderPass.colorOps;
        const useClearBuffers = colorBufferCount > 1 ||
            (colorBufferCount === 1 && isIntegerPixelFormat(rt._colorBuffers[0].format));
        if (!useClearBuffers && colorOps?.clear) {
            clearFlags |= CLEARFLAG_COLOR;
            const { clearValue } = colorOps;
            const color = _clearOptions.color;
            color[0] = clearValue.r;
            color[1] = clearValue.g;
            color[2] = clearValue.b;
            color[3] = clearValue.a;
        }

        if (clearFlags !== 0) {
            _clearOptions.flags = clearFlags;
            this.clear(_clearOptions);
        }

        // The remaining color attachments are cleared individually using clearBuffer functions,
        // as the non-indexed gl.clear applies a single clear color to all draw buffers, and does
        // not support integer formats. This applies their own clear colors, uses the clearBuffer
        // function matching the format class of each attachment, and preserves the content of the
        // attachments which do not clear. Note that the clearBuffer functions are affected by the
        // color write masks, including the per-attachment ones, and so these are reset first.
        if (useClearBuffers) {
            const gl = this.gl;
            const { colorArrayOps } = renderPass;

            // integer formats require the clear value components to be integers representable in
            // the format, as they would otherwise be silently truncated by the typed array
            Debug.call(() => validateClearValues(renderPass));

            let writeMasksReset = false;
            for (let i = 0; i < colorBufferCount; i++) {
                const colorOps = colorArrayOps[i];
                if (colorOps?.clear) {

                    if (!writeMasksReset) {
                        this.setBlendState(BlendState.NOBLEND);
                        writeMasksReset = true;
                    }

                    const { clearValue } = colorOps;
                    const formatInfo = pixelFormatInfo.get(rt._colorBuffers[i].format);
                    const clearValueArray = formatInfo?.isUint ? _attachmentClearValueUint :
                        (formatInfo?.isInt ? _attachmentClearValueInt : _attachmentClearValue);
                    clearValueArray[0] = clearValue.r;
                    clearValueArray[1] = clearValue.g;
                    clearValueArray[2] = clearValue.b;
                    clearValueArray[3] = clearValue.a;

                    if (formatInfo?.isUint) {
                        gl.clearBufferuiv(gl.COLOR, i, clearValueArray);
                    } else if (formatInfo?.isInt) {
                        gl.clearBufferiv(gl.COLOR, i, clearValueArray);
                    } else {
                        gl.clearBufferfv(gl.COLOR, i, clearValueArray);
                    }
                }
            }
        }

        Debug.call(() => {
            if (this.insideRenderPass) {
                Debug.errorOnce('RenderPass cannot be started while inside another render pass.');
            }
        });
        this.insideRenderPass = true;

        DebugGraphics.popGpuMarker(this);
    }

    /**
     * End a render pass.
     *
     * @param {RenderPass} renderPass - The render pass to end.
     * @ignore
     */
    endRenderPass(renderPass) {

        DebugGraphics.pushGpuMarker(this, 'END-PASS');

        this.unbindVertexArray();

        const target = this.renderTarget;
        const colorBufferCount = renderPass.colorArrayOps.length;
        if (target) {

            // invalidate buffers to stop them being written to on tiled architectures
            invalidateAttachments.length = 0;
            const gl = this.gl;

            // color buffers
            for (let i = 0; i < colorBufferCount; i++) {
                const colorOps = renderPass.colorArrayOps[i];

                // invalidate color only if we don't need to resolve it
                if (!(colorOps.store || colorOps.resolve)) {
                    invalidateAttachments.push(gl.COLOR_ATTACHMENT0 + i);
                }
            }

            // we cannot invalidate depth/stencil buffers of the backbuffer
            if (target !== this.backBuffer) {
                if (!renderPass.depthStencilOps.storeDepth) {
                    invalidateAttachments.push(gl.DEPTH_ATTACHMENT);
                }
                if (!renderPass.depthStencilOps.storeStencil) {
                    invalidateAttachments.push(gl.STENCIL_ATTACHMENT);
                }
            }

            if (invalidateAttachments.length > 0) {

                // invalidate the whole buffer
                // TODO: we could handle viewport invalidation as well
                if (renderPass.fullSizeClearRect) {
                    gl.invalidateFramebuffer(gl.DRAW_FRAMEBUFFER, invalidateAttachments);
                }
            }

            // resolve the color buffer (this resolves all MRT color buffers at once)
            if (colorBufferCount && renderPass.colorOps?.resolve) {
                if (renderPass.samples > 1 && target.autoResolve) {
                    target.resolve(true, false);
                }
            }

            // resolve depth/stencil buffer
            if (target.depthBuffer && renderPass.depthStencilOps.resolveDepth) {
                if (renderPass.samples > 1 && target.autoResolve) {
                    target.resolve(false, true);
                }
            }

            // generate mipmaps
            for (let i = 0; i < colorBufferCount; i++) {
                const colorOps = renderPass.colorArrayOps[i];
                if (colorOps.genMipmaps) {
                    const colorBuffer = target._colorBuffers[i];
                    if (colorBuffer && colorBuffer.impl._glTexture && colorBuffer.mipmaps) {

                        DebugGraphics.pushGpuMarker(this, `MIPS${i}`);

                        // TODO: this regenerates the mipmaps of all cubemap faces / array layers,
                        // not only the one rendered to (#9688)
                        this.generateMipmaps(colorBuffer);

                        DebugGraphics.popGpuMarker(this);
                    }
                }
            }
        }

        this.insideRenderPass = false;

        DebugGraphics.popGpuMarker(this);
        DebugGraphics.popGpuMarker(this);   // pop the pass-start marker
    }

    set defaultFramebuffer(value) {
        if (this._defaultFramebuffer !== value) {
            this._defaultFramebuffer = value;
            this._defaultFramebufferChanged = true;
        }
    }

    get defaultFramebuffer() {
        return this._defaultFramebuffer;
    }

    /**
     * Marks the beginning of a block of rendering. Internally, this function binds the render
     * target currently set on the device. This function should be matched with a call to
     * {@link GraphicsDevice#updateEnd}. Calls to {@link GraphicsDevice#updateBegin} and
     * {@link GraphicsDevice#updateEnd} must not be nested.
     *
     * @ignore
     */
    updateBegin() {
        DebugGraphics.pushGpuMarker(this, 'UPDATE-BEGIN');

        this.boundVao = null;

        // Set the render target
        const target = this.renderTarget ?? this.backBuffer;
        Debug.assert(target);

        // Initialize the framebuffer
        const targetImpl = target.impl;
        if (!targetImpl.initialized) {
            this.initRenderTarget(target);
        }

        // Bind the framebuffer
        this.setFramebuffer(targetImpl._glFrameBuffer);

        DebugGraphics.popGpuMarker(this);
    }

    /**
     * Marks the end of a block of rendering. This function should be called after a matching call
     * to {@link GraphicsDevice#updateBegin}. Calls to {@link GraphicsDevice#updateBegin} and
     * {@link GraphicsDevice#updateEnd} must not be nested.
     *
     * @ignore
     */
    updateEnd() {

        DebugGraphics.pushGpuMarker(this, 'UPDATE-END');

        this.unbindVertexArray();

        // Unset the render target
        const target = this.renderTarget;
        if (target && target !== this.backBuffer) {
            // Resolve MSAA if needed
            if (target._samples > 1 && target.autoResolve) {
                target.resolve();
            }

            // If the active render target is auto-mipmapped, generate its mip chain
            const colorBuffer = target._colorBuffer;
            if (colorBuffer && colorBuffer.impl._glTexture && colorBuffer.mipmaps) {
                // TODO: this regenerates the mipmaps of all cubemap faces / array layers, not only
                // the one rendered to (#9688)
                this.generateMipmaps(colorBuffer);
            }
        }

        DebugGraphics.popGpuMarker(this);
    }

    /**
     * Generates the mipmaps of a texture from its top level, with the filter the texture specifies
     * by {@link Texture#mipmapFilter}. WebGL's own mipmap generation is used for the box filter,
     * and for the textures the Gaussian filter does not apply to.
     *
     * @param {Texture} texture - The texture.
     * @ignore
     */
    generateMipmaps(texture) {

        // Generating mipmaps requires a filterable format. The parameters of the texture, which
        // fetch the extension as well, can still be pending here.
        const float32 = float32Formats.has(texture.format);
        if (float32) {
            this.getExtension('OES_texture_float_linear');
        }

        if (texture.mipmapFilter === MIPMAPFILTER_GAUSSIAN && !texture.cubemap && !texture.array && !texture.volume &&
            (this.textureFloatFilterable || !float32)) {
            this._mipmapRenderer ??= new WebglMipmapRenderer(this);
            this._mipmapRenderer.generate(texture);
        } else {
            this.activeTexture(this.maxCombinedTextures - 1);
            this.bindTexture(texture);
            this.gl.generateMipmap(texture.impl._glTarget);
        }
    }

    /**
     * Updates a texture's vertical flip.
     *
     * @param {boolean} flipY - True to flip the texture vertically.
     * @ignore
     */
    setUnpackFlipY(flipY) {
        if (this.unpackFlipY !== flipY) {
            this.unpackFlipY = flipY;

            // Note: the WebGL spec states that UNPACK_FLIP_Y_WEBGL only affects
            // texImage2D and texSubImage2D, not compressedTexImage2D
            const gl = this.gl;
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flipY);
        }
    }

    /**
     * Updates a texture to have its RGB channels premultiplied by its alpha channel or not.
     *
     * @param {boolean} premultiplyAlpha - True to premultiply the alpha channel against the RGB
     * channels.
     * @ignore
     */
    setUnpackPremultiplyAlpha(premultiplyAlpha) {
        if (this.unpackPremultiplyAlpha !== premultiplyAlpha) {
            this.unpackPremultiplyAlpha = premultiplyAlpha;

            // Note: the WebGL spec states that UNPACK_PREMULTIPLY_ALPHA_WEBGL only affects
            // texImage2D and texSubImage2D, not compressedTexImage2D
            const gl = this.gl;
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiplyAlpha);
        }
    }

    /**
     * Sets the byte alignment for unpacking pixel data during texture uploads.
     *
     * @param {number} alignment - The alignment in bytes. Must be 1, 2, 4, or 8.
     * @ignore
     */
    setUnpackAlignment(alignment) {
        if (this.unpackAlignment !== alignment) {
            this.unpackAlignment = alignment;
            this.gl.pixelStorei(this.gl.UNPACK_ALIGNMENT, alignment);
        }
    }

    /**
     * Activate the specified texture unit.
     *
     * @param {number} textureUnit - The texture unit to activate.
     * @ignore
     */
    activeTexture(textureUnit) {
        if (this.textureUnit !== textureUnit) {
            this.gl.activeTexture(this.gl.TEXTURE0 + textureUnit);
            this.textureUnit = textureUnit;
        }
    }

    /**
     * If the texture is not already bound on the currently active texture unit, bind it.
     *
     * @param {Texture} texture - The texture to bind.
     * @ignore
     */
    bindTexture(texture) {
        const impl = texture.impl;
        const textureTarget = impl._glTarget;
        const textureObject = impl._glTexture;
        const textureUnit = this.textureUnit;
        const slot = this.targetToSlot[textureTarget];
        if (this.textureUnits[textureUnit][slot] !== textureObject) {
            this.gl.bindTexture(textureTarget, textureObject);
            this.textureUnits[textureUnit][slot] = textureObject;
        }
    }

    /**
     * If the texture is not bound on the specified texture unit, active the texture unit and bind
     * the texture to it.
     *
     * @param {Texture} texture - The texture to bind.
     * @param {number} textureUnit - The texture unit to activate and bind the texture to.
     * @ignore
     */
    bindTextureOnUnit(texture, textureUnit) {
        const impl = texture.impl;
        const textureTarget = impl._glTarget;
        const textureObject = impl._glTexture;
        const slot = this.targetToSlot[textureTarget];
        if (this.textureUnits[textureUnit][slot] !== textureObject) {
            this.activeTexture(textureUnit);
            this.gl.bindTexture(textureTarget, textureObject);
            this.textureUnits[textureUnit][slot] = textureObject;
        }
    }

    /**
     * Update the texture parameters for a given texture if they have changed.
     *
     * @param {Texture} texture - The texture to update.
     * @ignore
     */
    setTextureParameters(texture) {
        const gl = this.gl;
        const flags = texture.impl.dirtyParameterFlags;
        const target = texture.impl._glTarget;
        let filterable = false;

        if (flags & TEXPROPERTY_MIN_FILTER) {
            let filter = texture._minFilter;
            if (!texture._mipmaps || (texture._compressed && texture._levels.length === 1)) {
                if (filter === FILTER_NEAREST_MIPMAP_NEAREST || filter === FILTER_NEAREST_MIPMAP_LINEAR) {
                    filter = FILTER_NEAREST;
                } else if (filter === FILTER_LINEAR_MIPMAP_NEAREST || filter === FILTER_LINEAR_MIPMAP_LINEAR) {
                    filter = FILTER_LINEAR;
                }
            }
            gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, this.glFilter[filter]);

            // generating mipmaps requires a filterable format, whatever the filter
            filterable = filter !== FILTER_NEAREST || texture._mipmaps;
        }
        if (flags & TEXPROPERTY_MAG_FILTER) {
            gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, this.glFilter[texture._magFilter]);
            filterable ||= texture._magFilter !== FILTER_NEAREST;
        }
        if (filterable && isFloat32PixelFormat(texture._format)) {
            this.getExtension('OES_texture_float_linear');
        }
        if (flags & TEXPROPERTY_ADDRESS_U) {
            gl.texParameteri(target, gl.TEXTURE_WRAP_S, this.glAddress[texture._addressU]);
        }
        if (flags & TEXPROPERTY_ADDRESS_V) {
            gl.texParameteri(target, gl.TEXTURE_WRAP_T, this.glAddress[texture._addressV]);
        }
        if (flags & TEXPROPERTY_ADDRESS_W) {
            gl.texParameteri(target, gl.TEXTURE_WRAP_R, this.glAddress[texture._addressW]);
        }
        if (flags & TEXPROPERTY_COMPARE_ON_READ) {
            gl.texParameteri(target, gl.TEXTURE_COMPARE_MODE, texture._compareOnRead ? gl.COMPARE_REF_TO_TEXTURE : gl.NONE);
        }
        if (flags & TEXPROPERTY_COMPARE_FUNC) {
            gl.texParameteri(target, gl.TEXTURE_COMPARE_FUNC, this.glComparison[texture._compareFunc]);
        }
        if (flags & TEXPROPERTY_ANISOTROPY) {
            const ext = this.extTextureFilterAnisotropic;
            if (ext) {
                gl.texParameterf(target, ext.TEXTURE_MAX_ANISOTROPY_EXT, math.clamp(Math.round(texture._anisotropy), 1, this.maxAnisotropy));
            }
        }
    }

    /**
     * Sets the specified texture on the specified texture unit.
     *
     * @param {Texture} texture - The texture to set.
     * @param {number} textureUnit - The texture unit to set the texture on.
     * @ignore
     */
    setTexture(texture, textureUnit) {

        const impl = texture.impl;
        if (!impl._glTexture) {
            impl.initialize(this, texture);
        }

        if (impl.dirtyParameterFlags > 0 || texture._needsUpload || texture._needsMipmapsUpload) {

            // Ensure the specified texture unit is active
            this.activeTexture(textureUnit);

            // Ensure the texture is bound on correct target of the specified texture unit
            this.bindTexture(texture);

            if (impl.dirtyParameterFlags) {
                this.setTextureParameters(texture);
                impl.dirtyParameterFlags = 0;
            }

            if (texture._needsUpload || texture._needsMipmapsUpload) {
                impl.upload(this, texture);
                texture._needsUpload = false;
                texture._needsMipmapsUpload = false;
            }
        } else {
            // Ensure the texture is currently bound to the correct target on the specified texture unit.
            // If the texture is already bound to the correct target on the specified unit, there's no need
            // to actually make the specified texture unit active because the texture itself does not need
            // to be updated.
            this.bindTextureOnUnit(texture, textureUnit);
        }
    }

    /**
     * Removes the cached vertex array object for the supplied vertex buffers, if one exists.
     *
     * This is needed by code which exchanges the GPU buffers behind VertexBuffer objects while
     * leaving the objects themselves in place - see {@link TransformFeedback#process}. A vertex
     * array object captures the GPU buffers it was built from, and the cache is keyed on the buffer
     * objects, so such an exchange is invisible to it and a stale vertex array object would keep
     * reading the buffers from before the exchange.
     *
     * Only has an effect when more than one vertex buffer is supplied - a single vertex buffer stores
     * its vertex array object on itself, and so it travels with the buffer.
     *
     * @param {VertexBuffer[]} vertexBuffers - The vertex buffers whose cached vertex array object
     * should be removed.
     * @ignore
     */
    removeVertexArrayFromCache(vertexBuffers) {
        if (vertexBuffers.length > 1) {
            const entry = vertexBuffers[0].impl.getVertexArrayEntry(vertexBuffers);
            if (entry.vao) {
                this.unbindVertexArray();
                this.gl.deleteVertexArray(entry.vao);
                entry.vao = null;
            }
        }
    }

    // function creates VertexArrayObject from list of vertex buffers
    createVertexArray(vertexBuffers) {

        // create VA object
        const gl = this.gl;
        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);

        // don't capture index buffer in VAO
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);

        let locZero = false;
        for (let i = 0; i < vertexBuffers.length; i++) {

            // bind buffer
            const vertexBuffer = vertexBuffers[i];
            gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer.impl.bufferId);

            // for each attribute
            const elements = vertexBuffer.format.elements;
            for (let j = 0; j < elements.length; j++) {
                const e = elements[j];
                const loc = semanticToLocation[e.name];

                if (loc === 0) {
                    locZero = true;
                }

                if (e.asInt) {
                    gl.vertexAttribIPointer(loc, e.numComponents, this.glType[e.dataType], e.stride, e.offset);
                } else {
                    gl.vertexAttribPointer(loc, e.numComponents, this.glType[e.dataType], e.normalize, e.stride, e.offset);
                }

                gl.enableVertexAttribArray(loc);

                if (vertexBuffer.format.instancing) {
                    gl.vertexAttribDivisor(loc, 1);
                }
            }
        }

        // end of VA object
        gl.bindVertexArray(null);

        // unbind any array buffer
        gl.bindBuffer(gl.ARRAY_BUFFER, null);

        if (!locZero) {
            Debug.warn('No vertex attribute is mapped to location 0, which might cause compatibility issues on Safari on MacOS - please use attribute SEMANTIC_POSITION or SEMANTIC_ATTR15');
        }

        return vao;
    }

    unbindVertexArray() {
        // unbind VAO from device to protect it from being changed
        if (this.boundVao) {
            this.boundVao = null;
            this.gl.bindVertexArray(null);
        }
    }

    setBuffers(indexBuffer) {
        const gl = this.gl;
        const vertexBuffers = this.vertexBuffers;

        // the VAO is cached on the first vertex buffer - directly when it is the only one, and in an
        // entry keyed by the further buffers otherwise. A draw without vertex buffers uses the
        // default VAO, which has no attributes enabled
        let vao = null;
        const vertexBuffer = vertexBuffers[0];
        if (vertexBuffer) {
            Debug.assert(vertexBuffer.device === this, 'The VertexBuffer was not created using current GraphicsDevice');
            const entry = vertexBuffers.length === 1 ? vertexBuffer.impl : vertexBuffer.impl.getVertexArrayEntry(vertexBuffers);
            if (!entry.vao) {
                entry.vao = this.createVertexArray(vertexBuffers);
            }
            vao = entry.vao;
        }

        // set active VAO
        if (this.boundVao !== vao) {
            this.boundVao = vao;
            gl.bindVertexArray(vao);
        }

        // Set the active index buffer object
        // Note: we don't cache this state and set it only when it changes, as VAO captures last bind buffer in it
        // and so we don't know what VAO sets it to.
        const bufferId = indexBuffer ? indexBuffer.impl.bufferId : null;
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufferId);
    }

    _multiDrawLoopFallback(mode, primitive, indexBuffer, numInstances, drawCommands) {

        const gl = this.gl;

        // the number of active sub-draws is tracked by the owner, the implementation only holds
        // the per-sub-draw arrays
        const count = drawCommands.count;

        if (primitive.indexed) {
            const format = indexBuffer.impl.glFormat;
            const { glCounts, glOffsetsBytes, glInstanceCounts } = drawCommands.impl;

            if (numInstances > 0) {
                for (let i = 0; i < count; i++) {
                    gl.drawElementsInstanced(mode, glCounts[i], format, glOffsetsBytes[i], glInstanceCounts[i]);
                }
            } else {
                for (let i = 0; i < count; i++) {
                    gl.drawElements(mode, glCounts[i], format, glOffsetsBytes[i]);
                }
            }
        } else {
            const { glCounts, glOffsetsBytes, glInstanceCounts } = drawCommands.impl;

            if (numInstances > 0) {
                for (let i = 0; i < count; i++) {
                    gl.drawArraysInstanced(mode, glOffsetsBytes[i], glCounts[i], glInstanceCounts[i]);
                }
            } else {
                for (let i = 0; i < count; i++) {
                    gl.drawArrays(mode, glOffsetsBytes[i], glCounts[i]);
                }
            }
        }
    }

    draw(primitive, indexBuffer, numInstances, drawCommands, first = true, last = true, firstInstance = 0) {

        const shader = this.shader;
        if (shader) {
            this.activateShader();
            if (this.shaderValid) {
                const gl = this.gl;

                // vertex buffers
                if (first) {
                    Debug.call(() => {
                        if (this.blendState.usesDualSourceBlending) {
                            const isBackbuffer = !this.renderTarget || this.renderTarget === this.backBuffer;
                            const colorAttachmentCount = isBackbuffer ? 1 : (this.renderTarget._colorBuffers?.length ?? 0);
                            Debug.assert(shader.definition.useDualSourceBlending,
                                'A BlendState using secondary source factors requires a dual-source blending shader.');
                            Debug.assert(colorAttachmentCount === 1,
                                'Dual-source blending requires exactly one color attachment.');
                        }
                    });

                    Debug.call(() => this.validateAttributes(this.shader, this.vertexBuffers));

                    this.setBuffers(indexBuffer);
                }

                // Commit the shader program variables
                let textureUnit = 0;
                const samplers = shader.impl.samplers;
                for (let i = 0, len = samplers.length; i < len; i++) {
                    const sampler = samplers[i];
                    let samplerValue = sampler.scopeId.value;
                    if (!samplerValue) {

                        const samplerName = sampler.scopeId.name;
                        Debug.assert(samplerName !== 'texture_grabPass', 'Engine provided texture with sampler name \'texture_grabPass\' is not longer supported, use \'uSceneColorMap\' instead');
                        Debug.assert(samplerName !== 'uDepthMap', 'Engine provided texture with sampler name \'uDepthMap\' is not longer supported, use \'uSceneDepthMap\' instead');

                        if (samplerName === SceneDepthMapHandle.uniformName) {
                            Debug.errorOnce(`A uSceneDepthMap texture is used by the shader but a scene depth texture is not available. Use CameraComponent.requestSceneDepthMap / enable Depth Grabpass on the Camera Component / CameraFrame.rendering.sceneDepthMap to enable it. Rendering [${DebugGraphics.toString()}]`);
                            samplerValue = this.builtInTextures.white;
                        }
                        if (samplerName === SceneColorMapHandle.uniformName) {
                            Debug.errorOnce(`A uSceneColorMap texture is used by the shader but a scene color texture is not available. Use CameraComponent.requestSceneColorMap / enable Color Grabpass on the Camera Component / CameraFrame.rendering.sceneColorMap to enable it. Rendering [${DebugGraphics.toString()}]`);
                            samplerValue = this.builtInTextures.pink;
                        }

                        // missing generic texture
                        if (!samplerValue) {
                            Debug.errorOnce(`Shader ${shader.name} requires ${samplerName} texture which was not set. Rendering [${DebugGraphics.toString()}]`, shader);
                            samplerValue = this.builtInTextures.pink;
                        }
                    }

                    // WebGL has no texture views, so the whole texture of a view is bound
                    if (samplerValue instanceof TextureView) {
                        Debug.warnOnce(`Texture view of texture ${samplerValue.texture.name} is bound to ${sampler.scopeId.name}. WebGL does not support texture views, and binds the whole texture instead.`);
                        samplerValue = samplerValue.texture;
                    }

                    if (samplerValue instanceof Texture) {
                        const texture = samplerValue;
                        this.setTexture(texture, textureUnit);

                        // #if _DEBUG
                        if (this.renderTarget) {
                            // Set breakpoint here to debug "Source and destination textures of the draw are the same" errors
                            if (this.renderTarget._samples < 2) {
                                if (this.renderTarget.colorBuffer && this.renderTarget.colorBuffer === texture) {
                                    Debug.error('Trying to bind current color buffer as a texture', { renderTarget: this.renderTarget, texture });
                                } else if (this.renderTarget.depthBuffer && this.renderTarget.depthBuffer === texture) {
                                    Debug.error('Trying to bind current depth buffer as a texture', { texture });
                                }
                            }
                        }
                        // #endif

                        if (sampler.slot !== textureUnit) {
                            gl.uniform1i(sampler.locationId, textureUnit);
                            sampler.slot = textureUnit;
                        }
                        textureUnit++;
                    } else { // Array
                        sampler.array.length = 0;
                        const numTextures = samplerValue.length;
                        for (let j = 0; j < numTextures; j++) {
                            const texture = samplerValue[j];
                            this.setTexture(texture, textureUnit);

                            sampler.array[j] = textureUnit;
                            textureUnit++;
                        }
                        gl.uniform1iv(sampler.locationId, sampler.array);
                    }
                }

                // Commit any updated uniforms
                const uniforms = shader.impl.uniforms;
                for (let i = 0, len = uniforms.length; i < len; i++) {
                    const uniform = uniforms[i];
                    const scopeId = uniform.scopeId;
                    const uniformVersion = uniform.version;
                    const programVersion = scopeId.versionObject.version;

                    // Check the value is valid
                    if (uniformVersion.globalId !== programVersion.globalId || uniformVersion.revision !== programVersion.revision) {
                        uniformVersion.globalId = programVersion.globalId;
                        uniformVersion.revision = programVersion.revision;

                        // Call the function to commit the uniform value
                        const value = scopeId.value;
                        if (value !== null && value !== undefined) {
                            this.commitFunction[uniform.dataType](uniform, value);
                        } else {
                            Debug.warnOnce(`Shader [${shader.label}] requires uniform [${uniform.scopeId.name}] which has not been set, while rendering [${DebugGraphics.toString()}]`);
                        }
                    }
                }

                const transformFeedbackBuffers = this.transformFeedbackBuffers;
                if (transformFeedbackBuffers) {
                    // Enable TF, start writing to out buffers
                    for (let i = 0; i < transformFeedbackBuffers.length; i++) {
                        gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, i, transformFeedbackBuffers[i].impl.bufferId);
                    }
                    gl.beginTransformFeedback(gl.POINTS);
                }

                const mode = this.glPrimitive[primitive.type];
                const count = primitive.count;

                if (drawCommands) { // multi-draw path

                    // multi-draw extension is supported
                    const ext = this.extMultiDraw;
                    if (ext) {
                        const impl = drawCommands.impl;
                        if (primitive.indexed) {
                            const format = indexBuffer.impl.glFormat;

                            if (numInstances > 0) {
                                ext.multiDrawElementsInstancedWEBGL(mode, impl.glCounts, 0, format, impl.glOffsetsBytes, 0, impl.glInstanceCounts, 0, drawCommands.count);
                            } else {
                                ext.multiDrawElementsWEBGL(mode, impl.glCounts, 0, format, impl.glOffsetsBytes, 0, drawCommands.count);
                            }
                        } else {
                            if (numInstances > 0) {
                                ext.multiDrawArraysInstancedWEBGL(mode, impl.glOffsetsBytes, 0, impl.glCounts, 0, impl.glInstanceCounts, 0, drawCommands.count);
                            } else {
                                ext.multiDrawArraysWEBGL(mode, impl.glOffsetsBytes, 0, impl.glCounts, 0, drawCommands.count);
                            }
                        }
                    } else {
                        // multi-draw extension is not supported, use fallback loop
                        this._multiDrawLoopFallback(mode, primitive, indexBuffer, numInstances, drawCommands);
                    }
                } else if (numInstances !== 0) { // single draw - zero instances draws nothing, as on WebGPU
                    if (primitive.indexed) {
                        Debug.assert(indexBuffer.device === this, 'The IndexBuffer was not created using current GraphicsDevice');

                        const format = indexBuffer.impl.glFormat;
                        const offset = primitive.base * indexBuffer.bytesPerIndex;

                        if (numInstances > 0) {
                            gl.drawElementsInstanced(mode, count, format, offset, numInstances);
                        } else {
                            gl.drawElements(mode, count, format, offset);
                        }
                    } else {
                        const first = primitive.base;

                        if (numInstances > 0) {
                            gl.drawArraysInstanced(mode, first, count, numInstances);
                        } else {
                            gl.drawArrays(mode, first, count);
                        }
                    }
                }

                if (transformFeedbackBuffers) {
                    // disable TF
                    gl.endTransformFeedback();
                    for (let i = 0; i < transformFeedbackBuffers.length; i++) {
                        gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, i, null);
                    }
                }

                this._drawCallsPerFrame++;

                // #if _DEBUG
                if (drawCommands) {
                    // use pre-calculated primitive count from drawCommands
                    this._primitiveCount += drawCommands.getPrimitiveCount(primitive.type, numInstances > 0);
                } else {
                    // single draw
                    this._primitiveCount += getPrimitiveCount(primitive.type, primitive.count) * (numInstances ?? 1);
                }
                // #endif
            }
        }

        if (last) {
            // empty array of vertex buffers
            this.clearVertexBuffer();
        }
    }

    /**
     * Clears the frame buffer of the currently set render target.
     *
     * @param {object} [options] - Optional options object that controls the behavior of the clear
     * operation defined as follows:
     * @param {number[]} [options.color] - The color to clear the color buffer to in the range 0 to
     * 1 for each component.
     * @param {number} [options.depth] - The depth value to clear the depth buffer to in the
     * range 0 to 1. Defaults to 1.
     * @param {number} [options.flags] - The buffers to clear (the types being color, depth and
     * stencil). Can be any bitwise combination of:
     *
     * - {@link CLEARFLAG_COLOR}
     * - {@link CLEARFLAG_DEPTH}
     * - {@link CLEARFLAG_STENCIL}
     *
     * @param {number} [options.stencil] - The stencil value to clear the stencil buffer to.
     * Defaults to 0.
     * @example
     * // Clear color buffer to black and depth buffer to 1
     * device.clear();
     *
     * // Clear just the color buffer to red
     * device.clear({
     *     color: [1, 0, 0, 1],
     *     flags: CLEARFLAG_COLOR
     * });
     *
     * // Clear color buffer to yellow and depth to 1.0
     * device.clear({
     *     color: [1, 1, 0, 1],
     *     depth: 1,
     *     flags: CLEARFLAG_COLOR | CLEARFLAG_DEPTH
     * });
     */
    clear(options) {
        const defaultOptions = this.defaultClearOptions;
        options = options || defaultOptions;

        const flags = options.flags ?? defaultOptions.flags;
        if (flags !== 0) {
            const gl = this.gl;

            // Set the clear color
            if (flags & CLEARFLAG_COLOR) {
                const color = options.color ?? defaultOptions.color;
                const r = color[0];
                const g = color[1];
                const b = color[2];
                const a = color[3];

                const c = this.clearColor;
                if ((r !== c.r) || (g !== c.g) || (b !== c.b) || (a !== c.a)) {
                    this.gl.clearColor(r, g, b, a);
                    this.clearColor.set(r, g, b, a);
                }

                this.setBlendState(BlendState.NOBLEND);
            }

            if (flags & CLEARFLAG_DEPTH) {
                // Set the clear depth
                const depth = options.depth ?? defaultOptions.depth;

                if (depth !== this.clearDepth) {
                    this.gl.clearDepth(depth);
                    this.clearDepth = depth;
                }

                this.setDepthState(DepthState.WRITEDEPTH);
            }

            if (flags & CLEARFLAG_STENCIL) {
                // Set the clear stencil
                const stencil = options.stencil ?? defaultOptions.stencil;
                if (stencil !== this.clearStencil) {
                    this.gl.clearStencil(stencil);
                    this.clearStencil = stencil;
                }

                gl.stencilMask(0xFF);
                this.stencilWriteMaskFront = 0xFF;
                this.stencilWriteMaskBack = 0xFF;
            }

            // Clear the frame buffer
            gl.clear(this.glClearFlag[flags]);
        }
    }

    submit() {
        this.gl.flush();
    }

    /**
     * Reads a block of pixels from a specified rectangle of the current color framebuffer into an
     * ArrayBufferView object.
     *
     * @param {number} x - The x-coordinate of the rectangle's lower-left corner.
     * @param {number} y - The y-coordinate of the rectangle's lower-left corner.
     * @param {number} w - The width of the rectangle, in pixels.
     * @param {number} h - The height of the rectangle, in pixels.
     * @param {ArrayBufferView} pixels - The ArrayBufferView object that holds the returned pixel
     * data.
     * @ignore
     */
    readPixels(x, y, w, h, pixels) {
        const gl = this.gl;
        gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    }

    clientWaitAsync(flags, interval_ms) {
        const gl = this.gl;
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        this.submit();

        return new Promise((resolve, reject) => {
            function test() {
                const res = gl.clientWaitSync(sync, flags, 0);
                if (res === gl.TIMEOUT_EXPIRED) {
                    // check again in a while
                    setTimeout(test, interval_ms);
                } else {
                    gl.deleteSync(sync);
                    if (res === gl.WAIT_FAILED) {
                        reject(new Error('webgl clientWaitSync sync failed'));
                    } else {
                        resolve();
                    }
                }
            }
            test();
        });
    }

    /**
     * Asynchronously reads a block of pixels from a specified rectangle of the current color framebuffer
     * into an ArrayBufferView object.
     *
     * @param {number} x - The x-coordinate of the rectangle's lower-left corner.
     * @param {number} y - The y-coordinate of the rectangle's lower-left corner.
     * @param {number} w - The width of the rectangle, in pixels.
     * @param {number} h - The height of the rectangle, in pixels.
     * @param {ArrayBufferView} pixels - The ArrayBufferView object that holds the returned pixel
     * data.
     * @param {boolean} [forceRgba] - If true, forces RGBA/UNSIGNED_BYTE format for guaranteed
     * WebGL support. Used for reading non-RGBA 8-bit normalized textures. Defaults to false.
     * @param {boolean} [frequent] - Set for a read issued every frame or every few frames, which
     * runs the copy out of the pixel buffer at the start of the next frame instead of as soon as
     * the data is available. Defaults to false.
     * @param {number} [sliceCount] - The number of slices to read, one after another into the
     * pixels. Defaults to 1.
     * @param {Function} [selectSlice] - Called with the index of each slice after the first, before
     * it is read, to attach it to the current framebuffer.
     * @ignore
     */
    async readPixelsAsync(x, y, w, h, pixels, forceRgba = false, frequent = false, sliceCount = 1, selectSlice = null) {
        const gl = this.gl;

        let format, pixelType;
        if (forceRgba) {
            format = gl.RGBA;
            pixelType = gl.UNSIGNED_BYTE;
        } else {
            const impl = this.renderTarget.colorBuffer?.impl;
            format = impl?._glFormat ?? gl.RGBA;
            pixelType = impl?._glPixelType ?? gl.UNSIGNED_BYTE;
        }

        // create temporary (gpu-side) buffer and copy data into it
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf);
        gl.bufferData(gl.PIXEL_PACK_BUFFER, pixels.byteLength, gl.STREAM_READ);
        const sliceBytes = pixels.byteLength / sliceCount;
        for (let i = 0; i < sliceCount; i++) {
            if (i > 0) {
                selectSlice(i);
            }
            gl.readPixels(x, y, w, h, format, pixelType, i * sliceBytes);
        }
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);

        // async wait for previous read to finish
        await this.clientWaitAsync(0, 16);

        // The copy out of the pixel buffer is synchronous, and the driver services it by submitting
        // and then waiting for whatever commands are outstanding when it runs. This read's own fence
        // has signaled by now, so that wait is spent entirely on unrelated work queued behind it,
        // which on a heavy scene is a frame's worth of rendering.
        const copyOut = () => {
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf);
            gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, pixels);
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
            gl.deleteBuffer(buf);
        };

        // The device can go away while the fence above is being waited on, which no drain reaches -
        // a frequent read is not queued for its copy until the wait is over, and a read taking the
        // copy below is not tracked at all - so it is answered for here. Nothing slips through in
        // between, there being no await between this and either.
        if (this._destroyed) {

            // settled without the copy, exactly as a queued read is - the caller is told the device
            // went away rather than handed data, so the bytes would go nowhere
            gl.deleteBuffer(buf);
            return pixels;
        }
        if (this.contextLost) {

            // The pixel buffer went with the context, so the destination was never written and the
            // copy has nothing to write to it. Handing it back would pass off whatever it last held
            // as a result, which a caller has no way to tell from a real one - an all-zero pick
            // reads as nothing picked rather than as a failed read.
            gl.deleteBuffer(buf);
            throw new Error('Texture read did not complete, as the WebGL context was lost.');
        }

        if (!frequent) {
            copyOut();
            return pixels;
        }

        // Running the copy at the start of the next frame leaves nothing of that frame queued in
        // front of it, at the cost of the read settling a frame later.
        await new Promise((resolve, reject) => {
            const copy = {
                timer: 0,
                settled: false,

                // a read settles once, whichever of the ways below gets to it first
                end: (settle) => {
                    if (copy.settled) {
                        return;
                    }
                    copy.settled = true;
                    clearTimeout(copy.timer);
                    this._readbackCopies.delete(copy);
                    settle();
                },

                // the copy this was all deferred for, at the start of a frame or once the wait for
                // one has run out
                run: () => copy.end(() => {
                    copyOut();
                    resolve();
                }),

                // The device is going away, which the caller of the read is told about instead of
                // being given data. Settling without the copy, as the bytes it waits for would go
                // straight in the bin, and the wait is the one this deferral exists to avoid.
                abandon: () => copy.end(resolve),

                // the pixel buffer went with the context, so there is nothing left to read and the
                // read has to fail rather than hand back whatever the destination happens to hold
                fail: () => copy.end(() => {
                    reject(new Error('Texture read did not complete, as the WebGL context was lost.'));
                })
            };

            // A read cannot be left waiting on frames which may not come - rendering stops
            // altogether for a hidden tab, and whoever awaits the read would wait for good. So the
            // next frame is used when it starts soon enough, and this stands in when it does not.
            copy.timer = setTimeout(copy.run, READBACK_FRAME_START_WAIT);
            this._readbackCopies.add(copy);
        });

        return pixels;
    }

    readTextureAsync(texture, x, y, width, height, options) {

        const mipLevel = options.mipLevel ?? 0;

        // the cubemap face or array layer, or the depth slices of a volume texture - a single
        // slice, or all slices of the mip level
        const layer = texture.volume ? (options.slice ?? 0) : (options.layer ?? options.face ?? 0);
        const layerCount = texture.volume && options.slice === undefined ? TextureUtils.calcLevelDimension(texture.depth, mipLevel) : 1;

        // create a temporary render target if needed
        const renderTarget = options.renderTarget ?? new RenderTarget({
            colorBuffer: texture,
            depth: false,
            layer: layer,
            mipLevel: mipLevel
        });
        Debug.assert(renderTarget.colorBuffer === texture);

        // Check if this format requires RGBA readback (WebGL only guarantees RGBA/UNSIGNED_BYTE)
        const rgbaChannels = getPixelFormatChannelsForRgbaReadback(texture._format);
        const needsRgbaReadback = rgbaChannels > 0;

        // Use caller's buffer or allocate output buffer in the user's expected format
        const ArrayType = getPixelFormatArrayType(texture._format);
        const byteSize = TextureUtils.calcLevelGpuSize(width, height, layerCount, texture._format);
        const outputData = options.data ?? new ArrayType(byteSize / ArrayType.BYTES_PER_ELEMENT);

        // For formats requiring RGBA readback, allocate a larger RGBA buffer. Otherwise read into a
        // view of the exact size of the read, as the caller's buffer can be larger, and the slices
        // are read one after another into it.
        const readBuffer = needsRgbaReadback ?
            new Uint8Array(width * height * layerCount * 4) :
            new Uint8Array(outputData.buffer, outputData.byteOffset, byteSize);

        this.setRenderTarget(renderTarget);
        this.initRenderTarget(renderTarget);
        this.setFramebuffer(renderTarget.impl._glFrameBuffer);

        // flush commands to GPU immediately if requested
        if (options.immediate) {
            this.gl.flush();
        }

        // A render target made here is this method's to free, and freeing it goes through the device, so
        // it has to happen while the device is still usable. The destroy event fires before the backend
        // is torn down for exactly this, and the read settling is the other way it can come about -
        // whichever happens first releases it once.
        let released = !!options.renderTarget;
        const release = () => {
            if (released) {
                return;
            }
            released = true;
            this.off('destroy', release);
            renderTarget.destroy();
        };
        if (!released) {
            this.on('destroy', release);
        }

        // the depth slices after the first are read by attaching each to the framebuffer in turn,
        // and the first one is attached back after, for a render target the caller reuses
        const gl = this.gl;
        const selectSlice = (slice) => {
            gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, texture.impl._glTexture, mipLevel, layer + slice);
        };

        return new Promise((resolve, reject) => {
            const readPromise = this.readPixelsAsync(x, y, width, height, readBuffer, needsRgbaReadback,
                options.frequent ?? false, layerCount, selectSlice);
            if (layerCount > 1) {
                selectSlice(0);
            }

            readPromise.then((data) => {

                release();

                // The device was destroyed while the read was in flight, so there is nothing valid to
                // return - but the promise still has to settle, or whoever is waiting on it waits for
                // good. Rejecting rather than resolving, as a caller cannot be handed data which was
                // never read, and this is the same way every other failure on this path reports.
                if (this._destroyed) {
                    reject(new Error('Texture read did not complete, as the graphics device was destroyed.'));
                    return;
                }

                // Extract channels from RGBA data if needed
                if (needsRgbaReadback) {
                    const pixelCount = width * height * layerCount;
                    for (let i = 0; i < pixelCount; i++) {
                        for (let c = 0; c < rgbaChannels; c++) {
                            outputData[i * rgbaChannels + c] = data[i * 4 + c];
                        }
                    }
                    resolve(outputData);
                } else {
                    resolve(outputData);
                }
            }).catch((error) => {
                release();
                reject(error);
            });
        });
    }

    async writeTextureAsync(texture, x, y, width, height, data) {
        const gl = this.gl;
        const impl = texture.impl;
        const format = impl?._glFormat ?? gl.RGBA;
        const pixelType = impl?._glPixelType ?? gl.UNSIGNED_BYTE;

        // create temporary (gpu-side) buffer and copy data into it
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, buf);
        gl.bufferData(gl.PIXEL_UNPACK_BUFFER, data, gl.STREAM_DRAW);
        gl.bindTexture(gl.TEXTURE_2D, impl._glTexture);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, width, height, format, pixelType, 0);
        gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);

        texture._needsUpload = false;
        texture._mipmapsUploaded = false;

        // async wait for previous read to finish
        await this.clientWaitAsync(0, 16);
    }

    /**
     * Enables or disables alpha to coverage.
     *
     * @param {boolean} state - True to enable alpha to coverage and false to disable it.
     * @ignore
     */
    setAlphaToCoverage(state) {
        if (this.alphaToCoverage !== state) {
            this.alphaToCoverage = state;

            if (state) {
                this.gl.enable(this.gl.SAMPLE_ALPHA_TO_COVERAGE);
            } else {
                this.gl.disable(this.gl.SAMPLE_ALPHA_TO_COVERAGE);
            }
        }
    }

    /**
     * Sets the output vertex buffers. They will be written to by a shader with transform feedback
     * varyings. A shader created with {@link TRANSFORM_FEEDBACK_INTERLEAVED} captures all varyings
     * into a single buffer, and so expects one buffer. A shader created with
     * {@link TRANSFORM_FEEDBACK_SEPARATE} captures each varying into its own buffer, and so expects
     * one buffer per varying, in declaration order.
     *
     * @param {VertexBuffer[]|null} buffers - The output vertex buffers, or null to disable transform
     * feedback.
     * @ignore
     */
    setTransformFeedbackBuffers(buffers) {

        Debug.call(() => {
            buffers?.forEach((buffer, index) => {
                Debug.assert(buffer, `Transform feedback buffer at index ${index} is null - a buffer is required for every varying the shader captures.`);

                // A vertex buffer only allocates its GPU storage when it is first given data, so a
                // buffer created without any is still empty here. Transform feedback would fail on
                // beginTransformFeedback with an error naming neither the buffer nor the cause, so
                // catch it while the buffer is still identifiable.
                Debug.assert(buffer?.impl.initialized, `Transform feedback buffer ${buffer?.id} at index ${index} has no GPU storage allocated, so it cannot be written to. A vertex buffer allocates its storage when first given data, so pass initial data when creating a buffer which only transform feedback writes to.`, buffer);
            });
        });

        const gl = this.gl;
        const active = buffers?.length ? buffers : null;
        const wasActive = this.transformFeedbackBuffers !== null;

        this.transformFeedbackBuffers = active;

        if (active) {
            if (!wasActive) {
                this.feedback ??= gl.createTransformFeedback();
                gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, this.feedback);
            }
        } else if (wasActive) {
            gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
        }
    }

    /**
     * Toggles the rasterization render state. Useful with transform feedback, when you only need
     * to process the data without drawing.
     *
     * @param {boolean} on - True to enable rasterization and false to disable it.
     * @ignore
     */
    setRaster(on) {
        if (this.raster !== on) {
            this.raster = on;

            if (on) {
                this.gl.disable(this.gl.RASTERIZER_DISCARD);
            } else {
                this.gl.enable(this.gl.RASTERIZER_DISCARD);
            }
        }
    }

    setStencilTest(enable) {
        if (this.stencil !== enable) {
            const gl = this.gl;
            if (enable) {
                gl.enable(gl.STENCIL_TEST);
            } else {
                gl.disable(gl.STENCIL_TEST);
            }
            this.stencil = enable;
        }
    }

    setStencilFunc(func, ref, mask) {
        if (this.stencilFuncFront !== func || this.stencilRefFront !== ref || this.stencilMaskFront !== mask ||
            this.stencilFuncBack !== func || this.stencilRefBack !== ref || this.stencilMaskBack !== mask) {
            this.gl.stencilFunc(this.glComparison[func], ref, mask);
            this.stencilFuncFront = this.stencilFuncBack = func;
            this.stencilRefFront = this.stencilRefBack = ref;
            this.stencilMaskFront = this.stencilMaskBack = mask;
        }
    }

    setStencilFuncFront(func, ref, mask) {
        if (this.stencilFuncFront !== func || this.stencilRefFront !== ref || this.stencilMaskFront !== mask) {
            const gl = this.gl;
            gl.stencilFuncSeparate(gl.FRONT, this.glComparison[func], ref, mask);
            this.stencilFuncFront = func;
            this.stencilRefFront = ref;
            this.stencilMaskFront = mask;
        }
    }

    setStencilFuncBack(func, ref, mask) {
        if (this.stencilFuncBack !== func || this.stencilRefBack !== ref || this.stencilMaskBack !== mask) {
            const gl = this.gl;
            gl.stencilFuncSeparate(gl.BACK, this.glComparison[func], ref, mask);
            this.stencilFuncBack = func;
            this.stencilRefBack = ref;
            this.stencilMaskBack = mask;
        }
    }

    setStencilOperation(fail, zfail, zpass, writeMask) {
        if (this.stencilFailFront !== fail || this.stencilZfailFront !== zfail || this.stencilZpassFront !== zpass ||
            this.stencilFailBack !== fail || this.stencilZfailBack !== zfail || this.stencilZpassBack !== zpass) {
            this.gl.stencilOp(this.glStencilOp[fail], this.glStencilOp[zfail], this.glStencilOp[zpass]);
            this.stencilFailFront = this.stencilFailBack = fail;
            this.stencilZfailFront = this.stencilZfailBack = zfail;
            this.stencilZpassFront = this.stencilZpassBack = zpass;
        }
        if (this.stencilWriteMaskFront !== writeMask || this.stencilWriteMaskBack !== writeMask) {
            this.gl.stencilMask(writeMask);
            this.stencilWriteMaskFront = writeMask;
            this.stencilWriteMaskBack = writeMask;
        }
    }

    setStencilOperationFront(fail, zfail, zpass, writeMask) {
        if (this.stencilFailFront !== fail || this.stencilZfailFront !== zfail || this.stencilZpassFront !== zpass) {
            this.gl.stencilOpSeparate(this.gl.FRONT, this.glStencilOp[fail], this.glStencilOp[zfail], this.glStencilOp[zpass]);
            this.stencilFailFront = fail;
            this.stencilZfailFront = zfail;
            this.stencilZpassFront = zpass;
        }
        if (this.stencilWriteMaskFront !== writeMask) {
            this.gl.stencilMaskSeparate(this.gl.FRONT, writeMask);
            this.stencilWriteMaskFront = writeMask;
        }
    }

    setStencilOperationBack(fail, zfail, zpass, writeMask) {
        if (this.stencilFailBack !== fail || this.stencilZfailBack !== zfail || this.stencilZpassBack !== zpass) {
            this.gl.stencilOpSeparate(this.gl.BACK, this.glStencilOp[fail], this.glStencilOp[zfail], this.glStencilOp[zpass]);
            this.stencilFailBack = fail;
            this.stencilZfailBack = zfail;
            this.stencilZpassBack = zpass;
        }
        if (this.stencilWriteMaskBack !== writeMask) {
            this.gl.stencilMaskSeparate(this.gl.BACK, writeMask);
            this.stencilWriteMaskBack = writeMask;
        }
    }

    /**
     * Applies a blend state to all draw buffers.
     *
     * @param {BlendState} blendState - The blend state to apply. Only the state of its attachment 0
     * is used, as the non-indexed entry points apply to all draw buffers.
     * @param {BlendState} [prevState] - The currently applied state, used to skip the calls which
     * would not change anything. When not specified, all state is set.
     * @private
     */
    applyBlendState(blendState, prevState) {
        const gl = this.gl;

        // state values to set
        const { blend, colorOp, alphaOp, colorSrcFactor, colorDstFactor, alphaSrcFactor, alphaDstFactor } = blendState;

        // enable blend
        if (!prevState || prevState.blend !== blend) {
            if (blend) {
                gl.enable(gl.BLEND);
            } else {
                gl.disable(gl.BLEND);
            }
        }

        // blend ops
        if (!prevState || prevState.colorOp !== colorOp || prevState.alphaOp !== alphaOp) {
            const glBlendEquation = this.glBlendEquation;
            gl.blendEquationSeparate(glBlendEquation[colorOp], glBlendEquation[alphaOp]);
        }

        // blend factors
        if (!prevState || prevState.colorSrcFactor !== colorSrcFactor || prevState.colorDstFactor !== colorDstFactor ||
            prevState.alphaSrcFactor !== alphaSrcFactor || prevState.alphaDstFactor !== alphaDstFactor) {

            gl.blendFuncSeparate(this.glBlendFunctionColor[colorSrcFactor], this.glBlendFunctionColor[colorDstFactor],
                this.glBlendFunctionAlpha[alphaSrcFactor], this.glBlendFunctionAlpha[alphaDstFactor]);
        }

        // color write
        if (!prevState || prevState.allWrite !== blendState.allWrite) {
            gl.colorMask(blendState.redWrite, blendState.greenWrite, blendState.blueWrite, blendState.alphaWrite);
        }
    }

    /**
     * Applies a blend state to a single draw buffer, using the indexed entry points of the
     * OES_draw_buffers_indexed extension. The state is always set in full, as the caller has just
     * overwritten the state of all draw buffers.
     *
     * @param {number} index - The index of the draw buffer.
     * @param {BlendState} blendState - The blend state to apply.
     * @private
     */
    applyBlendStateIndexed(index, blendState) {
        const gl = this.gl;
        const ext = this.extDrawBuffersIndexed;

        // a lost context does not provide the extension
        if (!ext) {
            return;
        }

        // state values to set
        const { blend, colorOp, alphaOp, colorSrcFactor, colorDstFactor, alphaSrcFactor, alphaDstFactor } = blendState;

        if (blend) {
            ext.enableiOES(gl.BLEND, index);
        } else {
            ext.disableiOES(gl.BLEND, index);
        }

        const glBlendEquation = this.glBlendEquation;
        ext.blendEquationSeparateiOES(index, glBlendEquation[colorOp], glBlendEquation[alphaOp]);

        ext.blendFuncSeparateiOES(index, this.glBlendFunctionColor[colorSrcFactor], this.glBlendFunctionColor[colorDstFactor],
            this.glBlendFunctionAlpha[alphaSrcFactor], this.glBlendFunctionAlpha[alphaDstFactor]);

        ext.colorMaskiOES(index, blendState.redWrite, blendState.greenWrite, blendState.blueWrite, blendState.alphaWrite);
    }

    setBlendState(blendState) {
        Debug.assert(!blendState.usesDualSourceBlending || this.supportsDualSourceBlending,
            'Dual-source blending is not supported by this graphics device.');

        const currentBlendState = this.blendState;
        if (!currentBlendState.equals(blendState)) {

            // the blend factors using the secondary source need the extension to be enabled
            if (blendState.usesDualSourceBlending) {
                this.getExtension('WEBGL_blend_func_extended');
            }

            // when either the new or the currently applied state uses independent blending, the
            // state of the individual draw buffers needs to be set explicitly
            if ((blendState.hasAttachmentOverrides || currentBlendState.hasAttachmentOverrides) &&
                this.supportsIndependentBlending) {

                // Apply attachment 0 to all draw buffers using the non-indexed entry points, which
                // by definition affect every one of them. This is a single set of calls which
                // covers attachment 0, every attachment inheriting it, and any stale independent
                // state a previous draw has left behind. Setting each attachment individually
                // instead would need a set of indexed calls per attachment, as a change of
                // attachment 0 also changes all the attachments which inherit it.
                blendState.getAttachment(0, _attachmentBlendState);
                this.applyBlendState(_attachmentBlendState);
                const attachment0Key = _attachmentBlendState.key;

                // and then re-apply just the attachments which differ from attachment 0
                if (blendState.hasAttachmentOverrides) {
                    const count = Math.min(maxBlendAttachments, this.maxColorAttachments);
                    for (let i = 1; i < count; i++) {
                        blendState.getAttachment(i, _attachmentBlendState);
                        if (_attachmentBlendState.key !== attachment0Key) {
                            this.applyBlendStateIndexed(i, _attachmentBlendState);
                        }
                    }
                }

            } else {

                Debug.call(() => {
                    if (blendState.hasAttachmentOverrides) {
                        Debug.warnOnce('BlendState uses independent blending, but the device does not support it (the OES_draw_buffers_indexed extension is not available). The blend state of the attachment 0 is used for all attachments.');
                    }
                });

                this.applyBlendState(blendState, currentBlendState);
            }

            // update internal state
            currentBlendState.copy(blendState);
        }
    }

    /**
     * Set the source and destination blending factors.
     *
     * @param {number} r - The red component in the range of 0 to 1. Default value is 0.
     * @param {number} g - The green component in the range of 0 to 1. Default value is 0.
     * @param {number} b - The blue component in the range of 0 to 1. Default value is 0.
     * @param {number} a - The alpha component in the range of 0 to 1. Default value is 0.
     * @ignore
     */
    setBlendColor(r, g, b, a) {
        const c = this.blendColor;
        if ((r !== c.r) || (g !== c.g) || (b !== c.b) || (a !== c.a)) {
            this.gl.blendColor(r, g, b, a);
            c.set(r, g, b, a);
        }
    }

    setStencilState(stencilFront, stencilBack) {
        if (stencilFront || stencilBack) {
            this.setStencilTest(true);
            if (stencilFront === stencilBack) {

                // identical front/back stencil
                this.setStencilFunc(stencilFront.func, stencilFront.ref, stencilFront.readMask);
                this.setStencilOperation(stencilFront.fail, stencilFront.zfail, stencilFront.zpass, stencilFront.writeMask);

            } else {

                // front
                stencilFront ??= StencilParameters.DEFAULT;
                this.setStencilFuncFront(stencilFront.func, stencilFront.ref, stencilFront.readMask);
                this.setStencilOperationFront(stencilFront.fail, stencilFront.zfail, stencilFront.zpass, stencilFront.writeMask);

                // back
                stencilBack ??= StencilParameters.DEFAULT;
                this.setStencilFuncBack(stencilBack.func, stencilBack.ref, stencilBack.readMask);
                this.setStencilOperationBack(stencilBack.fail, stencilBack.zfail, stencilBack.zpass, stencilBack.writeMask);
            }
        } else {
            this.setStencilTest(false);
        }
    }

    setDepthState(depthState) {
        const currentDepthState = this.depthState;
        if (!currentDepthState.equals(depthState)) {
            const gl = this.gl;

            // write
            const write = depthState.write;
            if (currentDepthState.write !== write) {
                gl.depthMask(write);
            }

            // handle case where depth testing is off, but depth write is on => enable always test to depth write
            // Note on WebGL API behavior: When depth testing is disabled, writes to the depth buffer are also disabled.
            let { func, test } = depthState;
            if (!test && write) {
                test = true;
                func = FUNC_ALWAYS;
            }

            if (currentDepthState.func !== func) {
                gl.depthFunc(this.glComparison[func]);
            }

            if (currentDepthState.test !== test) {
                if (test) {
                    gl.enable(gl.DEPTH_TEST);
                } else {
                    gl.disable(gl.DEPTH_TEST);
                }
            }

            // depth bias
            const { depthBias, depthBiasSlope } = depthState;
            if (depthBias || depthBiasSlope) {

                // enable bias
                if (!this.depthBiasEnabled) {
                    this.depthBiasEnabled = true;
                    this.gl.enable(this.gl.POLYGON_OFFSET_FILL);
                }

                // values
                gl.polygonOffset(depthBiasSlope, depthBias);

            } else {

                // disable bias
                if (this.depthBiasEnabled) {
                    this.depthBiasEnabled = false;
                    this.gl.disable(this.gl.POLYGON_OFFSET_FILL);
                }
            }

            // update internal state
            currentDepthState.copy(depthState);
        }
    }

    setCullMode(cullMode) {
        if (this.cullMode !== cullMode) {
            if (cullMode === CULLFACE_NONE) {
                this.gl.disable(this.gl.CULL_FACE);
            } else {
                if (this.cullMode === CULLFACE_NONE) {
                    this.gl.enable(this.gl.CULL_FACE);
                }

                const mode = this.glCull[cullMode];
                if (this.cullFace !== mode) {
                    this.gl.cullFace(mode);
                    this.cullFace = mode;
                }
            }
            this.cullMode = cullMode;
        }
    }

    setFrontFace(frontFace) {
        if (this.frontFace !== frontFace) {
            const mode = this.glFrontFace[frontFace];
            this.gl.frontFace(mode);
            this.frontFace = frontFace;
        }
    }

    /**
     * Sets the active shader to be used during subsequent draw calls.
     *
     * @param {Shader} shader - The shader to assign to the device.
     * @param {boolean} [asyncCompile] - If true, rendering will be skipped until the shader is
     * compiled, otherwise the rendering will wait for the shader compilation to finish. Defaults
     * to false.
     */
    setShader(shader, asyncCompile = false) {
        if (shader !== this.shader) {
            this.shader = shader;
            this.shaderAsyncCompile = asyncCompile;

            // need to run activation / validation. A precompile pass skips the draws, see
            // startPrecompilePass
            this.shaderValid = this._precompilePass ? false : undefined;

            this._shaderSwitchesPerFrame++;
        }
    }

    activateShader() {

        const { shader } = this;
        const { impl } = shader;
        if (this.shaderValid === undefined) {

            if (shader.failed) {
                this.shaderValid = false;
            } else if (!shader.ready) {

                // if the shader is async compiled and can be skipped if not ready
                if (this.shaderAsyncCompile) {

                    // if the shader is linked, finalize it
                    if (impl.isLinked(this)) {
                        if (!impl.finalize(this, shader)) {
                            shader.failed = true;
                            this.shaderValid = false;
                        }
                    } else {
                        // skip the async shader rendering
                        this.shaderValid = false;
                    }

                } else {

                    // this cannot be skipped, wait for the shader to be ready
                    if (!impl.finalize(this, shader)) {
                        shader.failed = true;
                        this.shaderValid = false;
                    }
                }
            }
        }

        if (this.shaderValid === undefined) {
            // Set the active shader
            this.gl.useProgram(impl.glProgram);
            this.shaderValid = true;
        }
    }

    /**
     * Deletes the vertex array objects of all vertex buffers of this device.
     *
     * @ignore
     */
    clearVertexArrayObjectCache() {
        const gl = this.gl;
        this.unbindVertexArray();
        for (const buffer of this.buffers) {
            if (buffer.impl instanceof WebglVertexBuffer) {
                buffer.impl.deleteVertexArrays(gl);
            }
        }
    }

    /**
     * Sets whether the device is currently in fullscreen mode.
     *
     * @type {boolean}
     */
    set fullscreen(fullscreen) {
        if (fullscreen) {
            const canvas = this.gl.canvas;
            canvas.requestFullscreen();
        } else {
            document.exitFullscreen();
        }
    }

    /**
     * Gets whether the device is currently in fullscreen mode.
     *
     * @type {boolean}
     */
    get fullscreen() {
        return !!document.fullscreenElement;
    }

    // #if _DEBUG
    /** @private */
    _debugContextLossPending = false;
    // #endif

    /** @ignore */
    debugLoseContext(delay = 100) {
        Debug.call(() => {
            if (this._destroyed || this.contextLost || this._debugContextLossPending) {
                return;
            }

            const context = this.gl.getExtension('WEBGL_lose_context');
            if (!context) {
                Debug.warn('WEBGL_lose_context is unavailable.');
                return;
            }

            this._debugContextLossPending = true;
            this.once('devicerestored', () => {
                this._debugContextLossPending = false;
            });
            this.once('devicelost', () => {
                // The browser must dispatch the loss event before restoration can be requested.
                setTimeout(() => {
                    if (!this._destroyed) {
                        context.restoreContext();
                    }
                }, delay);
            });
            context.loseContext();
        });
    }
}

export { WebglGraphicsDevice };
