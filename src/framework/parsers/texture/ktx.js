import { Debug } from '../../../core/debug.js';
import { FloatPacking } from '../../../core/math/float-packing.js';

import {
    ADDRESS_CLAMP_TO_EDGE, ADDRESS_REPEAT,
    PIXELFORMAT_DXT1, PIXELFORMAT_DXT3, PIXELFORMAT_DXT5,
    PIXELFORMAT_ETC1, PIXELFORMAT_ETC2_RGB, PIXELFORMAT_ETC2_RGBA,
    PIXELFORMAT_PVRTC_4BPP_RGB_1, PIXELFORMAT_PVRTC_2BPP_RGB_1, PIXELFORMAT_PVRTC_4BPP_RGBA_1, PIXELFORMAT_PVRTC_2BPP_RGBA_1,
    PIXELFORMAT_RGBA8, PIXELFORMAT_SRGBA8,
    PIXELFORMAT_RG11B10F, PIXELFORMAT_RGBA16F,
    TEXHINT_ASSET,
    getPixelFormatArrayType
} from '../../../platform/graphics/constants.js';
import { Texture } from '../../../platform/graphics/texture.js';
import { Http } from '../../../platform/net/http.js';

import { TextureParser } from './texture.js';

// Defined here: https://www.khronos.org/opengles/sdk/tools/KTX/file_format_spec/
const IDENTIFIER = [0x58544BAB, 0xBB313120, 0x0A1A0A0D]; // «KTX 11»\r\n\x1A\n

// the type of data stored as 32-bit floats
const GL_FLOAT = 0x1406;

const KNOWN_FORMATS = {
    // compressed formats
    0x83F0: PIXELFORMAT_DXT1,
    0x83F2: PIXELFORMAT_DXT3,
    0x83F3: PIXELFORMAT_DXT5,
    0x8D64: PIXELFORMAT_ETC1,
    0x9274: PIXELFORMAT_ETC2_RGB,
    0x9278: PIXELFORMAT_ETC2_RGBA,
    0x8C00: PIXELFORMAT_PVRTC_4BPP_RGB_1,
    0x8C01: PIXELFORMAT_PVRTC_2BPP_RGB_1,
    0x8C02: PIXELFORMAT_PVRTC_4BPP_RGBA_1,
    0x8C03: PIXELFORMAT_PVRTC_2BPP_RGBA_1,

    // uncompressed formats
    0x8051: PIXELFORMAT_RGBA8,          // GL_RGB8, expanded to four channels
    0x8058: PIXELFORMAT_RGBA8,          // GL_RGBA8
    0x8C41: PIXELFORMAT_SRGBA8,         // GL_SRGB8, expanded to four channels
    0x8C43: PIXELFORMAT_SRGBA8,         // GL_SRGB8_ALPHA8
    0x8C3A: PIXELFORMAT_RG11B10F,        // GL_R11F_G11F_B10F
    0x881B: PIXELFORMAT_RGBA16F,        // GL_RGB16F, expanded to four channels
    0x881A: PIXELFORMAT_RGBA16F         // GL_RGBA16F
};

// formats with three channels, which no pixel format of the engine stores, and the value of an
// opaque alpha to expand them with
const RGB_FORMATS = new Map([
    [0x8051, 255],      // GL_RGB8
    [0x8C41, 255],      // GL_SRGB8
    [0x881B, 0x3C00]    // GL_RGB16F, 1.0 as a half float
]);

/**
 * Expands an image with three channels to four, with an opaque alpha.
 *
 * @param {Uint8Array|Uint16Array} src - The image, including any padding of its rows.
 * @param {number} width - The width of the image.
 * @param {number} height - The height of the image.
 * @param {number} alpha - The value of the alpha.
 * @returns {Uint8Array|Uint16Array} The image with four channels, without padding.
 */
function expandRgb(src, width, height, alpha) {
    const dst = new src.constructor(width * height * 4);

    // rows are padded to four bytes
    const stride = src.length / height;

    let d = 0;
    for (let y = 0; y < height; y++) {
        let s = y * stride;
        for (let x = 0; x < width; x++) {
            dst[d++] = src[s++];
            dst[d++] = src[s++];
            dst[d++] = src[s++];
            dst[d++] = alpha;
        }
    }
    return dst;
}

// WebGL only accepts data in the array type matching the format
function createContainer(pixelFormat, glType, buffer, byteOffset, byteSize) {

    // a file can store the data of a half-float format as 32-bit floats
    if (pixelFormat === PIXELFORMAT_RGBA16F && glType === GL_FLOAT) {
        const floats = new Float32Array(buffer, byteOffset, byteSize / 4);
        return Uint16Array.from(floats, value => FloatPacking.float2Half(value));
    }

    const ArrayType = getPixelFormatArrayType(pixelFormat);
    return new ArrayType(buffer, byteOffset, byteSize / ArrayType.BYTES_PER_ELEMENT);
}

/**
 * Texture parser for ktx files.
 */
class KtxParser extends TextureParser {
    canParse(context) {
        return context.ext === 'ktx';
    }

    load(url, callback, asset) {
        this.handler.fetch(url, Http.ResponseType.ARRAY_BUFFER, callback, asset);
    }

    open(url, data, device, textureOptions = {}) {
        const textureData = this.parse(data);

        if (!textureData) {
            return null;
        }

        const texture = new Texture(device, {
            name: url,
            profilerHint: TEXHINT_ASSET,
            addressU: textureData.cubemap ? ADDRESS_CLAMP_TO_EDGE : ADDRESS_REPEAT,
            addressV: textureData.cubemap ? ADDRESS_CLAMP_TO_EDGE : ADDRESS_REPEAT,
            width: textureData.width,
            height: textureData.height,
            format: textureData.format,
            cubemap: textureData.cubemap,
            levels: textureData.levels,

            // derive mipmaps from the actual level count, so a single-level file isn't treated as an
            // incomplete mip chain (which renders black); matches the dds parser
            mipmaps: textureData.levels.length > 1,

            ...textureOptions
        });

        texture.upload();

        return texture;
    }

    parse(data) {
        const dataU32 = new Uint32Array(data);

        // check magic bits
        if (IDENTIFIER[0] !== dataU32[0] ||
            IDENTIFIER[1] !== dataU32[1] ||
            IDENTIFIER[2] !== dataU32[2]) {
            Debug.warn('Invalid definition header found in KTX file. Expected 0xAB4B5458, 0x203131BB, 0x0D0A1A0A');
            return null;
        }

        // unpack header info
        const header = {
            endianness: dataU32[3], // todo: Use this information
            glType: dataU32[4],
            glTypeSize: dataU32[5],
            glFormat: dataU32[6],
            glInternalFormat: dataU32[7],
            glBaseInternalFormat: dataU32[8],
            pixelWidth: dataU32[9],
            pixelHeight: dataU32[10],
            pixelDepth: dataU32[11],
            numberOfArrayElements: dataU32[12],
            numberOfFaces: dataU32[13],
            numberOfMipmapLevels: dataU32[14],
            bytesOfKeyValueData: dataU32[15]
        };

        // don't support volume textures
        if (header.pixelDepth > 1) {
            Debug.warn('More than 1 pixel depth not supported!');
            return null;
        }

        // don't support texture arrays
        if (header.numberOfArrayElements !== 0) {
            Debug.warn('Array texture not supported!');
            return null;
        }

        const format = KNOWN_FORMATS[header.glInternalFormat];

        // only support subset of pixel formats
        if (format === undefined) {
            Debug.warn(`Unknown glInternalFormat: ${header.glInternalFormat}`);
            return null;
        }

        // offset locating the first byte of texture level data
        let offset = 16 + header.bytesOfKeyValueData / 4;

        const isCubemap = (header.numberOfFaces > 1);
        const rgbAlpha = RGB_FORMATS.get(header.glInternalFormat);
        const levels = [];
        for (let mipmapLevel = 0; mipmapLevel < (header.numberOfMipmapLevels || 1); mipmapLevel++) {
            const imageSizeInBytes = dataU32[offset++];

            if (isCubemap) {
                levels.push([]);
            }

            const target = isCubemap ? levels[mipmapLevel] : levels;
            const width = Math.max(header.pixelWidth >> mipmapLevel, 1);
            const height = Math.max(header.pixelHeight >> mipmapLevel, 1);

            for (let face = 0; face < (isCubemap ? 6 : 1); ++face) {
                const image = createContainer(format, header.glType, data, offset * 4, imageSizeInBytes);
                target.push(rgbAlpha !== undefined ? expandRgb(image, width, height, rgbAlpha) : image);
                offset += (imageSizeInBytes + 3) >> 2;
            }
        }

        return {
            format: format,
            width: header.pixelWidth,
            height: header.pixelHeight,
            levels: levels,
            cubemap: isCubemap
        };
    }
}

export { KtxParser };
