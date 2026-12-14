import { expect } from 'chai';
import { restore, stub } from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { Color } from '../../../src/core/math/color.js';
import { Asset } from '../../../src/framework/asset/asset.js';
import { ResourceHandler } from '../../../src/framework/handlers/handler.js';
import { khrDracoMeshCompression } from '../../../src/framework/parsers/glb/extensions/khr-draco-mesh-compression.js';
import {
    KHR_materials_diffuse_transmission
} from '../../../src/framework/parsers/glb/extensions/khr-materials-diffuse-transmission.js';
import { getTextureSource } from '../../../src/framework/parsers/glb/extensions/texture-source.js';
import { GlbParser } from '../../../src/framework/parsers/glb-parser.js';
import { BasisParser } from '../../../src/framework/parsers/texture/basis.js';
import { Ktx2Parser } from '../../../src/framework/parsers/texture/ktx2.js';
import {
    ADDRESS_CLAMP_TO_EDGE, ADDRESS_REPEAT, FILTER_LINEAR_MIPMAP_LINEAR, FILTER_NEAREST, SEMANTIC_COLOR
} from '../../../src/platform/graphics/constants.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { StandardMaterial } from '../../../src/scene/materials/standard-material.js';
import { Mesh } from '../../../src/scene/mesh.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('GlbParser', function () {

    let app;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
    });

    afterEach(function () {
        restore();
        app?.destroy();
        app = null;
        jsdomTeardown();
    });

    const parseMaterial = (occlusionTexture, extensions) => {
        const gltf = {
            asset: { version: '2.0' },
            scenes: [],
            nodes: [],
            materials: [{ occlusionTexture, extensions }]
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

    it('imports occlusion texture strength', async function () {
        const material = await parseMaterial({ index: 0, strength: 0.5 });

        expect(material.aoIntensity).to.equal(0.5);
    });

    it('imports zero occlusion texture strength', async function () {
        const material = await parseMaterial({ index: 0, strength: 0 });

        expect(material.aoIntensity).to.equal(0);
    });

    it('uses the default occlusion texture strength when omitted', async function () {
        const material = await parseMaterial({ index: 0 });

        expect(material.aoIntensity).to.equal(1);
    });

    it('uses the asset registry application for cameras and lights', async function () {
        const gltf = {
            asset: { version: '2.0' },
            scene: 0,
            scenes: [{ nodes: [0, 1] }],
            nodes: [
                { name: 'CameraNode', camera: 0 },
                {
                    name: 'LightNode',
                    extensions: {
                        KHR_lights_punctual: { light: 0 }
                    }
                }
            ],
            cameras: [{
                name: 'Camera',
                type: 'perspective',
                perspective: {
                    yfov: Math.PI / 4,
                    znear: 0.1,
                    zfar: 1000
                }
            }],
            extensions: {
                KHR_lights_punctual: {
                    lights: [{ type: 'point' }]
                }
            }
        };
        const data = new TextEncoder().encode(JSON.stringify(gltf));
        const app2 = createApp();

        try {
            const result = await new Promise((resolve, reject) => {
                GlbParser.parse('components.gltf', '', data, app.graphicsDevice, app.assets, {}, [], (err, result) => {
                    if (err) reject(err);
                    else resolve(result);
                });
            });

            const cameraEntity = result.cameras.get(result.gltf.nodes[0]);
            const lightEntity = result.lights.get(result.gltf.nodes[1]);

            expect(cameraEntity._app).to.equal(app);
            expect(cameraEntity.camera.system).to.equal(app.systems.camera);
            expect(lightEntity._app).to.equal(app);
            expect(lightEntity.light.system).to.equal(app.systems.light);
        } finally {
            app2.destroy();
        }
    });

    describe('KHR_materials_diffuse_transmission', function () {

        const parseExtension = (extension) => {
            return parseMaterial(undefined, { KHR_materials_diffuse_transmission: extension });
        };

        it('imports the transmission and its color, which is converted to sRGB', async function () {
            const material = await parseExtension({
                diffuseTransmissionFactor: 0.25,
                diffuseTransmissionColorFactor: [1, 0.5, 0.25]
            });

            expect(material.diffuseTransmission).to.equal(0.25);
            const expected = new Color(1, 0.5, 0.25).gamma();
            expect(material.diffuseTransmissionColor.r).to.be.closeTo(expected.r, 1e-6);
            expect(material.diffuseTransmissionColor.g).to.be.closeTo(expected.g, 1e-6);
            expect(material.diffuseTransmissionColor.b).to.be.closeTo(expected.b, 1e-6);
        });

        it('uses the defaults of the extension for the values it omits', async function () {
            const material = await parseExtension({});

            expect(material.diffuseTransmission).to.equal(0);
            expect(material.diffuseTransmissionColor.equals(Color.WHITE)).to.equal(true);
        });

        it('reads the transmission from the alpha channel of its texture', function () {
            const material = new StandardMaterial();
            const textures = [new Texture(app.graphicsDevice), new Texture(app.graphicsDevice)];
            KHR_materials_diffuse_transmission.apply({
                diffuseTransmissionFactor: 1,
                diffuseTransmissionTexture: { index: 0, texCoord: 1 },
                diffuseTransmissionColorTexture: {
                    index: 1,
                    extensions: { KHR_texture_transform: { scale: [2, 3] } }
                }
            }, material, textures);

            expect(material.diffuseTransmissionMap).to.equal(textures[0]);
            expect(material.diffuseTransmissionMapChannel).to.equal('a');
            expect(material.diffuseTransmissionMapUv).to.equal(1);
            expect(material.diffuseTransmissionColorMap).to.equal(textures[1]);
            expect(material.diffuseTransmissionColorMapChannel).to.equal('rgb');
            expect(material.diffuseTransmissionColorMapTiling.x).to.equal(2);
            expect(material.diffuseTransmissionColorMapTiling.y).to.equal(3);
        });

        it('loads only the color texture as sRGB', function () {
            const colorTexture = { index: 1 };
            expect(KHR_materials_diffuse_transmission.getColorTextures({
                diffuseTransmissionTexture: { index: 0 },
                diffuseTransmissionColorTexture: colorTexture
            })).to.deep.equal([colorTexture]);
            expect(KHR_materials_diffuse_transmission.getColorTextures({
                diffuseTransmissionTexture: { index: 0 }
            })).to.deep.equal([]);
        });
    });

    describe('KHR_materials_sheen', function () {

        const parseExtension = (extension) => {
            return parseMaterial(undefined, { KHR_materials_sheen: extension });
        };

        it('imports the sheen color factor in gamma space', async function () {
            const material = await parseExtension({ sheenColorFactor: [0.5, 0.25, 1] });

            expect(material.useSheen).to.equal(true);
            expect(material.sheen).to.deep.equal(new Color(0.5, 0.25, 1).gamma());
        });

        it('defaults the sheen color to black when the sheen color factor is omitted', async function () {
            const material = await parseExtension({ sheenRoughnessFactor: 0.5 });

            expect(material.useSheen).to.equal(true);
            expect(material.sheen).to.deep.equal(new Color(0, 0, 0));
        });

        it('defaults the sheen color to black when only a sheen color texture is given', async function () {
            const material = await parseExtension({ sheenColorTexture: { index: 0 } });

            // the factor multiplies the texture, so the texture alone gives no sheen
            expect(material.sheen).to.deep.equal(new Color(0, 0, 0));
        });
    });

    describe('roughness', function () {

        it('imports the roughness factors as roughness', async function () {
            const material = await parseMaterial(undefined, {
                KHR_materials_clearcoat: { clearcoatFactor: 1, clearcoatRoughnessFactor: 0.25 },
                KHR_materials_sheen: { sheenRoughnessFactor: 0.75 }
            });

            expect(material.roughness).to.equal(1);
            expect(material.roughnessFromGloss).to.equal(false);
            expect(material.clearCoatRoughness).to.equal(0.25);
            expect(material.clearCoatRoughnessFromGloss).to.equal(false);
            expect(material.sheenRoughness).to.equal(0.75);
            expect(material.sheenRoughnessFromGloss).to.equal(false);
        });

        it('imports the glossiness of KHR_materials_pbrSpecularGlossiness as roughness', async function () {
            const material = await parseMaterial(undefined, {
                KHR_materials_pbrSpecularGlossiness: { glossinessFactor: 0.8 }
            });

            expect(material.roughness).to.be.closeTo(0.2, 1e-6);
            expect(material.roughnessFromGloss).to.equal(false);
        });
    });

    describe('textures sharing an image', function () {

        // glTF sampler values
        const NEAREST = 9728;
        const CLAMP_TO_EDGE = 33071;

        /**
         * Parses a glTF with a single image and the given samplers and textures. The image is
         * supplied by the image processAsync option as a ready texture asset, so no image decoding
         * is needed.
         *
         * @param {object[]} samplers - The glTF samplers.
         * @param {object[]} textures - The glTF textures, all using image 0.
         * @param {object} [textureOptions] - The texture options passed to the parser.
         * @returns {Promise<{ result: object, imageAsset: Asset }>} The parse result and the asset
         * of the image.
         */
        const parseTextures = (samplers, textures, textureOptions) => {
            const gltf = {
                asset: { version: '2.0' },
                scenes: [],
                nodes: [],
                images: [{ uri: 'shared.png' }],
                samplers,
                textures
            };
            const data = new TextEncoder().encode(JSON.stringify(gltf));

            const imageAsset = new Asset('shared', 'texture', { url: 'shared.png' });
            imageAsset.resource = new Texture(app.graphicsDevice, { width: 4, height: 4 });
            imageAsset.loaded = true;
            app.assets.add(imageAsset);

            const options = {
                image: {
                    processAsync: (gltfImage, callback) => callback(null, imageAsset)
                },
                texture: textureOptions
            };

            return new Promise((resolve, reject) => {
                GlbParser.parse('textures.gltf', '', data, app.graphicsDevice, app.assets, options, [], (err, result) => {
                    if (err) reject(err);
                    else resolve({ result, imageAsset });
                });
            });
        };

        it('shares one texture between textures with the same sampling state', async function () {
            const { result, imageAsset } = await parseTextures([{}, {}], [
                { source: 0 },
                { source: 0, sampler: 0 },
                { source: 0, sampler: 1 }
            ]);

            // a missing sampler and empty samplers all resolve to the glTF defaults
            expect(result.textures).to.have.lengthOf(3);
            expect(result.textures[0]).to.equal(imageAsset);
            expect(result.textures[1]).to.equal(imageAsset);
            expect(result.textures[2]).to.equal(imageAsset);
            expect(imageAsset.resource.addressU).to.equal(ADDRESS_REPEAT);
            expect(imageAsset.resource.minFilter).to.equal(FILTER_LINEAR_MIPMAP_LINEAR);
        });

        it('clones the texture once for each further sampling state of an image', async function () {
            const { result, imageAsset } = await parseTextures([
                { wrapS: CLAMP_TO_EDGE },
                { magFilter: NEAREST, minFilter: NEAREST },
                { wrapS: CLAMP_TO_EDGE }
            ], [
                { source: 0 },
                { source: 0, sampler: 0 },
                { source: 0, sampler: 1 },
                { source: 0, sampler: 2 }
            ]);

            const [defaultAsset, clampAsset, nearestAsset, clampAsset2] = result.textures;

            // the first sampling state uses the image asset itself
            expect(defaultAsset).to.equal(imageAsset);
            expect(defaultAsset.resource.addressU).to.equal(ADDRESS_REPEAT);

            // a different sampler with the same values shares the clone
            expect(clampAsset).to.not.equal(imageAsset);
            expect(clampAsset2).to.equal(clampAsset);
            expect(clampAsset.resource).to.not.equal(imageAsset.resource);
            expect(clampAsset.resource.addressU).to.equal(ADDRESS_CLAMP_TO_EDGE);
            expect(clampAsset.resource.addressV).to.equal(ADDRESS_REPEAT);

            expect(nearestAsset).to.not.equal(imageAsset);
            expect(nearestAsset).to.not.equal(clampAsset);
            expect(nearestAsset.resource.minFilter).to.equal(FILTER_NEAREST);
            expect(nearestAsset.resource.magFilter).to.equal(FILTER_NEAREST);
            expect(nearestAsset.resource.addressU).to.equal(ADDRESS_REPEAT);
        });

        it('calls the texture postprocess callback for every glTF texture', async function () {
            const calls = [];
            const { result } = await parseTextures([], [
                { source: 0 },
                { source: 0 }
            ], {
                postprocess: (gltfTexture, textureAsset) => calls.push([gltfTexture, textureAsset])
            });

            expect(calls).to.have.lengthOf(2);
            expect(calls[0][0]).to.equal(result.gltf.textures[0]);
            expect(calls[1][0]).to.equal(result.gltf.textures[1]);
            expect(calls[0][1]).to.equal(result.textures[0]);
            expect(calls[1][1]).to.equal(result.textures[0]);
        });
    });

    describe('KHR_texture_basisu', function () {

        const BASIS = 0;
        const FALLBACK = 1;
        const UNUSED = 2;

        // removes the parsers of Basis and KTX2 files from the texture handler, as when the
        // application does not list featureTextureBasis
        const removeBasisParsers = () => {
            const handler = app.loader.getHandler('texture');
            for (const parser of handler.parsers) {
                if (parser instanceof BasisParser || parser instanceof Ktx2Parser) {
                    handler.removeParser(parser);
                }
            }
        };

        /**
         * Parses a glTF with a Basis image, a fallback image and an image no texture uses. The
         * images are supplied by the image processAsync option as ready texture assets, so no
         * image decoding is needed.
         *
         * @param {object[]} textures - The glTF textures.
         * @param {string[]} [extensionsRequired] - The extensions the glTF requires.
         * @returns {Promise<{ result: object, imageAssets: Asset[], requested: number[] }>} The
         * parse result, the assets of the images, and the indices of the images the parser
         * requested.
         */
        const parseBasisTextures = (textures, extensionsRequired) => {
            const gltf = {
                asset: { version: '2.0' },
                extensionsUsed: ['KHR_texture_basisu'],
                extensionsRequired,
                scenes: [],
                nodes: [],
                images: [{ uri: 'basis.ktx2' }, { uri: 'fallback.png' }, { uri: 'unused.png' }],
                textures
            };
            const data = new TextEncoder().encode(JSON.stringify(gltf));

            const imageAssets = gltf.images.map((gltfImage) => {
                const asset = new Asset(gltfImage.uri, 'texture', { url: gltfImage.uri });
                asset.resource = new Texture(app.graphicsDevice, { width: 4, height: 4 });
                asset.loaded = true;
                app.assets.add(asset);
                return asset;
            });

            const requested = [];
            const options = {
                image: {
                    processAsync: (gltfImage, callback) => {
                        const index = gltf.images.findIndex(image => image.uri === gltfImage.uri);
                        requested.push(index);
                        callback(null, imageAssets[index]);
                    }
                }
            };

            return new Promise((resolve, reject) => {
                GlbParser.parse('basis.gltf', '', data, app.graphicsDevice, app.assets, options, [], (err, result) => {
                    if (err) reject(err);
                    else resolve({ result, imageAssets, requested });
                });
            });
        };

        const basisTexture = { source: FALLBACK, extensions: { KHR_texture_basisu: { source: BASIS } } };

        it('uses the Basis image, and does not load the fallback, when Basis textures can be loaded', async function () {
            const { result, imageAssets, requested } = await parseBasisTextures([basisTexture]);
            expect(result.textures[0]).to.equal(imageAssets[BASIS]);
            expect(requested).to.deep.equal([BASIS]);
        });

        it('uses the fallback image, and does not load the Basis image, without featureTextureBasis', async function () {
            removeBasisParsers();
            const { result, imageAssets, requested } = await parseBasisTextures([basisTexture]);
            expect(result.textures[0]).to.equal(imageAssets[FALLBACK]);
            expect(requested).to.deep.equal([FALLBACK]);
        });

        it('uses the Basis image of a texture without a fallback, without featureTextureBasis', async function () {
            removeBasisParsers();
            const { result, imageAssets, requested } = await parseBasisTextures([
                { extensions: { KHR_texture_basisu: { source: BASIS } } }
            ]);
            expect(result.textures[0]).to.equal(imageAssets[BASIS]);
            expect(requested).to.deep.equal([BASIS]);
        });

        it('loads only the images textures use', async function () {
            const { requested } = await parseBasisTextures([basisTexture, { source: FALLBACK }]);
            expect(requested).to.have.members([BASIS, FALLBACK]);
            expect(requested).to.not.include(UNUSED);
        });

        it('reports a glTF requiring KHR_texture_basisu without featureTextureBasis', async function () {
            removeBasisParsers();
            const errorOnce = stub(Debug, 'errorOnce');
            await parseBasisTextures([{ extensions: { KHR_texture_basisu: { source: BASIS } } }], ['KHR_texture_basisu']);
            const messages = errorOnce.getCalls().map(call => call.args[0]);
            expect(messages).to.include('glTF file [basis.gltf] requires KHR_texture_basisu, whose Basis textures need featureTextureBasis, listed in AppOptions#features.');
        });

        it('does not report a glTF requiring KHR_texture_basisu with featureTextureBasis', async function () {
            const errorOnce = stub(Debug, 'errorOnce');
            await parseBasisTextures([{ extensions: { KHR_texture_basisu: { source: BASIS } } }], ['KHR_texture_basisu']);
            expect(errorOnce.called).to.equal(false);
        });

        // a custom texture handler, which is not a TextureHandler, and cannot tell which formats it
        // loads
        const useCustomTextureHandler = () => {
            app.loader.addHandler('texture', new ResourceHandler(app, 'texture'));
        };

        it('parses a glTF without textures with a custom texture handler', async function () {
            useCustomTextureHandler();
            const gltf = { asset: { version: '2.0' }, scenes: [], nodes: [] };
            const data = new TextEncoder().encode(JSON.stringify(gltf));
            const result = await new Promise((resolve, reject) => {
                GlbParser.parse('empty.gltf', '', data, app.graphicsDevice, app.assets, {}, [], (err, result) => {
                    if (err) reject(err);
                    else resolve(result);
                });
            });
            expect(result.textures).to.deep.equal([]);
        });

        it('uses the Basis image with a custom texture handler', async function () {
            useCustomTextureHandler();
            const { result, imageAssets, requested } = await parseBasisTextures([basisTexture]);
            expect(result.textures[0]).to.equal(imageAssets[BASIS]);
            expect(requested).to.deep.equal([BASIS]);
        });

        describe('getTextureSource', function () {

            it('prefers the Basis source when Basis textures can be loaded', function () {
                expect(getTextureSource(basisTexture, true)).to.equal(BASIS);
                expect(getTextureSource(basisTexture)).to.equal(BASIS);
            });

            it('uses the fallback source when Basis textures cannot be loaded', function () {
                expect(getTextureSource(basisTexture, false)).to.equal(FALLBACK);
            });

            it('uses the WebP source as the fallback', function () {
                const texture = { source: UNUSED, extensions: { KHR_texture_basisu: { source: BASIS }, EXT_texture_webp: { source: FALLBACK } } };
                expect(getTextureSource(texture, true)).to.equal(BASIS);
                expect(getTextureSource(texture, false)).to.equal(FALLBACK);
            });

            it('uses the Basis source of a texture without a fallback', function () {
                expect(getTextureSource({ extensions: { KHR_texture_basisu: { source: BASIS } } }, false)).to.equal(BASIS);
            });

            it('uses the source of a texture without the extension', function () {
                expect(getTextureSource({ source: FALLBACK }, false)).to.equal(FALLBACK);
            });
        });
    });

    describe('flat shading of primitives without normals', function () {

        // three vertices, and indices referencing all three of them - enough to form a single
        // triangle, or three points, depending on the primitive mode used
        const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
        const indices = new Uint16Array([0, 1, 2]);
        const bytes = new Uint8Array(positions.byteLength + indices.byteLength);
        bytes.set(new Uint8Array(positions.buffer), 0);
        bytes.set(new Uint8Array(indices.buffer), positions.byteLength);
        const bufferUri = `data:application/octet-stream;base64,${Buffer.from(bytes).toString('base64')}`;

        // glTF primitive modes, see the mesh.primitive.mode schema
        const MODE_POINTS = 0;
        const MODE_TRIANGLE_STRIP = 5;

        /**
         * Parses a glTF containing a single primitive built from the vertex data above. Accessor 0
         * holds the positions, accessor 1 the normals, and accessor 2 the indices.
         *
         * @param {object} [options] - The primitive options.
         * @param {boolean} [options.normals] - True to supply the NORMAL attribute. Defaults to false.
         * @param {number} [options.mode] - The glTF primitive mode. Omitted means triangles, which is
         * the glTF default.
         * @param {boolean} [options.material] - False to leave the primitive without a material of its
         * own. Defaults to true.
         * @param {object} [options.extensions] - Extensions placed on the primitive.
         * @param {object[]} [options.resourceExtensions] - Resource extensions registered with the
         * parser.
         * @param {string[]} [options.extensionsRequired] - The extensions the glTF requires.
         * @param {boolean} [options.uncompressed] - False to leave the positions without their
         * uncompressed data, as a Draco compressed primitive can. Defaults to true.
         * @param {boolean} [options.sparse] - True to store the positions as sparse data, without a
         * buffer view of their own. Defaults to false.
         * @returns {Promise<object>} The parse result.
         */
        const parsePrimitive = ({ normals = false, mode, material = true, extensions, resourceExtensions = [], extensionsRequired, uncompressed = true, sparse = false } = {}) => {
            const primitive = {
                attributes: normals ? { POSITION: 0, NORMAL: 1 } : { POSITION: 0 },
                indices: 2
            };
            if (material) {
                primitive.material = 0;
            }
            if (mode !== undefined) {
                primitive.mode = mode;
            }
            if (extensions) {
                primitive.extensions = extensions;
            }

            const gltf = {
                asset: { version: '2.0' },
                extensionsRequired,
                scene: 0,
                scenes: [{ nodes: [0] }],
                nodes: [{ mesh: 0 }],
                meshes: [{ primitives: [primitive] }],
                materials: [{ name: 'primitiveMaterial' }],
                accessors: [
                    { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] },
                    { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
                    { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }
                ],
                bufferViews: [
                    { buffer: 0, byteOffset: 0, byteLength: positions.byteLength },
                    { buffer: 0, byteOffset: positions.byteLength, byteLength: indices.byteLength }
                ],
                buffers: [{ byteLength: bytes.length, uri: bufferUri }]
            };
            if (!uncompressed || sparse) {
                delete gltf.accessors[0].bufferView;
            }
            if (sparse) {
                // all three positions as sparse values, at the indices 0, 1 and 2
                gltf.accessors[0].sparse = {
                    count: 3,
                    indices: { bufferView: 1, componentType: 5123 },
                    values: { bufferView: 0 }
                };
            }
            const data = new TextEncoder().encode(JSON.stringify(gltf));

            return new Promise((resolve, reject) => {
                GlbParser.parse('primitive.gltf', '', data, app.graphicsDevice, app.assets, {}, resourceExtensions, (err, result) => {
                    if (err) reject(err);
                    else resolve(result);
                });
            });
        };

        it('flat shades a triangle primitive without normals, using a material clone', async function () {
            const result = await parsePrimitive();

            // the source material is untouched, and a flat shaded clone is appended
            expect(result.materials.length).to.equal(2);
            expect(result.materials[0].flatShading).to.equal(false);
            expect(result.materials[1].flatShading).to.equal(true);
            expect(result.materials[1].name).to.equal('primitiveMaterial-flatShaded');

            // the mesh uses the clone
            const mesh = result.renders[0].meshes[0];
            expect(result.meshDefaultMaterials[mesh.id]).to.equal(1);
        });

        it('flat shades a triangle strip primitive without normals', async function () {
            const result = await parsePrimitive({ mode: MODE_TRIANGLE_STRIP });

            expect(result.materials.length).to.equal(2);
            expect(result.materials[1].flatShading).to.equal(true);
        });

        it('does not flat shade a primitive which supplies normals', async function () {
            const result = await parsePrimitive({ normals: true });

            expect(result.materials.length).to.equal(1);
            expect(result.materials[0].flatShading).to.equal(false);

            const mesh = result.renders[0].meshes[0];
            expect(result.meshDefaultMaterials[mesh.id]).to.equal(0);
        });

        it('does not flat shade a points primitive, which has no face normal', async function () {
            const result = await parsePrimitive({ mode: MODE_POINTS });

            expect(result.materials.length).to.equal(1);
            expect(result.materials[0].flatShading).to.equal(false);
        });

        it('uses the point mesh fallback when a primitive resource extension is not registered', async function () {
            const result = await parsePrimitive({
                mode: MODE_POINTS,
                extensions: { TEST_points: {} }
            });

            expect(result.renders[0].meshes).to.have.lengthOf(1);
            expect(result.testResources).to.be.undefined;
        });

        it('uses a registered primitive resource extension instead of the point mesh fallback', async function () {
            const resource = {};
            const extension = {
                name: 'TEST_points',
                resourceName: 'testResources',
                handlesPrimitive: primitive => !!primitive.extensions?.TEST_points,
                createResources: () => [[resource]]
            };
            const result = await parsePrimitive({
                mode: MODE_POINTS,
                extensions: { TEST_points: {} },
                resourceExtensions: [extension]
            });

            expect(result.renders[0].meshes).to.be.empty;
            expect(result.testResources).to.deep.equal([[resource]]);
        });

        it('asserts when a resource extension overwrites a core parse result member', async function () {
            const error = stub(console, 'error');
            const extension = {
                name: 'TEST_collision',
                resourceName: 'destroy',
                handlesPrimitive: () => false,
                createResources: () => []
            };

            await parsePrimitive({ resourceExtensions: [extension] });

            expect(error.calledWith(
                'ASSERT FAILED: ',
                'GLB resource extension \'TEST_collision\' would overwrite \'destroy\''
            )).to.equal(true);
        });

        it('builds a flat shaded default material for a primitive with no material of its own', async function () {
            const result = await parsePrimitive({ material: false });

            // such a primitive is otherwise rendered with the glTF default material, which is shared
            // by the container and so must not be modified - a matching one is appended instead
            expect(result.materials.length).to.equal(2);
            expect(result.materials[1].flatShading).to.equal(true);
            expect(result.materials[1].name).to.equal('defaultGlbMaterial-flatShaded');

            const mesh = result.renders[0].meshes[0];
            expect(result.meshDefaultMaterials[mesh.id]).to.equal(1);
        });

        it('uses the mesh a registered extension creates for a primitive, like an uncompressed one', async function () {
            const mesh = new Mesh(app.graphicsDevice);
            const result = await parsePrimitive({
                extensions: { TEST_mesh: {} },
                resourceExtensions: [{
                    name: 'TEST_mesh',
                    createMesh: (device, primitive) => (primitive.extensions?.TEST_mesh ? mesh : null)
                }]
            });

            // the mesh of the extension is used, and flat shaded as the primitive has no normals.
            // The extension has no createResources, which the parser skips
            expect(result.renders[0].meshes[0]).to.equal(mesh);
            expect(result.meshDefaultMaterials[mesh.id]).to.equal(1);
            expect(result.materials[1].flatShading).to.equal(true);
        });

        const draco = { KHR_draco_mesh_compression: { bufferView: 0, attributes: { POSITION: 0 } } };
        const dracoError = 'glTF file contains Draco compressed meshes, which need featureGltfDraco, listed in AppOptions#features.';

        // the message of the error parsing a primitive fails with, or null
        const parseError = async (options) => {
            try {
                await parsePrimitive(options);
                return null;
            } catch (err) {
                return err.message;
            }
        };

        it('fails to load a glTF requiring Draco without featureGltfDraco', async function () {
            expect(await parseError({ extensions: draco, extensionsRequired: ['KHR_draco_mesh_compression'] })).to.equal(dracoError);
        });

        it('fails to load a Draco compressed primitive without uncompressed data, without featureGltfDraco', async function () {
            expect(await parseError({ extensions: draco, uncompressed: false })).to.equal(dracoError);
        });

        it('loads an optional Draco compressed primitive from its uncompressed data, without featureGltfDraco', async function () {
            const result = await parsePrimitive({ extensions: draco });
            const mesh = result.renders[0].meshes[0];
            expect(mesh.vertexBuffer.numVertices).to.equal(3);
            expect(mesh.primitive[0].count).to.equal(3);
        });

        it('loads an optional Draco compressed primitive from its sparse uncompressed data, without featureGltfDraco', async function () {
            const result = await parsePrimitive({ extensions: draco, sparse: true });
            const mesh = result.renders[0].meshes[0];
            expect(mesh.vertexBuffer.numVertices).to.equal(3);
            expect(mesh.aabb.getMax().x).to.equal(1);
        });

        it('creates no Draco mesh for a primitive which is not Draco compressed', function () {
            expect(khrDracoMeshCompression.createMesh(app.graphicsDevice, { attributes: { POSITION: 0 } }, [], [], [])).to.equal(null);
        });
    });

    describe('vertex attributes which are not 4-byte aligned', function () {

        // four vertices with tightly packed uint8 RGB colors - a stride of 3 bytes, which the glTF
        // spec disallows but some exporters write, and other loaders accept
        const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]);
        const colors = new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120]);
        const indices = new Uint16Array([0, 1, 2, 2, 1, 3]);
        const bytes = new Uint8Array(positions.byteLength + colors.byteLength + indices.byteLength);
        bytes.set(new Uint8Array(positions.buffer), 0);
        bytes.set(colors, positions.byteLength);
        bytes.set(new Uint8Array(indices.buffer), positions.byteLength + colors.byteLength);
        const bufferUri = `data:application/octet-stream;base64,${Buffer.from(bytes).toString('base64')}`;

        const parseColoredQuad = () => {
            const gltf = {
                asset: { version: '2.0' },
                scene: 0,
                scenes: [{ nodes: [0] }],
                nodes: [{ mesh: 0 }],
                meshes: [{ primitives: [{ attributes: { POSITION: 0, COLOR_0: 1 }, indices: 2 }] }],
                accessors: [
                    { bufferView: 0, componentType: 5126, count: 4, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] },
                    { bufferView: 1, componentType: 5121, normalized: true, count: 4, type: 'VEC3' },
                    { bufferView: 2, componentType: 5123, count: 6, type: 'SCALAR' }
                ],
                bufferViews: [
                    { buffer: 0, byteOffset: 0, byteLength: positions.byteLength },
                    { buffer: 0, byteOffset: positions.byteLength, byteLength: colors.byteLength },
                    { buffer: 0, byteOffset: positions.byteLength + colors.byteLength, byteLength: indices.byteLength }
                ],
                buffers: [{ byteLength: bytes.length, uri: bufferUri }]
            };
            const data = new TextEncoder().encode(JSON.stringify(gltf));

            return new Promise((resolve, reject) => {
                GlbParser.parse('quad.gltf', '', data, app.graphicsDevice, app.assets, {}, [], (err, result) => {
                    if (err) reject(err);
                    else resolve(result);
                });
            });
        };

        // reads back the color of every vertex from the vertex buffer the parser built, limited to
        // the given number of components
        const readColors = (result, numComponents) => {
            const vertexBuffer = result.renders[0].meshes[0].vertexBuffer;
            const element = vertexBuffer.format.elements.find(e => e.name === SEMANTIC_COLOR);
            expect(element.numComponents).to.be.at.least(numComponents);
            const vertexBytes = new Uint8Array(vertexBuffer.storage);
            const read = [];
            for (let v = 0; v < vertexBuffer.numVertices; v++) {
                const offset = v * element.stride + element.offset;
                read.push(Array.from(vertexBytes.subarray(offset, offset + numComponents)));
            }
            return read;
        };

        it('copies a tightly packed uint8 RGB color of every vertex', async function () {
            const result = await parseColoredQuad();

            // only RGB, as on WebGPU the parser widens the color to RGBA
            expect(readColors(result, 3)).to.deep.equal([
                [10, 20, 30], [40, 50, 60], [70, 80, 90], [100, 110, 120]
            ]);
        });

        it('widens a uint8 RGB color to RGBA with opaque alpha on WebGPU', async function () {
            // WebGPU has no 3-byte vertex format, so the parser widens the color to 4 components -
            // forced here for the null device, and already set when the tests run on WebGPU
            app.graphicsDevice.isWebGPU = true;
            const result = await parseColoredQuad();

            expect(readColors(result, 4)).to.deep.equal([
                [10, 20, 30, 255], [40, 50, 60, 255], [70, 80, 90, 255], [100, 110, 120, 255]
            ]);
        });
    });
});
