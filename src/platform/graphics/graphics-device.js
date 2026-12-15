import { version } from '../../core/core.js';
import { Debug } from '../../core/debug.js';
import { EventHandler } from '../../core/event-handler.js';
import { platform } from '../../core/platform.js';
import { now } from '../../core/time.js';
import { Vec2 } from '../../core/math/vec2.js';
import { Tracing } from '../../core/tracing.js';
import { Color } from '../../core/math/color.js';
import { TRACEID_BUFFERS, TRACEID_TEXTURES } from '../../core/constants.js';
import {
    BUFFER_STATIC,
    CULLFACE_BACK, CULLFACE_NONE,
    CLEARFLAG_COLOR, CLEARFLAG_DEPTH,
    INDEXFORMAT_UINT16,
    SEMANTIC_POSITION, TYPE_FLOAT32,
    PIXELFORMAT_RG11B10F, PIXELFORMAT_R16F, PIXELFORMAT_R32F, PIXELFORMAT_RG16F, PIXELFORMAT_RG32F,
    PIXELFORMAT_RGBA16F, PIXELFORMAT_RGBA32F,
    DISPLAYFORMAT_LDR,
    SHADERLANGUAGE_GLSL,
    semanticToLocation,
    FRONTFACE_CCW
} from './constants.js';
import { BlendState } from './blend-state.js';
import { BuiltInTextures } from './built-in-textures.js';
import { DepthState } from './depth-state.js';
import { IndexBuffer } from './index-buffer.js';
import { ScopeSpace } from './scope-space.js';
import { VertexBuffer } from './vertex-buffer.js';
import { VertexFormat } from './vertex-format.js';
import { StencilParameters } from './stencil-parameters.js';
import { DebugGraphics } from './debug-graphics.js';
import { StorageBuffer } from './storage-buffer.js';
import { UniformBuffer } from './uniform-buffer.js';

/**
 * @import { Compute } from './compute.js'
 * @import { DEVICETYPE_WEBGL2, DEVICETYPE_WEBGPU } from './constants.js'
 * @import { DynamicBuffers } from './dynamic-buffers.js'
 * @import { GpuProfiler } from './gpu-profiler.js'
 * @import { MeshInstanceStorage } from './mesh-instance-storage.js'
 * @import { RenderTarget } from './render-target.js'
 * @import { Shader } from './shader.js'
 * @import { ShaderChunkCollection } from './shader-chunk-collection.js'
 * @import { Texture } from './texture.js'
 * @import { DrawCommands } from './draw-commands.js';
 */

const _tempSet = new Set();
const _tempBlendState = new BlendState();
const _tempDepthState = new DepthState();

/**
 * The graphics device manages the underlying graphics context. It is responsible for submitting
 * render state changes and graphics primitives to the hardware. A graphics device is tied to a
 * specific canvas HTML element. It is valid to have more than one canvas element per page and
 * create a new graphics device against each.
 *
 * @category Graphics
 */
class GraphicsDevice extends EventHandler {
    /**
     * Fired when the canvas is resized. The handler is passed the new width and height as number
     * parameters.
     *
     * @event
     * @example
     * graphicsDevice.on('resizecanvas', (width, height) => {
     *     console.log(`The canvas was resized to ${width}x${height}`);
     * });
     */

    /**
     * Fired when the graphics context or device is lost, for example after a GPU driver reset or
     * a GPU process crash. Rendering is paused while the device is lost, and the engine attempts
     * to restore it. Stop application-owned GPU work, and do not assume that the `devicerestored`
     * event follows, as recovery is not guaranteed.
     *
     * @event
     * @example
     * graphicsDevice.on('devicelost', () => {
     *     console.log('The graphics device was lost');
     * });
     */
    static EVENT_DEVICELOST = 'devicelost';

    /**
     * Fired when the graphics context or device has been restored after a loss, and rendering
     * resumes. The engine recreates its GPU resources, but content generated on the GPU, such as
     * the contents of render targets and storage buffers, or runtime baked lightmaps, is lost and
     * needs to be generated again.
     *
     * @event
     * @example
     * graphicsDevice.on('devicerestored', () => {
     *     // regenerate the content generated on the GPU
     * });
     */
    static EVENT_DEVICERESTORED = 'devicerestored';

    /**
     * Fired when the graphics device could not be restored after a loss, for example when the
     * browser blocks access to the GPU after repeated GPU process crashes. The device stays lost,
     * and the `devicerestored` event does not follow. The handler is passed the error that caused
     * the failure. Only fired by a WebGPU device, as the browser does not report a WebGL context
     * that cannot be restored.
     *
     * @event
     * @example
     * graphicsDevice.on('devicerestorefailed', (error) => {
     *     console.error(`The graphics device could not be restored: ${error.message}`);
     * });
     */
    static EVENT_DEVICERESTOREFAILED = 'devicerestorefailed';

    /**
     * The canvas DOM element that provides the underlying WebGL context used by the graphics device.
     *
     * @type {HTMLCanvasElement}
     * @readonly
     */
    canvas;

    /**
     * The render target representing the main back-buffer.
     *
     * @type {RenderTarget|null}
     * @ignore
     */
    backBuffer = null;

    /**
     * The dimensions of the back buffer.
     *
     * @ignore
     */
    backBufferSize = new Vec2();

    /**
     * The pixel format of the back buffer. Typically PIXELFORMAT_RGBA8, PIXELFORMAT_BGRA8 or
     * PIXELFORMAT_RGB8.
     *
     * @ignore
     */
    backBufferFormat;

    /**
     * True if the back buffer should use anti-aliasing.
     */
    backBufferAntialias = false;

    /**
     * True if the deviceType is WebGPU
     *
     * @type {boolean}
     * @readonly
     */
    isWebGPU = false;

    /**
     * True if the deviceType is WebGL2
     *
     * @type {boolean}
     * @readonly
     */
    isWebGL2 = false;

    /**
     * True if the deviceType is Null
     *
     * @type {boolean}
     * @readonly
     */
    isNull = false;

    /**
     * True if the back-buffer is using HDR format, which means that the browser will display the
     * rendered images in high dynamic range mode. This is true if the options.displayFormat is set
     * to {@link DISPLAYFORMAT_HDR} when creating the graphics device using
     * {@link createGraphicsDevice}, and HDR is supported by the device.
     */
    isHdr = false;

    /**
     * The scope namespace for shader attributes and variables.
     *
     * @type {ScopeSpace}
     * @readonly
     */
    scope;

    /**
     * The maximum number of indirect draw calls that can be used within a single frame. Used on
     * WebGPU only. This needs to be adjusted based on the maximum number of draw calls that can
     * be used within a single frame. Defaults to 1024.
     */
    maxIndirectDrawCount = 1024;

    /**
     * The maximum number of indirect compute dispatches that can be used within a single frame.
     * Used on WebGPU only. Defaults to 256.
     */
    maxIndirectDispatchCount = 256;

    /**
     * The maximum supported texture anisotropy setting.
     *
     * @type {number}
     * @readonly
     */
    maxAnisotropy;

    /**
     * The maximum supported dimension of a cube map.
     *
     * @type {number}
     * @readonly
     */
    maxCubeMapSize;

    /**
     * The maximum supported dimension of a texture.
     *
     * @type {number}
     * @readonly
     */
    maxTextureSize;

    /**
     * The maximum supported dimension of a 3D texture (any axis).
     *
     * @type {number}
     * @readonly
     */
    maxVolumeSize;

    /**
     * The maximum supported number of color buffers attached to a render target.
     *
     * @type {number}
     * @readonly
     */
    maxColorAttachments = 1;

    /**
     * The highest shader precision supported by this graphics device. Can be 'highp', 'mediump' or
     * 'lowp'.
     *
     * @type {string}
     * @readonly
     */
    precision;

    /**
     * The number of hardware anti-aliasing samples used by the frame buffer.
     *
     * @readonly
     * @type {number}
     */
    samples;

    /**
     * The maximum supported number of hardware anti-aliasing samples.
     *
     * @readonly
     * @type {number}
     */
    maxSamples = 1;

    /**
     * True if the main framebuffer contains stencil attachment.
     *
     * @ignore
     * @type {boolean}
     */
    supportsStencil;

    /**
     * True if the device supports multi-draw. This is always supported on WebGPU, and support on
     * WebGL2 is optional, but pretty common.
     */
    supportsMultiDraw = true;

    /**
     * True if the device supports indirect draw calls, where the draw parameters are sourced from
     * a GPU buffer instead of being supplied by the CPU (WebGPU only). Also see
     * {@link MeshInstance#setIndirect}.
     *
     * @type {boolean}
     * @readonly
     */
    supportsIndirectDraw = false;

    /**
     * True if indirect draw commands can use a non-zero `firstInstance` (WebGPU only, requires the
     * `indirect-first-instance` feature). When false, the GPU skips any indirect draw whose
     * `firstInstance` is not zero. This applies to {@link DrawCommands#add} on WebGPU, and to the
     * commands written for {@link MeshInstance#setIndirect}.
     *
     * @type {boolean}
     * @readonly
     */
    supportsIndirectFirstInstance = false;

    /**
     * True if the vertex shaders can read the model and normal matrices of a mesh instance from
     * a storage buffer the device holds, see {@link GraphicsDevice#meshInstanceStorage} (WebGPU
     * only).
     *
     * @type {boolean}
     * @readonly
     * @ignore
     */
    supportsMeshInstanceStorage = false;

    /**
     * The storage of the per mesh instance data read by the vertex shaders, or null when not
     * supported, see {@link GraphicsDevice#supportsMeshInstanceStorage}.
     *
     * @type {MeshInstanceStorage|null}
     * @ignore
     */
    meshInstanceStorage = null;

    /**
     * True if the device supports compute shaders.
     *
     * @readonly
     * @type {boolean}
     */
    supportsCompute = false;

    /**
     * The shading language the engine generates its shaders in on this device,
     * {@link SHADERLANGUAGE_GLSL} or {@link SHADERLANGUAGE_WGSL}. Shader code selects the language
     * using this instead of the type of the device, so that the null device can generate either.
     *
     * @type {string}
     * @ignore
     */
    shaderLanguage = SHADERLANGUAGE_GLSL;

    /**
     * The platform chunks added to every GLSL vertex and fragment shader: `vertexHeader`,
     * `fragmentHeader` and `shared`. Null when the device cannot run GLSL shaders. Each device
     * implementation imports only its own chunks, so the chunks of other devices can be dropped by
     * tree-shaking.
     *
     * @type {ShaderChunkCollection|null}
     * @ignore
     */
    platformChunksGLSL = null;

    /**
     * The platform chunks added to every WGSL vertex and fragment shader: `vertexHeader`,
     * `fragmentHeader`, `shared` and `halfTypes`. Null when the device cannot run WGSL shaders.
     *
     * @type {ShaderChunkCollection|null}
     * @ignore
     */
    platformChunksWGSL = null;

    /**
     * The built-in includes available to every compute shader, keyed by include name. Null when the
     * device does not support compute shaders.
     *
     * @type {ShaderChunkCollection|null}
     * @ignore
     */
    computeChunks = null;

    /**
     * The features installed on the device, so that each is installed once.
     *
     * @type {Set<object>}
     * @ignore
     */
    features = new Set();

    /**
     * The names of the features installed on the device, recorded in debug builds only. Debug
     * checks ask for a feature by name, so that they do not import, and bundle, the feature itself.
     *
     * @type {Set<string>}
     * @ignore
     */
    featureNames = new Set();

    /**
     * True if the device can read from StorageTexture in the compute shader. By default, the
     * storage texture can be only used with the write operation.
     * When a shader uses this feature, add a `requires` directive to signal non-portability at the
     * top of the WGSL shader code. The shader define `CAPS_STORAGE_TEXTURE_READ` is set when this
     * capability is available.
     * ```wgsl
     * requires readonly_and_readwrite_storage_textures;
     * ```
     *
     * @readonly
     * @type {boolean}
     */
    supportsStorageTextureRead = false;

    /**
     * True if the device supports subgroup operations in shaders (WebGPU only). When supported,
     * compute and fragment shaders can use WGSL subgroup builtins such as `subgroupBroadcast`,
     * `subgroupAll`, `subgroupAny`, `subgroupAdd`, `subgroupShuffle`, etc. The `enable subgroups;`
     * directive is automatically injected into WGSL shaders when this feature is available.
     *
     * @type {boolean}
     * @readonly
     */
    supportsSubgroups = false;

    /**
     * True if the device supports subgroup size control (WebGPU only). This depends on
     * {@link supportsSubgroups} and, when available, allows a compute shader to pin its execution
     * to a specific subgroup size (a power of two within the {@link minSubgroupSize} to
     * {@link maxSubgroupSize} range) via the WGSL `@subgroup_size` attribute. The
     * `subgroup-size-control` device feature is automatically requested when this is supported, and
     * the shader define `CAPS_SUBGROUP_SIZE_CONTROL` is set for conditional compilation.
     *
     * @type {boolean}
     * @readonly
     */
    supportsSubgroupSizeControl = false;

    /**
     * True if the device supports the WGSL subgroup_uniformity extension, which allows
     * subgroup functionality to be considered uniform in more cases during shader compilation.
     * This is automatically enabled via the `enable subgroups;` directive when
     * {@link supportsSubgroups} is true.
     *
     * @readonly
     * @type {boolean}
     */
    supportsSubgroupUniformity = false;

    /**
     * True if the device supports the WGSL subgroup_id extension, which provides access to
     * `subgroup_id` and `num_subgroups` built-in values in workgroups. The `requires subgroup_id;`
     * directive is automatically injected into WGSL shaders when this feature is available.
     *
     * @type {boolean}
     * @readonly
     */
    supportsSubgroupId = false;

    /**
     * True if the device supports the WGSL `linear_indexing` extension, which provides the
     * `global_invocation_index` and `workgroup_index` built-in values in compute shaders. The
     * `requires linear_indexing;` directive is then automatically injected for compute shader
     * modules, and the shader define `CAPS_LINEAR_INDEXING` is set for conditional
     * compilation.
     *
     * @type {boolean}
     * @readonly
     */
    supportsLinearIndexing = false;

    /**
     * True if the device supports the WGSL `pointer_composite_access` language feature, which
     * provides syntactic sugar for dereferencing pointers to composite types: `p.field` and
     * `p[i]` may be written instead of `(*p).field` and `(*p)[i]`. The
     * `requires pointer_composite_access;` directive is automatically injected into WGSL
     * shaders when this feature is available, and the shader define
     * `CAPS_POINTER_COMPOSITE_ACCESS` is set for conditional compilation.
     *
     * @type {boolean}
     * @readonly
     */
    supportsPointerCompositeAccess = false;

    /**
     * True if the device supports the WGSL `packed_4x8_integer_dot_product` language feature,
     * which exposes the DP4a-family built-in functions for 8-bit packed integer dot products:
     * `dot4U8Packed`, `dot4I8Packed`, and the `pack4x{I,U}8`, `pack4x{I,U}8Clamp`,
     * `unpack4x{I,U}8` helpers. Useful for accelerating quantized inference and similar
     * integer-heavy compute workloads. The `requires packed_4x8_integer_dot_product;`
     * directive is automatically injected into WGSL shaders when this feature is available,
     * and the shader define `CAPS_PACKED_4X8_INTEGER_DOT_PRODUCT` is set for conditional
     * compilation.
     *
     * @type {boolean}
     * @readonly
     */
    supportsPacked4x8IntegerDotProduct = false;

    /**
     * True if the device supports the WGSL `texture_and_sampler_let` language feature, which
     * allows assigning texture and sampler variables to `let` bindings within a WGSL shader
     * (preparation for bindless-style indirection patterns). The
     * `requires texture_and_sampler_let;` directive is automatically injected into WGSL
     * shaders when this feature is available, and the shader define
     * `CAPS_TEXTURE_AND_SAMPLER_LET` is set for conditional compilation.
     *
     * @type {boolean}
     * @readonly
     */
    supportsTextureAndSamplerLet = false;

    /**
     * True if the device supports the WGSL `unrestricted_pointer_parameters` language feature,
     * which allows passing pointers in the `storage`, `uniform`, and `workgroup` address spaces
     * as function arguments. The `requires unrestricted_pointer_parameters;` directive is
     * automatically injected into WGSL shaders when this feature is available, and the shader
     * define `CAPS_UNRESTRICTED_POINTER_PARAMETERS` is set for conditional compilation.
     *
     * @type {boolean}
     * @readonly
     */
    supportsUnrestrictedPointerParameters = false;

    /**
     * Maximum subgroup (warp/wavefront) size reported for the device. Zero means either the device
     * does not expose subgroup sizes, or the WebGPU implementation did not report the value.
     *
     * @type {number}
     * @readonly
     */
    maxSubgroupSize = 0;

    /**
     * Minimum subgroup (warp/wavefront) size reported for the device. Zero means either the device
     * does not expose subgroup sizes, or the WebGPU implementation did not report the value.
     *
     * @type {number}
     * @readonly
     */
    minSubgroupSize = 0;

    /**
     * Currently active render target.
     *
     * @type {RenderTarget|null}
     * @ignore
     */
    renderTarget = null;

    /**
     * Array of objects that need to be re-initialized after a context restore event
     *
     * @type {Shader[]}
     * @ignore
     */
    shaders = [];

    /**
     * When true, the forward render passes skip a draw whose shader has not finished compiling,
     * instead of waiting for the compilation to finish. A shader compiled for the first time
     * during gameplay - a new material variant, for example - then does not stall the frame: the
     * mesh instances using it are drawn from the frame its compilation completes, a few frames
     * later. It has an effect where shaders compile in parallel, which is WebGL2 with the
     * KHR_parallel_shader_compile extension. Shaders needed from the start can be compiled during
     * loading with {@link AppBase#precompile}. Defaults to false.
     *
     * @type {boolean}
     */
    asyncShaderCompile = false;

    /**
     * True while a precompile pass renders, see {@link GraphicsDevice#startPrecompilePass}.
     *
     * @type {boolean}
     * @ignore
     */
    _precompilePass = false;

    /**
     * True when a precompile, see {@link AppBase#precompile}, needs a warm-up step to fully compile
     * the shaders. On some backends a shader is not fully compiled when its compilation reports
     * completion - the browser finishes compiling it the first time it is used for a draw, which
     * then causes a stall during rendering. For example, WebGL in Chrome on macOS translates it
     * to Metal, and compiles it for the GPU only when it first draws with it.
     *
     * On such a device, once the shaders have compiled, the precompile renders the frame once more
     * with the draws enabled - the warm-up - so that this last step happens during loading instead.
     *
     * @type {boolean}
     * @ignore
     */
    precompileNeedsWarmup = false;

    /**
     * True while the warm-up of a precompile renders, see
     * {@link GraphicsDevice#precompileNeedsWarmup}. The precompile passes then draw, while
     * otherwise they skip the draws.
     *
     * @type {boolean}
     * @ignore
     */
    precompileWarmup = false;

    /**
     * A set of currently created textures.
     *
     * @type {Set<Texture>}
     * @ignore
     */
    textures = new Set();

    /**
     * A set of textures that need to be uploaded to the GPU.
     *
     * @type {Set<Texture>}
     * @ignore
     */
    texturesToUpload = new Set();

    /**
     * A set of currently created render targets.
     *
     * @type {Set<RenderTarget>}
     * @ignore
     */
    targets = new Set();

    /**
     * A version number that is incremented every frame. This is used to detect if some object were
     * invalidated.
     *
     * @ignore
     */
    renderVersion = 0;

    /**
     * Index of the currently active render pass.
     *
     * @type {number}
     * @ignore
     */
    renderPassIndex = 0;

    /** @type {boolean} */
    insideRenderPass = false;

    /**
     * True if the device binds the mesh resources through bind groups: the textures and samplers
     * in the mesh bind group and the per-draw mesh uniforms in a dynamic uniform buffer (WebGPU).
     * Otherwise they are set individually through the scope. Uniform buffers for the view and the
     * materials are used on every device.
     *
     * @ignore
     */
    usesMeshBindGroups = false;

    /**
     * True if the device supports rendering with a reversed depth buffer, see
     * {@link CameraComponent#reverseZ}. Supported on WebGPU.
     *
     * @type {boolean}
     * @readonly
     */
    supportsReverseZ = false;

    /**
     * True if the device supports clip distances (WebGPU only). Clip distances allow you to restrict
     * primitives' clip volume with user-defined half-spaces in the output of vertex stage.
     */
    supportsClipDistances = false;

    /**
     * True if the device supports transient ("memoryless") render target attachments (WebGPU only).
     * When supported, attachments that are only used within a single render pass (cleared on load
     * and discarded on store) can be allocated as memoryless, allowing tile-based GPUs to keep their
     * contents in on-chip memory and avoid VRAM allocation. See the `transientColor` /
     * `transientDepth` options of {@link RenderTarget} and {@link createGraphicsDevice}.
     *
     * @type {boolean}
     * @readonly
     */
    supportsTransientAttachments = false;

    /**
     * True if the device supports the WebGPU 'texture-formats-tier1' feature (WebGPU only). When
     * available, 16-bit unorm and snorm texture formats become usable, the 8-bit snorm formats
     * become renderable, blendable and multisample-capable, and a wider set of 8-bit and 16-bit
     * formats can be bound as storage textures. Implied by {@link supportsTextureFormatsTier2}.
     *
     * @type {boolean}
     * @readonly
     */
    supportsTextureFormatsTier1 = false;

    /**
     * True if the device supports the WebGPU 'texture-formats-tier2' feature (WebGPU only). This
     * extends tier 1 and enables read-write storage access for additional texture formats.
     *
     * @type {boolean}
     * @readonly
     */
    supportsTextureFormatsTier2 = false;

    /**
     * True if the device supports primitive index in fragment shaders (WebGPU only). When
     * supported, fragment shaders can access the `pcPrimitiveIndex` built-in variable which
     * uniquely identifies the current primitive being processed.
     *
     * @type {boolean}
     * @readonly
     */
    supportsPrimitiveIndex = false;

    /**
     * True if the device supports dual-source blending, which allows a fragment shader to output a
     * secondary color used by the source 1 blend factors.
     *
     * @type {boolean}
     * @readonly
     */
    supportsDualSourceBlending = false;

    /**
     * True if the device supports independent blending, which allows each color attachment of a
     * render target to use its own blend state and color write mask, specified using
     * {@link BlendState#setAttachment}. When false, the state of the attachment 0 is used for all
     * attachments.
     *
     * @type {boolean}
     * @readonly
     */
    supportsIndependentBlending = false;

    /**
     * True if the device supports 16-bit floating-point types in shaders (WebGPU only). When
     * supported, shaders can use native WGSL types: `f16`, `vec2h`, `vec3h`, `vec4h`, `mat2x2h`,
     * `mat3x3h`, `mat4x4h`. For convenience, PlayCanvas also provides type aliases (`half`,
     * `half2`, `half3`, `half4`, `half2x2`, `half3x3`, `half4x4`) that resolve to f16 types when
     * supported, or fall back to f32 types when not supported.
     *
     * @type {boolean}
     * @readonly
     */
    supportsShaderF16 = false;

    /**
     * True if the device supports 64-bit unsigned atomic minimum and maximum operations on
     * `atomic<vec2u>` values in storage buffers (WebGPU only). Component 0 holds the least
     * significant 32 bits and component 1 the most significant 32 bits, and the values are
     * compared as a single 64-bit unsigned integer. Shaders use the `atomicStoreMin` and
     * `atomicStoreMax` built-in functions, which do not return a value; `atomicLoad` is not
     * available, so read the results in a later pass by binding the buffer as `array<vec2u>`. A
     * typical use is a visibility buffer for software rasterization, with the depth in the most
     * significant bits and an ID in the least significant bits. The
     * `enable atomic_vec2u_min_max;` directive is automatically injected into WGSL shaders, and
     * the shader define `CAPS_ATOMIC_VEC2U_MIN_MAX` is set, when this feature is available.
     *
     * @type {boolean}
     * @readonly
     */
    supportsAtomicVec2uMinMax = false;

    /**
     * True if HTML elements (e.g. `<div>`) can be used as texture sources via the HTML-in-Canvas
     * API. When supported, an HTML element with the `drawable` attribute, appended to a canvas with
     * the `content="drawable"` attribute, can be passed to {@link Texture#setSource} and rendered as
     * a live texture in the 3D scene.
     *
     * @type {boolean}
     * @readonly
     */
    supportsHtmlTextures = false;

    /**
     * True if 32-bit floating-point textures can be used as a frame buffer.
     *
     * @type {boolean}
     * @readonly
     */
    textureFloatRenderable;

    /**
     * True if 16-bit floating-point textures can be used as a frame buffer.
     *
     * @type {boolean}
     * @readonly
     */
    textureHalfFloatRenderable;

    /**
     * True if small-float textures with format {@link PIXELFORMAT_RG11B10F} can be used as a frame
     * buffer. On WebGL2 this requires the EXT_color_buffer_float extension, and so matches
     * {@link GraphicsDevice#textureFloatRenderable}. It is optional on WebGPU device.
     *
     * @type {boolean}
     * @readonly
     */
    textureRG11B10Renderable = false;

    /**
     * True if filtering can be applied when sampling float textures.
     *
     * @type {boolean}
     * @readonly
     */
    textureFloatFilterable = false;

    /**
     * True if blending can be used when rendering to 32-bit floating-point render targets. Note that
     * 16-bit floating-point render targets are always blendable when they are renderable.
     *
     * @type {boolean}
     * @readonly
     */
    textureFloatBlendable = false;

    /**
     * A vertex buffer representing a quad.
     *
     * @type {VertexBuffer}
     * @ignore
     */
    quadVertexBuffer;

    /**
     * An index buffer for drawing a quad as an indexed triangle list.
     * Contains 6 indices: [0, 1, 2, 2, 1, 3] forming two triangles.
     *
     * @type {IndexBuffer}
     * @ignore
     */
    quadIndexBuffer;

    /**
     * The textures the engine binds in place of a texture it was not given.
     *
     * @type {BuiltInTextures}
     * @ignore
     */
    builtInTextures;

    /**
     * An object representing current blend state
     *
     * @ignore
     */
    blendState = new BlendState();

    /**
     * The current depth state.
     *
     * @ignore
     */
    depthState = new DepthState();

    /**
     * True if stencil is enabled and stencilFront and stencilBack are used
     *
     * @ignore
     */
    stencilEnabled = false;

    /**
     * The current front stencil parameters.
     *
     * @ignore
     */
    stencilFront = new StencilParameters();

    /**
     * The current back stencil parameters.
     *
     * @ignore
     */
    stencilBack = new StencilParameters();

    /**
     * The dynamic buffer manager.
     *
     * @type {DynamicBuffers}
     * @ignore
     */
    dynamicBuffers;

    /**
     * The GPU profiler.
     *
     * @type {GpuProfiler}
     */
    gpuProfiler;

    /** @ignore */
    _destroyed = false;

    defaultClearOptions = {
        color: [0, 0, 0, 1],
        depth: 1,
        stencil: 0,
        flags: CLEARFLAG_COLOR | CLEARFLAG_DEPTH
    };

    /**
     * The current client rect.
     *
     * @type {{ width: number, height: number }}
     * @ignore
     */
    clientRect = {
        width: 0,
        height: 0
    };

    /**
     * A very heavy handed way to force all shaders to be rebuilt. Avoid using as much as possible.
     *
     * @ignore
     */
    _shadersDirty = false;

    /**
     * A list of shader defines based on the capabilities of the device.
     *
     * @type {Map<string, string>}
     * @ignore
     */
    capsDefines = new Map();

    /**
     * A version number incremented at the end of every frame. Frame-scoped draw commands are
     * stamped with it, see {@link DrawCommands#validUntilVersion}.
     *
     * @ignore
     */
    drawCommandsVersion = 0;

    static EVENT_RESIZE = 'resizecanvas';

    constructor(canvas, options) {
        super();

        this.canvas = canvas;
        if ('setAttribute' in canvas) {
            canvas.setAttribute('data-engine', `PlayCanvas ${version}`);
        }

        // copy options and handle defaults
        this.initOptions = { ...options };
        this.initOptions.alpha ??= true;
        this.initOptions.depth ??= true;
        this.initOptions.stencil ??= true;
        this.initOptions.antialias ??= true;
        this.initOptions.powerPreference ??= 'high-performance';
        this.initOptions.displayFormat ??= DISPLAYFORMAT_LDR;
        this.initOptions.transientColor ??= false;
        this.initOptions.transientDepth ??= false;

        // If WebXR is exposed, default to an XR-suitable GPU
        this.initOptions.xrCompatible ??= platform.browser && !!navigator.xr;

        // Some devices window.devicePixelRatio can be less than one
        // eg Oculus Quest 1 which returns a window.devicePixelRatio of 0.8
        this._maxPixelRatio = platform.browser ? Math.min(1, window.devicePixelRatio) : 1;

        this.buffers = new Set();

        this._vram = {
            texShadow: 0,
            texAsset: 0,
            texLightmap: 0,
            tex: 0,
            vb: 0,
            ib: 0,
            ub: 0,
            sb: 0,

            // the totals, read by AppStats#vram of every application on this device
            get totalUsed() {
                return this.tex + this.vb + this.ib + this.ub + this.sb;
            },
            get geom() {
                return this.vb + this.ib;
            },
            get buffers() {
                return this.ub + this.sb;
            }
        };

        this._shaderStats = {
            vsCompiled: 0,
            fsCompiled: 0,
            linked: 0,
            materialShaders: 0,
            compileTime: 0
        };

        this.initializeContextCaches();

        // Profiler stats
        this._drawCallsPerFrame = 0;
        this._shaderSwitchesPerFrame = 0;
        this._computeDispatchesPerFrame = 0;
        this._computePassesPerFrame = 0;

        this._primitiveCount = 0;
        this._renderTargetCreationTime = 0;

        // Create the ScopeNamespace for shader attributes and variables
        this.scope = new ScopeSpace('Device');

        this.textureBias = this.scope.resolve('textureBias');
        this.textureBias.setValue(0.0);

        // initialize the client rect from the canvas, so that it is valid before the first frame
        // update. This allows functions like CameraComponent#screenToWorld to work correctly when
        // called from a script's initialize / postInitialize, which run before the first device
        // update (see https://github.com/playcanvas/engine/issues/8932).
        this.updateClientRect();
    }

    /**
     * Function that executes after the device has been created.
     */
    postInit() {

        // create quad vertex buffer
        const vertexFormat = new VertexFormat(this, [
            { semantic: SEMANTIC_POSITION, components: 2, type: TYPE_FLOAT32 }
        ]);
        const positions = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
        this.quadVertexBuffer = new VertexBuffer(this, vertexFormat, 4, {
            data: positions
        });

        // create quad index buffer for indexed triangle list (two triangles forming a quad)
        const indices = new Uint16Array([0, 1, 2, 2, 1, 3]);
        this.quadIndexBuffer = new IndexBuffer(this, INDEXFORMAT_UINT16, 6, BUFFER_STATIC, indices.buffer);

        // create the substitute textures the rendering falls back on, which cannot be created
        // while rendering (see BuiltInTextures)
        this.builtInTextures = new BuiltInTextures(this);
    }

    /**
     * Initialize the map of device capabilities, which are supplied to shaders as defines.
     *
     * @ignore
     */
    initCapsDefines() {
        const { capsDefines } = this;
        capsDefines.clear();
        if (this.textureFloatFilterable) capsDefines.set('CAPS_TEXTURE_FLOAT_FILTERABLE', '');
        if (this.textureFloatRenderable) capsDefines.set('CAPS_TEXTURE_FLOAT_RENDERABLE', '');
        if (this.supportsMultiDraw) capsDefines.set('CAPS_MULTI_DRAW', '');
        if (this.supportsDualSourceBlending) capsDefines.set('CAPS_DUAL_SOURCE_BLENDING', '');
        if (this.supportsPrimitiveIndex) capsDefines.set('CAPS_PRIMITIVE_INDEX', '');
        if (this.supportsShaderF16) capsDefines.set('CAPS_SHADER_F16', '');
        if (this.supportsAtomicVec2uMinMax) capsDefines.set('CAPS_ATOMIC_VEC2U_MIN_MAX', '');
        if (this.supportsSubgroups) capsDefines.set('CAPS_SUBGROUPS', '');
        if (this.supportsSubgroupSizeControl) capsDefines.set('CAPS_SUBGROUP_SIZE_CONTROL', '');
        if (this.supportsSubgroupId) capsDefines.set('CAPS_SUBGROUP_ID', '');
        if (this.supportsLinearIndexing) capsDefines.set('CAPS_LINEAR_INDEXING', '');
        if (this.supportsUnrestrictedPointerParameters) capsDefines.set('CAPS_UNRESTRICTED_POINTER_PARAMETERS', '');
        if (this.supportsPointerCompositeAccess) capsDefines.set('CAPS_POINTER_COMPOSITE_ACCESS', '');
        if (this.supportsPacked4x8IntegerDotProduct) capsDefines.set('CAPS_PACKED_4X8_INTEGER_DOT_PRODUCT', '');
        if (this.supportsTextureAndSamplerLet) capsDefines.set('CAPS_TEXTURE_AND_SAMPLER_LET', '');
        if (this.supportsStorageTextureRead) capsDefines.set('CAPS_STORAGE_TEXTURE_READ', '');

        // Platform defines
        if (platform.desktop) capsDefines.set('PLATFORM_DESKTOP', '');
        if (platform.mobile) capsDefines.set('PLATFORM_MOBILE', '');
        if (platform.android) capsDefines.set('PLATFORM_ANDROID', '');
        if (platform.ios) capsDefines.set('PLATFORM_IOS', '');
    }

    /**
     * Samples existing resource registries for diagnostic overlays. Counts include internal
     * resources; dynamic uniform buffers count backing GPU buffers, not suballocations or staging
     * buffers. This walks the buffer registry and should only be called at diagnostic refresh rates.
     *
     * @param {Map<string, number>} counts - Receives the current counts, replacing previous values.
     * @ignore
     */
    getResourceCounts(counts) {
        let vertexBuffers = 0;
        let indexBuffers = 0;
        let uniformBuffers = this.dynamicBuffers?.bufferCount ?? 0;
        let storageBuffers = 0;
        for (const buffer of this.buffers) {
            if (buffer instanceof VertexBuffer) vertexBuffers++;
            else if (buffer instanceof IndexBuffer) indexBuffers++;
            else if (buffer instanceof UniformBuffer) uniformBuffers++;
            else if (buffer instanceof StorageBuffer) storageBuffers++;
            else Debug.assert(false);
        }
        counts.set('vertexBuffers', vertexBuffers);
        counts.set('indexBuffers', indexBuffers);
        counts.set('uniformBuffers', uniformBuffers);
        counts.set('storageBuffers', storageBuffers);
        counts.set('textures', this.textures.size);
        counts.set('renderTargets', this.targets.size);
        counts.set('shaders', this.shaders.length);
    }

    /**
     * Destroy the graphics device.
     */
    destroy() {
        // fire the destroy event.
        // textures and other device resources may destroy themselves in response.
        this.fire('destroy');

        this.quadVertexBuffer?.destroy();
        this.quadVertexBuffer = null;

        this.quadIndexBuffer?.destroy();
        this.quadIndexBuffer = null;

        this.builtInTextures?.destroy();
        this.builtInTextures = null;

        this.dynamicBuffers?.destroy();
        this.dynamicBuffers = null;

        this.gpuProfiler?.destroy();
        this.gpuProfiler = null;

        // after the destroy event, whose listeners may free the slots of their mesh instances
        this.meshInstanceStorage?.destroy();
        this.meshInstanceStorage = null;

        this._destroyed = true;
    }

    onDestroyShader(shader) {
        this.fire('destroy:shader', shader);

        const idx = this.shaders.indexOf(shader);
        if (idx !== -1) {
            this.shaders.splice(idx, 1);
        }
    }

    /**
     * Called when a texture is destroyed to remove it from internal tracking structures.
     *
     * @param {Texture} texture - The texture being destroyed.
     * @ignore
     */
    onTextureDestroyed(texture) {
        this.textures.delete(texture);
        this.texturesToUpload.delete(texture);
        this.scope.removeValue(texture);
    }

    // executes after the extended classes have executed their destroy function
    postDestroy() {
        this.scope = null;
        this.canvas = null;
    }

    /**
     * Called when the device context was lost. It releases all context related resources.
     *
     * @ignore
     */
    loseContext() {

        Debug.log('GraphicsDevice: Graphics context lost.');

        this.contextLost = true;

        // force the back-buffer to be recreated on restore
        this.backBufferSize.set(-1, -1);

        // release textures
        for (const texture of this.textures) {
            texture.loseContext();
        }

        // release vertex and index buffers
        for (const buffer of this.buffers) {
            buffer.loseContext();
        }

        // Reset all render targets so they'll be recreated as required.
        // TODO: a solution for the case where a render target contains something
        // that was previously generated that needs to be re-rendered.
        for (const target of this.targets) {
            target.loseContext();
        }

        this.gpuProfiler?.loseContext();
    }

    /**
     * Called when the device context is restored. It reinitializes all context related resources.
     *
     * @ignore
     */
    restoreContext() {

        Debug.log('GraphicsDevice: Graphics context restored.');

        this.contextLost = false;

        this.initializeRenderState();
        this.initializeContextCaches();

        // Recreate buffer GPU objects; vertex/index reupload from CPU storage, storage buffers empty
        for (const buffer of this.buffers) {
            buffer.restoreContext();
        }

        this.gpuProfiler?.restoreContext?.();
    }

    /**
     * Reports whether the device is lost or destroyed, including a native loss whose event has not
     * arrived yet.
     *
     * @returns {boolean} Whether the device is lost or destroyed.
     * @ignore
     */
    isContextLost() {
        return !!this.contextLost || this._destroyed;
    }

    /**
     * Forces an actual graphics context or device loss for testing, then attempts recovery after
     * the specified delay. Only has an effect in debug builds on WebGL and WebGPU. Calls made while
     * a loss or recovery is pending are ignored. Recovery is asynchronous and is not guaranteed
     * to succeed. Listen for `devicelost` and `devicerestored` to observe the recovery lifecycle.
     *
     * @param {number} [delay] - Delay in milliseconds after loss is observed before attempting
     * recovery. Defaults to 100.
     * @ignore
     * @example
     * app.graphicsDevice.debugLoseContext(1000);
     */
    debugLoseContext(delay = 100) {
    }

    // don't stringify GraphicsDevice to JSON by JSON.stringify
    toJSON(key) {
        return undefined;
    }

    initializeContextCaches() {
        this.vertexBuffers = [];
        this.shader = null;
        this.shaderValid = undefined;
        this.shaderAsyncCompile = false;
        this.renderTarget = null;
    }

    initializeRenderState() {

        this.blendState = new BlendState();
        this.depthState = new DepthState();
        this.cullMode = CULLFACE_BACK;
        this.frontFace = FRONTFACE_CCW;
        this.alphaToCoverage = false;

        // Cached viewport and scissor dimensions
        this.vx = this.vy = this.vw = this.vh = 0;
        this.sx = this.sy = this.sw = this.sh = 0;

        this.blendColor = new Color(0, 0, 0, 0);
    }

    // ---- deprecated block start ----

    /**
     * @deprecated The limit has been removed.
     * @ignore
     */
    get boneLimit() {
        Debug.deprecated('GraphicsDevice#boneLimit is deprecated and the limit has been removed.');
        return 1024;
    }

    /**
     * @deprecated Use GraphicsDevice#isWebGL2 instead.
     * @ignore
     */
    get webgl2() {
        Debug.deprecated('GraphicsDevice#webgl2 is deprecated, use GraphicsDevice#isWebGL2 instead.');
        return this.isWebGL2;
    }

    /**
     * @deprecated Always returns true.
     * @ignore
     */
    get textureFloatHighPrecision() {
        Debug.deprecated('GraphicsDevice#textureFloatHighPrecision is deprecated and always returns true.');
        return true;
    }

    /**
     * @deprecated Always returns true.
     * @ignore
     */
    get extBlendMinmax() {
        Debug.deprecated('GraphicsDevice#extBlendMinmax is deprecated as it is always true.');
        return true;
    }

    /**
     * @deprecated Always returns true.
     * @ignore
     */
    get extTextureHalfFloat() {
        Debug.deprecated('GraphicsDevice#extTextureHalfFloat is deprecated as it is always true.');
        return true;
    }

    /**
     * @deprecated Always returns true.
     * @ignore
     */
    get extTextureLod() {
        Debug.deprecated('GraphicsDevice#extTextureLod is deprecated as it is always true.');
        return true;
    }

    /**
     * @deprecated Always returns true.
     * @ignore
     */
    get textureHalfFloatFilterable() {
        Debug.deprecated('GraphicsDevice#textureHalfFloatFilterable is deprecated as it is always true.');
        return true;
    }

    /**
     * @deprecated Always returns true.
     * @ignore
     */
    get supportsMrt() {
        Debug.deprecated('GraphicsDevice#supportsMrt is deprecated as it is always true.');
        return true;
    }

    /**
     * @deprecated Always returns true.
     * @ignore
     */
    get supportsVolumeTextures() {
        Debug.deprecated('GraphicsDevice#supportsVolumeTextures is deprecated as it is always true.');
        return true;
    }

    /**
     * @deprecated Always returns true.
     * @ignore
     */
    get supportsInstancing() {
        Debug.deprecated('GraphicsDevice#supportsInstancing is deprecated as it is always true.');
        return true;
    }

    /**
     * @deprecated Always returns true.
     * @ignore
     */
    get textureHalfFloatUpdatable() {
        Debug.deprecated('GraphicsDevice#textureHalfFloatUpdatable is deprecated as it is always true.');
        return true;
    }

    /**
     * @deprecated Always returns true.
     * @ignore
     */
    get extTextureFloat() {
        Debug.deprecated('GraphicsDevice#extTextureFloat is deprecated as it is always true');
        return true;
    }

    /**
     * @deprecated Always returns true.
     * @ignore
     */
    get extStandardDerivatives() {
        Debug.deprecated('GraphicsDevice#extStandardDerivatives is deprecated as it is always true.');
        return true;
    }

    /**
     * @deprecated Use GraphicsDevice.setBlendState instead.
     * @param {number} blendSrc - The blend mode. Can be any of the BLENDMODE_* constants.
     * @param {number} blendDst - The blend mode. Can be any of the BLENDMODE_* constants.
     * @ignore
     */
    setBlendFunction(blendSrc, blendDst) {
        Debug.deprecated('GraphicsDevice#setBlendFunction is deprecated, use GraphicsDevice.setBlendState instead.');
        const currentBlendState = this.blendState;
        _tempBlendState.copy(currentBlendState);
        _tempBlendState.setColorBlend(currentBlendState.colorOp, blendSrc, blendDst);
        _tempBlendState.setAlphaBlend(currentBlendState.alphaOp, blendSrc, blendDst);
        this.setBlendState(_tempBlendState);
    }

    /**
     * @deprecated Use GraphicsDevice.setBlendState instead.
     * @param {number} blendSrc - The blend mode. Can be any of the BLENDMODE_* constants.
     * @param {number} blendDst - The blend mode. Can be any of the BLENDMODE_* constants.
     * @param {number} blendSrcAlpha - The blend mode. Can be any of the BLENDMODE_* constants.
     * @param {number} blendDstAlpha - The blend mode. Can be any of the BLENDMODE_* constants.
     * @ignore
     */
    setBlendFunctionSeparate(blendSrc, blendDst, blendSrcAlpha, blendDstAlpha) {
        Debug.deprecated('GraphicsDevice#setBlendFunctionSeparate is deprecated, use GraphicsDevice.setBlendState instead.');
        const currentBlendState = this.blendState;
        _tempBlendState.copy(currentBlendState);
        _tempBlendState.setColorBlend(currentBlendState.colorOp, blendSrc, blendDst);
        _tempBlendState.setAlphaBlend(currentBlendState.alphaOp, blendSrcAlpha, blendDstAlpha);
        this.setBlendState(_tempBlendState);
    }

    /**
     * @deprecated Use GraphicsDevice.setBlendState instead.
     * @param {number} blendEquation - The blend equation. Can be any of the BLENDEQUATION_*
     * constants.
     * @ignore
     */
    setBlendEquation(blendEquation) {
        Debug.deprecated('GraphicsDevice#setBlendEquation is deprecated, use GraphicsDevice.setBlendState instead.');
        const currentBlendState = this.blendState;
        _tempBlendState.copy(currentBlendState);
        _tempBlendState.setColorBlend(blendEquation, currentBlendState.colorSrcFactor, currentBlendState.colorDstFactor);
        _tempBlendState.setAlphaBlend(blendEquation, currentBlendState.alphaSrcFactor, currentBlendState.alphaDstFactor);
        this.setBlendState(_tempBlendState);
    }

    /**
     * @deprecated Use GraphicsDevice.setBlendState instead.
     * @param {number} blendEquation - The blend equation. Can be any of the BLENDEQUATION_*
     * constants.
     * @param {number} blendAlphaEquation - The blend equation. Can be any of the BLENDEQUATION_*
     * constants.
     * @ignore
     */
    setBlendEquationSeparate(blendEquation, blendAlphaEquation) {
        Debug.deprecated('GraphicsDevice#setBlendEquationSeparate is deprecated, use GraphicsDevice.setBlendState instead.');
        const currentBlendState = this.blendState;
        _tempBlendState.copy(currentBlendState);
        _tempBlendState.setColorBlend(blendEquation, currentBlendState.colorSrcFactor, currentBlendState.colorDstFactor);
        _tempBlendState.setAlphaBlend(blendAlphaEquation, currentBlendState.alphaSrcFactor, currentBlendState.alphaDstFactor);
        this.setBlendState(_tempBlendState);
    }

    /**
     * @deprecated Use GraphicsDevice.setBlendState instead.
     * @param {boolean} redWrite - True to enable writing of the red channel and false otherwise.
     * @param {boolean} greenWrite - True to enable writing of the green channel and false otherwise.
     * @param {boolean} blueWrite - True to enable writing of the blue channel and false otherwise.
     * @param {boolean} alphaWrite - True to enable writing of the alpha channel and false otherwise.
     * @ignore
     */
    setColorWrite(redWrite, greenWrite, blueWrite, alphaWrite) {
        Debug.deprecated('GraphicsDevice#setColorWrite is deprecated, use GraphicsDevice.setBlendState instead.');
        const currentBlendState = this.blendState;
        _tempBlendState.copy(currentBlendState);
        _tempBlendState.setColorWrite(redWrite, greenWrite, blueWrite, alphaWrite);
        this.setBlendState(_tempBlendState);
    }

    getBlending() {
        return this.blendState.blend;
    }

    /**
     * @deprecated Use GraphicsDevice.setBlendState instead.
     * @param {boolean} blending - True to enable blending and false to disable it.
     * @ignore
     */
    setBlending(blending) {
        Debug.deprecated('GraphicsDevice#setBlending is deprecated, use GraphicsDevice.setBlendState instead.');
        _tempBlendState.copy(this.blendState);
        _tempBlendState.blend = blending;
        this.setBlendState(_tempBlendState);
    }

    /**
     * @deprecated Use GraphicsDevice.setDepthState instead.
     * @param {boolean} write - True to enable depth writing and false otherwise.
     * @ignore
     */
    setDepthWrite(write) {
        Debug.deprecated('GraphicsDevice#setDepthWrite is deprecated, use GraphicsDevice.setDepthState instead.');
        _tempDepthState.copy(this.depthState);
        _tempDepthState.write = write;
        this.setDepthState(_tempDepthState);
    }

    /**
     * @deprecated Use GraphicsDevice.setDepthState instead.
     * @param {number} func - The depth testing function. Can be any of the FUNC_* constants.
     * @ignore
     */
    setDepthFunc(func) {
        Debug.deprecated('GraphicsDevice#setDepthFunc is deprecated, use GraphicsDevice.setDepthState instead.');
        _tempDepthState.copy(this.depthState);
        _tempDepthState.func = func;
        this.setDepthState(_tempDepthState);
    }

    /**
     * @deprecated Use GraphicsDevice.setDepthState instead.
     * @param {boolean} test - True to enable depth testing and false otherwise.
     * @ignore
     */
    setDepthTest(test) {
        Debug.deprecated('GraphicsDevice#setDepthTest is deprecated, use GraphicsDevice.setDepthState instead.');
        _tempDepthState.copy(this.depthState);
        _tempDepthState.test = test;
        this.setDepthState(_tempDepthState);
    }

    getCullMode() {
        return this.cullMode;
    }

    // ---- deprecated block end ----

    /**
     * Sets the specified stencil state. If both stencilFront and stencilBack are null or not
     * specified, stencil operation is disabled.
     *
     * @param {StencilParameters|null} [stencilFront] - The front stencil parameters. Defaults to
     * {@link StencilParameters.DEFAULT} if not specified, while stencilBack is.
     * @param {StencilParameters|null} [stencilBack] - The back stencil parameters. Defaults to
     * {@link StencilParameters.DEFAULT} if not specified, while stencilFront is.
     */
    setStencilState(stencilFront, stencilBack) {
        Debug.assert(false);
    }

    /**
     * Generates the mipmaps of a texture from its top level, with the filter the texture specifies
     * by {@link Texture#mipmapFilter}.
     *
     * @param {Texture} texture - The texture.
     * @ignore
     */
    generateMipmaps(texture) {
        Debug.assert(false);
    }

    /**
     * Sets the specified blend state.
     *
     * @param {BlendState} blendState - New blend state.
     */
    setBlendState(blendState) {
        Debug.assert(false);
    }

    /**
     * Sets the constant blend color and alpha values used with {@link BLENDMODE_CONSTANT} and
     * {@link BLENDMODE_ONE_MINUS_CONSTANT} factors specified in {@link BlendState}. Defaults to
     * [0, 0, 0, 0].
     *
     * @param {number} r - The value for red.
     * @param {number} g - The value for green.
     * @param {number} b - The value for blue.
     * @param {number} a - The value for alpha.
     */
    setBlendColor(r, g, b, a) {
        Debug.assert(false);
    }

    /**
     * Sets the specified depth state.
     *
     * @param {DepthState} depthState - New depth state.
     */
    setDepthState(depthState) {
        Debug.assert(false);
    }

    /**
     * Sets whether the current render pass renders into a reversed depth buffer, see
     * {@link RenderPass#reverseZ}. Called by the render pass when it renders.
     *
     * @param {boolean} reverseZ - True for a reversed depth buffer.
     * @ignore
     */
    setReverseZ(reverseZ) {
        Debug.assert(!reverseZ || this.supportsReverseZ, 'Reverse-z is not supported by the graphics device.');
    }

    /**
     * Controls how triangles are culled based on their face direction. The default cull mode is
     * {@link CULLFACE_BACK}.
     *
     * @param {number} cullMode - The cull mode to set. Can be:
     *
     * - {@link CULLFACE_NONE}
     * - {@link CULLFACE_BACK}
     * - {@link CULLFACE_FRONT}
     */
    setCullMode(cullMode) {
        Debug.assert(false);
    }

    /**
     * Controls whether polygons are front- or back-facing by setting a winding
     * orientation. The default frontFace is {@link FRONTFACE_CCW}.
     *
     * @param {number} frontFace - The front face to set. Can be:
     *
     * - {@link FRONTFACE_CW}
     * - {@link FRONTFACE_CCW}
     */
    setFrontFace(frontFace) {
        Debug.assert(false);
    }

    /**
     * Sets all draw-related render states in a single call. All parameters have sensible defaults
     * for utility rendering (full-screen quads, particles, etc.), so calling `setDrawStates()` with
     * no arguments resets to a safe baseline.
     *
     * @param {BlendState} [blendState] - Blend state. Defaults to {@link BlendState.NOBLEND}.
     * @param {DepthState} [depthState] - Depth state. Defaults to {@link DepthState.NODEPTH}.
     * @param {number} [cullMode] - Cull mode. Defaults to {@link CULLFACE_NONE}.
     * @param {number} [frontFace] - Front face winding. Defaults to {@link FRONTFACE_CCW}.
     * @param {StencilParameters|null} [stencilFront] - Front stencil parameters. When neither the
     * front nor the back stencil parameters are specified, stencil operation is disabled, see
     * {@link GraphicsDevice#setStencilState}.
     * @param {StencilParameters|null} [stencilBack] - Back stencil parameters.
     */
    setDrawStates(blendState = BlendState.NOBLEND, depthState = DepthState.NODEPTH,
        cullMode = CULLFACE_NONE, frontFace = FRONTFACE_CCW,
        stencilFront, stencilBack) {
        this.setBlendState(blendState);
        this.setDepthState(depthState);
        this.setCullMode(cullMode);
        this.setFrontFace(frontFace);
        this.setStencilState(stencilFront, stencilBack);
    }

    /**
     * Sets the specified render target on the device. If null is passed as a parameter, the back
     * buffer becomes the current target for all rendering operations.
     *
     * @param {RenderTarget|null} renderTarget - The render target to activate.
     * @example
     * // Set a render target to receive all rendering output
     * device.setRenderTarget(renderTarget);
     *
     * // Set the back buffer to receive all rendering output
     * device.setRenderTarget(null);
     */
    setRenderTarget(renderTarget) {
        this.renderTarget = renderTarget;
    }

    /**
     * Sets the current vertex buffer on the graphics device. For subsequent draw calls, the
     * specified vertex buffer(s) will be used to provide vertex data for any primitives.
     *
     * @param {VertexBuffer} vertexBuffer - The vertex buffer to assign to the device.
     * @ignore
     */
    setVertexBuffer(vertexBuffer) {

        if (vertexBuffer) {
            this.vertexBuffers.push(vertexBuffer);
        }
    }

    /**
     * Clears the vertex buffer set on the graphics device. This is called automatically by the
     * renderer.
     *
     * @ignore
     */
    clearVertexBuffer() {
        // Popped rather than assigning a zero length, which releases the array's backing store,
        // so that the next setVertexBuffer - on the next draw - would allocate a new one
        const vertexBuffers = this.vertexBuffers;
        while (vertexBuffers.length > 0) {
            vertexBuffers.pop();
        }
    }

    /**
     * Starts a precompile pass: the rendering until {@link GraphicsDevice#endPrecompilePass}
     * compiles the shaders and the render pipelines it needs, without rendering anything, see
     * {@link AppBase#precompile}. Shaders and pipelines which are not ready yet are compiled in
     * parallel, and their draws are skipped instead of waiting for them.
     *
     * @param {RenderTarget|null} renderTarget - The render target the rendering is for, or null
     * for the back buffer. It is not rendered to.
     * @ignore
     */
    startPrecompilePass(renderTarget) {
    }

    /**
     * Ends a precompile pass started by {@link GraphicsDevice#startPrecompilePass}.
     *
     * @ignore
     */
    endPrecompilePass() {
    }

    /**
     * Ends a frame which only precompiled, without rendering, see {@link AppBase#precompile}. The
     * frame does not start or end as a rendered frame does, as that would present an empty frame,
     * but the work recorded during it, such as compute dispatches, is completed as at the end of
     * a frame.
     *
     * @ignore
     */
    precompileFrameEnd() {
        // expire frame-scoped draw commands, as frameEnd does
        this.drawCommandsVersion++;
    }

    /**
     * Returns the number of shaders and render pipelines still compiling, see
     * {@link AppBase#precompile}. Zero on devices which cannot tell.
     *
     * @returns {number} The number of shaders and render pipelines still compiling.
     * @ignore
     */
    getPrecompilePendingCount() {
        return 0;
    }

    /**
     * Retrieves the first available slot in the {@link indirectDrawBuffer} used for indirect
     * rendering, which can be utilized by a {@link Compute} shader to generate indirect draw
     * parameters and by {@link MeshInstance#setIndirect} to configure indirect draw calls.
     *
     * When reserving multiple consecutive slots, specify the optional `count` parameter.
     *
     * Only available on WebGPU, see {@link GraphicsDevice#supportsIndirectDraw}. Returns 0 on
     * other platforms.
     *
     * @param {number} [count] - Number of consecutive slots to reserve. Defaults to 1.
     * @returns {number} - The first reserved slot index used for indirect rendering.
     */
    getIndirectDrawSlot(count = 1) {
        return 0;
    }

    /**
     * Returns the buffer used to store arguments for indirect draw calls. The size of the buffer is
     * controlled by the {@link maxIndirectDrawCount} property. This buffer can be passed to a
     * {@link Compute} shader along with a slot obtained by calling {@link getIndirectDrawSlot}, in
     * order to prepare indirect draw parameters. Also see {@link MeshInstance#setIndirect}. The
     * buffer can also be read back, see {@link StorageBuffer#read}, for example to inspect the
     * parameters a compute shader wrote.
     *
     * Only available on WebGPU, returns null on other platforms.
     *
     * @type {StorageBuffer|null}
     */
    get indirectDrawBuffer() {
        return null;
    }

    /**
     * Retrieves the first available slot in the {@link indirectDispatchBuffer} used for indirect
     * compute dispatch, which can be utilized by a {@link Compute} shader to generate indirect
     * dispatch parameters for another compute shader.
     *
     * When reserving multiple consecutive slots, specify the optional `count` parameter.
     *
     * @param {number} [count] - Number of consecutive slots to reserve. Defaults to 1.
     * @returns {number} - The first reserved slot index used for indirect dispatch.
     */
    getIndirectDispatchSlot(count = 1) {
        return 0;
    }

    /**
     * Returns the buffer used to store arguments for indirect compute dispatch calls. The size of
     * the buffer is controlled by the {@link maxIndirectDispatchCount} property. This buffer can
     * be passed to a {@link Compute} shader along with a slot obtained by calling
     * {@link getIndirectDispatchSlot}, in order to prepare indirect dispatch parameters. The
     * buffer can also be read back, see {@link StorageBuffer#read}.
     *
     * Only available on WebGPU, returns null on other platforms.
     *
     * @type {StorageBuffer|null}
     */
    get indirectDispatchBuffer() {
        return null;
    }

    /**
     * Queries the currently set render target on the device.
     *
     * @returns {RenderTarget} The current render target.
     * @example
     * // Get the current render target
     * const renderTarget = device.getRenderTarget();
     */
    getRenderTarget() {
        return this.renderTarget;
    }

    /**
     * Initialize render target before it can be used.
     *
     * @param {RenderTarget} target - The render target to be initialized.
     * @ignore
     */
    initRenderTarget(target) {

        if (target.initialized) return;

        const startTime = now();
        this.fire('fbo:create', {
            timestamp: startTime,
            target: this
        });

        target.init();
        this.targets.add(target);

        this._renderTargetCreationTime += now() - startTime;
    }

    /**
     * Submits a graphical primitive to the hardware for immediate rendering.
     *
     * @param {object} primitive - Primitive object describing how to submit current vertex/index
     * buffers.
     * @param {number} primitive.type - The type of primitive to render. Can be:
     *
     * - {@link PRIMITIVE_POINTS}
     * - {@link PRIMITIVE_LINES}
     * - {@link PRIMITIVE_LINELOOP}
     * - {@link PRIMITIVE_LINESTRIP}
     * - {@link PRIMITIVE_TRIANGLES}
     * - {@link PRIMITIVE_TRISTRIP}
     * - {@link PRIMITIVE_TRIFAN}
     *
     * @param {number} primitive.base - The offset of the first index or vertex to dispatch in the
     * draw call.
     * @param {number} primitive.count - The number of indices or vertices to dispatch in the draw
     * call.
     * @param {boolean} [primitive.indexed] - True to interpret the primitive as indexed, thereby
     * using the currently set index buffer and false otherwise.
     * @param {IndexBuffer} [indexBuffer] - The index buffer to use for the draw call.
     * @param {number} [numInstances] - The number of instances to render when using instancing.
     * Zero renders nothing, unless draw commands are provided. Defaults to 1.
     * @param {DrawCommands} [drawCommands] - The draw commands to use for the draw call.
     * @param {boolean} [first] - True if this is the first draw call in a sequence of draw calls.
     * When set to true, vertex and index buffers related state is set up. Defaults to true.
     * @param {boolean} [last] - True if this is the last draw call in a sequence of draw calls.
     * When set to true, vertex and index buffers related state is cleared. Defaults to true.
     * @param {number} [firstInstance] - The first instance of a draw without draw commands,
     * which offsets the instance index of the vertex shader. Ignored on WebGL. Defaults to 0.
     * @example
     * // Render a single, unindexed triangle
     * device.draw({
     *     type: PRIMITIVE_TRIANGLES,
     *     base: 0,
     *     count: 3,
     *     indexed: false
     * });
     *
     * @ignore
     */
    draw(primitive, indexBuffer, numInstances, drawCommands, first = true, last = true, firstInstance = 0) {
        Debug.assert(false);
    }

    /**
     * Reports whether a texture source is a canvas, image, video, ImageBitmap, or HTML element.
     *
     * @param {*} texture - Texture source data.
     * @returns {boolean} True if the texture is a canvas, image, video, ImageBitmap, or HTML
     * element and false otherwise.
     * @ignore
     */
    _isBrowserInterface(texture) {
        return this._isImageBrowserInterface(texture) ||
                this._isImageCanvasInterface(texture) ||
                this._isImageVideoInterface(texture) ||
                this._isHTMLElementInterface(texture);
    }

    _isImageBrowserInterface(texture) {
        return (typeof ImageBitmap !== 'undefined' && texture instanceof ImageBitmap) ||
               (typeof HTMLImageElement !== 'undefined' && texture instanceof HTMLImageElement);
    }

    _isImageCanvasInterface(texture) {
        return (typeof HTMLCanvasElement !== 'undefined' && texture instanceof HTMLCanvasElement);
    }

    _isImageVideoInterface(texture) {
        return (typeof HTMLVideoElement !== 'undefined' && texture instanceof HTMLVideoElement);
    }

    /**
     * Reports whether a texture source is a generic HTML element (not image, canvas, or video).
     * Used for the HTML-in-Canvas API.
     *
     * @param {*} texture - Texture source data.
     * @returns {boolean} True if the texture is an HTMLElement that is not an image, canvas, or
     * video.
     * @ignore
     */
    _isHTMLElementInterface(texture) {
        return (typeof HTMLElement !== 'undefined' && texture instanceof HTMLElement &&
                !(typeof HTMLImageElement !== 'undefined' && texture instanceof HTMLImageElement) &&
                !(typeof HTMLCanvasElement !== 'undefined' && texture instanceof HTMLCanvasElement) &&
                !(typeof HTMLVideoElement !== 'undefined' && texture instanceof HTMLVideoElement));
    }

    /**
     * Sets the width and height of the canvas, then fires the `resizecanvas` event. Note that the
     * specified width and height values will be multiplied by the value of {@link maxPixelRatio}
     * to give the final resultant width and height for the canvas. A resultant width or height of
     * zero is ignored and the current resolution is kept.
     *
     * @param {number} width - The new width of the canvas.
     * @param {number} height - The new height of the canvas.
     * @ignore
     */
    resizeCanvas(width, height) {
        const pixelRatio = Math.min(this._maxPixelRatio, platform.browser ? window.devicePixelRatio : 1);
        const w = Math.floor(width * pixelRatio);
        const h = Math.floor(height * pixelRatio);

        // a hidden or collapsed canvas reports a zero client size, which browsers can also do
        // briefly during a layout change. Nothing can be rendered at that size: WebGPU cannot
        // create a zero-size swapchain texture or render target, and WebGL framebuffers become
        // incomplete. Keep the current resolution until a real size arrives.
        if (w === 0 || h === 0) {
            return;
        }

        if (w !== this.canvas.width || h !== this.canvas.height) {
            this.setResolution(w, h);
        }
    }

    /**
     * Sets the width and height of the canvas, then fires the `resizecanvas` event. Note that the
     * value of {@link maxPixelRatio} is ignored.
     *
     * @param {number} width - The new width of the canvas.
     * @param {number} height - The new height of the canvas.
     * @ignore
     */
    setResolution(width, height) {
        this.canvas.width = width;
        this.canvas.height = height;
        this.fire(GraphicsDevice.EVENT_RESIZE, width, height);
    }

    update() {
        this.updateClientRect();
    }

    updateClientRect() {
        if (typeof this.canvas.getBoundingClientRect === 'function') {
            const rect = this.canvas.getBoundingClientRect();
            this.clientRect.width = rect.width;
            this.clientRect.height = rect.height;
        } else {
            // getBoundingClientRect is not available on OffscreenCanvas (Web Workers don't do
            // page layout) or on mock canvases used with NullGraphicsDevice in headless
            // environments
            this.clientRect.width = this.canvas.width ?? 0;
            this.clientRect.height = this.canvas.height ?? 0;
        }
    }

    /**
     * Width of the back buffer in pixels.
     *
     * @type {number}
     */
    get width() {
        return this.canvas.width;
    }

    /**
     * Height of the back buffer in pixels.
     *
     * @type {number}
     */
    get height() {
        return this.canvas.height;
    }

    /**
     * Sets whether the device is currently in fullscreen mode.
     *
     * @type {boolean}
     */
    set fullscreen(fullscreen) {
        Debug.error('GraphicsDevice.fullscreen is not implemented on current device.');
    }

    /**
     * Gets whether the device is currently in fullscreen mode.
     *
     * @type {boolean}
     */
    get fullscreen() {
        Debug.error('GraphicsDevice.fullscreen is not implemented on current device.');
        return false;
    }

    /**
     * Sets the maximum pixel ratio.
     *
     * @type {number}
     */
    set maxPixelRatio(ratio) {
        this._maxPixelRatio = ratio;
    }

    /**
     * Gets the maximum pixel ratio.
     *
     * @type {number}
     */
    get maxPixelRatio() {
        return this._maxPixelRatio;
    }

    /**
     * Gets the type of the device. Can be:
     *
     * - {@link DEVICETYPE_WEBGL2}
     * - {@link DEVICETYPE_WEBGPU}
     *
     * @type {typeof DEVICETYPE_WEBGL2|typeof DEVICETYPE_WEBGPU}
     */
    get deviceType() {
        return this._deviceType;
    }

    startRenderPass(renderPass) {
    }

    endRenderPass(renderPass) {
    }

    startComputePass(name) {
    }

    endComputePass() {
    }

    /**
     * Function which executes at the start of the frame. This should not be called manually, as
     * it is handled by the AppBase instance.
     *
     * @ignore
     */
    frameStart() {
        this.renderPassIndex = 0;
        this.renderVersion++;

        Debug.call(() => {

            // log out all loaded textures, sorted by gpu memory size
            if (Tracing.get(TRACEID_TEXTURES)) {
                const textures = [...this.textures];
                textures.sort((a, b) => b.gpuSize - a.gpuSize);
                Debug.log(`Textures: ${textures.length}`);
                let textureTotal = 0;
                textures.forEach((texture, index) => {
                    const textureSize  = texture.gpuSize;
                    textureTotal += textureSize;
                    Debug.log(`${index}. Id: ${texture.id} ${texture.name} ${texture.width}x${texture.height} VRAM: ${(textureSize / 1024 / 1024).toFixed(2)} MB`);
                });
                Debug.log(`Total: ${(textureTotal / 1024 / 1024).toFixed(2)}MB`);
            }

            // log out all tracked GPU buffers, sorted by size
            if (Tracing.get(TRACEID_BUFFERS)) {
                const entries = [...this.buffers].map((buffer) => {
                    let kind;
                    let size;
                    if (buffer instanceof VertexBuffer) {
                        kind = 'VB';
                        size = buffer.storage?.byteLength ?? buffer.numBytes ?? 0;
                    } else if (buffer instanceof IndexBuffer) {
                        kind = 'IB';
                        size = buffer.storage?.byteLength ?? buffer.numBytes ?? 0;
                    } else if (buffer instanceof StorageBuffer) {
                        kind = 'SB';
                        size = buffer.byteSize ?? 0;
                    } else {
                        kind = buffer.constructor?.name ?? '?';
                        size = buffer.storage?.byteLength ?? buffer.numBytes ?? buffer.byteSize ?? 0;
                    }
                    return { buffer, kind, size };
                });
                entries.sort((a, b) => b.size - a.size);
                Debug.log(`Buffers: ${entries.length}`);
                let total = 0;
                let totalVB = 0;
                let totalIB = 0;
                let totalSB = 0;
                entries.forEach((entry, index) => {
                    const { buffer, kind, size } = entry;
                    total += size;
                    if (kind === 'VB') {
                        totalVB += size;
                    } else if (kind === 'IB') {
                        totalIB += size;
                    } else if (kind === 'SB') {
                        totalSB += size;
                    }
                    const namePart = buffer.name ? ` ${buffer.name}` : '';
                    Debug.log(`${index}. ${kind} Id: ${buffer.id}${namePart} VRAM: ${(size / 1024 / 1024).toFixed(2)} MB`);
                });
                const mb = n => (n / 1024 / 1024).toFixed(2);
                Debug.log(`Total VB: ${totalVB} bytes (${mb(totalVB)} MB)`);
                Debug.log(`Total IB: ${totalIB} bytes (${mb(totalIB)} MB)`);
                Debug.log(`Total SB: ${totalSB} bytes (${mb(totalSB)} MB)`);
                Debug.log(`Total: ${total} bytes (${mb(total)} MB)`);
            }
        });
    }

    /**
     * Function which executes at the end of the frame. This should not be called manually, as it is
     * handled by the AppBase instance.
     *
     * @ignore
     */
    frameEnd() {
        // expire frame-scoped draw commands - the indirect draw slots they reference are recycled
        this.drawCommandsVersion++;
    }

    /**
     * Dispatch multiple compute shaders inside a single compute shader pass.
     *
     * @param {Array<Compute>} computes - An array of compute shaders to dispatch.
     * @param {string} [name] - The name of the dispatch, used for debugging and reporting only.
     */
    computeDispatch(computes, name = 'Unnamed') {
    }

    /**
     * Get a renderable HDR pixel format supported by the graphics device.
     *
     * Note:
     *
     * - When the `filterable` parameter is set to false, this function returns one of the supported
     * formats on the majority of devices apart from some very old iOS and Android devices (99%).
     * - When the `filterable` parameter is set to true, the function returns a format on a
     * considerably lower number of devices (70%).
     * - Support is determined by the precision of a format and not by its number of channels, and so
     * all the half float formats are supported wherever any of them is, and similarly for the 32bit
     * float formats.
     *
     * @param {number[]} [formats] - An array of pixel formats to check for support. Can contain:
     *
     * - {@link PIXELFORMAT_RG11B10F}
     * - {@link PIXELFORMAT_R16F}
     * - {@link PIXELFORMAT_R32F}
     * - {@link PIXELFORMAT_RG16F}
     * - {@link PIXELFORMAT_RG32F}
     * - {@link PIXELFORMAT_RGBA16F}
     * - {@link PIXELFORMAT_RGBA32F}
     *
     * Any other format in the array is skipped, allowing a non-HDR format to be included in the
     * list and handled by the caller's own fallback.
     *
     * @param {boolean} [filterable] - If true, the format also needs to be filterable, allowing it
     * to be sampled with linear filtering. Defaults to true.
     * @param {number} [samples] - The number of samples to check for. Some formats are not
     * compatible with multi-sampling, for example {@link PIXELFORMAT_RGBA32F} on WebGPU platform.
     * Defaults to 1.
     * @param {boolean} [blendable] - If true, the format also needs to be blendable, allowing it to
     * be used as a blended render target attachment. This is an independent capability to
     * filtering, and only the 32bit float formats can fail to support it. Defaults to false.
     * @returns {number|undefined} The first supported renderable HDR format or undefined if none is
     * supported.
     */
    getRenderableHdrFormat(formats = [PIXELFORMAT_RG11B10F, PIXELFORMAT_RGBA16F, PIXELFORMAT_RGBA32F], filterable = true, samples = 1, blendable = false) {
        for (let i = 0; i < formats.length; i++) {
            const format = formats[i];
            switch (format) {

                case PIXELFORMAT_RG11B10F: {
                    if (this.textureRG11B10Renderable) {
                        return format;
                    }
                    break;
                }

                case PIXELFORMAT_R16F:
                case PIXELFORMAT_RG16F:
                case PIXELFORMAT_RGBA16F:

                    // half float formats are filterable and blendable wherever they are
                    // renderable, so those requirements need no additional test
                    if (this.textureHalfFloatRenderable) {
                        return format;
                    }
                    break;

                case PIXELFORMAT_R32F:
                case PIXELFORMAT_RG32F:
                case PIXELFORMAT_RGBA32F:

                    // on WebGPU platform, 32bit float formats are not compatible with multi-sampling
                    if (this.isWebGPU && samples > 1) {
                        continue;
                    }

                    // unlike the smaller float formats, filtering and blending of the 32bit float
                    // formats are both optional capabilities, tested for independently
                    if (this.textureFloatRenderable &&
                        (!filterable || this.textureFloatFilterable) &&
                        (!blendable || this.textureFloatBlendable)) {
                        return format;
                    }
                    break;
            }
        }
        return undefined;
    }

    /**
     * Validate that all attributes required by the shader are present in the currently assigned
     * vertex buffers.
     *
     * @param {Shader} shader - The shader to validate.
     * @param {(VertexBuffer|null|undefined)[]} vertexBuffers - The vertex buffers of the draw.
     * @protected
     */
    validateAttributes(shader, vertexBuffers) {

        Debug.call(() => {

            // add all attribute locations from vertex formats to the set
            _tempSet.clear();
            for (let i = 0; i < vertexBuffers.length; i++) {
                vertexBuffers[i]?.format.elements.forEach(element => _tempSet.add(semanticToLocation[element.name]));
            }

            // every location shader needs must be in the vertex buffer
            for (const [location, name] of shader.attributes) {
                if (!_tempSet.has(location)) {
                    Debug.errorOnce(`Vertex attribute [${name}] at location ${location} required by the shader is not present in the currently assigned vertex buffers, while rendering [${DebugGraphics.toString()}]`, {
                        shader,
                        vertexBuffers
                    });
                }
            }
        });
    }
}

export { GraphicsDevice };
