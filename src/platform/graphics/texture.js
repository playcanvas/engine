import { Debug } from '../../core/debug.js';
import { TRACEID_TEXTURE_ALLOC, TRACEID_VRAM_TEXTURE } from '../../core/constants.js';
import { math } from '../../core/math/math.js';
import {
    isCompressedPixelFormat,
    getPixelFormatArrayType,
    ADDRESS_REPEAT, ADDRESS_CLAMP_TO_EDGE,
    FILTER_LINEAR, FILTER_LINEAR_MIPMAP_LINEAR, MIPMAPFILTER_BOX, MIPMAPFILTER_NONE,
    FUNC_LESS,
    PIXELFORMAT_RGBA8, PIXELFORMAT_A8, PIXELFORMAT_L8, PIXELFORMAT_LA8, PIXELFORMAT_RGB565, PIXELFORMAT_RGBA5551, PIXELFORMAT_RGBA4,
    PIXELFORMAT_RGB8, PIXELFORMAT_SRGB8, PIXELFORMAT_RGB16F, PIXELFORMAT_RGB32F,
    PIXELFORMAT_ETC1, PIXELFORMAT_ATC_RGB, PIXELFORMAT_ATC_RGBA,
    PIXELFORMAT_PVRTC_2BPP_RGB_1, PIXELFORMAT_PVRTC_2BPP_RGBA_1, PIXELFORMAT_PVRTC_4BPP_RGB_1, PIXELFORMAT_PVRTC_4BPP_RGBA_1,
    TEXHINT_SHADOWMAP, TEXHINT_ASSET, TEXHINT_LIGHTMAP,
    TEXTURELOCK_WRITE,
    TEXTUREPROJECTION_NONE, TEXTUREPROJECTION_CUBE,
    TEXTURETYPE_DEFAULT, TEXTURETYPE_RGBM, TEXTURETYPE_RGBE, TEXTURETYPE_RGBP,
    isIntegerPixelFormat, FILTER_NEAREST, TEXTURELOCK_NONE, TEXTURELOCK_READ,
    TEXPROPERTY_MIN_FILTER, TEXPROPERTY_MAG_FILTER, TEXPROPERTY_ADDRESS_U, TEXPROPERTY_ADDRESS_V,
    TEXPROPERTY_ADDRESS_W, TEXPROPERTY_COMPARE_ON_READ, TEXPROPERTY_COMPARE_FUNC, TEXPROPERTY_ANISOTROPY,
    TEXPROPERTY_ALL,
    requiresManualGamma, pixelFormatInfo, isSrgbPixelFormat, pixelFormatLinearToGamma, pixelFormatGammaToLinear,
    isMultisampleCapablePixelFormat, PIXELFORMAT_DEPTH, PIXELFORMAT_DEPTH16, PIXELFORMAT_DEPTHSTENCIL
} from './constants.js';
import { TextureUtils } from './texture-utils.js';
import { TextureView } from './texture-view.js';

/**
 * @import { GraphicsDevice } from './graphics-device.js'
 * @import { RenderTarget } from './render-target.js'
 */

/**
 * Typed array data of a texture.
 *
 * @typedef {Uint8Array|Uint8ClampedArray|Uint16Array|Uint32Array|Float32Array|Int8Array|Int16Array|Int32Array} TextureData
 * @ignore
 */

/**
 * A browser source of a texture.
 *
 * @typedef {HTMLImageElement|ImageBitmap|HTMLCanvasElement|OffscreenCanvas|HTMLVideoElement|VideoFrame|ImageData|HTMLElement} TextureSource
 * @ignore
 */

/**
 * The data of a mip level, in the form of the `levels` option of the constructor: the data of a
 * 2D or volume texture, or an array with the data of each face of a cubemap or each layer of an
 * array texture.
 *
 * @typedef {TextureData|TextureSource|Array<TextureData|TextureSource|null>|null} TextureLevel
 * @ignore
 */

/**
 * The data of a mip level of a face, layer or texture kept in the CPU copy, with the options a
 * browser source is written again with, as it was written. The data is null when it could not be
 * kept.
 *
 * @typedef {object} CpuEntry
 * @property {TextureData|TextureSource|null} data - The kept data or browser source.
 * @property {number} [sourceX] - The left edge of the part of a browser source written.
 * @property {number} [sourceY] - The top edge of the part of a browser source written.
 * @property {boolean} [flipY] - Whether a browser source is flipped vertically.
 * @property {boolean} [premultiplyAlpha] - Whether the color of a browser source is premultiplied
 * by its alpha, or undefined when the texture wrote the source with the premultiplied alpha
 * {@link Texture#premultiplyAlpha} specifies, which it follows when written again.
 * @ignore
 */

// the key of the CPU copy entry of a mip level of a cubemap face or array layer (0 for other
// textures), as textures have fewer than 32 mip levels
const cpuKey = (mipLevel, layer) => layer * 32 + mipLevel;

// the write options the texture creates to write a browser source with the premultiplied alpha
// Texture#premultiplyAlpha specifies, which the CPU copy keeps as following that property
const inheritedAlphaOptions = new WeakSet();

let id = 0;

// depth and stencil formats, which Texture#write does not support
const depthFormats = new Set([PIXELFORMAT_DEPTH, PIXELFORMAT_DEPTH16, PIXELFORMAT_DEPTHSTENCIL]);

const isInstance = (source, name) => typeof globalThis[name] !== 'undefined' && source instanceof globalThis[name];

// browser sources both platforms apply the flipY and premultiplyAlpha options of a write to
const domSourceTypes = ['HTMLImageElement', 'HTMLCanvasElement', 'OffscreenCanvas', 'HTMLVideoElement', 'ImageData'];

// the width and height of a browser source
const browserSourceSize = (source) => {
    if (isInstance(source, 'HTMLVideoElement')) {
        return [source.videoWidth, source.videoHeight];
    }
    if (isInstance(source, 'VideoFrame')) {
        return [source.displayWidth, source.displayHeight];
    }
    if (isInstance(source, 'HTMLImageElement')) {
        return [source.naturalWidth, source.naturalHeight];
    }
    return [source.width, source.height];
};

// whether a browser source can be written: a video only once it has its size and a frame
const isSourceReady = (source) => {
    if (isInstance(source, 'HTMLVideoElement')) {
        return source.videoWidth > 0 && source.videoHeight > 0 && source.readyState >= 2;
    }
    return true;
};

/**
 * Releases a source of a texture level which the texture owns: closes an ImageBitmap, and drops a
 * typed array. Other sources, such as images and canvases, are not released.
 *
 * @param {TextureData|TextureSource|null} source - The source.
 * @returns {boolean} True if the source was released, and the level should no longer hold it.
 */
const releaseSource = (source) => {
    if (typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap) {
        source.close();
        return true;
    }
    return ArrayBuffer.isView(source);
};

/**
 * Represents a texture, which is typically an image composed of pixels (texels). Textures are
 * fundamental resources for rendering graphical objects. They are commonly used by
 * {@link Material}s and sampled in {@link Shader}s (usually fragment shaders) to define the visual
 * appearance of a 3D model's surface. Beyond storing color images, textures can hold various data
 * types like normal maps, environment maps (cubemaps), or custom data for shader computations. Key
 * properties control how the texture data is sampled, including filtering modes and coordinate
 * wrapping.
 *
 * Note on **HDR texture format** support:
 * 1. **As textures**:
 *     - float (i.e. {@link PIXELFORMAT_RGBA32F}), half-float (i.e. {@link PIXELFORMAT_RGBA16F}) and
 * small-float ({@link PIXELFORMAT_RG11B10F}) formats are always supported on both WebGL2 and WebGPU
 * with point sampling.
 *     - half-float and small-float formats are always supported on WebGL2 and WebGPU with linear
 * sampling.
 *     - float formats are supported on WebGL2 and WebGPU with linear sampling only if
 * {@link GraphicsDevice#textureFloatFilterable} is true.
 *     - {@link PIXELFORMAT_RGB9E5} is a compact HDR format with shared exponent, supported for
 * sampling on both WebGL2 and WebGPU, but cannot be used as a render target.
 *
 * 2. **As renderable textures** that can be used as color buffers in a {@link RenderTarget}:
 *     - on WebGPU, rendering to float and half-float formats is always supported.
 *     - on WebGPU, rendering to small-float format is supported only if
 * {@link GraphicsDevice#textureRG11B10Renderable} is true.
 *     - on WebGL2, rendering to float, half-float and small-float formats is supported only if
 * {@link GraphicsDevice#textureFloatRenderable} is true. For the small-float format, this is
 * also reflected by {@link GraphicsDevice#textureRG11B10Renderable}.
 *     - on WebGL2, if {@link GraphicsDevice#textureFloatRenderable} is false, but
 * {@link GraphicsDevice#textureHalfFloatRenderable} is true, rendering to half-float formats only
 * is supported. This is the case of many mobile iOS devices.
 *     - you can determine available renderable HDR format using
 * {@link GraphicsDevice#getRenderableHdrFormat}.
 *     - {@link PIXELFORMAT_RGB10A2} provides 10 bits per RGB channel with 2-bit alpha, offering
 * higher precision than {@link PIXELFORMAT_RGBA8} at the same memory cost. It is renderable on
 * both WebGL2 and WebGPU. {@link PIXELFORMAT_RGB10A2U} is the unsigned integer variant.
 *
 * @category Graphics
 */
class Texture {
    /**
     * Creates a 2D data texture with nearest filtering, clamp-to-edge addressing and no mipmaps.
     *
     * @param {GraphicsDevice} graphicsDevice - The graphics device used to manage this texture.
     * @param {string} name - The name of the texture.
     * @param {number} width - The width of the texture in pixels.
     * @param {number} height - The height of the texture in pixels.
     * @param {number} format - The pixel format of the texture.
     * @param {Uint8Array[]|Uint8ClampedArray[]|Uint16Array[]|Uint32Array[]|Float32Array[]|HTMLCanvasElement[]|HTMLImageElement[]|HTMLVideoElement[]|Uint8Array[][]} [levels]
     * - Optional initial mip level data.
     * @returns {Texture} The created texture.
     * @ignore
     */
    static createDataTexture2D(graphicsDevice, name, width, height, format, levels) {
        return new Texture(graphicsDevice, {
            name,
            width,
            height,
            format,
            mipmaps: false,
            minFilter: FILTER_NEAREST,
            magFilter: FILTER_NEAREST,
            addressU: ADDRESS_CLAMP_TO_EDGE,
            addressV: ADDRESS_CLAMP_TO_EDGE,
            levels
        });
    }

    /**
     * The name of the texture.
     *
     * @type {string}
     */
    name;

    /** @ignore */
    _gpuSize = 0;

    /**
     * Whether the texture keeps the data written to it in CPU memory, see
     * {@link Texture#keepCpuCopy}.
     *
     * @type {boolean}
     * @private
     */
    _keepCpuCopy = true;

    /**
     * The data written to the texture, kept in CPU memory to write it again when the texture is
     * created again, for example after a lost context: an entry for each written mip level of
     * each cubemap face, array layer or other texture, by `cpuKey`. A mip level not written
     * has no entry. Null when no copy is kept.
     *
     * @type {Map<number, CpuEntry>|null}
     * @private
     */
    _cpuData = null;

    /**
     * The browser sources set by {@link Texture#setSource}, in the form of the `levels` option of
     * the constructor, which {@link Texture#upload} writes again, such as the current frame of a
     * video.
     *
     * @type {TextureLevel[]|null}
     * @private
     */
    _sources = null;

    /**
     * The data and target of the mip level locked by {@link Texture#lock}.
     *
     * @type {{ data: TextureData, level: number, face: number }|null}
     * @private
     */
    _lock = null;

    /**
     * The highest mip level written to the texture, -1 when none was. WebGL samples a compressed
     * texture without mip filtering when only its mip level 0 was written.
     *
     * @type {number}
     * @ignore
     */
    _maxWrittenMipLevel = -1;

    /**
     * Called by the graphics device after it restores a lost context, to render the content of the
     * texture again. Set on textures generated on the GPU from a source, which keep no copy of
     * their content on the CPU, so a lost context leaves them empty. Null for a texture which
     * cannot regenerate its content.
     *
     * @type {(() => void) | null}
     * @ignore
     */
    regenerate = null;

    /** @protected */
    id = id++;

    /** @protected */
    _lockedMode = TEXTURELOCK_NONE;

    /**
     * A render version used to track the last time the texture properties requiring bind group
     * to be updated were changed.
     *
     * @ignore
     */
    renderVersionDirty = 0;

    /**
     * A render version stamped each time the texture content is marked for upload to the GPU.
     * Unlike {@link renderVersionDirty} (which tracks property changes), this tracks pixel content
     * changes - including same-size video frame uploads - allowing consumers to detect when the
     * texture content has changed since they last used it.
     *
     * @ignore
     */
    uploadVersion = 0;

    /** @protected */
    _storage = false;

    /**
     * True to allocate an RGBA8 texture as RGB8 on WebGL, for the texture the back buffer of a
     * canvas without alpha is copied to, as WebGL only resolves a multi-sampled buffer to the same
     * format. Set before the texture is first used. Ignored on WebGPU.
     *
     * @ignore
     */
    _opaque = false;

    /**
     * The number of MSAA samples of the texture, 1 if not multisampled.
     *
     * @type {number}
     * @protected
     */
    _samples = 1;

    /** @protected */
    _numLevels = 0;

    /** @protected */
    _numLevelsRequested;

    /**
     * Whether mipmaps are requested for the texture, by the mipmaps option or property. A texture
     * has them when its size gives it more than one mip level, see {@link Texture#mipmaps}, so a
     * texture created at 1x1 gets them once it is resized.
     *
     * @type {boolean}
     * @private
     */
    _mipmapsRequested = true;

    /** @protected */
    _mipmapFilter = MIPMAPFILTER_BOX;

    /**
     * Create a new Texture instance.
     *
     * @param {GraphicsDevice} graphicsDevice - The graphics device used to manage this texture.
     * @param {object} [options] - Object for passing optional arguments.
     * @param {string} [options.name] - The name of the texture. Defaults to null.
     * @param {number} [options.width] - The width of the texture in pixels. Defaults to 4.
     * @param {number} [options.height] - The height of the texture in pixels. Defaults to 4.
     * @param {number} [options.depth] - The number of depth slices in a 3D texture.
     * @param {number} [options.format] - The pixel format of the texture. Can be:
     *
     * - {@link PIXELFORMAT_R8}
     * - {@link PIXELFORMAT_RG8}
     * - {@link PIXELFORMAT_RGBA8}
     * - {@link PIXELFORMAT_DXT1}
     * - {@link PIXELFORMAT_DXT3}
     * - {@link PIXELFORMAT_DXT5}
     * - {@link PIXELFORMAT_RGBA16F}
     * - {@link PIXELFORMAT_RGBA32F}
     * - {@link PIXELFORMAT_RG11B10F}
     * - {@link PIXELFORMAT_ASTC_4x4}
     *
     * Defaults to {@link PIXELFORMAT_RGBA8}.
     * @param {boolean} [options.srgb] - When true, the texture is created in the sRGB variant of
     * the requested format, if one exists, and is automatically converted to linear space when
     * sampled. When the format has no sRGB variant, this option is ignored. Defaults to false.
     * @param {string} [options.projection] - The projection type of the texture, used when the
     * texture represents an environment. Can be:
     *
     * - {@link TEXTUREPROJECTION_NONE}
     * - {@link TEXTUREPROJECTION_CUBE}
     * - {@link TEXTUREPROJECTION_EQUIRECT}
     * - {@link TEXTUREPROJECTION_OCTAHEDRAL}
     *
     * Defaults to {@link TEXTUREPROJECTION_CUBE} if options.cubemap is true, otherwise
     * {@link TEXTUREPROJECTION_NONE}.
     * @param {number} [options.minFilter] - The minification filter type to use. Defaults to
     * {@link FILTER_LINEAR_MIPMAP_LINEAR}.
     * @param {number} [options.magFilter] - The magnification filter type to use. Defaults to
     * {@link FILTER_LINEAR}.
     * @param {number} [options.anisotropy] - The level of anisotropic filtering to use. Defaults
     * to 1.
     * @param {number} [options.addressU] - The repeat mode to use in the U direction. Defaults to
     * {@link ADDRESS_REPEAT}.
     * @param {number} [options.addressV] - The repeat mode to use in the V direction. Defaults to
     * {@link ADDRESS_REPEAT}.
     * @param {number} [options.addressW] - The repeat mode to use in the W direction. Defaults to
     * {@link ADDRESS_REPEAT}.
     * @param {boolean} [options.mipmaps] - When enabled try to generate or use mipmaps for this
     * texture. Default is true.
     * @param {number} [options.numLevels] - Specifies the number of mip levels to generate. If not
     * specified, the number is calculated based on the texture size. When this property is set,
     * the mipmaps property is ignored.
     * @param {string} [options.mipmapFilter] - The filter used to generate the mipmaps of the
     * texture. Can be:
     *
     * - {@link MIPMAPFILTER_BOX}
     * - {@link MIPMAPFILTER_GAUSSIAN}
     * - {@link MIPMAPFILTER_NONE}
     *
     * Defaults to {@link MIPMAPFILTER_BOX}. See {@link Texture#mipmapFilter}.
     * @param {boolean} [options.cubemap] - Specifies whether the texture is to be a cubemap.
     * Defaults to false.
     * @param {number} [options.arrayLength] - Specifies whether the texture is to be a 2D texture array.
     * When passed in as undefined or < 1, this is not an array texture. If >= 1, this is an array texture.
     * Defaults to undefined.
     * @param {boolean} [options.volume] - Specifies whether the texture is to be a 3D volume.
     * Defaults to false.
     * @param {string} [options.type] - Specifies the texture type. Can be:
     *
     * - {@link TEXTURETYPE_DEFAULT}
     * - {@link TEXTURETYPE_RGBM}
     * - {@link TEXTURETYPE_RGBE}
     * - {@link TEXTURETYPE_RGBP}
     * - {@link TEXTURETYPE_SWIZZLEGGGR}
     *
     * Defaults to {@link TEXTURETYPE_DEFAULT}.
     * @param {boolean} [options.premultiplyAlpha] - If true, the alpha channel of the texture (if
     * present) is multiplied into the color channels. Defaults to false.
     * @param {boolean} [options.compareOnRead] - When enabled, and if texture format is
     * {@link PIXELFORMAT_DEPTH} or {@link PIXELFORMAT_DEPTHSTENCIL}, hardware PCF is enabled for
     * this texture, and you can get filtered results of comparison using texture() in your shader.
     * Defaults to false.
     * @param {number} [options.compareFunc] - Comparison function when compareOnRead is enabled.
     * Can be:
     *
     * - {@link FUNC_LESS}
     * - {@link FUNC_LESSEQUAL}
     * - {@link FUNC_GREATER}
     * - {@link FUNC_GREATEREQUAL}
     * - {@link FUNC_EQUAL}
     * - {@link FUNC_NOTEQUAL}
     *
     * Defaults to {@link FUNC_LESS}.
     * @param {Uint8Array[]|Uint8ClampedArray[]|Uint16Array[]|Uint32Array[]|Float32Array[]|HTMLCanvasElement[]|HTMLImageElement[]|ImageBitmap[]|HTMLVideoElement[]|Uint8Array[][]|Uint8ClampedArray[][]|Uint16Array[][]|Uint32Array[][]|Float32Array[][]|HTMLCanvasElement[][]|HTMLImageElement[][]|ImageBitmap[][]|HTMLVideoElement[][]} [options.levels]
     * - Array of Uint8Array or other supported browser interface; or a two-dimensional array
     * of Uint8Array, other typed array or browser interface if options.arrayLength is defined and
     * greater than zero. A full mip chain is written as it is; otherwise the mipmaps are generated
     * from mip level 0 when the texture has them, and the supplied levels are written over them.
     * @param {boolean} [options.keepCpuCopy] - Keep the data written to the texture in CPU memory,
     * to write it again when the texture is created again, for example after a lost context. See
     * {@link Texture#keepCpuCopy} for what it restores. Defaults to true.
     * @param {boolean} [options.storage] - Defines if texture can be used as a storage texture by
     * a compute shader. Defaults to false.
     * @param {number} [options.samples] - The number of MSAA samples. A value greater than 1
     * creates a multisampled texture (WebGPU only, ignored with a warning on other devices, and
     * rounded up to the device's supported sample count). A multisampled texture can only be
     * rendered into, and its individual samples read in a shader using `textureLoad` - it cannot
     * be sampled with a sampler, uploaded to or read back. It must be a 2D non-array
     * texture with a format that supports multisampling, cannot be a storage texture, and has no
     * mipmaps (the mipmaps option is ignored). Defaults to 1.
     * @example
     * // Create a 8x8x32-bit texture
     * const texture = new Texture(graphicsDevice, {
     *     width: 8,
     *     height: 8,
     *     format: PIXELFORMAT_RGBA8
     * });
     *
     * // Fill the texture with a gradient
     * const pixels = texture.lock();
     * const count = 0;
     * for (let i = 0; i < 8; i++) {
     *     for (let j = 0; j < 8; j++) {
     *         pixels[count++] = i * 32;
     *         pixels[count++] = j * 32;
     *         pixels[count++] = 255;
     *     }
     * }
     * texture.unlock();
     */
    constructor(graphicsDevice, options = {}) {
        this.device = graphicsDevice;
        Debug.assert(this.device, 'Texture constructor requires a graphicsDevice to be valid');
        Debug.assert(!options.width || Number.isInteger(options.width), 'Texture width must be an integer number, got', options);
        Debug.assert(!options.height || Number.isInteger(options.height), 'Texture height must be an integer number, got', options);
        Debug.assert(!options.depth || Number.isInteger(options.depth), 'Texture depth must be an integer number, got', options);

        this.name = options.name ?? '';

        this._width = Math.floor(options.width ?? 4);
        this._height = Math.floor(options.height ?? 4);

        // when srgb is requested, the texture is created in the sRGB variant of the format, if
        // one exists - this avoids an expensive runtime format switch when it is first used as such
        const format = options.format ?? PIXELFORMAT_RGBA8;
        Debug.assert(format !== PIXELFORMAT_A8 && format !== PIXELFORMAT_L8 && format !== PIXELFORMAT_LA8,
            'PIXELFORMAT_A8, PIXELFORMAT_L8 and PIXELFORMAT_LA8 are removed, use PIXELFORMAT_R8 or PIXELFORMAT_RG8 instead, and read the red and green channels in shaders.', options);
        Debug.assert(format !== PIXELFORMAT_RGB565 && format !== PIXELFORMAT_RGBA5551 && format !== PIXELFORMAT_RGBA4,
            'PIXELFORMAT_RGB565, PIXELFORMAT_RGBA5551 and PIXELFORMAT_RGBA4 are removed, use PIXELFORMAT_RGBA8 instead.', options);
        Debug.assert(format !== PIXELFORMAT_RGB8 && format !== PIXELFORMAT_SRGB8,
            'PIXELFORMAT_RGB8 and PIXELFORMAT_SRGB8 are removed, use PIXELFORMAT_RGBA8 or PIXELFORMAT_SRGBA8 instead.', options);
        Debug.assert(format !== PIXELFORMAT_RGB16F && format !== PIXELFORMAT_RGB32F,
            'PIXELFORMAT_RGB16F and PIXELFORMAT_RGB32F are removed, use PIXELFORMAT_RGBA16F or PIXELFORMAT_RGBA32F instead.', options);
        Debug.assert(format !== PIXELFORMAT_ETC1, 'PIXELFORMAT_ETC1 is removed, use PIXELFORMAT_ETC2_RGB instead, which reads the same data.', options);
        Debug.assert(format !== PIXELFORMAT_PVRTC_2BPP_RGB_1 && format !== PIXELFORMAT_PVRTC_2BPP_RGBA_1 &&
            format !== PIXELFORMAT_PVRTC_4BPP_RGB_1 && format !== PIXELFORMAT_PVRTC_4BPP_RGBA_1,
        'PIXELFORMAT_PVRTC_2BPP_RGB_1, PIXELFORMAT_PVRTC_2BPP_RGBA_1, PIXELFORMAT_PVRTC_4BPP_RGB_1 and PIXELFORMAT_PVRTC_4BPP_RGBA_1 are removed, use PIXELFORMAT_ASTC_4x4, PIXELFORMAT_ETC2_RGB or PIXELFORMAT_ETC2_RGBA instead.', options);
        Debug.assert(format !== PIXELFORMAT_ATC_RGB && format !== PIXELFORMAT_ATC_RGBA,
            'PIXELFORMAT_ATC_RGB and PIXELFORMAT_ATC_RGBA are removed, use PIXELFORMAT_ASTC_4x4, PIXELFORMAT_ETC2_RGB or PIXELFORMAT_ETC2_RGBA instead.', options);
        this._format = options.srgb ? pixelFormatLinearToGamma(format) : format;
        this._compressed = isCompressedPixelFormat(this._format);
        this._integerFormat = isIntegerPixelFormat(this._format);
        if (this._integerFormat) {
            options.minFilter = FILTER_NEAREST;
            options.magFilter = FILTER_NEAREST;
        }

        this._volume = options.volume ?? false;
        this._depth = Math.floor(options.depth ?? 1);
        this._arrayLength = Math.floor(options.arrayLength ?? 0);

        this._storage = options.storage ?? false;
        this._cubemap = options.cubemap ?? false;
        Debug.call(() => {
            if (/** @type {any} */ (options).flipY) {
                Debug.removed(`The flipY option of Texture is removed, so texture '${this.name}' is not flipped. Author the image with the intended orientation, or flip the V texture coordinate in the material or shader.`);
            }
        });
        this._premultiplyAlpha = options.premultiplyAlpha ?? false;

        // multisampled (MSAA) texture, WebGPU only - can only be rendered into, and read in
        // shaders using textureLoad
        const requestedSamples = options.samples ?? 1;
        if (requestedSamples > 1) {
            if (graphicsDevice.isWebGPU) {
                // WebGPU only supports sample counts of 1 or 4
                this._samples = graphicsDevice.maxSamples;
                Debug.assert(!this._volume && !this._cubemap && this._arrayLength === 0,
                    `Multisampled texture '${this.name}' must be a 2D non-array texture.`, this);
                Debug.assert(!this._storage,
                    `Multisampled texture '${this.name}' cannot be a storage texture.`, this);
                Debug.assert(!options.levels,
                    `Multisampled texture '${this.name}' cannot be created with initial data, it can only be rendered into.`, this);
                Debug.assert(options.numLevels === undefined,
                    `Multisampled texture '${this.name}' cannot use the numLevels option, it always has a single mip level.`, this);
                Debug.assert(isMultisampleCapablePixelFormat(this._format),
                    `Multisampled texture '${this.name}' uses format ${pixelFormatInfo.get(this._format)?.name}, which does not support multisampling.`, this);
            } else {
                Debug.warnOnce(`Texture '${this.name}' was created with samples > 1, which is only supported on WebGPU; the samples option is ignored.`);
            }
        }

        this._mipmapsRequested = (options.mipmaps ?? true) && this._samples === 1;
        this._mipmapFilter = options.mipmapFilter ?? MIPMAPFILTER_BOX;
        this._numLevelsRequested = options.numLevels;
        if (options.numLevels !== undefined) {
            this._numLevels = options.numLevels;
        }
        this._updateNumLevels();

        this._minFilter = options.minFilter ?? FILTER_LINEAR_MIPMAP_LINEAR;
        this._magFilter = options.magFilter ?? FILTER_LINEAR;
        this._anisotropy = options.anisotropy ?? 1;
        this._addressU = options.addressU ?? ADDRESS_REPEAT;
        this._addressV = options.addressV ?? ADDRESS_REPEAT;
        this._addressW = options.addressW ?? ADDRESS_REPEAT;

        this._compareOnRead = options.compareOnRead ?? false;
        this._compareFunc = options.compareFunc ?? FUNC_LESS;

        this._type = options.type ?? TEXTURETYPE_DEFAULT;
        Debug.assert(!options.hasOwnProperty('rgbm'), 'Use options.type.');
        Debug.assert(!options.hasOwnProperty('swizzleGGGR'), 'Use options.type.');

        this.projection = TEXTUREPROJECTION_NONE;
        if (this._cubemap) {
            this.projection = TEXTUREPROJECTION_CUBE;
        } else if (options.projection && options.projection !== TEXTUREPROJECTION_CUBE) {
            this.projection = options.projection;
        }

        this.profilerHint = options.profilerHint ?? 0;

        // the CPU copy holds the levels by reference, as written
        this._keepCpuCopy = options.keepCpuCopy ?? true;
        this._cpuData = this._keepCpuCopy ? new Map() : null;

        this._createImpl();

        if (options.levels) {
            this._writeLevels(options.levels);
        }

        Debug.trace(TRACEID_TEXTURE_ALLOC, `Alloc: Id ${this.id} ${this.name}: ${this.width}x${this.height} [${pixelFormatInfo.get(this.format)?.name}]` +
            `${this.cubemap ? '[Cubemap]' : ''}` +
            `${this.volume ? '[Volume]' : ''}` +
            `${this.array ? '[Array]' : ''}` +
            `[MipLevels:${this.numLevels}]`, this);
    }

    /**
     * Frees resources associated with this texture.
     */
    destroy() {

        Debug.trace(TRACEID_TEXTURE_ALLOC, `DeAlloc: Id ${this.id} ${this.name}`);

        const device = this.device;
        if (device) {
            device.onTextureDestroyed(this);

            // destroy implementation
            this.impl.destroy(device);

            // Update texture stats
            this.adjustVramSizeTracking(device._vram, -this._gpuSize);
            this._gpuSize = 0;

            this._cpuData = null;
            this._sources = null;
            this._lock = null;
            this.device = null;
        }

        // drop the way to regenerate, and what it holds
        this.regenerate = null;
    }

    /**
     * Sets whether the texture keeps the data written to it in CPU memory, to write it again when
     * the texture is created again: after a lost context (see
     * {@link GraphicsDevice.EVENT_DEVICERESTORED}), and when {@link Texture#mipmaps} or
     * {@link Texture#srgb} changes. Defaults to true.
     *
     * The copy holds the last write of each whole mip level of each face or layer, typed arrays
     * and browser sources by reference, so it doubles the memory a texture with typed array data
     * uses. {@link Texture#getSource} returns them. A browser source such as a canvas or a video is written back with its current content.
     * When the texture is created again, mip level 0 is written back as a write without a mip
     * level, which generates the mipmaps if the texture generates them (see
     * {@link Texture#write}), and the other written mip levels are written over them.
     *
     * The copy does not hold, so the owner of the texture writes, generates or renders again:
     *
     * - A mip level whose last write covered only a part of it: a region, or one depth slice of a
     * volume texture. The copy drops that mip level, together with an earlier write of all of it.
     * - The mip levels generated by {@link Texture#generateMipmaps}, except those which writing mip
     * level 0 back generates again.
     * - The content rendered to the texture, or copied to it by {@link Texture#copy}.
     *
     * Setting this to false drops the copy, and the owner of the texture writes all of its content
     * again when it is created again.
     *
     * @type {boolean}
     */
    set keepCpuCopy(value) {
        if (this._keepCpuCopy !== value) {
            this._keepCpuCopy = value;
            this._cpuData = value ? new Map() : null;
        }
    }

    /**
     * Gets whether the texture keeps the data written to it in CPU memory.
     *
     * @type {boolean}
     */
    get keepCpuCopy() {
        return this._keepCpuCopy;
    }

    /**
     * Drops the CPU copy of the texture, closing the image bitmaps it holds to release their
     * memory straight away, and stops keeping a copy. Only for textures which own their data, as
     * a shared image bitmap can no longer be used once closed.
     *
     * @ignore
     */
    releaseCpuCopy() {
        this._cpuData?.forEach(entry => releaseSource(entry.data));
        this._sources?.forEach((level) => {
            if (Array.isArray(level)) {
                level.forEach(releaseSource);
            } else {
                releaseSource(level);
            }
        });
        this._sources = null;
        this.keepCpuCopy = false;
    }

    /**
     * Creates the GPU texture, and accounts for its memory.
     *
     * @private
     */
    _createImpl() {
        const device = this.device;
        this.impl = device.createTextureImpl(this);
        this._gpuSize = this.gpuSize;
        this.adjustVramSizeTracking(device._vram, this._gpuSize);
        this.propertyChanged(TEXPROPERTY_ALL);
    }

    /**
     * Destroys the GPU texture, and its memory accounting.
     *
     * @private
     */
    _destroyImpl() {
        const device = this.device;
        this.impl?.destroy(device);
        this.impl = null;
        this.adjustVramSizeTracking(device._vram, -this._gpuSize);
        this._gpuSize = 0;
        this._maxWrittenMipLevel = -1;
    }

    /**
     * Creates the GPU texture again, for example after its format changed, and writes its CPU
     * copy, or the sources set by {@link Texture#setSource}, to it.
     *
     * @ignore
     */
    recreateImpl() {
        this._destroyImpl();
        this._createImpl();
        this.restoreContent();
    }

    /**
     * Writes the CPU copy of the texture, or the sources set by {@link Texture#setSource} when it
     * keeps no copy, to the GPU texture, after it was created again, for example after a lost
     * context.
     *
     * @ignore
     */
    restoreContent() {
        if (this._cpuData) {
            this._writeCpuData();
        } else if (this._sources) {
            this._writeLevels(this._sources);
        }
    }

    /**
     * Resizes the texture. The content of the texture is discarded: the GPU texture is created
     * again at the new size, with the mip levels the new size has, and the content needs to be
     * written again, for example using {@link Texture#write}, or rendered again. The texture
     * object stays the same, so materials and other objects referencing it keep using it. Does
     * nothing when the size does not change.
     *
     * @param {number} width - The new width of the texture.
     * @param {number} height - The new height of the texture.
     * @param {number} [depth] - The new depth of a volume texture. Defaults to 1.
     * @example
     * // match the size of a video, then write its current frame
     * texture.resize(video.videoWidth, video.videoHeight);
     * texture.write(video);
     */
    resize(width, height, depth = 1) {

        if (this.width !== width || this.height !== height || this.depth !== depth) {

            this._destroyImpl();

            // the content does not fit the new size
            this._cpuData = this._keepCpuCopy ? new Map() : null;
            this._sources = null;

            this._width = Math.floor(width);
            this._height = Math.floor(height);
            this._depth = Math.floor(depth);
            this._updateNumLevels();

            this._createImpl();
        }
    }

    /**
     * Called when the rendering context was lost. It releases all context related resources.
     *
     * @ignore
     */
    loseContext() {
        this.impl.loseContext();
        this._maxWrittenMipLevel = -1;
        this.propertyChanged(TEXPROPERTY_ALL);
    }

    /**
     * Updates vram size tracking for the texture, size can be positive to add or negative to subtract
     *
     * @ignore
     */
    adjustVramSizeTracking(vram, size) {

        Debug.trace(TRACEID_VRAM_TEXTURE, `${this.id} ${this.name} size: ${size} vram.texture: ${vram.tex} => ${vram.tex + size}`);

        vram.tex += size;

        if (this.profilerHint === TEXHINT_SHADOWMAP) {
            vram.texShadow += size;
        } else if (this.profilerHint === TEXHINT_ASSET) {
            vram.texAsset += size;
        } else if (this.profilerHint === TEXHINT_LIGHTMAP) {
            vram.texLightmap += size;
        }
    }

    propertyChanged(flag) {
        this.impl.propertyChanged(flag);
        this.renderVersionDirty = this.device.renderVersion;
    }

    _updateNumLevels() {

        const maxLevels = this._mipmapsRequested ? TextureUtils.calcMipLevelsCount(this.width, this.height, this._volume ? this._depth : 1) : 1;
        const requestedLevels = this._numLevelsRequested;
        if (requestedLevels !== undefined && requestedLevels > maxLevels) {
            Debug.warn('Texture#numLevels: requested mip level count is greater than the maximum possible, will be clamped to', maxLevels, this);
        }

        this._numLevels = Math.min(requestedLevels ?? maxLevels, maxLevels);
        this._mipmaps = this._numLevels > 1;
    }

    /**
     * Returns the current lock mode. One of:
     *
     * - {@link TEXTURELOCK_NONE}
     * - {@link TEXTURELOCK_READ}
     * - {@link TEXTURELOCK_WRITE}
     *
     * @ignore
     * @type {number}
     */
    get lockedMode() {
        return this._lockedMode;
    }

    /**
     * Sets the minification filter to be applied to the texture. Can be:
     *
     * - {@link FILTER_NEAREST}
     * - {@link FILTER_LINEAR}
     * - {@link FILTER_NEAREST_MIPMAP_NEAREST}
     * - {@link FILTER_NEAREST_MIPMAP_LINEAR}
     * - {@link FILTER_LINEAR_MIPMAP_NEAREST}
     * - {@link FILTER_LINEAR_MIPMAP_LINEAR}
     *
     * @type {number}
     */
    set minFilter(v) {
        if (this._minFilter !== v) {
            if (isIntegerPixelFormat(this._format)) {
                Debug.warn('Texture#minFilter: minFilter property cannot be changed on an integer texture, will remain FILTER_NEAREST', this);
            } else {
                this._minFilter = v;
                this.propertyChanged(TEXPROPERTY_MIN_FILTER);
            }
        }
    }

    /**
     * Gets the minification filter to be applied to the texture.
     *
     * @type {number}
     */
    get minFilter() {
        return this._minFilter;
    }

    /**
     * Sets the magnification filter to be applied to the texture. Can be:
     *
     * - {@link FILTER_NEAREST}
     * - {@link FILTER_LINEAR}
     *
     * @type {number}
     */
    set magFilter(v) {
        if (this._magFilter !== v) {
            if (isIntegerPixelFormat(this._format)) {
                Debug.warn('Texture#magFilter: magFilter property cannot be changed on an integer texture, will remain FILTER_NEAREST', this);
            } else {
                this._magFilter = v;
                this.propertyChanged(TEXPROPERTY_MAG_FILTER);
            }
        }
    }

    /**
     * Gets the magnification filter to be applied to the texture.
     *
     * @type {number}
     */
    get magFilter() {
        return this._magFilter;
    }

    /**
     * Sets the addressing mode to be applied to the texture horizontally. Can be:
     *
     * - {@link ADDRESS_REPEAT}
     * - {@link ADDRESS_CLAMP_TO_EDGE}
     * - {@link ADDRESS_MIRRORED_REPEAT}
     *
     * @type {number}
     */
    set addressU(v) {
        if (this._addressU !== v) {
            this._addressU = v;
            this.propertyChanged(TEXPROPERTY_ADDRESS_U);
        }
    }

    /**
     * Gets the addressing mode to be applied to the texture horizontally.
     *
     * @type {number}
     */
    get addressU() {
        return this._addressU;
    }

    /**
     * Sets the addressing mode to be applied to the texture vertically. Can be:
     *
     * - {@link ADDRESS_REPEAT}
     * - {@link ADDRESS_CLAMP_TO_EDGE}
     * - {@link ADDRESS_MIRRORED_REPEAT}
     *
     * @type {number}
     */
    set addressV(v) {
        if (this._addressV !== v) {
            this._addressV = v;
            this.propertyChanged(TEXPROPERTY_ADDRESS_V);
        }
    }

    /**
     * Gets the addressing mode to be applied to the texture vertically.
     *
     * @type {number}
     */
    get addressV() {
        return this._addressV;
    }

    /**
     * Sets the addressing mode to be applied to the 3D texture depth. Can be:
     *
     * - {@link ADDRESS_REPEAT}
     * - {@link ADDRESS_CLAMP_TO_EDGE}
     * - {@link ADDRESS_MIRRORED_REPEAT}
     *
     * @type {number}
     */
    set addressW(addressW) {
        if (!this._volume) {
            Debug.warn('Texture#addressW: Can\'t set W addressing mode for a non-3D texture.');
            return;
        }
        if (addressW !== this._addressW) {
            this._addressW = addressW;
            this.propertyChanged(TEXPROPERTY_ADDRESS_W);
        }
    }

    /**
     * Gets the addressing mode to be applied to the 3D texture depth.
     *
     * @type {number}
     */
    get addressW() {
        return this._addressW;
    }

    /**
     * When enabled, and if texture format is {@link PIXELFORMAT_DEPTH} or
     * {@link PIXELFORMAT_DEPTHSTENCIL}, hardware PCF is enabled for this texture, and you can get
     * filtered results of comparison using texture() in your shader.
     *
     * @type {boolean}
     */
    set compareOnRead(v) {
        if (this._compareOnRead !== v) {
            this._compareOnRead = v;
            this.propertyChanged(TEXPROPERTY_COMPARE_ON_READ);
        }
    }

    /**
     * Gets whether you can get filtered results of comparison using texture() in your shader.
     *
     * @type {boolean}
     */
    get compareOnRead() {
        return this._compareOnRead;
    }

    /**
     * Sets the comparison function when {@link compareOnRead} is enabled. Possible values:
     *
     * - {@link FUNC_LESS}
     * - {@link FUNC_LESSEQUAL}
     * - {@link FUNC_GREATER}
     * - {@link FUNC_GREATEREQUAL}
     * - {@link FUNC_EQUAL}
     * - {@link FUNC_NOTEQUAL}
     *
     * @type {number}
     */
    set compareFunc(v) {
        if (this._compareFunc !== v) {
            this._compareFunc = v;
            this.propertyChanged(TEXPROPERTY_COMPARE_FUNC);
        }
    }

    /**
     * Gets the comparison function when {@link compareOnRead} is enabled.
     *
     * @type {number}
     */
    get compareFunc() {
        return this._compareFunc;
    }

    /**
     * Sets the integer value specifying the level of anisotropy to apply to the texture. The value
     * ranges from 1 (no anisotropic filtering) to the maximum anisotropy supported by the graphics
     * device (see {@link GraphicsDevice#maxAnisotropy}).
     *
     * @type {number}
     */
    set anisotropy(v) {
        if (this._anisotropy !== v) {
            this._anisotropy = v;
            this.propertyChanged(TEXPROPERTY_ANISOTROPY);
        }
    }

    /**
     * Gets the integer value specifying the level of anisotropy to apply to the texture.
     *
     * @type {number}
     */
    get anisotropy() {
        return this._anisotropy;
    }

    /**
     * Sets whether the texture should generate/upload mipmaps. Note that changing this property
     * on an array texture, or on any texture on WebGPU, re-creates the texture on the GPU, which
     * is an expensive operation, so it is preferable to create the texture with the correct
     * mipmaps setting from the start.
     *
     * @type {boolean}
     */
    set mipmaps(v) {
        if (this._mipmapsRequested !== v) {

            if (isIntegerPixelFormat(this._format)) {
                Debug.warn('Texture#mipmaps: mipmap property cannot be changed on an integer texture, will remain false', this);
            } else {
                const oldNumLevels = this._numLevels;

                this._mipmapsRequested = v;
                this._updateNumLevels();

                // the storage of a texture holds its mip levels, so changing their count requires
                // re-creating the texture
                if (this._numLevels !== oldNumLevels) {
                    Debug.warn(`Changing mipmaps of texture '${this.name}' requires it to be re-created. This is an expensive operation, and the texture should be created with the desired mipmaps setting to avoid this.`, this);
                    this.recreateImpl();
                } else {
                    this.propertyChanged(TEXPROPERTY_MIN_FILTER);
                }
            }
        }
    }

    /**
     * Gets whether the texture should generate/upload mipmaps.
     *
     * @type {boolean}
     */
    get mipmaps() {
        return this._mipmaps;
    }

    /**
     * Sets the filter used to generate the mipmaps of the texture on the GPU, after a write of mip
     * level 0 without a mip level, after rendering to the texture through a render target, and by
     * {@link Texture#generateMipmaps}. Can be:
     *
     * - {@link MIPMAPFILTER_BOX}: averages each block of 2x2 texels of the previous mip level.
     * - {@link MIPMAPFILTER_GAUSSIAN}: a wider, smooth filter, for textures whose small mip levels
     * are sampled to blur them, such as a planar reflection of rough surfaces.
     * - {@link MIPMAPFILTER_NONE}: the mipmaps are never generated automatically, only written or
     * generated by {@link Texture#generateMipmaps}.
     *
     * The Gaussian filter applies to 2D textures of filterable formats; cubemaps, texture arrays
     * and volume textures use the box filter. Defaults to {@link MIPMAPFILTER_BOX}.
     *
     * @type {string}
     */
    set mipmapFilter(value) {
        this._mipmapFilter = value;
    }

    /**
     * Gets the filter used to generate the mipmaps of the texture on the GPU.
     *
     * @type {string}
     */
    get mipmapFilter() {
        return this._mipmapFilter;
    }

    /**
     * Gets the number of mip levels.
     *
     * @type {number}
     */
    get numLevels() {
        return this._numLevels;
    }

    /**
     * Defines if texture can be used as a storage texture by a compute shader.
     *
     * @type {boolean}
     */
    get storage() {
        return this._storage;
    }

    /**
     * The number of MSAA samples of the texture, 1 if the texture is not multisampled. Specified
     * via the `samples` constructor option (WebGPU only). A multisampled texture can only be
     * rendered into, and its individual samples read in a shader using `textureLoad`.
     *
     * @type {number}
     */
    get samples() {
        return this._samples;
    }

    /**
     * The width of the texture in pixels.
     *
     * @type {number}
     */
    get width() {
        return this._width;
    }

    /**
     * The height of the texture in pixels.
     *
     * @type {number}
     */
    get height() {
        return this._height;
    }

    /**
     * The number of depth slices in a 3D texture.
     *
     * @type {number}
     */
    get depth() {
        return this._depth;
    }

    /**
     * The pixel format of the texture. Can be:
     *
     * - {@link PIXELFORMAT_R8}
     * - {@link PIXELFORMAT_RG8}
     * - {@link PIXELFORMAT_RGBA8}
     * - {@link PIXELFORMAT_DXT1}
     * - {@link PIXELFORMAT_DXT3}
     * - {@link PIXELFORMAT_DXT5}
     * - {@link PIXELFORMAT_RGBA16F}
     * - {@link PIXELFORMAT_RGBA32F}
     * - {@link PIXELFORMAT_RG11B10F}
     * - {@link PIXELFORMAT_ASTC_4x4}
     *
     * @type {number}
     */
    get format() {
        return this._format;
    }

    /**
     * Returns true if this texture is a cube map and false otherwise.
     *
     * @type {boolean}
     */
    get cubemap() {
        return this._cubemap;
    }

    get gpuSize() {
        // the storage of a texture holds all its mip levels
        const mips = this._mipmaps;

        // unlike the depth of a volume texture, the layers of a texture array are not reduced by
        // the mip levels, and so each layer has a full mip chain
        const layers = Math.max(this._arrayLength, 1);
        return TextureUtils.calcGpuSize(this._width, this._height, this._depth, this._format, mips, this._cubemap) * layers * this._samples;
    }

    /**
     * Returns true if this texture is a 2D texture array and false otherwise.
     *
     * @type {boolean}
     */
    get array() {
        return this._arrayLength > 0;
    }

    /**
     * Returns the number of textures inside this texture if this is a 2D array texture or 0 otherwise.
     *
     * @type {number}
     */
    get arrayLength() {
        return this._arrayLength;
    }

    /**
     * Returns true if this texture is a 3D volume and false otherwise.
     *
     * @type {boolean}
     */
    get volume() {
        return this._volume;
    }

    /**
     * Sets the texture type.
     *
     * @type {string}
     * @ignore
     */
    set type(value) {
        if (this._type !== value) {
            this._type = value;

            // update all shaders to respect the encoding of the texture (needed by the standard material)
            this.device._shadersDirty = true;
        }
    }

    /**
     * Gets the texture type.
     *
     * @type {string}
     * @ignore
     */
    get type() {
        return this._type;
    }

    /**
     * Sets the texture's internal format to an sRGB or linear equivalent of its current format.
     * When set to true, the texture is stored in sRGB format and automatically converted to linear
     * space when sampled. When set to false, the texture remains in a linear format. Changing this
     * property recreates the texture on the GPU, which is an expensive operation, so it is
     * preferable to create the texture with the correct format from the start. If the texture
     * format has no sRGB variant, this operation is ignored.
     * This is not a public API and is used by Editor only to update rendering when the sRGB
     * property is changed in the inspector. The higher cost is acceptable in this case.
     *
     * @type {boolean}
     * @ignore
     */
    set srgb(value) {
        const currentSrgb = isSrgbPixelFormat(this.format);
        if (value !== currentSrgb) {

            if (value) {

                // switch to sRGB
                const srgbFormat = pixelFormatLinearToGamma(this.format);
                if (this._format !== srgbFormat) {
                    Debug.warn(`Switching format of texture '${this.name}' to sRGB equivalent: ${pixelFormatInfo.get(this.format)?.name} -> ${pixelFormatInfo.get(srgbFormat)?.name}. This is an expensive operation, and the texture should be created using the right format to avoid this.`, this);
                    this._format = srgbFormat;
                    this.recreateImpl();

                    // update all shaders to respect the encoding of the texture (needed by the standard material)
                    this.device._shadersDirty = true;
                }

            } else {

                // switch to linear
                const linearFormat = pixelFormatGammaToLinear(this.format);
                if (this._format !== linearFormat) {
                    Debug.warn(`Switching format of texture '${this.name}' to linear equivalent: ${pixelFormatInfo.get(this.format)?.name} -> ${pixelFormatInfo.get(linearFormat)?.name}. This is an expensive operation, and the texture should be created using the right format to avoid this.`, this);
                    this._format = linearFormat;
                    this.recreateImpl();

                    // update all shaders to respect the encoding of the texture (needed by the standard material)
                    this.device._shadersDirty = true;
                }
            }
        }
    }

    /**
     * Returns true if the texture is stored in an sRGB format, meaning it will be converted to
     * linear space when sampled. Returns false if the texture is stored in a linear format.
     *
     * @type {boolean}
     */
    get srgb() {
        return isSrgbPixelFormat(this.format);
    }

    // #if _DEBUG
    /**
     * @deprecated Author the image with the intended orientation, or flip the V texture
     * coordinate in the material or shader.
     * @ignore
     */
    set flipY(value) {
        Debug.removed('Texture#flipY is removed. Author the image with the intended orientation, or flip the V texture coordinate in the material or shader.');
    }

    /**
     * @deprecated Author the image with the intended orientation, or flip the V texture
     * coordinate in the material or shader.
     * @ignore
     */
    get flipY() {
        Debug.removed('Texture#flipY is removed. Author the image with the intended orientation, or flip the V texture coordinate in the material or shader.');
        return undefined;
    }
    // #endif

    set premultiplyAlpha(premultiplyAlpha) {
        if (this._premultiplyAlpha !== premultiplyAlpha) {
            this._premultiplyAlpha = premultiplyAlpha;
            this.restoreContent();
        }
    }

    get premultiplyAlpha() {
        return this._premultiplyAlpha;
    }

    /**
     * Returns true if all dimensions of the texture are power of two, and false otherwise.
     *
     * @type {boolean}
     */
    get pot() {
        return math.isPowerOfTwo(this._width) && math.isPowerOfTwo(this._height);
    }

    // get the texture's encoding type
    get encoding() {
        switch (this.type) {
            case TEXTURETYPE_RGBM:
                return 'rgbm';
            case TEXTURETYPE_RGBE:
                return 'rgbe';
            case TEXTURETYPE_RGBP:
                return 'rgbp';
        }

        // note that the srgb part only makes sense for texture storing color data
        return requiresManualGamma(this.format) ? 'srgb' : 'linear';
    }

    /**
     * Writes data in the form of the `levels` option of the constructor to the texture: per mip
     * level, the data of a 2D or volume texture, or an array of the data of each face of a
     * cubemap or each layer of an array texture. A full mip chain is written as it is. Otherwise
     * the mipmaps are generated from mip level 0 when the texture has them, and the supplied
     * levels are written over them. Levels beyond the mip levels of the texture are not written.
     *
     * @param {TextureLevel[]} levels - The levels.
     * @private
     */
    _writeLevels(levels) {
        const layered = this._cubemap || this.array;
        const layers = this._layerCount;
        const count = Math.min(levels.length, this._numLevels);
        const fullChain = count >= this._numLevels;
        for (let mipLevel = 0; mipLevel < count; mipLevel++) {
            const level = levels[mipLevel];
            if (level) {
                for (let layer = 0; layer < layers; layer++) {
                    this._writeLevel(layered ? level[layer] : level, null, mipLevel, layer, fullChain);
                }
            }
        }
    }

    /**
     * Writes the CPU copy to the texture, each browser source with the options it was written
     * with. Mip level 0 is written as a write without a mip level, generating the mipmaps when the
     * texture generates them, and the kept mip levels above it are written over them.
     *
     * @private
     */
    _writeCpuData() {

        // a snapshot, as writing mip level 0 to generate the mipmaps drops the mip levels above it
        // from the copy, which are then written over the generated ones and kept again
        const cpuData = new Map(/** @type {Map<number, CpuEntry>} */ (this._cpuData));
        const layers = this._layerCount;
        const count = Math.min(this.cpuLevelCount, this._numLevels);
        for (let mipLevel = 0; mipLevel < count; mipLevel++) {
            for (let layer = 0; layer < layers; layer++) {
                const entry = cpuData.get(cpuKey(mipLevel, layer));
                if (entry) {
                    this._writeLevel(entry.data, ArrayBuffer.isView(entry.data) ? null : entry, mipLevel, layer, false);
                }
            }
        }
    }

    /**
     * The number of layers of the texture: the faces of a cubemap, the layers of an array texture,
     * 1 for other textures.
     *
     * @type {number}
     * @private
     */
    get _layerCount() {
        return this._cubemap ? 6 : Math.max(1, this._arrayLength);
    }

    /**
     * Writes the data of a mip level of a face, layer or texture, of a set of written mip levels:
     * mip level 0 generates the mipmaps when the set is not a full mip chain.
     *
     * @param {TextureData|TextureSource|null} data - The data or browser source, nothing written
     * when null or a video which is not ready.
     * @param {CpuEntry|null} entry - The CPU copy entry with the options to write a browser source
     * with, or null for the premultiplied alpha the texture specifies.
     * @param {number} mipLevel - The mip level.
     * @param {number} layer - The cubemap face or array layer, 0 for other textures.
     * @param {boolean} fullChain - Whether the set holds every mip level of the texture.
     * @private
     */
    _writeLevel(data, entry, mipLevel, layer, fullChain) {
        if (data && isSourceReady(data)) {
            let options;
            if (entry) {
                options = entry.premultiplyAlpha === undefined ? this._sourceOptions(data) :
                    { premultiplyAlpha: entry.premultiplyAlpha };
                options.sourceX = entry.sourceX;
                options.sourceY = entry.sourceY;
                options.flipY = entry.flipY;
            } else {
                options = this._sourceOptions(data);
            }
            if (mipLevel > 0 || fullChain) {
                options.mipLevel = mipLevel;
            }
            if (this._cubemap) {
                options.face = layer;
            } else if (this.array) {
                options.layer = layer;
            }
            this.write(data, options);
        }
    }

    /**
     * The write options of a browser source written by the texture itself: the premultiplied
     * alpha the texture specifies, which the CPU copy keeps as following the texture.
     *
     * @param {TextureData|TextureSource} data - The data or browser source.
     * @returns {object} The write options.
     * @private
     */
    _sourceOptions(data) {
        const options = (this._premultiplyAlpha && !ArrayBuffer.isView(data) && !isInstance(data, 'VideoFrame')) ?
            { premultiplyAlpha: true } : {};
        inheritedAlphaOptions.add(options);
        return options;
    }

    /**
     * Keeps a write in the CPU copy. A write of a whole mip level of a face, layer or texture is
     * kept by reference, a browser source with the options to write it again. A write of a region
     * of a mip level, or of a depth slice of a volume texture, is not kept: the copy drops that
     * mip level, which is then not restored.
     *
     * @param {TextureData|TextureSource} source - The written data or browser source.
     * @param {object} options - The write options.
     * @param {{ mipLevel: number, layer: number, x: number, y: number, z: number, width: number, height: number, depth: number }} region - The
     * region of the write.
     * @private
     */
    _keepWritten(source, options, region) {
        const { mipLevel, layer, x, y, width, height, depth } = region;
        const cpuData = /** @type {Map<number, CpuEntry>} */ (this._cpuData);
        const key = cpuKey(mipLevel, layer);
        const whole = x === 0 && y === 0 &&
            width === TextureUtils.calcLevelDimension(this._width, mipLevel) &&
            height === TextureUtils.calcLevelDimension(this._height, mipLevel) &&
            depth === (this._volume ? TextureUtils.calcLevelDimension(this._depth, mipLevel) : 1);

        if (!whole) {
            cpuData.set(key, { data: null });
        } else if (ArrayBuffer.isView(source)) {
            cpuData.set(key, { data: source });
        } else {

            // a browser source is written again with its crop, orientation and alpha, the alpha
            // the texture specifies when it wrote the source with that
            const { sourceX, sourceY, flipY, premultiplyAlpha } = options;
            cpuData.set(key, {
                data: source,
                sourceX,
                sourceY,
                flipY,
                premultiplyAlpha: inheritedAlphaOptions.has(options) ? undefined : !!premultiplyAlpha
            });
        }
    }

    /**
     * Locks a miplevel of the texture, returning a typed array to be filled with pixel data.
     *
     * @param {object} [options] - Optional options object. Valid properties are as follows:
     * @param {number} [options.level] - The mip level to lock with 0 being the top level. Defaults
     * to 0.
     * @param {number} [options.face] - If the texture is a cubemap, this is the index of the face
     * to lock.
     * @param {number} [options.mode] - The lock mode. Can be:
     * - {@link TEXTURELOCK_READ}
     * - {@link TEXTURELOCK_WRITE}
     * Defaults to {@link TEXTURELOCK_WRITE}.
     * @returns {Uint8Array|Uint16Array|Uint32Array|Float32Array} A typed array containing the pixel data of
     * the locked mip level.
     */
    lock(options = {}) {
        const level = options.level ?? 0;
        const face = options.face ?? 0;
        const mode = options.mode ?? TEXTURELOCK_WRITE;

        Debug.assert(this._samples === 1, 'Cannot lock a multisampled texture.', this);

        Debug.assert(
            this._lockedMode === TEXTURELOCK_NONE,
            'The texture is already locked. Call `texture.unlock()` before attempting to lock again.',
            this
        );

        Debug.assert(
            mode === TEXTURELOCK_READ || mode === TEXTURELOCK_WRITE,
            'Cannot lock a texture with TEXTURELOCK_NONE. To unlock a texture, call `texture.unlock()`.',
            this
        );

        Debug.call(() => {
            if (this.array) {
                Debug.errorOnce(`Texture#lock: array texture '${this.name}' cannot be locked, use Texture#write.`, this);
            }
        });

        // the kept typed array of the mip level, or a new one
        const width = TextureUtils.calcLevelDimension(this._width, level);
        const height = TextureUtils.calcLevelDimension(this._height, level);
        const depth = this._volume ? TextureUtils.calcLevelDimension(this._depth, level) : 1;
        const byteSize = TextureUtils.calcLevelGpuSize(width, height, depth, this._format);
        const kept = this._cpuData?.get(cpuKey(level, this._cubemap ? face : 0))?.data;
        const data = (ArrayBuffer.isView(kept) && kept.byteLength === byteSize) ? kept :
            new (getPixelFormatArrayType(this._format))(new ArrayBuffer(byteSize));

        this._lock = { data, level, face };
        this._lockedMode = mode;
        return data;
    }

    /**
     * Unlocks the currently locked mip level and uploads it to VRAM.
     */
    unlock() {
        if (this._lockedMode === TEXTURELOCK_NONE) {
            Debug.warn('Texture#unlock: Attempting to unlock a texture that is not locked.', this);
        }

        // write the pixel data if locked in write mode (default)
        const lock = this._lock;
        if (this._lockedMode === TEXTURELOCK_WRITE && lock && !this.array) {
            const options = this._cubemap ? { face: lock.face } : {};

            // mip level 0 generates the mipmaps, unless more mip levels are supplied
            if (lock.level > 0 || this.cpuLevelCount > 1) {
                options.mipLevel = lock.level;
            }
            this.write(lock.data, options);
        }
        this._lock = null;
        this._lockedMode = TEXTURELOCK_NONE;
    }

    /**
     * Set the pixel data of the texture from a canvas, image, image bitmap, video, or HTML DOM
     * element. If the texture is a cubemap, the supplied source must be an array of 6 canvases,
     * images, image bitmaps or videos. At mip level 0, the texture is resized to the source.
     *
     * Note: using an HTML element (e.g. `<div>`) as a source requires
     * {@link GraphicsDevice#supportsHtmlTextures} to be true.
     *
     * @param {HTMLCanvasElement|HTMLImageElement|ImageBitmap|HTMLVideoElement|HTMLElement|HTMLCanvasElement[]|HTMLImageElement[]|ImageBitmap[]|HTMLVideoElement[]|HTMLElement[]} source - A
     * canvas, image, image bitmap, video, or HTML element, or an array of 6 canvas, image, image
     * bitmap, video, or HTML elements.
     * @param {number} [mipLevel] - A non-negative integer specifying the image level of detail.
     * Defaults to 0, which represents the base image source. A level value of N, that is greater
     * than 0, represents the image source for the Nth mipmap reduction level.
     */
    setSource(source, mipLevel = 0) {
        Debug.assert(this._samples === 1, 'Cannot set the source of a multisampled texture.', this);
        const device = this.device;
        if (device._isHTMLElementInterface(source)) {
            if (!device.supportsHtmlTextures) {
                Debug.error('Texture#setSource: HTML element textures are not supported on this device. Check device.supportsHtmlTextures before calling setSource with an HTML element.');
                return;
            }
            if (this._cubemap || this._volume) {
                Debug.error('Texture#setSource: HTML element textures can only be used with 2D textures, not cubemaps or volume textures.');
                return;
            }
        }

        // the size of a source: a video once it has one, an HTML element as laid out
        const sizeOf = (src) => {
            if (device._isHTMLElementInterface(src)) {
                const rect = src.getBoundingClientRect();
                return [Math.floor(rect.width) || 1, Math.floor(rect.height) || 1];
            }
            return browserSourceSize(src);
        };

        // a cubemap takes 6 faces of the same size
        const faces = this._cubemap ? source : [source];
        const [width, height] = faces?.[0] ? sizeOf(faces[0]) : [0, 0];
        const valid = faces?.length === (this._cubemap ? 6 : 1) && faces.every((face) => {
            if (!face || !device._isBrowserInterface(face)) {
                return false;
            }
            const [w, h] = sizeOf(face);
            return w === width && h === height;
        });

        if (!valid) {
            Debug.error(`Texture#setSource: invalid source for texture '${this.name}'.`, source);
            this.resize(4, 4);
            return;
        }

        // the texture takes the size of the source, a video once it has its size
        if (mipLevel === 0 && width > 0 && height > 0) {
            this.resize(width, height);
        }

        this._sources ??= [];
        this._sources[mipLevel] = source;
        this._writeSource(mipLevel);
    }

    /**
     * Writes the source of a mip level set by {@link Texture#setSource}.
     *
     * @param {number} mipLevel - The mip level.
     * @private
     */
    _writeSource(mipLevel) {
        const source = this._sources[mipLevel];
        const faces = this._cubemap ? source : [source];
        faces.forEach((face, index) => {
            if (isSourceReady(face)) {
                const options = this._sourceOptions(face);

                // mip level 0 generates the mipmaps, unless more mip levels are set
                if (mipLevel > 0 || this._sources.length > 1) {
                    options.mipLevel = mipLevel;
                }
                if (this._cubemap) {
                    options.face = index;
                }
                this.write(face, options);
            }
        });
    }

    /**
     * The number of mip levels the CPU data of the texture has entries for, read through
     * {@link Texture#getSource}.
     *
     * @type {number}
     * @ignore
     */
    get cpuLevelCount() {
        let count = 0;
        this._cpuData?.forEach((entry, key) => {
            count = Math.max(count, key % 32 + 1);
        });
        return count;
    }

    /**
     * Gets the source last written to a whole mip level of a face, layer or texture: the image,
     * image bitmap, canvas or other browser source, or the typed array of pixel data, passed to
     * {@link Texture#write}, to the `levels` option of the constructor, or by the asset loader.
     * It is returned by reference, so do not modify a returned typed array, use
     * {@link Texture#write} to change the texture. A canvas or a video holds its current content.
     *
     * The source comes from the CPU copy of the texture (see {@link Texture#keepCpuCopy}), so this
     * returns null for a texture without the copy, and for a mip level the copy does not hold: one
     * last written only in part (a region, or one depth slice of a volume texture), one generated
     * (mipmaps), or one rendered to.
     *
     * @param {object} [options] - Object for passing optional arguments.
     * @param {number} [options.mipLevel] - The mip level. Defaults to 0.
     * @param {number} [options.face] - If the texture is a cubemap, the face. Defaults to 0.
     * @param {number} [options.layer] - If the texture is a 2D array texture, the array layer.
     * Defaults to 0.
     * @returns {Uint8Array|Uint8ClampedArray|Uint16Array|Uint32Array|Float32Array|Int8Array|Int16Array|Int32Array|HTMLImageElement|ImageBitmap|HTMLCanvasElement|OffscreenCanvas|HTMLVideoElement|VideoFrame|ImageData|HTMLElement|null} The
     * source, or null when the CPU copy does not hold it.
     * @example
     * // the image a texture asset was loaded from
     * const image = asset.resource.getSource();
     * @example
     * // the pixels written to mip level 2 of face 3 of a cubemap
     * const pixels = cubemap.getSource({ mipLevel: 2, face: 3 });
     */
    getSource(options = {}) {

        // the deprecated form getSource(mipLevel), returning the source set by setSource, or the
        // data of each face of a cubemap or each layer of an array texture as an array
        if (typeof options === 'number') {
            Debug.deprecated('Texture#getSource(mipLevel) is deprecated. Use Texture#getSource(options), passing the mip level, and the face of a cubemap or the layer of an array texture, as options.');
            const mip = options;
            if (this._sources?.[mip]) {
                return /** @type {any} */ (this._sources[mip]);
            }
            if (!this._cubemap && !this.array) {
                return this._cpuData?.get(cpuKey(mip, 0))?.data ?? null;
            }
            const level = [];
            for (let layer = 0; layer < this._layerCount; layer++) {
                level.push(this._cpuData?.get(cpuKey(mip, layer))?.data ?? null);
            }
            return /** @type {any} */ (level.some(Boolean) ? level : null);
        }

        const mipLevel = options.mipLevel ?? 0;
        const layer = this._cubemap ? (options.face ?? 0) : (this.array ? (options.layer ?? 0) : 0);
        return this._cpuData?.get(cpuKey(mipLevel, layer))?.data ?? null;
    }

    /**
     * Forces a reupload of the texture's pixel data to graphics memory. Ordinarily, this function
     * is called internally by {@link setSource} and {@link unlock}. However, it still needs to
     * be called explicitly in the case where an HTMLVideoElement is set as the source of the
     * texture. Normally, this is done once every frame before video textured geometry is
     * rendered.
     */
    upload() {
        const sources = this._sources;
        if (sources) {

            // a video can change its size, which the texture follows
            const video = sources[0];
            if (!this._cubemap && isInstance(video, 'HTMLVideoElement') && isSourceReady(video) &&
                (video.videoWidth !== this._width || video.videoHeight !== this._height)) {
                this.resize(video.videoWidth, video.videoHeight);
                this._sources = sources;
            }

            for (let mipLevel = 0; mipLevel < sources.length; mipLevel++) {
                if (sources[mipLevel]) {
                    this._writeSource(mipLevel);
                }
            }
        } else if (this._cpuData) {
            this._writeCpuData();
        }
    }

    /**
     * Download the textures data from the graphics memory to the local memory. By default, the
     * whole of mip level 0 is downloaded; the options select another mip level, face, layer or
     * slice, and a region of it.
     *
     * @param {object} [options] - Object for passing optional arguments.
     * @param {number} [options.x] - The left edge of the region to download. Defaults to 0.
     * @param {number} [options.y] - The top edge of the region to download. Defaults to 0.
     * @param {number} [options.width] - The width of the region to download. Defaults to the width
     * of the mip level, minus `x`.
     * @param {number} [options.height] - The height of the region to download. Defaults to the
     * height of the mip level, minus `y`.
     * @param {RenderTarget} [options.renderTarget] - The render target using the texture as a color
     * buffer. Provide as an optimization to avoid creating a new render target. Important especially
     * when this function is called with high frequency (per frame). Note that this is only utilized
     * on the WebGL platform, and ignored on WebGPU.
     * @param {number} [options.mipLevel] - The mip level to download. Defaults to 0.
     * @param {number} [options.face] - If the texture is a cubemap, the face to download.
     * Defaults to 0.
     * @param {number} [options.layer] - If the texture is a 2D array texture, the array layer to
     * download. Defaults to 0.
     * @param {number} [options.slice] - If the texture is a volume texture, the depth slice to
     * download. When not specified, all depth slices of the mip level are downloaded, one after
     * another, and the returned data holds `width * height * depth` pixels.
     * @param {Uint8Array|Uint16Array|Uint32Array|Float32Array} [options.data] - The data buffer to
     * write the pixel data to. If not provided, a new buffer will be created. The type of the buffer
     * must match the texture's format.
     * @param {boolean} [options.immediate] - If true, the read operation will be executed as soon as
     * possible. This has a performance impact, so it should be used only when necessary. Defaults
     * to false.
     * @param {boolean} [options.frequent] - Set this when the read is one of many, issued every
     * frame or every few frames. Such a read is given the treatment which costs it a frame of
     * latency and keeps it from stalling the frame it is issued in, which is the trade a one-off
     * read would not want. Only utilized on the WebGL platform, where a readback has a blocking
     * step; ignored on WebGPU, whose readback does not block. Defaults to false.
     * @returns {Promise<Uint8Array|Uint16Array|Uint32Array|Float32Array>} A promise that resolves
     * with the pixel data of the texture.
     * @example
     * // download the whole of mip level 0
     * const pixels = await texture.read({ immediate: true });
     * @example
     * // download a 16x16 region of mip level 1
     * const pixels = await texture.read({ x: 8, y: 8, width: 16, height: 16, mipLevel: 1 });
     */
    read(options = {}) {

        // the deprecated form read(x, y, width, height, options)
        if (typeof options === 'number') {
            Debug.deprecated('Texture#read(x, y, width, height, options) is deprecated. Use Texture#read(options), passing the region as the x, y, width and height options.');
            const [x, y, width, height, rest] = arguments;
            options = { ...rest, x, y, width, height };
        }

        const mipLevel = options.mipLevel ?? 0;
        const x = options.x ?? 0;
        const y = options.y ?? 0;
        const width = options.width ?? (TextureUtils.calcLevelDimension(this._width, mipLevel) - x);
        const height = options.height ?? (TextureUtils.calcLevelDimension(this._height, mipLevel) - y);

        Debug.assert(this._samples === 1, 'Cannot read back a multisampled texture.', this);
        Debug.call(() => {
            const levelWidth = TextureUtils.calcLevelDimension(this._width, mipLevel);
            const levelHeight = TextureUtils.calcLevelDimension(this._height, mipLevel);
            Debug.assert(x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= levelWidth && y + height <= levelHeight,
                `Texture#read: the region (x ${x}, y ${y}, width ${width}, height ${height}) is out of bounds of mip level ${mipLevel} of '${this.name}', which is ${levelWidth}x${levelHeight}.`, this);
            if (options.slice !== undefined) {
                const depth = TextureUtils.calcLevelDimension(this._depth, mipLevel);
                Debug.assert(this._volume, `Texture#read: the slice option only applies to volume textures, '${this.name}' is not one.`, this);
                Debug.assert(options.slice >= 0 && options.slice < depth, `Texture#read: slice ${options.slice} is out of range of the ${depth} depth slices of '${this.name}'.`, this);
            }
        });
        return this.impl.read?.(x, y, width, height, options);
    }

    /**
     * Writes pixel data to the texture, and uploads it to the GPU straight away. The data can be a
     * typed array, or a browser source: an image, image bitmap, canvas, offscreen canvas, video,
     * video frame, image data, or an HTML element. A write targets one mip level of one cubemap
     * face, array layer, or volume texture, by default the whole of it, or a region of it. The
     * texture is never resized: a typed array must hold exactly the pixels of the region, and a
     * browser source, after the optional crop by `sourceX` and `sourceY`, must be the size of the
     * region. An HTML element is the exception, drawn scaled to the region, which requires
     * {@link GraphicsDevice#supportsHtmlTextures}.
     *
     * When `mipLevel` is not specified, the write targets mip level 0, and the mipmaps of the
     * written face or layer are generated from it, if the texture has mipmaps, its format allows
     * generating them, and its {@link Texture#mipmapFilter} is not {@link MIPMAPFILTER_NONE}. When
     * `mipLevel` is specified, even as 0, the application owns the mipmaps: it writes the other
     * levels itself, or generates them by {@link Texture#generateMipmaps}.
     *
     * On WebGL, generating the mipmaps of a cubemap face or an array layer generates those of all
     * faces or layers. To write many faces or layers, write them with `mipLevel: 0`, and call
     * {@link Texture#generateMipmaps} once after the last one.
     *
     * With {@link Texture#keepCpuCopy}, a write of a whole mip level is kept to write it again when
     * the texture is created again, for example after a lost context. A write of a region or of one
     * depth slice drops that mip level from the copy, and it is then not restored.
     *
     * A write cannot be issued inside a render pass. Compressed formats can only be written from
     * typed arrays, in regions aligned to their blocks. Depth and stencil formats, and
     * multisampled textures, cannot be written.
     *
     * @param {Uint8Array|Uint8ClampedArray|Uint16Array|Uint32Array|Float32Array|Int8Array|Int16Array|Int32Array|HTMLImageElement|ImageBitmap|HTMLCanvasElement|OffscreenCanvas|HTMLVideoElement|VideoFrame|ImageData|HTMLElement} source - The
     * pixel data, or the browser source, to write.
     * @param {object} [options] - Object for passing optional arguments.
     * @param {number} [options.mipLevel] - The mip level to write. When not specified, mip level 0
     * is written and the mipmaps are generated from it, see above.
     * @param {number} [options.face] - If the texture is a cubemap, the face to write. Defaults to 0.
     * @param {number} [options.layer] - If the texture is a 2D array texture, the array layer to
     * write. Defaults to 0.
     * @param {number} [options.slice] - If the texture is a volume texture, the depth slice to
     * write. When not specified, all depth slices of the mip level are written, from a typed array
     * holding `width * height * depth` pixels. Browser sources cannot be written to volume
     * textures.
     * @param {number} [options.x] - The left edge of the region to write. Defaults to 0.
     * @param {number} [options.y] - The top edge of the region to write. Defaults to 0.
     * @param {number} [options.width] - The width of the region to write. Defaults to the width of
     * the mip level, minus `x`.
     * @param {number} [options.height] - The height of the region to write. Defaults to the height
     * of the mip level, minus `y`.
     * @param {number} [options.sourceX] - The left edge of the part of a browser source to write.
     * Defaults to 0.
     * @param {number} [options.sourceY] - The top edge of the part of a browser source to write.
     * Defaults to 0.
     * @param {boolean} [options.flipY] - True to flip a browser source vertically as it is written.
     * Only valid for images, canvases, offscreen canvases, videos and image data. An image bitmap
     * sets its orientation when it is created, see `createImageBitmap`. Defaults to false.
     * @param {boolean} [options.premultiplyAlpha] - True to premultiply the color of a browser
     * source by its alpha as it is written. Valid for images, canvases, offscreen canvases, videos,
     * image data, HTML elements and image bitmaps. An image bitmap holds its colors premultiplied or
     * not, as chosen by the `premultiplyAlpha` option of `createImageBitmap`, and is not converted:
     * set this option to true for a bitmap created with `premultiplyAlpha: 'premultiply'`, and leave
     * it false for one created with `premultiplyAlpha: 'none'`, so that the texture holds the same
     * colors on all platforms. Defaults to false.
     * @example
     * // write the whole of mip level 0 from a typed array, generating the mipmaps
     * texture.write(pixels);
     * @example
     * // write a 16x16 region of face 2 of a cubemap, without generating the mipmaps
     * texture.write(pixels, { face: 2, mipLevel: 0, x: 32, y: 32, width: 16, height: 16 });
     * @example
     * // write a canvas into layer 3 of a 2D array texture, flipped vertically
     * textureArray.write(canvas, { layer: 3, flipY: true });
     */
    write(source, options = {}) {
        const device = this.device;

        const mipLevel = options.mipLevel ?? 0;
        const x = options.x ?? 0;
        const y = options.y ?? 0;
        const width = options.width ?? (TextureUtils.calcLevelDimension(this._width, mipLevel) - x);
        const height = options.height ?? (TextureUtils.calcLevelDimension(this._height, mipLevel) - y);

        // the cubemap face or array layer, and for volume textures the depth slices
        const layer = this._cubemap ? (options.face ?? 0) : (this.array ? (options.layer ?? 0) : 0);
        const levelDepth = this._volume ? TextureUtils.calcLevelDimension(this._depth, mipLevel) : 1;
        const z = options.slice ?? 0;
        const depth = options.slice === undefined ? levelDepth : 1;

        const region = { mipLevel, layer, x, y, z, width, height, depth };
        if (!this._validateWrite(source, options, region)) {
            return;
        }

        // without an explicit mip level, the mipmaps of the written face or layer follow mip level 0
        const generate = options.mipLevel === undefined && this._mipmaps && !this._compressed && !this._integerFormat &&
            this._mipmapFilter !== MIPMAPFILTER_NONE;

        // the CPU copy is kept also while the context is lost, and written once it is restored. The
        // mip levels the mipmaps replace are dropped from it, to be generated again when restored
        const cpuData = this._cpuData;
        if (cpuData) {
            this._keepWritten(source, options, region);
            if (generate) {
                for (let level = 1; level < this._numLevels; level++) {
                    cpuData.delete(cpuKey(level, layer));
                }
            }
        }

        if (device.isContextLost()) {
            return;
        }

        Debug.assert(!device.insideRenderPass, `Texture#write on '${this.name}' cannot be called inside a render pass. Write the texture before or after the render pass.`, this);

        // without mip levels written beyond 0, WebGL samples a compressed texture without mip filtering
        if (mipLevel > this._maxWrittenMipLevel) {
            this._maxWrittenMipLevel = mipLevel;
            if (this._compressed) {
                this.propertyChanged(TEXPROPERTY_MIN_FILTER);
            }
        }

        if (ArrayBuffer.isView(source)) {
            this.impl.writeData(device, source, region);
        } else if (device._isHTMLElementInterface(source)) {
            this.impl.writeElement(device, source, region, !!options.premultiplyAlpha);
        } else {
            this.impl.writeImage(device, source, region, options.sourceX ?? 0, options.sourceY ?? 0,
                !!options.flipY, !!options.premultiplyAlpha, generate);
        }

        // stamp the content version, allowing consumers to detect that the content has changed
        this.uploadVersion = device.renderVersion;

        if (generate) {
            this.impl.generateMipmaps(device, this._cubemap || this.array ? layer : undefined, 0, this._numLevels - 1, this._mipmapFilter);
        }
    }

    /**
     * Generates mip levels of the texture on the GPU, each from the mip level above it. This is
     * needed for the mip levels the engine does not generate: those of a texture whose mip level 0
     * was written with a mip level given, or rendered through a render target with a mip level
     * given, or written by a compute shader, and those of a texture with the
     * {@link MIPMAPFILTER_NONE} filter. Runs immediately, so it cannot be called inside a render
     * pass.
     *
     * On WebGL, the mip levels of all faces of a cubemap and all layers of an array texture are
     * generated, also when a face or a layer is given.
     *
     * The generated mip levels are not kept by the CPU copy of the texture (see
     * {@link Texture#keepCpuCopy}). When the texture is created again, for example after a lost
     * context, a texture which generates its mipmaps automatically generates them again from mip
     * level 0 with its filter. Generate any other mip levels again: those generated from another
     * base mip level or with another filter, and those of a texture with the
     * {@link MIPMAPFILTER_NONE} filter.
     *
     * @param {object} [options] - The options.
     * @param {number} [options.face] - The face of a cubemap to generate the mip levels of. Defaults
     * to all faces.
     * @param {number} [options.layer] - The layer of a 2D array texture to generate the mip levels
     * of. Defaults to all layers.
     * @param {number} [options.baseMipLevel] - The mip level the generation starts from, which is
     * not changed. Defaults to 0.
     * @param {number} [options.mipLevelCount] - The number of mip levels to generate below the base
     * mip level. Defaults to all of them.
     * @param {string} [options.filter] - The filter, {@link MIPMAPFILTER_BOX} or
     * {@link MIPMAPFILTER_GAUSSIAN}. Defaults to the {@link Texture#mipmapFilter} of the texture,
     * or {@link MIPMAPFILTER_BOX} when that is {@link MIPMAPFILTER_NONE}.
     * @example
     * // a texture whose mip levels 0 and 2 were rendered through render targets with a mip level
     * texture.generateMipmaps({ baseMipLevel: 0, mipLevelCount: 1 });
     * texture.generateMipmaps({ baseMipLevel: 2 });
     */
    generateMipmaps(options = {}) {
        const device = this.device;
        const baseMipLevel = options.baseMipLevel ?? 0;
        const mipLevelCount = options.mipLevelCount ?? (this._numLevels - 1 - baseMipLevel);
        const layer = this._cubemap ? options.face : (this.array ? options.layer : undefined);

        if (!this._validateGenerateMipmaps(options, baseMipLevel, mipLevelCount) || mipLevelCount <= 0) {
            return;
        }

        const filter = options.filter ?? (this._mipmapFilter === MIPMAPFILTER_NONE ? MIPMAPFILTER_BOX : this._mipmapFilter);

        // the generated mip levels replace those the CPU copy holds, which does not keep generated
        // mip levels
        const cpuData = this._cpuData;
        if (cpuData) {
            const firstLayer = layer ?? 0;
            const lastLayer = layer === undefined ? this._layerCount : layer + 1;
            for (let l = firstLayer; l < lastLayer; l++) {
                for (let level = baseMipLevel + 1; level <= baseMipLevel + mipLevelCount; level++) {
                    cpuData.delete(cpuKey(level, l));
                }
            }
        }

        if (device.isContextLost()) {
            return;
        }

        Debug.assert(!device.insideRenderPass, `Texture#generateMipmaps on '${this.name}' cannot be called inside a render pass. Generate the mipmaps before or after the render pass.`, this);

        this.impl.generateMipmaps(device, layer, baseMipLevel, mipLevelCount, filter);
        this.uploadVersion = device.renderVersion;
    }

    /**
     * Validates the parameters of a {@link Texture#generateMipmaps} operation.
     *
     * @param {object} options - The options (see {@link Texture#generateMipmaps}).
     * @param {number} baseMipLevel - The resolved base mip level.
     * @param {number} mipLevelCount - The resolved number of mip levels to generate.
     * @returns {boolean} True if the parameters are valid.
     * @private
     */
    _validateGenerateMipmaps(options, baseMipLevel, mipLevelCount) {
        // #if _DEBUG
        const fail = (message) => {
            Debug.error(`Texture#generateMipmaps on '${this.name}': ${message}`, this);
            return false;
        };

        if (this._compressed || this._integerFormat || depthFormats.has(this._format) || this._samples > 1) {
            return fail('the mip levels of compressed, integer, depth and multisampled textures cannot be generated.');
        }
        if (options.face !== undefined && !this._cubemap) {
            return fail('the face option only applies to cubemaps.');
        }
        if (options.layer !== undefined && !this.array) {
            return fail('the layer option only applies to 2D array textures.');
        }
        const layer = options.face ?? options.layer ?? 0;
        if (!Number.isInteger(layer) || layer < 0 || layer >= this._layerCount) {
            return fail(`face / layer ${layer} is out of range, the texture has ${this._layerCount}.`);
        }
        if (!Number.isInteger(baseMipLevel) || !Number.isInteger(mipLevelCount) || baseMipLevel < 0 || mipLevelCount < 0 ||
            (mipLevelCount > 0 && baseMipLevel + mipLevelCount >= this._numLevels)) {
            return fail(`mip levels ${baseMipLevel + 1} to ${baseMipLevel + mipLevelCount} are out of range, the texture has ${this._numLevels} mip levels.`);
        }
        if (options.filter === MIPMAPFILTER_NONE) {
            return fail('the filter cannot be MIPMAPFILTER_NONE.');
        }
        // #endif
        return true;
    }

    /**
     * Validates the parameters of a {@link Texture#write} operation.
     *
     * @param {TextureData|TextureSource} source - The data or browser source to write.
     * @param {object} options - The write options (see {@link Texture#write}).
     * @param {object} region - The resolved region of the write.
     * @returns {boolean} True if the write parameters are valid.
     * @private
     */
    _validateWrite(source, options, region) {
        // #if _DEBUG
        const name = `Texture#write on '${this.name}'`;
        const fail = (message) => {
            Debug.error(`${name}: ${message}`, this);
            return false;
        };

        if (this._samples > 1) {
            return fail('a multisampled texture cannot be written.');
        }
        if (depthFormats.has(this._format)) {
            return fail('depth and stencil formats cannot be written.');
        }
        if (!source) {
            return fail('no source was provided.');
        }

        const { mipLevel, layer, x, y, z, width, height, depth } = region;
        if (!Number.isInteger(mipLevel) || mipLevel < 0 || mipLevel >= this.numLevels) {
            return fail(`mip level ${mipLevel} is out of range, the texture has ${this.numLevels} mip levels.`);
        }
        if (options.face !== undefined && !this._cubemap) {
            return fail('the face option only applies to cubemaps.');
        }
        if (options.layer !== undefined && !this.array) {
            return fail('the layer option only applies to 2D array textures.');
        }
        if (options.slice !== undefined && !this._volume) {
            return fail('the slice option only applies to volume textures.');
        }
        const layers = this._cubemap ? 6 : Math.max(1, this._arrayLength);
        if (layer < 0 || layer >= layers) {
            return fail(`face / layer ${layer} is out of range, the texture has ${layers}.`);
        }
        const levelWidth = TextureUtils.calcLevelDimension(this._width, mipLevel);
        const levelHeight = TextureUtils.calcLevelDimension(this._height, mipLevel);
        const levelDepth = this._volume ? TextureUtils.calcLevelDimension(this._depth, mipLevel) : 1;
        if (z < 0 || z + depth > levelDepth) {
            return fail(`slice ${z} is out of range, mip level ${mipLevel} has ${levelDepth} depth slices.`);
        }
        if (width <= 0 || height <= 0 || x < 0 || y < 0 || x + width > levelWidth || y + height > levelHeight) {
            return fail(`the region (x ${x}, y ${y}, width ${width}, height ${height}) is out of bounds of mip level ${mipLevel}, which is ${levelWidth}x${levelHeight}.`);
        }

        const typed = ArrayBuffer.isView(source);
        if (typed) {
            if (options.flipY || options.premultiplyAlpha) {
                return fail('the flipY and premultiplyAlpha options only apply to browser sources, the data of a typed array is written as it is.');
            }
            if (options.sourceX !== undefined || options.sourceY !== undefined) {
                return fail('the sourceX and sourceY options only apply to browser sources.');
            }
            if (this._compressed) {
                const aligned = (offset, size, levelSize) => offset % 4 === 0 && (size % 4 === 0 || offset + size === levelSize);
                if (!aligned(x, width, levelWidth) || !aligned(y, height, levelHeight)) {
                    return fail('the region of a compressed format must be aligned to its 4x4 blocks, or reach the edge of the mip level.');
                }
            }
            const byteSize = TextureUtils.calcLevelGpuSize(width, height, depth, this._format);
            if (source.byteLength !== byteSize) {
                return fail(`the data holds ${source.byteLength} bytes, the region needs ${byteSize}.`);
            }
            return true;
        }

        // browser sources
        if (this._compressed || this._integerFormat) {
            return fail(`browser sources cannot be written to the format ${pixelFormatInfo.get(this._format)?.name}, use a typed array.`);
        }
        if (this._volume) {
            return fail('browser sources cannot be written to volume textures, use a typed array.');
        }

        const device = this.device;
        if (device._isHTMLElementInterface(source)) {
            if (!device.supportsHtmlTextures) {
                return fail('HTML elements require GraphicsDevice#supportsHtmlTextures.');
            }
            if (this._cubemap || this.array) {
                return fail('HTML elements can only be written to 2D textures.');
            }
            if (options.flipY) {
                return fail('the flipY option does not apply to HTML elements.');
            }
            if (options.sourceX !== undefined || options.sourceY !== undefined) {
                return fail('the sourceX and sourceY options do not apply to HTML elements, which are drawn scaled to the region.');
            }
            return true;
        }

        const isBitmap = isInstance(source, 'ImageBitmap');
        const isDomSource = domSourceTypes.some(type => isInstance(source, type));
        if (!isBitmap && !isDomSource && !isInstance(source, 'VideoFrame')) {
            return fail('the source is not a typed array or a supported browser source.');
        }
        if (options.flipY && !isDomSource) {
            return fail(isBitmap ?
                'the flipY option does not apply to an image bitmap, which sets its orientation when it is created, using the imageOrientation option of createImageBitmap.' :
                'the flipY option does not apply to a video frame.');
        }
        if (options.premultiplyAlpha && !isDomSource && !isBitmap) {
            return fail('the premultiplyAlpha option does not apply to a video frame.');
        }

        const [sourceWidth, sourceHeight] = browserSourceSize(source);
        const sourceX = options.sourceX ?? 0;
        const sourceY = options.sourceY ?? 0;
        if (sourceX < 0 || sourceY < 0 || sourceWidth - sourceX !== width || sourceHeight - sourceY !== height) {
            return fail(`the source is ${sourceWidth}x${sourceHeight}, cropped by (sourceX ${sourceX}, sourceY ${sourceY}) it must be the size of the region, ${width}x${height}. The texture is not resized, use Texture#resize first.`);
        }
        // #endif
        return true;
    }

    /**
     * Validates the parameters of a {@link Texture#copy} operation.
     *
     * @param {Texture} source - The source texture.
     * @param {object} options - The copy options (see {@link Texture#copy}).
     * @returns {boolean} True if the copy parameters are valid.
     * @private
     */
    _validateCopy(source, options) {
        // #if _DEBUG
        if (!source) {
            Debug.error('Texture#copy: a source texture must be provided.');
            return false;
        }
        if (source._format !== this._format) {
            Debug.error(`Texture#copy: source and destination formats must match (source '${source.name}', destination '${this.name}').`);
            return false;
        }
        if (source._compressed || this._compressed) {
            Debug.error('Texture#copy: copying compressed textures is not supported.');
            return false;
        }
        if (source._volume !== this._volume) {
            Debug.error(`Texture#copy: a volume texture can only be copied to or from another volume texture (source '${source.name}', destination '${this.name}').`);
            return false;
        }
        if (options.slice !== undefined && !source._volume) {
            Debug.error('Texture#copy: the slice option only applies to volume textures.');
            return false;
        }
        if (source._samples !== this._samples) {
            Debug.error(`Texture#copy: source and destination sample counts must match (source '${source.name}' has ${source._samples}, destination '${this.name}' has ${this._samples}). A multisampled texture cannot be copied to or from a single-sampled texture - use a resolve instead.`);
            return false;
        }

        const sourceMipLevel = options.sourceMipLevel ?? 0;
        const destMipLevel = options.destMipLevel ?? 0;
        if (sourceMipLevel < 0 || sourceMipLevel >= source.numLevels) {
            Debug.error(`Texture#copy: sourceMipLevel ${sourceMipLevel} is out of range (source has ${source.numLevels} levels).`);
            return false;
        }
        if (destMipLevel < 0 || destMipLevel >= this.numLevels) {
            Debug.error(`Texture#copy: destMipLevel ${destMipLevel} is out of range (destination has ${this.numLevels} levels).`);
            return false;
        }

        // number of array layers / cubemap faces
        Debug.assert(options.face === undefined || options.layer === undefined, 'Texture#copy: options.face and options.layer must not be used together.');
        if (options.face !== undefined && (source.array || this.array)) {
            Debug.deprecated('Texture#copy: the face option selecting a layer of a texture array is deprecated, use the layer option instead.');
        }
        const sourceLayers = source.cubemap ? 6 : Math.max(1, source.arrayLength);
        const destLayers = this.cubemap ? 6 : Math.max(1, this.arrayLength);
        const layer = options.layer ?? options.face ?? 0;
        if (layer < 0 || layer >= sourceLayers || layer >= destLayers) {
            Debug.error(`Texture#copy: face / layer ${layer} is out of range.`);
            return false;
        }

        // depth slices of volume textures - a single slice, or all slices of the source mip level
        if (source._volume) {
            const sourceDepth = Math.max(1, source.depth >> sourceMipLevel);
            const destDepth = Math.max(1, this.depth >> destMipLevel);
            if (options.slice !== undefined) {
                if (options.slice < 0 || options.slice >= sourceDepth || options.slice >= destDepth) {
                    Debug.error(`Texture#copy: slice ${options.slice} is out of range (source has ${sourceDepth} depth slices, destination has ${destDepth}).`);
                    return false;
                }
            } else if (sourceDepth > destDepth) {
                Debug.error(`Texture#copy: the ${sourceDepth} depth slices of the source do not fit into the ${destDepth} depth slices of the destination. Use the slice option to copy a single slice.`);
                return false;
            }
        }

        // region bounds, evaluated at the chosen mip levels
        const sw = Math.max(1, source.width >> sourceMipLevel);
        const sh = Math.max(1, source.height >> sourceMipLevel);
        const dw = Math.max(1, this.width >> destMipLevel);
        const dh = Math.max(1, this.height >> destMipLevel);
        const sx = options.sourceX ?? 0;
        const sy = options.sourceY ?? 0;
        const dx = options.destX ?? 0;
        const dy = options.destY ?? 0;
        const w = options.width ?? (sw - sx);
        const h = options.height ?? (sh - sy);
        if (w <= 0 || h <= 0 || sx < 0 || sy < 0 || dx < 0 || dy < 0 ||
            sx + w > sw || sy + h > sh || dx + w > dw || dy + h > dh) {
            Debug.error(`Texture#copy: copy region is out of bounds (source ${sw}x${sh}, destination ${dw}x${dh}).`);
            return false;
        }

        // WebGPU requires copies involving multisampled textures to cover the entire texture
        if (this._samples > 1) {
            if (sx !== 0 || sy !== 0 || dx !== 0 || dy !== 0 || w !== sw || h !== sh || sw !== dw || sh !== dh) {
                Debug.error(`Texture#copy: copies of multisampled textures must cover the entire texture (source '${source.name}' ${sw}x${sh}, destination '${this.name}' ${dw}x${dh}, no offsets or partial regions).`);
                return false;
            }
        }
        // #endif
        return true;
    }

    /**
     * Copies a region of a source texture into this texture. Both textures must have the same
     * pixel format. The copied region sizes must match (no scaling), and must lie within the
     * chosen mip levels of both textures. Multisampled textures can be copied to other
     * multisampled textures with the same sample count (WebGPU only), but only as a full-texture
     * copy - no offsets or partial regions, and no copies between different sample counts (use a
     * resolve instead).
     *
     * @param {Texture} source - The source texture to copy from.
     * @param {object} [options] - Optional arguments.
     * @param {number} [options.sourceMipLevel] - The source mip level to copy from. Defaults to 0.
     * @param {number} [options.destMipLevel] - The destination mip level to copy to. Defaults to 0.
     * @param {number} [options.face] - If the textures are cubemaps, the face to copy (applies to
     * both source and destination). Defaults to 0.
     * @param {number} [options.layer] - If the textures are 2D array textures, the array layer to
     * copy (applies to both source and destination). Defaults to 0.
     * @param {number} [options.slice] - If the textures are volume textures, the depth slice to
     * copy (applies to both source and destination). When not specified, all depth slices of the
     * source mip level are copied, which requires the destination mip level to have at least as
     * many depth slices.
     * @param {number} [options.sourceX] - The left edge of the source region. Defaults to 0.
     * @param {number} [options.sourceY] - The top edge of the source region. Defaults to 0.
     * @param {number} [options.width] - The width of the copied region. Defaults to the full width
     * of the source mip level (minus sourceX).
     * @param {number} [options.height] - The height of the copied region. Defaults to the full
     * height of the source mip level (minus sourceY).
     * @param {number} [options.destX] - The left edge of the destination region. Defaults to 0.
     * @param {number} [options.destY] - The top edge of the destination region. Defaults to 0.
     * @param {RenderTarget} [options.sourceRenderTarget] - A render target wrapping the source
     * texture as its color buffer, at the matching face / layer / mip level. Provide as an optimization to
     * avoid allocating a temporary one when copying with high frequency (per frame). Note that this
     * is only utilized on the WebGL platform, and ignored on WebGPU.
     * @returns {boolean} True if the copy was successful, false otherwise.
     */
    copy(source, options = {}) {
        if (!this._validateCopy(source, options)) {
            return false;
        }
        return this.impl.copy?.(source, options) ?? true;
    }

    /**
     * Creates a TextureView for this texture, specifying a subset of mip levels and array layers.
     * TextureViews can be bound to compute shaders and materials to access specific portions of a
     * texture. See {@link TextureView} for more details.
     *
     * Note: TextureView is only supported on WebGPU. On WebGL, the full texture is always bound,
     * including all its mip levels and array layers.
     *
     * @param {number} [baseMipLevel] - The first mip level accessible to the view. Defaults to 0.
     * @param {number} [mipLevelCount] - The number of mip levels accessible to the view. Defaults
     * to 1.
     * @param {number} [baseArrayLayer] - The first array layer accessible to the view. Defaults to
     * 0.
     * @param {number} [arrayLayerCount] - The number of array layers accessible to the view.
     * Defaults to 1.
     * @returns {TextureView} A new TextureView for this texture.
     * @example
     * // Create a view for mip level 1
     * const mip1View = texture.getView(1);
     *
     * // Use with compute shader
     * compute.setParameter('outputTexture', mip1View);
     *
     * // Sample array layer 1 of a texture array in a material, while a render target renders to
     * // its layer 0 in the same render pass. The shader samples the view's layer 0.
     * material.setParameter('uLayers', textureArray.getView(0, 1, 1, 1));
     */
    getView(baseMipLevel = 0, mipLevelCount = 1, baseArrayLayer = 0, arrayLayerCount = 1) {
        return new TextureView(this, baseMipLevel, mipLevelCount, baseArrayLayer, arrayLayerCount);
    }
}

export { Texture };
