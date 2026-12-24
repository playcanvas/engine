import { expect } from 'chai';
import { restore, stub } from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { Asset } from '../../../src/framework/asset/asset.js';
import { DdsParser } from '../../../src/framework/parsers/texture/dds.js';
import {
    PIXELFORMAT_RGBA8, TEXTUREPROJECTION_EQUIRECT, TEXTURETYPE_DEFAULT, TEXTURETYPE_RGBM,
    TEXTURETYPE_RGBP
} from '../../../src/platform/graphics/constants.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('CubemapHandler', function () {

    let app;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();

        // images can't be decoded here, so the image parser skips the decode and creates the
        // texture it would create for a PNG or JPG image, with its pixels
        const imgParser = app.loader.getHandler('texture').imgParser;
        imgParser.load = (url, callback) => callback(null, {});
        imgParser.open = (url, data, device, textureOptions) => new Texture(device, {
            width: 4,
            height: 4,
            format: PIXELFORMAT_RGBA8,
            levels: [new Uint8Array(4 * 4 * 4)],
            ...textureOptions
        });
    });

    afterEach(function () {
        restore();
        app?.destroy();
        app = null;
        jsdomTeardown();
    });

    const faceUrls = ['posx.png', 'negx.png', 'posy.png', 'negy.png', 'posz.png', 'negz.png'];

    // loads a cubemap asset, resolving with it once it is loaded
    const loadCubemap = (file, data) => new Promise((resolve, reject) => {
        const asset = new Asset('sky', 'cubemap', file, data);
        asset.loadFaces = true;
        asset.ready(resolve);
        asset.once('error', err => reject(new Error(err)));
        app.assets.add(asset);
        app.assets.load(asset);
    });

    describe('faces given as urls', function () {

        it('are sRGB color textures', async function () {
            const cubemap = await loadCubemap(null, { textures: faceUrls });

            expect(cubemap.resource.type).to.equal(TEXTURETYPE_DEFAULT);
            expect(cubemap.resource.srgb).to.be.true;
        });

        for (const data of [{ rgbm: false }, { type: TEXTURETYPE_DEFAULT }]) {
            it(`are sRGB when the cubemap specifies the default type with ${JSON.stringify(data)}`, async function () {
                const cubemap = await loadCubemap(null, { textures: faceUrls, ...data });

                expect(cubemap.resource.type).to.equal(TEXTURETYPE_DEFAULT);
                expect(cubemap.resource.srgb).to.be.true;
            });
        }

        const encodings = [
            [{ rgbm: true }, TEXTURETYPE_RGBM],
            [{ type: TEXTURETYPE_RGBM }, TEXTURETYPE_RGBM],
            [{ type: TEXTURETYPE_RGBP }, TEXTURETYPE_RGBP]
        ];
        for (const [data, type] of encodings) {
            it(`are linear when the cubemap specifies an encoding with ${JSON.stringify(data)}`, async function () {
                const cubemap = await loadCubemap(null, { textures: faceUrls, ...data });

                expect(cubemap.resource.type).to.equal(type);
                expect(cubemap.resource.srgb).to.be.false;
            });
        }
    });

    it('loads a prefiltered url as an rgbp env atlas', async function () {
        const cubemap = await loadCubemap({ url: 'sky.png', filename: 'sky.png' }, { textures: faceUrls });
        const envAtlas = cubemap.resources[1];

        expect(envAtlas.type).to.equal(TEXTURETYPE_RGBP);
        expect(envAtlas.srgb).to.be.false;
        expect(envAtlas.mipmaps).to.be.false;

        // the faces are not affected by the env atlas state
        expect(cubemap.resource.type).to.equal(TEXTURETYPE_DEFAULT);
        expect(cubemap.resource.srgb).to.be.true;
    });

    // sets the file of a loaded cubemap asset, resolving once the asset has reloaded
    const setFile = (asset, file) => new Promise((resolve) => {
        asset.once('load', resolve);
        asset.file = file;
    });

    it('reports a face texture without the CPU copy the cubemap is built from', async function () {
        const errorOnce = stub(Debug, 'errorOnce');
        const imgParser = app.loader.getHandler('texture').imgParser;
        const open = imgParser.open;
        imgParser.open = (url, data, device, textureOptions) => {
            const texture = open(url, data, device, textureOptions);
            texture.keepCpuCopy = false;
            return texture;
        };
        await loadCubemap(null, { textures: faceUrls });
        expect(errorOnce.calledWithMatch(/is built from the CPU copy of its face textures/)).to.be.true;
    });

    it('keeps valid faces when the file is removed and set back', async function () {
        const file = { url: 'sky.png', filename: 'sky.png', hash: 'abc' };
        const cubemap = await loadCubemap(file, { textures: faceUrls });

        await setFile(cubemap, null);
        await setFile(cubemap, file);

        expect(cubemap.resource.device).to.exist;
    });

    describe('legacy prefiltered cubemap data', function () {

        const file = { url: 'sky.dds', filename: 'sky.dds' };

        beforeEach(function () {
            // the dds parser creates the prefiltered cubemap data: a cubemap holding the
            // prefiltered cubemaps of 128 to 4 pixels as its mipmaps
            const ddsParser = app.loader.getHandler('texture').parsers.find(p => p instanceof DdsParser);
            ddsParser.load = (url, callback) => callback(null, {});
            ddsParser.open = (url, data, device, textureOptions) => {
                const levels = [];
                for (let size = 128; size >= 4; size >>= 1) {
                    levels.push([0, 1, 2, 3, 4, 5].map(() => new Uint8Array(size * size * 4)));
                }
                return new Texture(device, {
                    cubemap: true,
                    width: 128,
                    height: 128,
                    format: PIXELFORMAT_RGBA8,
                    levels,
                    ...textureOptions
                });
            };
        });

        // counts the draw calls made while the device is restored
        const countRestoreDraws = () => {
            const device = app.graphicsDevice;
            const draw = device.draw;
            let draws = 0;
            device.draw = function (...args) {
                draws++;
                return draw.apply(this, args);
            };
            device.fire('devicerestored');
            device.draw = draw;
            return draws;
        };

        it('is converted to an env atlas', async function () {
            const cubemap = await loadCubemap(file, { textures: faceUrls, type: TEXTURETYPE_RGBM });
            const envAtlas = cubemap.resources[1];

            expect(cubemap.resources).to.have.lengthOf(2);
            expect(envAtlas.cubemap).to.be.false;
            expect(envAtlas.width).to.equal(512);
            expect(envAtlas.height).to.equal(512);
            expect(envAtlas.projection).to.equal(TEXTUREPROJECTION_EQUIRECT);
            expect(envAtlas.type).to.equal(TEXTURETYPE_RGBM);
            expect(envAtlas.mipmaps).to.be.false;
        });

        it('renders the env atlas again when the device is restored', async function () {
            await loadCubemap(file, { textures: faceUrls, type: TEXTURETYPE_RGBM });

            expect(countRestoreDraws()).to.be.above(0);
        });

        it('does not render the env atlas once the cubemap asset is unloaded', async function () {
            const cubemap = await loadCubemap(file, { textures: faceUrls, type: TEXTURETYPE_RGBM });
            const envAtlas = cubemap.resources[1];
            cubemap.unload();

            expect(envAtlas.device).to.be.null;
            expect(countRestoreDraws()).to.equal(0);
        });
    });
});
