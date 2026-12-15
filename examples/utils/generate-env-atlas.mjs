/**
 * Generates an environment atlas from an equirectangular HDR image, the way the engine's
 * `EnvLighting` builds one at runtime, and saves it as an RGBP encoded PNG. Load the PNG as a
 * texture asset with `{ type: TEXTURETYPE_RGBP, mipmaps: false }` and set it as the scene's
 * `envAtlas`.
 *
 * The engine runs in headless Chrome, served from the engine's `src` folder, so the atlas matches
 * what the engine of this checkout would build.
 *
 * Run from the examples folder: `node utils/generate-env-atlas.mjs <input.hdr> <output.png>`
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import { launch } from 'puppeteer';
import sharp from 'sharp';

const [input, output] = process.argv.slice(2);
if (!input || !output) {
    console.error('usage: node utils/generate-env-atlas.mjs <input.hdr> <output.png>');
    process.exit(1);
}

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const SIZE = 512;

const MIME = {
    '.js': 'text/javascript',
    '.mjs': 'text/javascript',
    '.html': 'text/html',
    '.hdr': 'application/octet-stream'
};

const PAGE = `<!DOCTYPE html>
<html><body>
<script type="importmap">{ "imports": { "fflate": "/node_modules/fflate/esm/browser.js" } }</script>
<script type="module">
import * as pc from '/src/index.js';

window.generate = async (url, size) => {
    const canvas = document.createElement('canvas');
    const device = await pc.createGraphicsDevice(canvas, { deviceTypes: ['webgl2'] });
    const app = new pc.AppBase(canvas);
    const options = new pc.AppOptions();
    options.graphicsDevice = device;
    options.resourceHandlers = [pc.TextureHandler];
    app.init(options);

    const asset = new pc.Asset('source', 'texture', { url }, { mipmaps: false });
    app.assets.add(asset);
    await new Promise((resolve, reject) => {
        asset.ready(resolve);
        asset.once('error', reject);
        app.assets.load(asset);
    });

    const lighting = pc.EnvLighting.generateLightingSource(asset.resource);
    const atlas = new pc.Texture(device, {
        name: 'envAtlas',
        width: size,
        height: size,
        format: pc.PIXELFORMAT_RGBA8,
        type: pc.TEXTURETYPE_RGBP,
        projection: pc.TEXTUREPROJECTION_EQUIRECT,
        mipmaps: false,
        addressU: pc.ADDRESS_CLAMP_TO_EDGE,
        addressV: pc.ADDRESS_CLAMP_TO_EDGE
    });
    pc.EnvLighting.generateAtlas(lighting, { target: atlas });
    const data = await atlas.read(0, 0, size, size, { immediate: true });

    let binary = '';
    for (let i = 0; i < data.length; i += 0x8000) {
        binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
    }
    return btoa(binary);
};
window.ready = true;
</script></body></html>`;

const server = http.createServer((req, res) => {
    const url = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (url === '/') {
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end(PAGE);
        return;
    }
    const file = url === '/source.hdr' ? path.resolve(input) : path.join(ROOT, url);
    if (!file.startsWith(ROOT) && file !== path.resolve(input)) {
        res.writeHead(403);
        res.end();
        return;
    }
    fs.readFile(file, (err, data) => {
        if (err) {
            res.writeHead(404);
            res.end();
            return;
        }
        res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' });
        res.end(data);
    });
});
await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
});
const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());

const browser = await launch({ headless: true, args: ['--use-angle=metal', '--enable-unsafe-swiftshader'] });
try {
    const page = await browser.newPage();
    page.on('pageerror', ({ message }) => console.error(`[page error] ${message}`));
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.waitForFunction('window.ready === true');
    const base64 = await page.evaluate((url, size) => window.generate(url, size), '/source.hdr', SIZE);

    const raw = Buffer.from(base64, 'base64');
    await sharp(raw, { raw: { width: SIZE, height: SIZE, channels: 4 } })
    .png({ compressionLevel: 9 })
    .toFile(output);
    console.log(`wrote ${output}`);
} finally {
    await browser.close();
    server.close();
}
