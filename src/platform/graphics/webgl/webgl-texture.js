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
    PIXELFORMAT_RGB9E5, PIXELFORMAT_RG8S, PIXELFORMAT_RGBA8S, PIXELFORMAT_RGB10A2, PIXELFORMAT_RGB10A2U
} from '../constants.js';
import { TextureUtils } from '../texture-utils.js';

/**
 * @import { Texture } from '../texture.js'
 * @import { WebglGraphicsDevice } from './webgl-graphics-device.js'
 */

/**
 * Checks that an image's width and height do not exceed the max texture size. If they do, it will
 * be scaled down to that maximum size and returned as a canvas element.
 *
 * @param {HTMLImageElement} image - The image to downsample.
 * @param {number} size - The maximum allowed size of the image.
 * @returns {HTMLImageElement|HTMLCanvasElement} The downsampled image.
 */
function downsampleImage(image, size) {
    const srcW = image.width;
    const srcH = image.height;

    if ((srcW > size) || (srcH > size)) {
        const scale = size / Math.max(srcW, srcH);
        const dstW = Math.floor(srcW * scale);
        const dstH = Math.floor(srcH * scale);

        Debug.warn(`Image dimensions larger than max supported texture size of ${size}. Resizing from ${srcW}, ${srcH} to ${dstW}, ${dstH}.`);

        const canvas = document.createElement('canvas');
        canvas.width = dstW;
        canvas.height = dstH;

        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0, srcW, srcH, 0, 0, dstW, dstH);

        return canvas;
    }

    return image;
}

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

    _glCreated;

    // size of the storage allocated for an HTML element source, which texElementSubImage2D draws into
    _elementWidth = 0;

    _elementHeight = 0;

    // the mip levels of faces, or of 2D and volume textures, whose storage a write allocated, as
    // `${mipLevel}:${face}`, and whether mipmap generation allocated the storage of all mip levels
    _writtenLevels = new Set();

    _mipsAllocated = false;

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
        this._glCreated = false;
        this._writtenLevels.clear();
        this._mipsAllocated = false;
    }

    propertyChanged(flag) {
        this.dirtyParameterFlags |= flag;
    }

    initialize(device, texture) {

        const gl = device.gl;

        this._glTexture = gl.createTexture();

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

        this._glCreated = false;
    }

    /**
     * @param {WebglGraphicsDevice} device - The device.
     * @param {Texture} texture - The texture to update.
     */
    upload(device, texture) {

        Debug.assert(texture.device, 'Attempting to use a texture that has been destroyed.', texture);
        const gl = device.gl;

        if (!texture._needsUpload && texture._needsMipmapsUpload && texture._mipmapsUploaded) {
            return;
        }

        let mipLevel = 0;
        let mipObject;
        let resMult;

        const requiredMipLevels = texture.numLevels;

        if (texture.array && !this._glCreated) {
            // for texture arrays we reserve the space in advance
            gl.texStorage3D(gl.TEXTURE_2D_ARRAY,
                requiredMipLevels,
                this._glInternalFormat,
                texture._width,
                texture._height,
                texture._arrayLength);
        }

        // Upload all existing mip levels. Initialize 0 mip anyway.
        while (texture._levels[mipLevel] || mipLevel === 0) {

            if (!texture._needsUpload && mipLevel === 0) {
                mipLevel++;
                continue;
            } else if (mipLevel && (!texture._needsMipmapsUpload || !texture._mipmaps)) {
                break;
            }

            mipObject = texture._levels[mipLevel];
            resMult = 1 / Math.pow(2, mipLevel);

            if (mipLevel === 1 && !texture._compressed && !texture._integerFormat && texture._levels.length < requiredMipLevels) {
                // We have more than one mip levels we want to assign, but we need all mips to make
                // the texture complete. Therefore first generate all mip chain from 0, then assign custom mips.
                // (this implies the call to _completePartialMipLevels above was unsuccessful)
                gl.generateMipmap(this._glTarget);
                this._mipsAllocated = true;
                texture._mipmapsUploaded = true;
            }

            if (texture._cubemap) {
                // ----- CUBEMAP -----
                let face;

                if (device._isBrowserInterface(mipObject[0])) {
                    // Upload the image, canvas or video
                    for (face = 0; face < 6; face++) {
                        if (!texture._levelsUpdated[0][face]) {
                            continue;
                        }

                        let src = mipObject[face];
                        // Downsize images that are too large to be used as cube maps
                        if (device._isImageBrowserInterface(src)) {
                            if (src.width > device.maxCubeMapSize || src.height > device.maxCubeMapSize) {
                                src = downsampleImage(src, device.maxCubeMapSize);
                                if (mipLevel === 0) {
                                    texture._width = src.width;
                                    texture._height = src.height;
                                }
                            }
                        }

                        device.setUnpackFlipY(false);
                        device.setUnpackPremultiplyAlpha(texture._premultiplyAlpha);

                        if (this._glCreated) {
                            gl.texSubImage2D(
                                gl.TEXTURE_CUBE_MAP_POSITIVE_X + face,
                                mipLevel,
                                0, 0,
                                this._glFormat,
                                this._glPixelType,
                                src
                            );
                        } else {
                            gl.texImage2D(
                                gl.TEXTURE_CUBE_MAP_POSITIVE_X + face,
                                mipLevel,
                                this._glInternalFormat,
                                this._glFormat,
                                this._glPixelType,
                                src
                            );
                        }
                    }
                } else {
                    // Upload the byte array
                    resMult = 1 / Math.pow(2, mipLevel);
                    for (face = 0; face < 6; face++) {
                        if (!texture._levelsUpdated[0][face]) {
                            continue;
                        }

                        const texData = mipObject[face];
                        if (texture._compressed) {
                            if (this._glCreated && texData) {
                                gl.compressedTexSubImage2D(
                                    gl.TEXTURE_CUBE_MAP_POSITIVE_X + face,
                                    mipLevel,
                                    0, 0,
                                    Math.max(texture._width * resMult, 1),
                                    Math.max(texture._height * resMult, 1),
                                    this._glInternalFormat,
                                    texData);
                            } else {
                                gl.compressedTexImage2D(
                                    gl.TEXTURE_CUBE_MAP_POSITIVE_X + face,
                                    mipLevel,
                                    this._glInternalFormat,
                                    Math.max(texture._width * resMult, 1),
                                    Math.max(texture._height * resMult, 1),
                                    0,
                                    texData
                                );
                            }
                        } else {
                            device.setUnpackFlipY(false);
                            device.setUnpackPremultiplyAlpha(texture._premultiplyAlpha);
                            // Ensure alignment is 1 for byte array uploads (see 2D texture comment)
                            device.setUnpackAlignment(1);
                            if (this._glCreated && texData) {
                                gl.texSubImage2D(
                                    gl.TEXTURE_CUBE_MAP_POSITIVE_X + face,
                                    mipLevel,
                                    0, 0,
                                    Math.max(texture._width * resMult, 1),
                                    Math.max(texture._height * resMult, 1),
                                    this._glFormat,
                                    this._glPixelType,
                                    texData
                                );
                            } else {
                                gl.texImage2D(
                                    gl.TEXTURE_CUBE_MAP_POSITIVE_X + face,
                                    mipLevel,
                                    this._glInternalFormat,
                                    Math.max(texture._width * resMult, 1),
                                    Math.max(texture._height * resMult, 1),
                                    0,
                                    this._glFormat,
                                    this._glPixelType,
                                    texData
                                );
                            }
                        }
                    }
                }
            } else if (texture._volume) {
                // ----- 3D -----
                // Image/canvas/video not supported (yet?)
                // Upload the byte array
                if (texture._compressed) {
                    gl.compressedTexImage3D(gl.TEXTURE_3D,
                        mipLevel,
                        this._glInternalFormat,
                        Math.max(texture._width * resMult, 1),
                        Math.max(texture._height * resMult, 1),
                        Math.max(texture._depth * resMult, 1),
                        0,
                        mipObject);
                } else {
                    device.setUnpackFlipY(false);
                    device.setUnpackPremultiplyAlpha(texture._premultiplyAlpha);
                    // Ensure alignment is 1 for byte array uploads (see 2D texture comment)
                    device.setUnpackAlignment(1);
                    gl.texImage3D(gl.TEXTURE_3D,
                        mipLevel,
                        this._glInternalFormat,
                        Math.max(texture._width * resMult, 1),
                        Math.max(texture._height * resMult, 1),
                        Math.max(texture._depth * resMult, 1),
                        0,
                        this._glFormat,
                        this._glPixelType,
                        mipObject);
                }
            } else if (texture.array) {
                // ----- 2D ARRAY -----
                // Only upload if mipObject is a valid array with correct length.
                // If mipObject is null or length doesn't match, skip - storage was already allocated via texStorage3D.
                if (Array.isArray(mipObject) && texture._arrayLength === mipObject.length) {
                    if (texture._compressed) {
                        for (let index = 0; index < texture._arrayLength; index++) {
                            gl.compressedTexSubImage3D(
                                gl.TEXTURE_2D_ARRAY,
                                mipLevel,
                                0,
                                0,
                                index,
                                Math.max(Math.floor(texture._width * resMult), 1),
                                Math.max(Math.floor(texture._height * resMult), 1),
                                1,
                                this._glInternalFormat,
                                mipObject[index]
                            );
                        }
                    } else {
                        // Ensure alignment is 1 for byte array uploads (see 2D texture comment)
                        device.setUnpackAlignment(1);
                        for (let index = 0; index < texture._arrayLength; index++) {
                            gl.texSubImage3D(
                                gl.TEXTURE_2D_ARRAY,
                                mipLevel,
                                0,
                                0,
                                index,
                                Math.max(Math.floor(texture._width * resMult), 1),
                                Math.max(Math.floor(texture._height * resMult), 1),
                                1,
                                this._glFormat,
                                this._glPixelType,
                                mipObject[index]
                            );
                        }
                    }
                }
            } else {
                // ----- 2D -----
                if (device._isBrowserInterface(mipObject)) {

                    // Handle HTML elements via the HTML-in-Canvas API if supported
                    if (device._isHTMLElementInterface(mipObject) && device.supportsHtmlTextures) {
                        device.setUnpackFlipY(false);
                        device.setUnpackPremultiplyAlpha(texture._premultiplyAlpha);

                        const rect = mipObject.getBoundingClientRect();
                        const w = Math.floor(rect.width) || texture._width;
                        const h = Math.floor(rect.height) || texture._height;

                        if (gl.texElementSubImage2D) {
                            // the element is drawn into existing storage, so allocate it for a new
                            // source or size. Compare against the allocated size, as setSource has
                            // already set the texture size to the element's new size.
                            if (!this._glCreated || texture._levelsUpdated[0] || this._elementWidth !== w || this._elementHeight !== h) {
                                Debug.assert(this._glFormat === gl.RGBA && this._glPixelType === gl.UNSIGNED_BYTE,
                                    `Texture '${texture.name}' has a format texElementSubImage2D cannot write. Use an 8-bit RGBA format for an HTML element source.`, texture);

                                gl.texImage2D(
                                    gl.TEXTURE_2D,
                                    mipLevel,
                                    this._glInternalFormat,
                                    w, h,
                                    0,
                                    this._glFormat,
                                    this._glPixelType,
                                    null
                                );
                                this._elementWidth = w;
                                this._elementHeight = h;
                            }

                            // draw the element at the texture size, not its default canvas grid
                            // size, which differs with the device pixel ratio
                            gl.texElementSubImage2D(
                                gl.TEXTURE_2D,
                                mipLevel,
                                0, 0,
                                mipObject,
                                { width: w, height: h }
                            );
                        } else {
                            // Chrome 154 and earlier
                            gl.texElementImage2D(
                                gl.TEXTURE_2D,
                                this._glInternalFormat,
                                mipObject
                            );
                        }

                        if (mipLevel === 0) {
                            texture._width = w;
                            texture._height = h;
                        }
                    } else {
                        // Downsize images that are too large to be used as textures
                        if (device._isImageBrowserInterface(mipObject)) {
                            if (mipObject.width > device.maxTextureSize || mipObject.height > device.maxTextureSize) {
                                mipObject = downsampleImage(mipObject, device.maxTextureSize);
                                if (mipLevel === 0) {
                                    texture._width = mipObject.width;
                                    texture._height = mipObject.height;
                                }
                            }
                        }

                        const w = mipObject.width || mipObject.videoWidth;
                        const h = mipObject.height || mipObject.videoHeight;

                        // Upload the image, canvas or video
                        device.setUnpackFlipY(false);
                        device.setUnpackPremultiplyAlpha(texture._premultiplyAlpha);

                        // TEMP: disable fast path for video updates until
                        // https://bugs.chromium.org/p/chromium/issues/detail?id=1511207 is resolved
                        if (this._glCreated && texture._width === w && texture._height === h && !device._isImageVideoInterface(mipObject)) {
                            gl.texSubImage2D(
                                gl.TEXTURE_2D,
                                mipLevel,
                                0, 0,
                                this._glFormat,
                                this._glPixelType,
                                mipObject
                            );
                        } else {
                            gl.texImage2D(
                                gl.TEXTURE_2D,
                                mipLevel,
                                this._glInternalFormat,
                                this._glFormat,
                                this._glPixelType,
                                mipObject
                            );

                            if (mipLevel === 0) {
                                texture._width = w;
                                texture._height = h;
                            }
                        }
                    }
                } else {
                    // Upload the byte array
                    resMult = 1 / Math.pow(2, mipLevel);
                    if (texture._compressed) {
                        if (this._glCreated && mipObject) {
                            gl.compressedTexSubImage2D(
                                gl.TEXTURE_2D,
                                mipLevel,
                                0, 0,
                                Math.max(Math.floor(texture._width * resMult), 1),
                                Math.max(Math.floor(texture._height * resMult), 1),
                                this._glInternalFormat,
                                mipObject
                            );
                        } else {
                            gl.compressedTexImage2D(
                                gl.TEXTURE_2D,
                                mipLevel,
                                this._glInternalFormat,
                                Math.max(Math.floor(texture._width * resMult), 1),
                                Math.max(Math.floor(texture._height * resMult), 1),
                                0,
                                mipObject
                            );
                        }
                    } else {
                        device.setUnpackFlipY(false);
                        device.setUnpackPremultiplyAlpha(texture._premultiplyAlpha);
                        // Ensure alignment is 1 for byte array uploads. Other code paths (e.g.
                        // webgl-upload-stream) may change UNPACK_ALIGNMENT to match the data type's
                        // BYTES_PER_ELEMENT. For non-RGBA formats like R8/RG8/RGB8 with row widths
                        // not divisible by 4, alignment must be 1 to avoid "buffer not big enough" errors.
                        device.setUnpackAlignment(1);
                        if (this._glCreated && mipObject) {
                            gl.texSubImage2D(
                                gl.TEXTURE_2D,
                                mipLevel,
                                0, 0,
                                Math.max(texture._width * resMult, 1),
                                Math.max(texture._height * resMult, 1),
                                this._glFormat,
                                this._glPixelType,
                                mipObject
                            );
                        } else {
                            gl.texImage2D(
                                gl.TEXTURE_2D,
                                mipLevel,
                                this._glInternalFormat,
                                Math.max(texture._width * resMult, 1),
                                Math.max(texture._height * resMult, 1),
                                0,
                                this._glFormat,
                                this._glPixelType,
                                mipObject
                            );
                        }
                    }
                }

                if (mipLevel === 0) {
                    texture._mipmapsUploaded = false;
                } else {
                    texture._mipmapsUploaded = true;
                }
            }
            mipLevel++;
        }

        if (texture._needsUpload) {
            if (texture._cubemap) {
                for (let i = 0; i < 6; i++) {
                    texture._levelsUpdated[0][i] = false;
                }
            } else {
                texture._levelsUpdated[0] = false;
            }
        }

        if (!texture._compressed && !texture._integerFormat && texture._mipmaps && texture._needsMipmapsUpload && texture._levels.length === 1) {
            gl.generateMipmap(this._glTarget);
            this._mipsAllocated = true;
            texture._mipmapsUploaded = true;
        }

        // update vram stats
        if (texture._gpuSize) {
            texture.adjustVramSizeTracking(device._vram, -texture._gpuSize);
        }

        texture._gpuSize = texture.gpuSize;
        texture.adjustVramSizeTracking(device._vram, texture._gpuSize);

        if (texture.releaseSourceAfterUpload) {
            texture.releaseSources();
        }

        this._glCreated = true;
    }

    /**
     * @param {WebglGraphicsDevice} device - The graphics device.
     * @param {Texture} texture - The texture.
     */
    uploadImmediate(device, texture) {

        // Downloads can complete during context loss. Keep the upload pending so its source
        // survives and a valid GPU texture is created when it is next used after recovery.
        if (device.isContextLost()) {
            return;
        }

        if (texture._needsUpload || texture._needsMipmapsUpload) {

            // this uploads the texture as well
            device.setTexture(texture, 0);

            texture._needsUpload = false;
            texture._needsMipmapsUpload = false;
        }
    }

    read(x, y, width, height, options) {

        const texture = this.texture;

        /** @type {WebglGraphicsDevice} */
        const device = texture.device;
        return device.readTextureAsync(texture, x, y, width, height, options);
    }

    /**
     * Binds the texture for a write, creating it and uploading its pending data first.
     *
     * @param {WebglGraphicsDevice} device - The graphics device.
     * @private
     */
    _bindForWrite(device) {
        const texture = this.texture;
        const gl = device.gl;

        // a texture without CPU data has nothing for the upload path to upload, which cannot specify
        // compressed storage without data either, so the write allocates the storage itself
        const empty = !this._glCreated && !texture._levels.some(level => (Array.isArray(level) ? level.some(Boolean) : !!level));
        if (empty) {
            texture._needsUpload = false;
            texture._needsMipmapsUpload = false;
        }

        const unit = device.maxCombinedTextures - 1;
        device.setTexture(texture, unit);
        device.activeTexture(unit);
        device.bindTexture(texture);

        // allocate the storage of all mip levels, and of all faces of a cubemap, keeping the texture
        // complete, as the upload path would
        if (empty) {
            if (texture.array) {
                gl.texStorage3D(gl.TEXTURE_2D_ARRAY, texture.numLevels, this._glInternalFormat, texture.width, texture.height, texture.arrayLength);
            } else {
                const faces = texture._cubemap ? 6 : 1;
                for (let mipLevel = 0; mipLevel < texture.numLevels; mipLevel++) {
                    for (let face = 0; face < faces; face++) {
                        this._allocate(device, mipLevel, face);
                    }
                }
            }
            this._glCreated = true;
            this._mipsAllocated = true;

            // update the vram stats, as the upload path would
            if (texture._gpuSize) {
                texture.adjustVramSizeTracking(device._vram, -texture._gpuSize);
            }
            texture._gpuSize = texture.gpuSize;
            texture.adjustVramSizeTracking(device._vram, texture._gpuSize);
        }
    }

    /**
     * Reports whether the storage of a mip level of a face, or of a 2D or volume texture, is
     * allocated, so that a part of it can be written. A full write specifies the storage of the
     * mip level itself.
     *
     * TODO: remove once the storage of all textures is allocated when they are created.
     *
     * @param {number} mipLevel - The mip level.
     * @param {number} layer - The cubemap face, 0 for other textures.
     * @returns {boolean} True if the storage is allocated.
     * @private
     */
    _isAllocated(mipLevel, layer) {
        const texture = this.texture;
        if (texture.array || this._mipsAllocated || this._writtenLevels.has(`${mipLevel}:${layer}`)) {
            return true;
        }

        // levels the texture has data for are uploaded, and mip level 0 of 2D textures and cubemaps
        // is allocated by the upload path
        const level = texture._levels[mipLevel];
        return !!(texture._cubemap ? level?.[layer] : level) || (mipLevel === 0 && !texture._volume && this._glCreated);
    }

    /**
     * Allocates the storage of a mip level of a face, or of a 2D or volume texture, unless it is
     * allocated already.
     *
     * @param {WebglGraphicsDevice} device - The graphics device.
     * @param {number} mipLevel - The mip level.
     * @param {number} layer - The cubemap face, 0 for other textures.
     * @private
     */
    _allocate(device, mipLevel, layer) {
        if (this._isAllocated(mipLevel, layer)) {
            return;
        }

        const gl = device.gl;
        const texture = this.texture;
        const width = TextureUtils.calcLevelDimension(texture.width, mipLevel);
        const height = TextureUtils.calcLevelDimension(texture.height, mipLevel);

        // compressed formats cannot be specified without data
        const data = texture._compressed ? new Uint8Array(TextureUtils.calcLevelGpuSize(width, height,
            texture.volume ? TextureUtils.calcLevelDimension(texture.depth, mipLevel) : 1, texture.format)) : null;

        if (texture.volume) {
            const depth = TextureUtils.calcLevelDimension(texture.depth, mipLevel);
            if (texture._compressed) {
                gl.compressedTexImage3D(gl.TEXTURE_3D, mipLevel, this._glInternalFormat, width, height, depth, 0, data);
            } else {
                gl.texImage3D(gl.TEXTURE_3D, mipLevel, this._glInternalFormat, width, height, depth, 0, this._glFormat, this._glPixelType, null);
            }
        } else {
            const target = texture._cubemap ? gl.TEXTURE_CUBE_MAP_POSITIVE_X + layer : gl.TEXTURE_2D;
            if (texture._compressed) {
                gl.compressedTexImage2D(target, mipLevel, this._glInternalFormat, width, height, 0, data);
            } else {
                gl.texImage2D(target, mipLevel, this._glInternalFormat, width, height, 0, this._glFormat, this._glPixelType, null);
            }
        }
        this._writtenLevels.add(`${mipLevel}:${layer}`);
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

        const full = x === 0 && y === 0 &&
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
                this._writtenLevels.add(`${mipLevel}:0`);
            } else {
                this._allocate(device, mipLevel, 0);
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
                this._writtenLevels.add(`${mipLevel}:${layer}`);
            } else {
                this._allocate(device, mipLevel, layer);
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
     */
    writeImage(device, source, region, sourceX, sourceY, flipY, premultiplyAlpha) {
        const gl = device.gl;
        const texture = this.texture;
        const { mipLevel, layer, x, y, width, height } = region;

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
            const full = x === 0 && y === 0 &&
                width === TextureUtils.calcLevelDimension(texture.width, mipLevel) &&
                height === TextureUtils.calcLevelDimension(texture.height, mipLevel);
            if (full) {
                gl.texImage2D(target, mipLevel, this._glInternalFormat, width, height, 0, this._glFormat, this._glPixelType, source);
                this._writtenLevels.add(`${mipLevel}:${layer}`);
            } else {
                this._allocate(device, mipLevel, layer);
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
        this._allocate(device, mipLevel, 0);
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
