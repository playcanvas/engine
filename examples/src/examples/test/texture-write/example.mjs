// @config
//
// Hidden test for Texture.write() - writes typed arrays and browser sources to mip levels, regions,
// cubemap faces, array layers and volume slices, and verifies them by reading them back
//
// @flag HIDDEN

import {
    AppBase,
    AppOptions,
    DEVICETYPE_NULL,
    FILLMODE_FILL_WINDOW,
    FILTER_NEAREST,
    MIPMAPFILTER_GAUSSIAN,
    MIPMAPFILTER_NONE,
    NullGraphicsDevice,
    PIXELFORMAT_DXT1,
    PIXELFORMAT_RGBA8,
    RESOLUTION_AUTO,
    Texture,
    createGraphicsDevice
} from 'playcanvas';

import { deviceType } from 'examples/context';

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('application-canvas'));
window.focus();

const device =
    deviceType === DEVICETYPE_NULL
        ? new NullGraphicsDevice(canvas)
        : await createGraphicsDevice(canvas, { deviceTypes: [deviceType] });

const overlay = document.createElement('div');
overlay.style.cssText =
    'position:absolute;top:20px;left:20px;font-family:monospace;font-size:14px;color:white;' +
    'background:rgba(0,0,0,0.75);padding:12px 16px;border-radius:6px;white-space:pre;z-index:1000;';
document.body.appendChild(overlay);

/** @type {Texture[]} */
const textures = [];

/**
 * @param {object} options - The texture options.
 * @returns {Texture} A texture with nearest filtering.
 */
const createTexture = (options) => {
    const texture = new Texture(device, {
        format: PIXELFORMAT_RGBA8,
        minFilter: FILTER_NEAREST,
        magFilter: FILTER_NEAREST,
        mipmaps: false,
        ...options
    });
    textures.push(texture);
    return texture;
};

/**
 * @param {number} width - The width.
 * @param {number} height - The height.
 * @param {number} seed - A seed, giving each test different pixels.
 * @param {number} [depth] - The depth.
 * @returns {Uint8Array} Opaque RGBA pixels of a recognizable pattern.
 */
const pattern = (width, height, seed, depth = 1) => {
    const data = new Uint8Array(width * height * depth * 4);
    for (let i = 0; i < data.length; i += 4) {
        data[i] = (i * 7 + seed * 31) % 256;
        data[i + 1] = (i * 13 + seed * 17) % 256;
        data[i + 2] = (i * 3 + seed * 101) % 256;
        data[i + 3] = 255;
    }
    return data;
};

/**
 * @param {Uint8Array} pixels - RGBA pixels.
 * @param {number} width - The width.
 * @param {number} height - The height.
 * @returns {HTMLCanvasElement} A canvas holding the pixels.
 */
const toCanvas = (pixels, width, height) => {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const context = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    context.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
    return c;
};

/**
 * @param {Uint8Array|Uint16Array|Uint32Array|Float32Array} pixels - RGBA pixels.
 * @param {number} width - The width.
 * @param {number} x - The left edge of the region.
 * @param {number} y - The top edge of the region.
 * @param {number} w - The width of the region.
 * @param {number} h - The height of the region.
 * @returns {Uint8Array} The pixels of the region.
 */
const crop = (pixels, width, x, y, w, h) => {
    const out = new Uint8Array(w * h * 4);
    for (let row = 0; row < h; row++) {
        out.set(pixels.subarray(((y + row) * width + x) * 4, ((y + row) * width + x + w) * 4), row * w * 4);
    }
    return out;
};

/**
 * @param {Uint8Array|Uint16Array|Uint32Array|Float32Array} pixels - RGBA pixels.
 * @param {number} width - The width.
 * @param {number} height - The height.
 * @returns {Uint8Array} The pixels flipped vertically.
 */
const flip = (pixels, width, height) =>
    crop(pixels, width, 0, 0, width, height).map((v, i) => {
        const row = Math.floor(i / (width * 4));
        return pixels[(height - 1 - row) * width * 4 + (i % (width * 4))];
    });

/**
 * @param {ArrayLike<number>} expected - The expected values.
 * @param {ArrayLike<number>} actual - The values read back.
 * @param {number} [tolerance] - The allowed difference.
 * @returns {string|null} A description of the first difference, or null when they match.
 */
const compare = (expected, actual, tolerance = 0) => {
    if (expected.length !== actual.length) {
        return `length ${actual.length}, expected ${expected.length}`;
    }
    for (let i = 0; i < expected.length; i++) {
        if (Math.abs(expected[i] - actual[i]) > tolerance) {
            return `value ${actual[i]} at ${i}, expected ${expected[i]}`;
        }
    }
    return null;
};

/** @type {{ name: string, run: () => Promise<string|null> }[]} */
const tests = [];
const test = (name, run) => tests.push({ name, run });

test('2D: whole level', async () => {
    const t = createTexture({ width: 8, height: 4 });
    const data = pattern(8, 4, 1);
    t.write(data);
    return compare(data, await t.read({ immediate: true }));
});

test('2D: region', async () => {
    const t = createTexture({ width: 8, height: 4 });
    const base = pattern(8, 4, 2);
    const part = pattern(3, 2, 3);
    t.write(base);
    t.write(part, { x: 4, y: 1, width: 3, height: 2 });
    const expected = base.slice();
    for (let row = 0; row < 2; row++) {
        expected.set(part.subarray(row * 12, row * 12 + 12), ((1 + row) * 8 + 4) * 4);
    }
    return compare(expected, await t.read({ immediate: true }));
});

test('2D: mip level 1', async () => {
    const t = createTexture({ width: 8, height: 8, mipmaps: true });
    const data = pattern(4, 4, 4);
    t.write(pattern(8, 8, 5), { mipLevel: 0 });
    t.write(data, { mipLevel: 1 });
    return compare(data, await t.read({ mipLevel: 1, immediate: true }));
});

test('2D: mipmaps generated from level 0', async () => {
    const t = createTexture({ width: 8, height: 8, mipmaps: true });
    const color = new Uint8Array(8 * 8 * 4).map((v, i) => [40, 120, 200, 255][i % 4]);
    t.write(color);
    return compare(color.subarray(0, 2 * 2 * 4), await t.read({ mipLevel: 2, immediate: true }), 1);
});

test('cubemap: face 3, face 2 untouched', async () => {
    const t = createTexture({ width: 4, height: 4, cubemap: true });
    const zero = new Uint8Array(4 * 4 * 4);
    const data = pattern(4, 4, 6);
    t.write(zero, { face: 2 });
    t.write(data, { face: 3 });
    return (
        compare(data, await t.read({ face: 3, immediate: true })) ??
        compare(zero, await t.read({ face: 2, immediate: true }))
    );
});

test('cubemap: region of face 5', async () => {
    const t = createTexture({ width: 4, height: 4, cubemap: true });
    const base = pattern(4, 4, 7);
    const part = pattern(2, 2, 8);
    t.write(base, { face: 5 });
    t.write(part, { face: 5, x: 2, y: 2, width: 2, height: 2 });
    const read = await t.read({ face: 5, immediate: true });
    return compare(part, crop(read, 4, 2, 2, 2, 2)) ?? compare(crop(base, 4, 0, 0, 2, 2), crop(read, 4, 0, 0, 2, 2));
});

test('array: layer 2', async () => {
    const t = createTexture({ width: 4, height: 4, arrayLength: 4 });
    const data = pattern(4, 4, 9);
    t.write(data, { layer: 2 });
    return compare(data, await t.read({ layer: 2, immediate: true }));
});

test('volume: all slices, then slice 1', async () => {
    const t = createTexture({ width: 4, height: 4, depth: 3, volume: true });
    const all = pattern(4, 4, 10, 3);
    const slice = pattern(4, 4, 11);
    t.write(all);
    t.write(slice, { slice: 1 });
    const expected = all.slice();
    expected.set(slice, 4 * 4 * 4);
    return compare(expected, await t.read({ immediate: true }));
});

test('canvas: whole level', async () => {
    const t = createTexture({ width: 8, height: 4 });
    const data = pattern(8, 4, 12);
    t.write(toCanvas(data, 8, 4));
    return compare(data, await t.read({ immediate: true }));
});

test('canvas: crop', async () => {
    const t = createTexture({ width: 8, height: 4 });
    const data = pattern(10, 5, 13);
    t.write(toCanvas(data, 10, 5), { sourceX: 2, sourceY: 1 });
    return compare(crop(data, 10, 2, 1, 8, 4), await t.read({ immediate: true }));
});

test('canvas: region', async () => {
    const t = createTexture({ width: 8, height: 4 });
    const base = pattern(8, 4, 14);
    const part = pattern(4, 2, 15);
    t.write(base);
    t.write(toCanvas(part, 4, 2), { x: 2, y: 1, width: 4, height: 2 });
    return compare(part, crop(await t.read({ immediate: true }), 8, 2, 1, 4, 2));
});

test('canvas: flipY', async () => {
    const t = createTexture({ width: 8, height: 4 });
    const data = pattern(8, 4, 16);
    t.write(toCanvas(data, 8, 4), { flipY: true });
    return compare(flip(data, 8, 4), await t.read({ immediate: true }));
});

test('canvas: crop and flipY', async () => {
    const t = createTexture({ width: 8, height: 4 });
    const data = pattern(10, 6, 21);
    t.write(toCanvas(data, 10, 6), { sourceX: 2, sourceY: 2, flipY: true });
    const read = await t.read({ immediate: true });
    // the crop selects the part of the source, which is then flipped
    const cropThenFlip = flip(crop(data, 10, 2, 2, 8, 4), 8, 4);
    // the source is flipped, and the crop then selects from the flipped source
    const flipThenCrop = crop(flip(data, 10, 6), 10, 2, 2, 8, 4);
    if (!compare(cropThenFlip, read)) return null;
    return compare(flipThenCrop, read) ? 'matches neither order' : 'flips the source before the crop';
});

test('canvas: cubemap face 1', async () => {
    const t = createTexture({ width: 4, height: 4, cubemap: true });
    const data = pattern(4, 4, 17);
    t.write(toCanvas(data, 4, 4), { face: 1 });
    return compare(data, await t.read({ face: 1, immediate: true }));
});

test('canvas: array layer 1', async () => {
    const t = createTexture({ width: 4, height: 4, arrayLength: 2 });
    const data = pattern(4, 4, 18);
    t.write(toCanvas(data, 4, 4), { layer: 1 });
    return compare(data, await t.read({ layer: 1, immediate: true }));
});

test('canvas: array layer 1, flipY', async () => {
    const t = createTexture({ width: 4, height: 4, arrayLength: 2 });
    const data = pattern(4, 4, 19);
    t.write(toCanvas(data, 4, 4), { layer: 1, flipY: true });
    return compare(flip(data, 4, 4), await t.read({ layer: 1, immediate: true }));
});

test('canvas: premultiplyAlpha', async () => {
    const t = createTexture({ width: 2, height: 1 });
    const data = new Uint8Array([200, 100, 50, 128, 200, 100, 50, 128]);
    const source = toCanvas(data, 2, 1);
    t.write(source);
    const straight = await t.read({ immediate: true });
    t.write(source, { premultiplyAlpha: true });
    const premultiplied = await t.read({ immediate: true });
    return compare(data, straight, 3) ?? compare([100, 50, 25, 128, 100, 50, 25, 128], premultiplied, 3);
});

test('image bitmap: whole level', async () => {
    const t = createTexture({ width: 8, height: 4 });
    const data = pattern(8, 4, 20);
    t.write(await createImageBitmap(toCanvas(data, 8, 4)));
    return compare(data, await t.read({ immediate: true }));
});

test('image bitmap: straight alpha', async () => {
    const t = createTexture({ width: 2, height: 1 });
    const data = new Uint8Array([200, 100, 50, 128, 200, 100, 50, 128]);
    t.write(await createImageBitmap(toCanvas(data, 2, 1), { premultiplyAlpha: 'none' }));
    return compare(data, await t.read({ immediate: true }), 3);
});

test('image bitmap: premultiplied alpha', async () => {
    const t = createTexture({ width: 2, height: 1 });
    const data = new Uint8Array([200, 100, 50, 128, 200, 100, 50, 128]);
    const bitmap = await createImageBitmap(toCanvas(data, 2, 1), { premultiplyAlpha: 'premultiply' });
    t.write(bitmap, { premultiplyAlpha: true });
    return compare([100, 50, 25, 128, 100, 50, 25, 128], await t.read({ immediate: true }), 3);
});

test('region of a mip level generated by the levels option', async () => {
    const color = [40, 120, 200, 255];
    const levels = [new Uint8Array(8 * 8 * 4).map((v, i) => color[i % 4])];
    const t = createTexture({ width: 8, height: 8, mipmaps: true, levels });
    const pixel = new Uint8Array([255, 0, 0, 255]);
    t.write(pixel, { mipLevel: 1, x: 0, y: 0, width: 1, height: 1 });
    const read = await t.read({ mipLevel: 1, immediate: true });
    return compare(pixel, read.subarray(0, 4)) ?? compare(color, read.subarray(4, 8), 1);
});

// platform specific device properties, which the type of the device does not declare
const deviceProps = /** @type {any} */ (device);

if (deviceProps.extCompressedTextureS3TC) {
    test('compressed: first write, then a block', () => {
        const t = createTexture({ width: 8, height: 8, format: PIXELFORMAT_DXT1 });
        t.write(new Uint8Array(32));
        t.write(new Uint8Array(8), { mipLevel: 0, x: 4, y: 4, width: 4, height: 4 });
        // compressed textures cannot be read back, a failed write reports a GL error or throws
        return Promise.resolve(null);
    });

    test('compressed: first write of a block', () => {
        const t = createTexture({ width: 8, height: 8, format: PIXELFORMAT_DXT1 });
        t.write(new Uint8Array(8), { mipLevel: 0, x: 0, y: 0, width: 4, height: 4 });
        return Promise.resolve(null);
    });
}

test('mipmaps turned off keep mip level 0', async () => {
    const levels = [pattern(4, 4, 22), pattern(2, 2, 23), pattern(1, 1, 24)];
    const t = createTexture({ width: 4, height: 4, mipmaps: true, levels });
    t.mipmaps = false;
    return compare(levels[0], await t.read({ immediate: true }));
});

/**
 * @param {number} count - The number of pixels.
 * @param {number[]} rgba - The color.
 * @returns {Uint8Array} Pixels of the color.
 */
const solid = (count, rgba) => new Uint8Array(count * 4).map((v, i) => rgba[i % 4]);

test('generateMipmaps: a range of mip levels, the others untouched', async () => {
    const t = createTexture({ width: 8, height: 8, mipmaps: true });
    const red = [200, 40, 40, 255];
    const blue = [40, 40, 200, 255];
    t.write(solid(64, red), { mipLevel: 0 });
    t.write(solid(1, blue), { mipLevel: 3 });
    t.generateMipmaps({ baseMipLevel: 0, mipLevelCount: 2 });
    return (
        compare(solid(16, red), await t.read({ mipLevel: 1, immediate: true }), 1) ??
        compare(solid(4, red), await t.read({ mipLevel: 2, immediate: true }), 1) ??
        compare(solid(1, blue), await t.read({ mipLevel: 3, immediate: true }))
    );
});

test('generateMipmaps: from a mip level above 0', async () => {
    const t = createTexture({ width: 8, height: 8, mipmaps: true });
    const green = [40, 200, 40, 255];
    t.write(solid(64, [200, 40, 40, 255]));
    t.write(solid(16, green), { mipLevel: 1 });
    t.generateMipmaps({ baseMipLevel: 1 });
    return compare(solid(1, green), await t.read({ mipLevel: 3, immediate: true }), 1);
});

test('MIPMAPFILTER_NONE: a level-0 write keeps the written mip level 1', async () => {
    const t = createTexture({ width: 4, height: 4, mipmaps: true, mipmapFilter: MIPMAPFILTER_NONE });
    const green = solid(4, [40, 200, 40, 255]);
    t.write(green, { mipLevel: 1 });
    t.write(solid(16, [200, 40, 40, 255]));
    return compare(green, await t.read({ mipLevel: 1, immediate: true }));
});

test('Gaussian mipmaps of a texture with fewer mip levels than the full chain', async () => {
    const t = createTexture({
        width: 8,
        height: 8,
        mipmaps: true,
        numLevels: 2,
        mipmapFilter: MIPMAPFILTER_GAUSSIAN
    });
    const color = solid(64, [40, 120, 200, 255]);
    t.write(color);
    return compare(color.subarray(0, 16 * 4), await t.read({ mipLevel: 1, immediate: true }), 1);
});

test('generateMipmaps: a texture not written yet', () => {
    // nothing to generate from, and no GL error on WebGL, which creates its GL texture on first use
    createTexture({ width: 4, height: 4, mipmaps: true }).generateMipmaps();
    createTexture({ width: 4, height: 4, mipmaps: true, cubemap: true }).generateMipmaps({ face: 1 });
    createTexture({ width: 4, height: 4, mipmaps: true, arrayLength: 2 }).generateMipmaps();
    return Promise.resolve(null);
});

// last, as they lose the textures of the tests before them
if (typeof deviceProps.debugLoseContext === 'function') {
    test('content written back after a context loss', async () => {
        // a flipped canvas, mipmaps generated by a shader, a sparse mip chain, and mipmaps
        // generated over a written mip chain
        const flipped = createTexture({ width: 8, height: 4 });
        const data = pattern(8, 4, 26);
        flipped.write(toCanvas(data, 8, 4), { flipY: true });
        const gaussian = createTexture({ width: 8, height: 8, mipmaps: true, mipmapFilter: MIPMAPFILTER_GAUSSIAN });
        gaussian.write(pattern(8, 8, 27));

        // generated mipmaps with a later mip level written over them, which leaves mip level 1
        // to be generated again
        const sparse = createTexture({ width: 4, height: 4, mipmaps: true });
        const red = (count) => new Uint8Array(count * 4).map((v, i) => (i % 4 === 0 || i % 4 === 3 ? 255 : 0));
        sparse.write(red(16));
        sparse.write(new Uint8Array([0, 0, 255, 255]), { mipLevel: 2 });

        // a full mip chain written level by level, its mipmaps generated by a later write
        const regenerated = createTexture({ width: 4, height: 4, mipmaps: true });
        const blue = (count) => new Uint8Array(count * 4).map((v, i) => (i % 4 >= 2 ? 255 : 0));
        regenerated.write(blue(16), { mipLevel: 0 });
        regenerated.write(blue(4), { mipLevel: 1 });
        regenerated.write(blue(1), { mipLevel: 2 });
        regenerated.write(red(16));

        const restored = new Promise((resolve) => {
            device.once('devicerestored', resolve);
        });
        deviceProps.debugLoseContext(50);
        await restored;

        // the loss and restore simulated through WEBGL_lose_context leave a GL error pending, from
        // before the device restores its resources, so it is cleared and the read backs below
        // check the restored content
        for (let i = 0; i < 8 && deviceProps.gl?.getError(); i++);

        return (
            compare(flip(data, 8, 4), await flipped.read({ immediate: true })) ??
            compare(red(4), await sparse.read({ mipLevel: 1, immediate: true })) ??
            compare(red(4), await regenerated.read({ mipLevel: 1, immediate: true }))
        );
    });
}

if (deviceProps.extCompressedTextureS3TC && typeof deviceProps.debugLoseContext === 'function') {
    test('compressed: write again after a context loss', async () => {
        const t = createTexture({ width: 8, height: 8, format: PIXELFORMAT_DXT1 });
        t.write(new Uint8Array(32));
        const restored = new Promise((resolve) => {
            device.once('devicerestored', resolve);
        });
        deviceProps.debugLoseContext(50);
        await restored;
        t.write(new Uint8Array(32));
        return null;
    });
}

const run = async () => {
    const lines = [];
    let failed = 0;
    for (const { name, run } of tests) {
        let error;
        try {
            // the tests run one after another, each reading back what it wrote
            // eslint-disable-next-line no-await-in-loop
            error = await run();
        } catch (err) {
            error = `threw ${err.message ?? err}`;
        }
        // on WebGL, a write the browser rejects reports a GL error
        const glError = deviceProps.gl?.getError();
        if (!error && glError) {
            error = `GL error 0x${glError.toString(16)}`;
        }
        if (error) {
            failed++;
        }
        lines.push(`${error ? '✗' : '✓'} ${name}${error ? ` - ${error}` : ''}`);
    }
    const header = `${device.deviceType.toUpperCase()}: ${failed ? `${failed} FAILED` : 'ALL TESTS PASSED'} (${tests.length - failed}/${tests.length})`;
    overlay.textContent = `${header}\n\n${lines.join('\n')}`;
    console.log(overlay.textContent);
};

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;

const app = new AppBase(canvas);
app.init(createOptions);
app.start();

app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
app.setCanvasResolution(RESOLUTION_AUTO);

const resize = () => app.resizeCanvas();
window.addEventListener('resize', resize);
app.on('destroy', () => {
    window.removeEventListener('resize', resize);
    textures.forEach((t) => t.destroy());
});

setTimeout(run, 100);

export { app };
