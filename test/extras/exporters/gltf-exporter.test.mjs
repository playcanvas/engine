import { expect } from 'chai';
import { restore, stub } from 'sinon';

import { Color } from '../../../src/core/math/color.js';
import { GltfExporter } from '../../../src/extras/exporters/gltf-exporter.js';
import { Entity } from '../../../src/framework/entity.js';
import {
    KHR_materials_diffuse_transmission
} from '../../../src/framework/parsers/glb/extensions/khr-materials-diffuse-transmission.js';
import { GlbParser } from '../../../src/framework/parsers/glb-parser.js';
import { PIXELFORMAT_DXT1, PIXELFORMAT_RGBA8 } from '../../../src/platform/graphics/constants.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { StandardMaterial } from '../../../src/scene/materials/standard-material.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('GltfExporter', function () {

    afterEach(function () {
        restore();
    });

    const exportMaterial = (aoIntensity) => {
        const texture = { name: 'ao' };
        const material = new StandardMaterial();
        material.aoMap = texture;
        material.aoIntensity = aoIntensity;

        const json = {};
        const resources = {
            materials: [material],
            textures: [texture]
        };

        new GltfExporter().writeMaterials(resources, json);

        return json.materials[0];
    };

    it('exports occlusion texture strength', function () {
        const material = exportMaterial(0.5);

        expect(material.occlusionTexture.strength).to.equal(0.5);
    });

    it('exports zero occlusion texture strength', function () {
        const material = exportMaterial(0);

        expect(material.occlusionTexture.strength).to.equal(0);
    });

    it('omits the default occlusion texture strength', function () {
        const material = exportMaterial(1);

        expect(material.occlusionTexture).not.to.have.property('strength');
    });

    const writeMaterial = (material, textures = []) => {
        const json = {};
        new GltfExporter().writeMaterials({ materials: [material], textures }, json);
        return json;
    };

    // the material layers whose roughness is exported as the roughness of a glTF extension, with
    // the material properties that enable each layer
    const layers = [{
        extension: 'KHR_materials_clearcoat',
        enable: { clearCoat: 0.25 },
        roughness: 'clearCoatRoughness',
        factor: 'clearcoatRoughnessFactor',
        texture: 'clearcoatRoughnessTexture'
    }, {
        extension: 'KHR_materials_sheen',
        enable: { useSheen: true },
        roughness: 'sheenRoughness',
        factor: 'sheenRoughnessFactor',
        texture: 'sheenRoughnessTexture'
    }];

    const createMaterial = ({ enable, roughness }, value, fromGloss = false, map = null) => {
        const material = new StandardMaterial();
        Object.assign(material, enable);
        material[roughness] = value;
        material[`${roughness}FromGloss`] = fromGloss;
        material[`${roughness}Map`] = map;
        return material;
    };

    layers.forEach((layer) => {
        const { extension, roughness, factor, texture } = layer;

        describe(extension, function () {

            const exportExtension = (material, textures) => {
                return writeMaterial(material, textures).materials[0].extensions[extension];
            };

            it('exports the roughness as the roughness factor', function () {
                const data = exportExtension(createMaterial(layer, 0.3));

                expect(data[factor]).to.equal(0.3);
            });

            it('exports a roughness above 1 without a map as fully rough', function () {
                const data = exportExtension(createMaterial(layer, 1.5));

                expect(data[factor]).to.equal(1);
            });

            it('exports the roughness of a material reading gloss without a map', function () {
                // without a map the gloss source is 1, which is a roughness source of 0, so only
                // the range above 1 adds roughness
                expect(exportExtension(createMaterial(layer, 1.25, true))[factor]).to.be.closeTo(0.25, 1e-6);
                expect(exportExtension(createMaterial(layer, 0.5, true))).not.to.have.property(factor);
            });

            it('omits the default roughness of zero', function () {
                expect(exportExtension(createMaterial(layer, 0))).not.to.have.property(factor);
            });

            it('exports a roughness map as the roughness texture', function () {
                const warn = stub(console, 'warn');
                const map = { name: 'roughness' };
                const data = exportExtension(createMaterial(layer, 1, false, map), [map]);

                expect(data[texture]).to.deep.equal({ index: 0 });
                expect(warn.called).to.equal(false);
            });

            [['read as gloss', 1, true], ['with a roughness above 1', 1.5, false]].forEach(([name, value, fromGloss]) => {
                it(`warns that a roughness map ${name} is exported as the roughness texture unchanged`, function () {
                    const warn = stub(console, 'warn');
                    const map = { name: 'gloss' };
                    const data = exportExtension(createMaterial(layer, value, fromGloss, map), [map]);

                    expect(data[texture]).to.deep.equal({ index: 0 });
                    expect(warn.calledOnce).to.equal(true);
                    expect(warn.firstCall.args[0]).to.include(`${roughness}Map`);
                });
            });
        });
    });

    it('omits a black sheen, which disables the sheen layer', function () {
        const material = new StandardMaterial();
        material.useSheen = true;
        material.sheen.set(0, 0, 0);

        expect(writeMaterial(material).extensionsUsed ?? []).not.to.include('KHR_materials_sheen');
    });

    describe('round trip', function () {

        let app;

        beforeEach(function () {
            jsdomSetup();
            app = createApp();
        });

        afterEach(function () {
            app?.destroy();
            app = null;
            jsdomTeardown();
        });

        // exports the material and imports it back with the glTF parser
        const reimport = (material) => {
            const gltf = {
                asset: { version: '2.0' },
                scenes: [],
                nodes: [],
                ...writeMaterial(material)
            };
            const data = new TextEncoder().encode(JSON.stringify(gltf));

            return new Promise((resolve, reject) => {
                GlbParser.parse('material.gltf', '', data, app.graphicsDevice, app.assets, {}, [], (err, result) => {
                    if (err) {
                        reject(err);
                    } else {
                        resolve(result.materials[0]);
                    }
                });
            });
        };

        layers.forEach((layer) => {
            [0.2, 0.7, 1, 0].forEach((value) => {
                it(`reimports ${layer.extension} with a roughness of ${value} as the same roughness`, async function () {
                    const reimported = await reimport(createMaterial(layer, value));

                    expect(reimported).to.include(layer.enable);
                    expect(reimported[layer.roughness]).to.be.closeTo(value, 1e-6);
                    expect(reimported[`${layer.roughness}FromGloss`]).to.equal(false);
                });
            });
        });

        // the sheen color the material renders with, which is black when the sheen layer is off
        const sheenOf = material => (material.useSheen ? material.sheen : Color.BLACK);

        [['black', [0, 0, 0]], ['white', [1, 1, 1]], ['colored', [0.5, 0.25, 1]]].forEach(([name, [r, g, b]]) => {
            it(`reimports a ${name} sheen with the default roughness as the same sheen color`, async function () {
                const material = new StandardMaterial();
                material.useSheen = true;
                material.sheen.set(r, g, b);

                const expected = sheenOf(material);
                const actual = sheenOf(await reimport(material));

                expect(actual.r).to.be.closeTo(expected.r, 1e-6);
                expect(actual.g).to.be.closeTo(expected.g, 1e-6);
                expect(actual.b).to.be.closeTo(expected.b, 1e-6);
            });
        });
    });

    describe('KHR_materials_diffuse_transmission', function () {

        const exportTransmission = (setup) => {
            const material = new StandardMaterial();
            setup(material);

            const json = {};
            const maps = [material.diffuseTransmissionMap, material.diffuseTransmissionColorMap];
            const textures = maps.filter(Boolean);
            new GltfExporter().writeMaterials({ materials: [material], textures }, json);

            return { json, textures };
        };

        it('exports the transmission, its linear color and its textures', function () {
            const { json } = exportTransmission((material) => {
                material.diffuseTransmission = 0.25;
                material.diffuseTransmissionColor = new Color(1, 0.5, 0.25);
                material.diffuseTransmissionMap = { name: 'transmission' };
                material.diffuseTransmissionMapChannel = 'a';
                material.diffuseTransmissionColorMap = { name: 'transmission color' };
                material.diffuseTransmissionColorMapUv = 1;
            });

            const extension = json.materials[0].extensions.KHR_materials_diffuse_transmission;
            expect(extension.diffuseTransmissionFactor).to.equal(0.25);
            const { r, g, b } = new Color(1, 0.5, 0.25).linear();
            expect(extension.diffuseTransmissionColorFactor).to.deep.equal([r, g, b]);
            expect(extension.diffuseTransmissionTexture).to.deep.equal({ index: 0 });
            const colorTexture = extension.diffuseTransmissionColorTexture;
            expect(colorTexture).to.deep.equal({ index: 1, texCoord: 1 });
            expect(json.extensionsUsed).to.include('KHR_materials_diffuse_transmission');
        });

        it('omits the default color', function () {
            const { json } = exportTransmission((material) => {
                material.diffuseTransmission = 1;
            });

            const extension = json.materials[0].extensions.KHR_materials_diffuse_transmission;
            expect(extension).to.deep.equal({ diffuseTransmissionFactor: 1 });
        });

        it('omits the extension when the material transmits no light', function () {
            const { json } = exportTransmission((material) => {
                material.diffuseTransmissionColor = new Color(1, 0, 0);
            });

            const extensions = json.materials[0].extensions ?? {};
            expect(extensions).not.to.have.property('KHR_materials_diffuse_transmission');
            expect(json.extensionsUsed ?? []).not.to.include('KHR_materials_diffuse_transmission');
        });

        describe('the channel of the transmission map', function () {

            let app;

            beforeEach(function () {
                jsdomSetup();
                app = createApp();
            });

            afterEach(function () {
                app.destroy();
                jsdomTeardown();
            });

            // the resources of an export of a box rendered with the material
            const collect = (exporter, material) => {
                const entity = new Entity('box', app);
                entity.addComponent('render', { type: 'box', material });
                return exporter.collectResources(entity);
            };

            const transmissive = (texture) => {
                const material = new StandardMaterial();
                material.diffuseTransmission = 1;
                material.diffuseTransmissionMap = texture;
                return material;
            };

            it('exports a map read from another channel as a copy, not the texture', function () {
                const exporter = new GltfExporter();
                const texture = { name: 'transmission' };
                const material = transmissive(texture);
                material.diffuseMap = texture;
                const resources = collect(exporter, material);

                // glTF reads the transmission from alpha, the material from green by default
                const json = {};
                exporter.writeMaterials(resources, json);
                const extension = json.materials[0].extensions.KHR_materials_diffuse_transmission;
                const copy = resources.textures[extension.diffuseTransmissionTexture.index];
                expect(copy).to.not.equal(texture);
                expect(copy).to.include({ texture, source: 'g', target: 'a' });

                const baseColorTexture = json.materials[0].pbrMetallicRoughness.baseColorTexture;
                expect(resources.textures[baseColorTexture.index]).to.equal(texture);
            });

            it('exports a map read from alpha as it is', function () {
                const exporter = new GltfExporter();
                const texture = { name: 'transmission' };
                const material = transmissive(texture);
                material.diffuseTransmissionMapChannel = 'a';
                const resources = collect(exporter, material);

                expect(resources.textures).to.deep.equal([texture]);
            });

            it('moves the sampled channel into alpha, before a canvas holds it', async function () {
                const exporter = new GltfExporter();
                const material = transmissive({ name: 'transmission', width: 3, height: 1 });
                const resources = collect(exporter, material);

                // An opaque black texel transmits nothing, and a green one with zero alpha
                // everything - a canvas would have lost its green, as it premultiplies by alpha.
                // The texture is sampled into a linear target, which decodes sRGB.
                const read = [];
                exporter.readTexturePixels = (texture, width, height, format) => {
                    read.push({ width, height, format });
                    const texels = [0, 0, 0, 255, 0, 255, 0, 0, 0, 55, 0, 255];
                    return Promise.resolve(new Uint8Array(texels));
                };
                exporter.pixelsToCanvas = (pixels, width, height) => ({ pixels, width, height });
                const canvases = exporter.convertTextures(resources.textures, {});
                const [converted] = await Promise.all(canvases);

                expect(read).to.deep.equal([{ width: 3, height: 1, format: PIXELFORMAT_RGBA8 }]);
                const moved = [0, 0, 0, 0, 0, 255, 0, 255, 0, 55, 0, 55];
                expect(Array.from(converted.pixels)).to.deep.equal(moved);
            });
        });

        it('exports what the importer reads back', function () {
            const { json, textures } = exportTransmission((material) => {
                material.diffuseTransmission = 0.75;
                material.diffuseTransmissionColor = new Color(0.2, 0.4, 0.6);
            });

            const imported = new StandardMaterial();
            const extension = json.materials[0].extensions.KHR_materials_diffuse_transmission;
            KHR_materials_diffuse_transmission.apply(extension, imported, textures);
            expect(imported.diffuseTransmission).to.equal(0.75);
            expect(imported.diffuseTransmissionColor.r).to.be.closeTo(0.2, 1e-6);
            expect(imported.diffuseTransmissionColor.g).to.be.closeTo(0.4, 1e-6);
            expect(imported.diffuseTransmissionColor.b).to.be.closeTo(0.6, 1e-6);
        });
    });
    describe('images', function () {

        let app;
        let fetch;
        let hadImageBitmap;

        beforeEach(function () {
            jsdomSetup();
            app = createApp();
            fetch = globalThis.fetch;

            // Node has no ImageBitmap, the image a texture asset is loaded with
            hadImageBitmap = typeof globalThis.ImageBitmap !== 'undefined';
            if (!hadImageBitmap) {
                globalThis.ImageBitmap = class {};
            }
        });

        afterEach(function () {
            globalThis.fetch = fetch;
            if (!hadImageBitmap) {
                delete globalThis.ImageBitmap;
            }
            app.destroy();
            jsdomTeardown();
        });

        // the header of a PNG file: the signature and the IHDR chunk with the size
        const png = (width, height) => [
            0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
            0, 0, width >> 8, width & 255, 0, 0, height >> 8, height & 255, 8, 6, 0, 0, 0
        ];

        // the header of a JPEG file: the start of image, an APP0 segment, and the start of frame
        // with the size
        const jpeg = (width, height) => [
            0xFF, 0xD8, 0xFF, 0xE0, 0, 4, 0, 0,
            0xFF, 0xC0, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255, 3
        ];

        const WEBP = [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50];

        // a fetch serving files by URL, recording the URLs requested
        const serve = (files) => {
            const requested = [];
            globalThis.fetch = (url) => {
                requested.push(url);
                const bytes = files[url];
                return Promise.resolve({
                    ok: !!bytes,
                    arrayBuffer: () => Promise.resolve(new Uint8Array(bytes ?? []).buffer)
                });
            };
            return requested;
        };

        // a root entity of an application holding the assets
        const rootOf = assets => ({ _app: { assets: { filter: callback => assets.filter(callback) } } });

        // a texture asset of a file, whose texture holds the image it was loaded with
        const createTextureAsset = (url, width = 4, height = 4) => {
            const texture = new Texture(app.graphicsDevice, { width, height, mipmaps: false });
            const image = new globalThis.ImageBitmap();
            texture.getSource = () => image;
            const asset = { type: 'texture', resource: texture, getFileUrl: () => url };
            return { texture, asset };
        };

        it('embeds the original PNG or JPEG file of a texture asset', async function () {
            const a = createTextureAsset('a.png', 4, 2);
            const b = createTextureAsset('b.jpg', 4, 2);
            const requested = serve({ 'a.png': png(4, 2), 'b.jpg': jpeg(4, 2) });
            const exporter = new GltfExporter();
            const encoded = stub(exporter, 'textureToCanvas').resolves(undefined);

            const images = await Promise.all(exporter.convertTextures([a.texture, b.texture], {}, rootOf([a.asset, b.asset])));
            expect(images.map(image => image.mimeType)).to.deep.equal(['image/png', 'image/jpeg']);
            expect(Array.from(new Uint8Array(images[0].data))).to.deep.equal(png(4, 2));
            expect(requested).to.deep.equal(['a.png', 'b.jpg']);
            expect(encoded.called).to.be.false;
        });

        it('encodes a texture without an original PNG or JPEG file it can embed', async function () {
            const webp = createTextureAsset('c.webp');
            const missing = createTextureAsset('missing.png');
            const large = createTextureAsset('large.png', 64, 64);
            const unregistered = createTextureAsset('d.png');

            // a texture downsampled when loaded, which holds a canvas, and one written with other
            // data since it was loaded
            const downsampled = createTextureAsset('e.jpg');
            downsampled.texture.getSource = () => document.createElement('canvas');
            const written = createTextureAsset('f.png');
            written.texture.getSource = () => new Uint8Array(4 * 4 * 4);

            serve({ 'c.webp': WEBP, 'large.png': png(64, 64), 'd.png': png(4, 4), 'e.jpg': jpeg(8, 8), 'f.png': png(4, 4) });
            const exporter = new GltfExporter();
            const canvas = { name: 'canvas' };
            const encoded = stub(exporter, 'textureToCanvas').resolves(canvas);

            const all = [webp, missing, large, unregistered, downsampled, written];
            const registered = all.filter(entry => entry !== unregistered).map(entry => entry.asset);
            const images = await Promise.all(exporter.convertTextures(all.map(entry => entry.texture), { maxTextureSize: 32 }, rootOf(registered)));
            expect(images).to.deep.equal(all.map(() => canvas));
            expect(encoded.callCount).to.equal(all.length);
        });

        it('writes an original file as it is, with its type', async function () {
            const exporter = new GltfExporter();
            const texture = { minFilter: 1, magFilter: 1, addressU: 0, addressV: 0 };
            const resources = { textures: [texture], buffers: [], bufferViewMap: new Map(), compressibleTexture: new Set() };
            const json = { images: [], samplers: [], textures: [], bufferViews: [] };
            const file = jpeg(4, 4);
            await exporter.writeTextures(resources, [{ data: new Uint8Array(file).buffer, mimeType: 'image/jpeg' }], json, {});
            expect(json.images[0].mimeType).to.equal('image/jpeg');
            expect(Array.from(new Uint8Array(resources.buffers[0])).slice(0, file.length)).to.deep.equal(file);
        });

        it('reads back the pixels of an 8-bit RGBA texture without a source image as they are', async function () {
            const texture = new Texture(app.graphicsDevice, { width: 2, height: 1, mipmaps: false, keepCpuCopy: false });
            const exporter = new GltfExporter();
            const pixels = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
            const read = stub(texture, 'read').resolves(pixels);
            const rendered = stub(exporter, 'readTexturePixels');
            exporter.pixelsToCanvas = (data, width, height) => ({ data, width, height });

            const canvas = await exporter.textureToCanvas(texture, {});
            expect(read.calledOnce).to.be.true;
            expect(rendered.called).to.be.false;
            expect(Array.from(canvas.data)).to.deep.equal(Array.from(pixels));
            texture.destroy();
        });

        it('renders a compressed or resized texture to read back its pixels', async function () {
            const compressed = new Texture(app.graphicsDevice, { width: 4, height: 4, format: PIXELFORMAT_DXT1, mipmaps: false });
            const large = new Texture(app.graphicsDevice, { width: 64, height: 64, mipmaps: false, keepCpuCopy: false });
            const exporter = new GltfExporter();
            const rendered = stub(exporter, 'readTexturePixels').callsFake((texture, width, height) => {
                return Promise.resolve(new Uint8Array(width * height * 4));
            });
            exporter.pixelsToCanvas = (data, width, height) => ({ width, height });

            await exporter.textureToCanvas(compressed, {});
            const resized = await exporter.textureToCanvas(large, { maxTextureSize: 32 });
            expect(rendered.callCount).to.equal(2);
            expect([resized.width, resized.height]).to.deep.equal([32, 32]);
            compressed.destroy();
            large.destroy();
        });
    });
});
