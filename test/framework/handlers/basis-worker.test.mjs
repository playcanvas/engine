import { expect } from 'chai';

import { BasisWorker } from '../../../src/framework/handlers/basis-worker.js';
import {
    PIXELFORMAT_ASTC_4x4, PIXELFORMAT_DXT1, PIXELFORMAT_DXT5, PIXELFORMAT_ETC2_RGB, PIXELFORMAT_ETC2_RGBA, PIXELFORMAT_RGBA8
} from '../../../src/platform/graphics/constants.js';

const TRANSCODER_RGBA32 = 13;

describe('BasisWorker', function () {

    let originalSelf;
    let image;
    let messages;

    // a stand-in for the images of the transcoder: an uncompressed one is filled with a texel, and
    // a compressed one is left empty
    class BasisFile {
        getImageWidth() {
            return image.width;
        }

        getImageHeight() {
            return image.height;
        }

        getNumImages() {
            return 1;
        }

        getNumLevels() {
            return 1;
        }

        getHasAlpha() {
            return image.hasAlpha;
        }

        startTranscoding() {
            return true;
        }

        getImageTranscodedSizeInBytes(index, level, format) {
            return format === TRANSCODER_RGBA32 ? image.width * image.height * 4 : 16;
        }

        transcodeImage(dst, index, level, format) {
            if (format === TRANSCODER_RGBA32) {
                for (let i = 0; i < dst.length; i += 4) {
                    dst.set(image.texel, i);
                }
            }
            return true;
        }

        close() {}

        delete() {}
    }

    const transcode = (options, formats) => {
        image = { width: 8, height: 4, hasAlpha: false, texel: [10, 20, 30, 40], ...options };
        self.onmessage({
            data: {
                type: 'transcode',
                key: 'key',
                url: 'a.basis',
                data: new ArrayBuffer(4),
                options: { deviceDetails: { formats, webgpu: false } }
            }
        });
        const { err, data } = messages.pop();
        expect(err).to.equal(undefined);
        return { format: data.format, texels: new Uint8Array(data.levels[0]) };
    };

    beforeEach(async function () {
        originalSelf = globalThis.self;
        messages = [];
        globalThis.self = {
            BASIS: () => Promise.resolve({ initializeBasis() {}, BasisFile }),
            postMessage: message => messages.push(message)
        };
        BasisWorker();
        self.onmessage({
            data: { type: 'init', config: { rgbPriority: ['pvr', 'atc', 'dxt', 'astc'], rgbaPriority: ['pvr', 'atc', 'dxt', 'astc'] } }
        });
        await new Promise((resolve) => {
            setTimeout(resolve);
        });
    });

    afterEach(function () {
        globalThis.self = originalSelf;
    });

    it('transcodes to a compressed format the device supports', function () {
        expect(transcode({}, { dxt: true }).format).to.equal(PIXELFORMAT_DXT1);
        expect(transcode({ hasAlpha: true }, { dxt: true }).format).to.equal(PIXELFORMAT_DXT5);
        expect(transcode({}, { etc2: true }).format).to.equal(PIXELFORMAT_ETC2_RGB);
        expect(transcode({ hasAlpha: true }, { etc2: true }).format).to.equal(PIXELFORMAT_ETC2_RGBA);
        expect(transcode({}, { astc: true }).format).to.equal(PIXELFORMAT_ASTC_4x4);
    });

    [false, true].forEach((hasAlpha) => {
        const name = hasAlpha ? 'with alpha' : 'without alpha';

        it(`falls back to RGBA8 without compressed formats, for a texture ${name}`, function () {
            const { format, texels } = transcode({ hasAlpha }, {});
            expect(format).to.equal(PIXELFORMAT_RGBA8);
            expect(texels.length).to.equal(8 * 4 * 4);
            expect([...texels.slice(0, 4)]).to.deep.equal([10, 20, 30, 40]);
        });

        it(`falls back to RGBA8 for dimensions the compressed format does not support, for a texture ${name}`, function () {
            const { format, texels } = transcode({ hasAlpha, width: 5 }, { dxt: true });
            expect(format).to.equal(PIXELFORMAT_RGBA8);
            expect(texels.length).to.equal(5 * 4 * 4);
        });
    });
});
