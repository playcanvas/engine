import { Debug } from '../../../core/debug.js';
import {
    PIXELFORMAT_A8, PIXELFORMAT_L8, PIXELFORMAT_LA8, PIXELFORMAT_RGB565, PIXELFORMAT_RGBA5551, PIXELFORMAT_RGBA4,
    PIXELFORMAT_RGB8, PIXELFORMAT_RGBA8, PIXELFORMAT_DXT1, PIXELFORMAT_DXT3, PIXELFORMAT_DXT5,
    PIXELFORMAT_RGB16F, PIXELFORMAT_RGBA16F, PIXELFORMAT_RGB32F, PIXELFORMAT_RGBA32F, PIXELFORMAT_R32F, PIXELFORMAT_DEPTH,
    PIXELFORMAT_DEPTHSTENCIL, PIXELFORMAT_RG11B10F, PIXELFORMAT_SRGB8, PIXELFORMAT_SRGBA8, PIXELFORMAT_ETC1,
    PIXELFORMAT_ETC2_RGB, PIXELFORMAT_ETC2_RGBA, PIXELFORMAT_PVRTC_2BPP_RGB_1, PIXELFORMAT_PVRTC_2BPP_RGBA_1,
    PIXELFORMAT_PVRTC_4BPP_RGB_1, PIXELFORMAT_PVRTC_4BPP_RGBA_1, PIXELFORMAT_ASTC_4x4, PIXELFORMAT_ATC_RGB,
    PIXELFORMAT_ATC_RGBA, PIXELFORMAT_BGRA8, PIXELFORMAT_R8I, PIXELFORMAT_R8U, PIXELFORMAT_R16I, PIXELFORMAT_R16U,
    PIXELFORMAT_R32I, PIXELFORMAT_R32U, PIXELFORMAT_RG16I, PIXELFORMAT_RG16U, PIXELFORMAT_RG32I, PIXELFORMAT_RG32U,
    PIXELFORMAT_RG8I, PIXELFORMAT_RG8U, PIXELFORMAT_RGBA16I, PIXELFORMAT_RGBA16U, PIXELFORMAT_RGBA32I, PIXELFORMAT_RGBA32U,
    PIXELFORMAT_RGBA8I, PIXELFORMAT_RGBA8U, PIXELFORMAT_R16F, PIXELFORMAT_RG16F, PIXELFORMAT_R8, PIXELFORMAT_RG8,
    PIXELFORMAT_DXT1_SRGB, PIXELFORMAT_DXT3_SRGBA, PIXELFORMAT_DXT5_SRGBA,
    PIXELFORMAT_ETC2_SRGB, PIXELFORMAT_ETC2_SRGBA, PIXELFORMAT_ASTC_4x4_SRGB, PIXELFORMAT_SBGRA8,
    PIXELFORMAT_BC6F, PIXELFORMAT_BC6UF, PIXELFORMAT_BC7, PIXELFORMAT_BC7_SRGBA,
    PIXELFORMAT_DEPTH16, PIXELFORMAT_RG32F,
    PIXELFORMAT_RGB9E5, PIXELFORMAT_RG8S, PIXELFORMAT_RGBA8S, PIXELFORMAT_RGB10A2, PIXELFORMAT_RGB10A2U,
    TEXPROPERTY_ALL
} from '../constants.js';
import { TextureUtils } from '../texture-utils.js';

/**
 * @import { Texture } from '../texture.js'
 * @import { WebglGraphicsDevice } from './webgl-graphics-device.js'
 */

// formats which keep mutable storage, written whole by texImage*: the unsized formats, which
// texStorage* does not accept, and the compressed formats whose extensions do not support
// compressedTexSubImage2D
const mutableFormats = new Set([
    PIXELFORMAT_A8, PIXELFORMAT_L8, PIXELFORMAT_LA8, PIXELFORMAT_ETC1,
    PIXELFORMAT_PVRTC_2BPP_RGB_1, PIXELFORMAT_PVRTC_2BPP_RGBA_1, PIXELFORMAT_PVRTC_4BPP_RGB_1, PIXELFORMAT_PVRTC_4BPP_RGBA_1
]);

/**
 * A WebGL implementation of the Texture.
 *
 * @ignore
 */
class WebglTexture {
    _glTexture = null;

    _glTarget;

    _glFormat;

    _glInternalFormat;

    _glPixelType;

    /**
     * True when the GL texture has mutable storage, which texImage* can specify again: for the
     * formats texStorage* cannot allocate, and once the texture is written from a video or by an
     * upload stream, see {@link WebglTexture#makeMutable}. Other textures have fixed-size storage,
     * allocated by texStorage* and written by texSubImage*.
     *
     * @type {boolean}
     */
    _mutable = false;

    dirtyParameterFlags = 0;

    constructor(texture) {
        /** @type {Texture} */
        this.texture = texture;
    }

    destroy(device) {
        if (this._glTexture) {

            // Update shadowed texture unit state to remove texture from any units
            for (let i = 0; i < device.textureUnits.length; i++) {
                const textureUnit = device.textureUnits[i];
                for (let j = 0; j < textureUnit.length; j++) {
                    if (textureUnit[j] === this._glTexture) {
                        textureUnit[j] = null;
                    }
                }
            }

            // release WebGL texture resource
            device.gl.deleteTexture(this._glTexture);
            this._glTexture = null;
        }
    }

    loseContext() {
        this._glTexture = null;
    }

    propertyChanged(flag) {
        this.dirtyParameterFlags |= flag;
    }

    /**
     * Switches the texture to mutable storage, once, for writes which specify the whole of mip level
     * 0 by texImage2D: a video, which browsers write fastest that way (crbug.com/1511207), and an
     * upload stream, which avoids a stall of texSubImage2D on large uploads. The GL texture is
     * replaced, created with mutable storage when the texture is next bound, which loses its
     * content, so this precedes a write which replaces every mip level. The render targets using
     * the texture are created again, to attach the new GL texture.
     *
     * @param {WebglGraphicsDevice} device - The graphics device.
     */
    makeMutable(device) {
        if (!this._mutable) {
            this.destroy(device);
            this._mutable = true;
            this.dirtyParameterFlags = TEXPROPERTY_ALL;

            const texture = this.texture;
            for (const target of device.targets) {
                if (target.depthBuffer === texture || target._colorBuffers?.includes(texture)) {
                    target.destroyFrameBuffers();
                }
            }
        }
    }

    initialize(device, texture) {

        const gl = device.gl;

        this._glTexture = gl.createTexture();

        if (mutableFormats.has(texture._format)) {
            this._mutable = true;
        }

        this._glTarget = texture._cubemap ? gl.TEXTURE_CUBE_MAP :
            (texture._volume ? gl.TEXTURE_3D :
                (texture.array ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D));

        switch (texture._format) {
            case PIXELFORMAT_A8:
                this._glFormat = gl.ALPHA;
                this._glInternalFormat = gl.ALPHA;
                this._glPixelType = gl.UNSIGNED_BYTE;
                break;
            case PIXELFORMAT_L8:
                this._glFormat = gl.LUMINANCE;
                this._glInternalFormat = gl.LUMINANCE;
                this._glPixelType = gl.UNSIGNED_BYTE;
                break;
            case PIXELFORMAT_LA8:
                this._glFormat = gl.LUMINANCE_ALPHA;
                this._glInternalFormat = gl.LUMINANCE_ALPHA;
                this._glPixelType = gl.UNSIGNED_BYTE;
                break;
            case PIXELFORMAT_R8:
                this._glFormat = gl.RED;
                this._glInternalFormat = gl.R8;
                this._glPixelType = gl.UNSIGNED_BYTE;
                break;

            case PIXELFORMAT_RG8:
                this._glFormat = gl.RG;
                this._glInternalFormat = gl.RG8;
                this._glPixelType = gl.UNSIGNED_BYTE;
                break;
            case PIXELFORMAT_RGB565:
                this._glFormat = gl.RGB;
                this._glInternalFormat = gl.RGB565;
                this._glPixelType = gl.UNSIGNED_SHORT_5_6_5;
                break;
            case PIXELFORMAT_RGBA5551:
                this._glFormat = gl.RGBA;
                this._glInternalFormat = gl.RGB5_A1;
                this._glPixelType = gl.UNSIGNED_SHORT_5_5_5_1;
                break;
            case PIXELFORMAT_RGBA4:
                this._glFormat = gl.RGBA;
                this._glInternalFormat = gl.RGBA4;
                this._glPixelType = gl.UNSIGNED_SHORT_4_4_4_4;
                break;
            case PIXELFORMAT_RGB8:
                this._glFormat = gl.RGB;
                this._glInternalFormat = gl.RGB8;
                this._glPixelType = gl.UNSIGNED_BYTE;
                break;
            case PIXELFORMAT_RGBA8:
                this._glFormat = gl.RGBA;
                this._glInternalFormat = gl.RGBA8;
                this._glPixelType = gl.UNSIGNED_BYTE;
                break;
            case PIXELFORMAT_BGRA8:
            case PIXELFORMAT_SBGRA8:
                Debug.error('BGRA8 and SBGRA8 texture formats are not supported by WebGL.');
                break;
            case PIXELFORMAT_RGB9E5:
                this._glFormat = gl.RGB;
                this._glInternalFormat = gl.RGB9_E5;
                this._glPixelType = gl.UNSIGNED_INT_5_9_9_9_REV;
                break;
            case PIXELFORMAT_RG8S:
                this._glFormat = gl.RG;
                this._glInternalFormat = gl.RG8_SNORM;
                this._glPixelType = gl.BYTE;
                break;
            case PIXELFORMAT_RGBA8S:
                this._glFormat = gl.RGBA;
                this._glInternalFormat = gl.RGBA8_SNORM;
                this._glPixelType = gl.BYTE;
                break;
            case PIXELFORMAT_RGB10A2:
                this._glFormat = gl.RGBA;
                this._glInternalFormat = gl.RGB10_A2;
                this._glPixelType = gl.UNSIGNED_INT_2_10_10_10_REV;
                break;
            case PIXELFORMAT_RGB10A2U:
                this._glFormat = gl.RGBA_INTEGER;
                this._glInternalFormat = gl.RGB10_A2UI;
                this._glPixelType = gl.UNSIGNED_INT_2_10_10_10_REV;
                break;

                // compressed formats ----

            case PIXELFORMAT_DXT1:
                this._glFormat = gl.RGB;
                this._glInternalFormat = device.extCompressedTextureS3TC.COMPRESSED_RGB_S3TC_DXT1_EXT;
                break;
            case PIXELFORMAT_DXT3:
                this._glFormat = gl.RGBA;
                this._glInternalFormat = device.extCompressedTextureS3TC.COMPRESSED_RGBA_S3TC_DXT3_EXT;
                break;
            case PIXELFORMAT_DXT5:
                this._glFormat = gl.RGBA;
                this._glInternalFormat = device.extCompressedTextureS3TC.COMPRESSED_RGBA_S3TC_DXT5_EXT;
                break;
            case PIXELFORMAT_ETC1:
                this._glFormat = gl.RGB;
                this._glInternalFormat = device.extCompressedTextureETC1.COMPRESSED_RGB_ETC1_WEBGL;
                break;
            case PIXELFORMAT_PVRTC_2BPP_RGB_1:
                this._glFormat = gl.RGB;
                this._glInternalFormat = device.extCompressedTexturePVRTC.COMPRESSED_RGB_PVRTC_2BPPV1_IMG;
                break;
            case PIXELFORMAT_PVRTC_2BPP_RGBA_1:
                this._glFormat = gl.RGBA;
                this._glInternalFormat = device.extCompressedTexturePVRTC.COMPRESSED_RGBA_PVRTC_2BPPV1_IMG;
                break;
            case PIXELFORMAT_PVRTC_4BPP_RGB_1:
                this._glFormat = gl.RGB;
                this._glInternalFormat = device.extCompressedTexturePVRTC.COMPRESSED_RGB_PVRTC_4BPPV1_IMG;
                break;
            case PIXELFORMAT_PVRTC_4BPP_RGBA_1:
                this._glFormat = gl.RGBA;
                this._glInternalFormat = device.extCompressedTexturePVRTC.COMPRESSED_RGBA_PVRTC_4BPPV1_IMG;
                break;
            case PIXELFORMAT_ETC2_RGB:
                this._glFormat = gl.RGB;
                this._glInternalFormat = device.extCompressedTextureETC.COMPRESSED_RGB8_ETC2;
                break;
            case PIXELFORMAT_ETC2_RGBA:
                this._glFormat = gl.RGBA;
                this._glInternalFormat = device.extCompressedTextureETC.COMPRESSED_RGBA8_ETC2_EAC;
                break;
            case PIXELFORMAT_ASTC_4x4:
                this._glFormat = gl.RGBA;
                this._glInternalFormat = device.extCompressedTextureASTC.COMPRESSED_RGBA_ASTC_4x4_KHR;
                break;
            case PIXELFORMAT_ATC_RGB:
                this._glFormat = gl.RGB;
                this._glInternalFormat = device.extCompressedTextureATC.COMPRESSED_RGB_ATC_WEBGL;
                break;
            case PIXELFORMAT_ATC_RGBA:
                this._glFormat = gl.RGBA;
                this._glInternalFormat = device.extCompressedTextureATC.COMPRESSED_RGBA_ATC_INTERPOLATED_ALPHA_WEBGL;
                break;
            case PIXELFORMAT_BC6F:
                this._glFormat = gl.RGB;
                this._glInternalFormat = device.extTextureCompressionBPTC.COMPRESSED_RGB_BPTC_SIGNED_FLOAT_EXT;
                break;
            case PIXELFORMAT_BC6UF:
                this._glFormat = gl.RGB;
                this._glInternalFormat = device.extTextureCompressionBPTC.COMPRESSED_RGB_BPTC_UNSIGNED_FLOAT_EXT;
                break;
            case PIXELFORMAT_BC7:
                this._glFormat = gl.RGBA;
                this._glInternalFormat = device.extTextureCompressionBPTC.COMPRESSED_RGBA_BPTC_UNORM_EXT;
                break;

                // compressed sRGB formats ---- (as for uncompressed sRGB textures, the format is RGB
                // or RGBA, with the sRGB encoding given by the internal format)

            case PIXELFORMAT_DXT1_SRGB:
                this._glFormat = gl.RGB;
                this._glInternalFormat = device.extCompressedTextureS3TC_SRGB.COMPRESSED_SRGB_S3TC_DXT1_EXT;
                break;
            case PIXELFORMAT_DXT3_SRGBA:
                this._glFormat = gl.RGBA;
                this._glInternalFormat = device.extCompressedTextureS3TC_SRGB.COMPRESSED_SRGB_ALPHA_S3TC_DXT3_EXT;
                break;
            case PIXELFORMAT_DXT5_SRGBA:
                this._glFormat = gl.RGBA;
                this._glInternalFormat = device.extCompressedTextureS3TC_SRGB.COMPRESSED_SRGB_ALPHA_S3TC_DXT5_EXT;
                break;
            case PIXELFORMAT_ETC2_SRGB:
                this._glFormat = gl.RGB;
                this._glInternalFormat = device.extCompressedTextureETC.COMPRESSED_SRGB8_ETC2;
                break;
            case PIXELFORMAT_ETC2_SRGBA:
                this._glFormat = gl.RGBA;
                this._glInternalFormat = device.extCompressedTextureETC.COMPRESSED_SRGB8_ALPHA8_ETC2_EAC;
                break;
            case PIXELFORMAT_ASTC_4x4_SRGB:
                this._glFormat = gl.RGBA;
                this._glInternalFormat = device.extCompressedTextureASTC.COMPRESSED_SRGB8_ALPHA8_ASTC_4x4_KHR;
                break;
            case PIXELFORMAT_BC7_SRGBA:
                this._glFormat = gl.RGBA;
                this._glInternalFormat = device.extTextureCompressionBPTC.COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT;
                break;

                // ------------------

            case PIXELFORMAT_R16F:
                this._glFormat = gl.RED;
                this._glInternalFormat = gl.R16F;
                this._glPixelType = gl.HALF_FLOAT;
                break;
            case PIXELFORMAT_RG16F:
                this._glFormat = gl.RG;
                this._glInternalFormat = gl.RG16F;
                this._glPixelType = gl.HALF_FLOAT;
                break;
            case PIXELFORMAT_RGB16F:
                this._glFormat = gl.RGB;
                this._glInternalFormat = gl.RGB16F;
                this._glPixelType = gl.HALF_FLOAT;
                break;
            case PIXELFORMAT_RGBA16F:
                this._glFormat = gl.RGBA;
                this._glInternalFormat = gl.RGBA16F;
                this._glPixelType = gl.HALF_FLOAT;
                break;
            case PIXELFORMAT_RGB32F:
                this._glFormat = gl.RGB;
                this._glInternalFormat = gl.RGB32F;
                this._glPixelType = gl.FLOAT;
                break;
            case PIXELFORMAT_RGBA32F:
                this._glFormat = gl.RGBA;
                this._glInternalFormat = gl.RGBA32F;
                this._glPixelType = gl.FLOAT;
                break;
            case PIXELFORMAT_R32F:
                this._glFormat = gl.RED;
                this._glInternalFormat = gl.R32F;
                this._glPixelType = gl.FLOAT;
                break;
            case PIXELFORMAT_RG32F:
                this._glFormat = gl.RG;
                this._glInternalFormat = gl.RG32F;
                this._glPixelType = gl.FLOAT;
                break;
            case PIXELFORMAT_DEPTH:
                this._glFormat = gl.DEPTH_COMPONENT;
                this._glInternalFormat = gl.DEPTH_COMPONENT32F;
                this._glPixelType = gl.FLOAT;
                break;
            case PIXELFORMAT_DEPTH16:
                this._glFormat = gl.DEPTH_COMPONENT;
                this._glInternalFormat = gl.DEPTH_COMPONENT16;
                this._glPixelType = gl.UNSIGNED_SHORT;
                break;
            case PIXELFORMAT_DEPTHSTENCIL:
                this._glFormat = gl.DEPTH_STENCIL;
                this._glInternalFormat = gl.DEPTH24_STENCIL8;
                this._glPixelType = gl.UNSIGNED_INT_24_8;
                break;
            case PIXELFORMAT_RG11B10F:
                this._glFormat = gl.RGB;
                this._glInternalFormat = gl.R11F_G11F_B10F;
                this._glPixelType = gl.UNSIGNED_INT_10F_11F_11F_REV;
                break;
            case PIXELFORMAT_SRGB8:
                this._glFormat = gl.RGB;
                this._glInternalFormat = gl.SRGB8;
                this._glPixelType = gl.UNSIGNED_BYTE;
                break;
            case PIXELFORMAT_SRGBA8:
                this._glFormat = gl.RGBA;
                this._glInternalFormat = gl.SRGB8_ALPHA8;
                this._glPixelType = gl.UNSIGNED_BYTE;
                break;

            // Integer texture formats (R)
            case PIXELFORMAT_R8I:
                this._glFormat = gl.RED_INTEGER;
                this._glInternalFormat = gl.R8I;
                this._glPixelType = gl.BYTE;
                break;
            case PIXELFORMAT_R8U:
                this._glFormat = gl.RED_INTEGER;
                this._glInternalFormat = gl.R8UI;
                this._glPixelType = gl.UNSIGNED_BYTE;
                break;
            case PIXELFORMAT_R16I:
                this._glFormat = gl.RED_INTEGER;
                this._glInternalFormat = gl.R16I;
                this._glPixelType = gl.SHORT;
                break;
            case PIXELFORMAT_R16U:
                this._glFormat = gl.RED_INTEGER;
                this._glInternalFormat = gl.R16UI;
                this._glPixelType = gl.UNSIGNED_SHORT;
                break;
            case PIXELFORMAT_R32I:
                this._glFormat = gl.RED_INTEGER;
                this._glInternalFormat = gl.R32I;
                this._glPixelType = gl.INT;
                break;
            case PIXELFORMAT_R32U:
                this._glFormat = gl.RED_INTEGER;
                this._glInternalFormat = gl.R32UI;
                this._glPixelType = gl.UNSIGNED_INT;
                break;

            // Integer texture formats (RG)
            case PIXELFORMAT_RG8I:
                this._glFormat = gl.RG_INTEGER;
                this._glInternalFormat = gl.RG8I;
                this._glPixelType = gl.BYTE;
                break;
            case PIXELFORMAT_RG8U:
                this._glFormat = gl.RG_INTEGER;
                this._glInternalFormat = gl.RG8UI;
                this._glPixelType = gl.UNSIGNED_BYTE;
                break;
            case PIXELFORMAT_RG16I:
                this._glFormat = gl.RG_INTEGER;
                this._glInternalFormat = gl.RG16I;
                this._glPixelType = gl.SHORT;
                break;
            case PIXELFORMAT_RG16U:
                this._glFormat = gl.RG_INTEGER;
                this._glInternalFormat = gl.RG16UI;
                this._glPixelType = gl.UNSIGNED_SHORT;
                break;
            case PIXELFORMAT_RG32I:
                this._glFormat = gl.RG_INTEGER;
                this._glInternalFormat = gl.RG32I;
                this._glPixelType = gl.INT;
                break;
            case PIXELFORMAT_RG32U:
                this._glFormat = gl.RG_INTEGER;
                this._glInternalFormat = gl.RG32UI;
                this._glPixelType = gl.UNSIGNED_INT;
                break;

            // Integer texture formats (RGBA)
            case PIXELFORMAT_RGBA8I:
                this._glFormat = gl.RGBA_INTEGER;
                this._glInternalFormat = gl.RGBA8I;
                this._glPixelType = gl.BYTE;
                break;
            case PIXELFORMAT_RGBA8U:
                this._glFormat = gl.RGBA_INTEGER;
                this._glInternalFormat = gl.RGBA8UI;
                this._glPixelType = gl.UNSIGNED_BYTE;
                break;
            case PIXELFORMAT_RGBA16I:
                this._glFormat = gl.RGBA_INTEGER;
                this._glInternalFormat = gl.RGBA16I;
                this._glPixelType = gl.SHORT;
                break;
            case PIXELFORMAT_RGBA16U:
                this._glFormat = gl.RGBA_INTEGER;
                this._glInternalFormat = gl.RGBA16UI;
                this._glPixelType = gl.UNSIGNED_SHORT;
                break;
            case PIXELFORMAT_RGBA32I:
                this._glFormat = gl.RGBA_INTEGER;
                this._glInternalFormat = gl.RGBA32I;
                this._glPixelType = gl.INT;
                break;
            case PIXELFORMAT_RGBA32U:
                this._glFormat = gl.RGBA_INTEGER;
                this._glInternalFormat = gl.RGBA32UI;
                this._glPixelType = gl.UNSIGNED_INT;
                break;
        }

    }

    /**
     * Allocates the storage of all mip levels, and of all faces or layers, of the bound texture,
     * once created, so that writes can update any part of it: fixed-size storage by texStorage*,
     * or mutable storage by texImage* for the textures which need it.
     *
     * @param {WebglGraphicsDevice} device - The graphics device.
     */
    allocate(device) {
        const gl = device.gl;
        const texture = this.texture;
        const numLevels = texture.numLevels;

        if (!this._mutable) {
            if (texture.array || texture.volume) {
                const depth = texture.array ? texture.arrayLength : texture.depth;
                gl.texStorage3D(this._glTarget, numLevels, this._glInternalFormat, texture.width, texture.height, depth);
            } else {
                gl.texStorage2D(this._glTarget, numLevels, this._glInternalFormat, texture.width, texture.height);
            }
            return;
        }

        const faces = texture._cubemap ? 6 : 1;
        for (let mipLevel = 0; mipLevel < numLevels; mipLevel++) {
            const width = TextureUtils.calcLevelDimension(texture.width, mipLevel);
            const height = TextureUtils.calcLevelDimension(texture.height, mipLevel);
            const depth = texture.volume ? TextureUtils.calcLevelDimension(texture.depth, mipLevel) :
                (texture.array ? texture.arrayLength : 1);

            // compressed formats cannot be specified without data
            const data = texture._compressed ? new Uint8Array(TextureUtils.calcLevelGpuSize(width, height, depth, texture.format)) : null;

            if (texture.volume || texture.array) {
                if (texture._compressed) {
                    gl.compressedTexImage3D(this._glTarget, mipLevel, this._glInternalFormat, width, height, depth, 0, data);
                } else {
                    gl.texImage3D(this._glTarget, mipLevel, this._glInternalFormat, width, height, depth, 0, this._glFormat, this._glPixelType, null);
                }
            } else {
                for (let face = 0; face < faces; face++) {
                    const target = texture._cubemap ? gl.TEXTURE_CUBE_MAP_POSITIVE_X + face : gl.TEXTURE_2D;
                    if (texture._compressed) {
                        gl.compressedTexImage2D(target, mipLevel, this._glInternalFormat, width, height, 0, data);
                    } else {
                        gl.texImage2D(target, mipLevel, this._glInternalFormat, width, height, 0, this._glFormat, this._glPixelType, null);
                    }
                }
            }
        }
    }

    read(x, y, width, height, options) {

        const texture = this.texture;

        /** @type {WebglGraphicsDevice} */
        const device = texture.device;
        return device.readTextureAsync(texture, x, y, width, height, options);
    }

    /**
     * Binds the texture for a write, creating it first.
     *
     * @param {WebglGraphicsDevice} device - The graphics device.
     * @private
     */
    _bindForWrite(device) {
        const unit = device.maxCombinedTextures - 1;
        device.setTexture(this.texture, unit);
        device.activeTexture(unit);
        device.bindTexture(this.texture);
    }

    /**
     * Writes a typed array to a region of the texture, see {@link Texture#write}.
     *
     * @param {WebglGraphicsDevice} device - The graphics device.
     * @param {ArrayBufferView} data - The pixel data of the region.
     * @param {{ mipLevel: number, layer: number, x: number, y: number, z: number, width: number, height: number, depth: number }} region - The
     * region to write. The layer is the cubemap face or the array layer, and z the first depth
     * slice of a volume texture.
     */
    writeData(device, data, region) {
        const gl = device.gl;
        const texture = this.texture;
        const { mipLevel, layer, x, y, z, width, height, depth } = region;
        const compressed = texture._compressed;

        this._bindForWrite(device);
        device.setUnpackFlipY(false);
        device.setUnpackPremultiplyAlpha(false);
        device.setUnpackAlignment(1);

        // mutable storage is specified again by a write of a whole mip level, fixed-size storage
        // only updated
        const full = this._mutable && x === 0 && y === 0 &&
            width === TextureUtils.calcLevelDimension(texture.width, mipLevel) &&
            height === TextureUtils.calcLevelDimension(texture.height, mipLevel) &&
            (!texture.volume || depth === TextureUtils.calcLevelDimension(texture.depth, mipLevel));

        if (texture.array) {
            if (compressed) {
                gl.compressedTexSubImage3D(gl.TEXTURE_2D_ARRAY, mipLevel, x, y, layer, width, height, 1, this._glInternalFormat, data);
            } else {
                gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, mipLevel, x, y, layer, width, height, 1, this._glFormat, this._glPixelType, data);
            }
        } else if (texture.volume) {
            if (full) {
                if (compressed) {
                    gl.compressedTexImage3D(gl.TEXTURE_3D, mipLevel, this._glInternalFormat, width, height, depth, 0, data);
                } else {
                    gl.texImage3D(gl.TEXTURE_3D, mipLevel, this._glInternalFormat, width, height, depth, 0, this._glFormat, this._glPixelType, data);
                }
            } else {
                if (compressed) {
                    gl.compressedTexSubImage3D(gl.TEXTURE_3D, mipLevel, x, y, z, width, height, depth, this._glInternalFormat, data);
                } else {
                    gl.texSubImage3D(gl.TEXTURE_3D, mipLevel, x, y, z, width, height, depth, this._glFormat, this._glPixelType, data);
                }
            }
        } else {
            const target = texture._cubemap ? gl.TEXTURE_CUBE_MAP_POSITIVE_X + layer : gl.TEXTURE_2D;
            if (full) {
                if (compressed) {
                    gl.compressedTexImage2D(target, mipLevel, this._glInternalFormat, width, height, 0, data);
                } else {
                    gl.texImage2D(target, mipLevel, this._glInternalFormat, width, height, 0, this._glFormat, this._glPixelType, data);
                }
            } else {
                if (compressed) {
                    gl.compressedTexSubImage2D(target, mipLevel, x, y, width, height, this._glInternalFormat, data);
                } else {
                    gl.texSubImage2D(target, mipLevel, x, y, width, height, this._glFormat, this._glPixelType, data);
                }
            }
        }
    }

    /**
     * Writes a browser source to a region of the texture, see {@link Texture#write}.
     *
     * @param {WebglGraphicsDevice} device - The graphics device.
     * @param {*} source - The image, image bitmap, canvas, video, video frame or image data.
     * @param {{ mipLevel: number, layer: number, x: number, y: number, width: number, height: number }} region - The
     * region to write.
     * @param {number} sourceX - The left edge of the part of the source to write.
     * @param {number} sourceY - The top edge of the part of the source to write.
     * @param {boolean} flipY - True to flip the source vertically.
     * @param {boolean} premultiplyAlpha - True to premultiply the color of the source by its alpha.
     * @param {boolean} generateMipmaps - True when the mipmaps are generated from mip level 0 after
     * the write.
     */
    writeImage(device, source, region, sourceX, sourceY, flipY, premultiplyAlpha, generateMipmaps) {
        const gl = device.gl;
        const texture = this.texture;
        const { mipLevel, layer, x, y, width, height } = region;
        const full = x === 0 && y === 0 &&
            width === TextureUtils.calcLevelDimension(texture.width, mipLevel) &&
            height === TextureUtils.calcLevelDimension(texture.height, mipLevel);

        // a video written whole to mip level 0 switches the texture to mutable storage, as browsers
        // write a video fastest by texImage2D. The switch loses the content of the other mip levels,
        // so only when the write replaces them too: a texture of one mip level, or mipmaps generated
        // from the written level
        if (full && mipLevel === 0 && !texture._cubemap && !texture.array &&
            (texture.numLevels === 1 || generateMipmaps) &&
            typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement) {
            this.makeMutable(device);
        }

        this._bindForWrite(device);
        device.setUnpackFlipY(flipY);
        device.setUnpackPremultiplyAlpha(premultiplyAlpha);

        // the part of the source to write. WebGL flips the whole source before it skips rows, while
        // WebGPU flips the part it copies, so with flipY the rows are skipped from the bottom
        let skipRows = sourceY;
        if (flipY) {
            const sourceHeight = source.videoHeight ?? source.naturalHeight ?? source.displayHeight ?? source.height;
            skipRows = sourceHeight - sourceY - height;
        }
        const crop = sourceX !== 0 || skipRows !== 0;
        if (crop) {
            gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, sourceX);
            gl.pixelStorei(gl.UNPACK_SKIP_ROWS, skipRows);
        }

        if (texture.array) {
            gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, mipLevel, x, y, layer, width, height, 1, this._glFormat, this._glPixelType, source);
        } else {
            const target = texture._cubemap ? gl.TEXTURE_CUBE_MAP_POSITIVE_X + layer : gl.TEXTURE_2D;
            if (full && this._mutable) {
                gl.texImage2D(target, mipLevel, this._glInternalFormat, width, height, 0, this._glFormat, this._glPixelType, source);
            } else {
                gl.texSubImage2D(target, mipLevel, x, y, width, height, this._glFormat, this._glPixelType, source);
            }
        }

        if (crop) {
            gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
            gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
        }
    }

    /**
     * Draws an HTML element into a region of the texture, scaled to it, using the HTML-in-Canvas
     * API, see {@link Texture#write}.
     *
     * @param {WebglGraphicsDevice} device - The graphics device.
     * @param {HTMLElement} element - The element.
     * @param {{ mipLevel: number, x: number, y: number, width: number, height: number }} region - The
     * region to write.
     * @param {boolean} premultiplyAlpha - True to premultiply the color of the element by its alpha.
     */
    writeElement(device, element, region, premultiplyAlpha) {
        const gl = device.gl;
        const { mipLevel, x, y, width, height } = region;

        if (!gl.texElementSubImage2D) {
            Debug.errorOnce('Texture#write: writing an HTML element on WebGL requires texElementSubImage2D, which this browser does not provide.');
            return;
        }

        this._bindForWrite(device);
        device.setUnpackFlipY(false);
        device.setUnpackPremultiplyAlpha(premultiplyAlpha);
        gl.texElementSubImage2D(gl.TEXTURE_2D, mipLevel, x, y, element, { width, height });
    }

    /**
     * Generates the mipmaps of the texture from its mip level 0, with the filter the texture
     * specifies by {@link Texture#mipmapFilter}. This regenerates the mipmaps of all faces / array
     * layers, as WebGL cannot generate them for one only (#9688).
     *
     * @param {WebglGraphicsDevice} device - The graphics device.
     * @param {number} [layer] - The cubemap face or array layer whose mipmaps are needed.
     */
    generateMipmaps(device, layer) {
        device.generateMipmaps(this.texture);
    }

    copy(source, options) {
        return this.texture.device.copyTextureToTexture(source, this.texture, options);
    }
}

export { WebglTexture };
