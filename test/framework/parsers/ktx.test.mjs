import { expect } from 'chai';
import { stub } from 'sinon';

import { KtxParser } from '../../../src/framework/parsers/texture/ktx.js';
import { PIXELFORMAT_ETC2_RGB, PIXELFORMAT_RGBA16F, PIXELFORMAT_RGBA8, PIXELFORMAT_SRGBA8 } from '../../../src/platform/graphics/constants.js';

const GL_RGB8 = 0x8051;
const GL_RGBA8 = 0x8058;
const GL_SRGB8 = 0x8C41;
const GL_RGBA16F = 0x881A;
const GL_RGB16F = 0x881B;
const GL_ETC1_RGB8_OES = 0x8D64;
const GL_COMPRESSED_RGB_PVRTC_4BPPV1_IMG = 0x8C00;

/**
 * Creates a KTX file, whose bytes count up from 1 through all of its images, with the padding of
 * their rows to four bytes set to 0.
 *
 * @param {object} options - Options.
 * @param {number} options.format - The internal format of the file.
 * @param {number} options.channels - The number of bytes per texel of the format.
 * @param {number} options.width - The width.
 * @param {number} options.height - The height.
 * @param {number} [options.mips] - The number of mip levels. Defaults to 1.
 * @param {number} [options.faces] - The number of faces. Defaults to 1.
 * @returns {ArrayBuffer} The file.
 */
const createKtx = ({ format, channels, width, height, mips = 1, faces = 1 }) => {
    const words = [
        0x58544BAB, 0xBB313120, 0x0A1A0A0D, 0x04030201,
        0x1401, 1, 0, format, 0, width, height, 0, 0, faces, mips, 0
    ];
    const bytes = Array.from(new Uint8Array(new Uint32Array(words).buffer));
    let value = 0;
    for (let mip = 0; mip < mips; mip++) {
        const w = Math.max(width >> mip, 1);
        const h = Math.max(height >> mip, 1);
        const stride = Math.ceil(w * channels / 4) * 4;
        bytes.push(...new Uint8Array(new Uint32Array([stride * h]).buffer));
        for (let row = 0; row < h * faces; row++) {
            for (let i = 0; i < stride; i++) {
                bytes.push(i < w * channels ? (++value & 255) : 0);
            }
        }
    }
    return new Uint8Array(bytes).buffer;
};

/**
 * The texels of an image with three channels whose bytes count up, expanded to four channels.
 *
 * @param {number} first - The value of the first byte.
 * @param {number} count - The number of texels.
 * @returns {number[]} The texels.
 */
const expanded = (first, count) => {
    const result = [];
    for (let i = 0; i < count; i++) {
        const value = first + i * 3;
        result.push(value, value + 1, value + 2, 255);
    }
    return result;
};

describe('KtxParser', function () {

    const parse = options => new KtxParser().parse(createKtx(options));

    [
        ['GL_RGB8', GL_RGB8, PIXELFORMAT_RGBA8],
        ['GL_SRGB8', GL_SRGB8, PIXELFORMAT_SRGBA8]
    ].forEach(([name, format, pixelFormat]) => {
        it(`expands ${name} to four channels, with an opaque alpha`, function () {
            const result = parse({ format, channels: 3, width: 4, height: 2 });

            expect(result.format).to.equal(pixelFormat);
            expect(result.levels.length).to.equal(1);
            expect(Array.from(result.levels[0])).to.deep.equal(expanded(1, 8));
        });
    });

    it('skips the padding of rows, in each mip level', function () {
        const { width, height, levels } = parse({ format: GL_RGB8, channels: 3, width: 5, height: 3, mips: 3 });

        expect([width, height]).to.deep.equal([5, 3]);
        expect(levels.map(level => Array.from(level))).to.deep.equal([
            expanded(1, 15),
            expanded(46, 2),
            expanded(52, 1)
        ]);
    });

    it('expands the faces of a cubemap', function () {
        const { cubemap, levels } = parse({ format: GL_RGB8, channels: 3, width: 2, height: 2, mips: 2, faces: 6 });

        expect(cubemap).to.equal(true);
        expect(levels.length).to.equal(2);
        for (let face = 0; face < 6; face++) {
            expect(Array.from(levels[0][face])).to.deep.equal(expanded(1 + face * 12, 4));
            expect(Array.from(levels[1][face])).to.deep.equal(expanded(73 + face * 3, 1));
        }
    });

    it('keeps the data of a format with four channels', function () {
        const { format, levels } = parse({ format: GL_RGBA8, channels: 4, width: 3, height: 2 });

        expect(format).to.equal(PIXELFORMAT_RGBA8);
        expect(Array.from(levels[0])).to.deep.equal(Array.from({ length: 24 }, (_, i) => i + 1));
    });

    // the bytes of the file count up, so each half float is made of two consecutive ones
    const half = index => (index * 2 + 1) | ((index * 2 + 2) << 8);

    it('keeps the data of GL_RGBA16F, as 16-bit values', function () {
        const { format, levels } = parse({ format: GL_RGBA16F, channels: 8, width: 3, height: 2 });

        expect(format).to.equal(PIXELFORMAT_RGBA16F);
        expect(levels[0]).to.be.instanceOf(Uint16Array);
        expect(Array.from(levels[0])).to.deep.equal(Array.from({ length: 24 }, (_, i) => half(i)));
    });

    it('expands GL_RGB16F to four channels, with an opaque alpha, skipping the padding of rows', function () {
        const { format, levels } = parse({ format: GL_RGB16F, channels: 6, width: 3, height: 2, mips: 2 });
        const texels = (first, count) => Array.from({ length: count }, (_, i) => [half(first + i * 3), half(first + i * 3 + 1), half(first + i * 3 + 2), 0x3C00]).flat();

        expect(format).to.equal(PIXELFORMAT_RGBA16F);
        expect(levels[0]).to.be.instanceOf(Uint16Array);
        expect(levels.map(level => Array.from(level))).to.deep.equal([texels(0, 6), texels(18, 1)]);
    });

    it('loads ETC1 data as ETC2', function () {
        // a block of 4x4 texels is 8 bytes, as a row of two texels with four channels
        const { format, levels } = new KtxParser().parse(createKtx({ format: GL_ETC1_RGB8_OES, channels: 4, width: 2, height: 1 }));
        expect(format).to.equal(PIXELFORMAT_ETC2_RGB);
        expect(Array.from(levels[0])).to.deep.equal([1, 2, 3, 4, 5, 6, 7, 8]);
    });

    it('rejects PVRTC data', function () {
        const warn = stub(console, 'warn');
        try {
            const file = createKtx({ format: GL_COMPRESSED_RGB_PVRTC_4BPPV1_IMG, channels: 4, width: 2, height: 1 });
            expect(new KtxParser().parse(file)).to.equal(null);
            expect(warn.called).to.be.true;
        } finally {
            warn.restore();
        }
    });

    [
        ['GL_RGBA16F', GL_RGBA16F, [1, 0.5, 0.25, 0, -2, 0, 1, 1], [0x3C00, 0x3800, 0x3400, 0, 0xC000, 0, 0x3C00, 0x3C00]],
        ['GL_RGB16F', GL_RGB16F, [1, 0.5, 0.25, -2, 0, 1], [0x3C00, 0x3800, 0x3400, 0x3C00, 0xC000, 0, 0x3C00, 0x3C00]]
    ].forEach(([name, internalFormat, values, halves]) => {
        it(`converts ${name} stored as 32-bit floats to half floats`, function () {
            const GL_FLOAT = 0x1406;
            const header = new Uint32Array([
                0x58544BAB, 0xBB313120, 0x0A1A0A0D, 0x04030201,
                GL_FLOAT, 4, 0, internalFormat, 0, 2, 1, 0, 0, 1, 1, 0, values.length * 4
            ]);
            const file = new Uint8Array(header.byteLength + values.length * 4);
            file.set(new Uint8Array(header.buffer));
            file.set(new Uint8Array(new Float32Array(values).buffer), header.byteLength);

            const { format, levels } = new KtxParser().parse(file.buffer);
            expect(format).to.equal(PIXELFORMAT_RGBA16F);
            expect(levels[0]).to.be.instanceOf(Uint16Array);
            expect(Array.from(levels[0])).to.deep.equal(halves);
        });
    });
});
