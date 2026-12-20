import { expect } from 'chai';
import { restore, stub } from 'sinon';

import { Color } from '../../../src/core/math/color.js';
import { isNodeVisible, isNodeVisibleInHierarchy } from '../../../src/framework/anim/binder/node-visibility.js';
import { INTERPOLATION_LINEAR, INTERPOLATION_STEP } from '../../../src/framework/anim/constants.js';
import { Asset } from '../../../src/framework/asset/asset.js';
import {
    KHR_materials_diffuse_transmission
} from '../../../src/framework/parsers/glb/extensions/khr-materials-diffuse-transmission.js';
import { GlbContainerResource } from '../../../src/framework/parsers/glb-container-resource.js';
import { GlbParser } from '../../../src/framework/parsers/glb-parser.js';
import {
    ADDRESS_CLAMP_TO_EDGE, ADDRESS_REPEAT, FILTER_LINEAR_MIPMAP_LINEAR, FILTER_NEAREST, SEMANTIC_COLOR
} from '../../../src/platform/graphics/constants.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { StandardMaterial } from '../../../src/scene/materials/standard-material.js';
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
         * @returns {Promise<object>} The parse result.
         */
        const parsePrimitive = ({ normals = false, mode, material = true, extensions, resourceExtensions = [] } = {}) => {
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
    });

    describe('KHR_node_visibility and KHR_animation_pointer', function () {

        // three key times, and the unsigned byte values of two bool channels
        const times = new Float32Array([0, 0.5, 1]);
        const values = new Uint8Array([1, 0, 1, 0, 255, 0]);
        const bytes = new Uint8Array(times.byteLength + values.byteLength);
        bytes.set(new Uint8Array(times.buffer), 0);
        bytes.set(values, times.byteLength);
        const bufferUri = `data:application/octet-stream;base64,${Buffer.from(bytes).toString('base64')}`;

        const visibilityPointer = node => `/nodes/${node}/extensions/KHR_node_visibility/visible`;

        /**
         * Parses a glTF with a root node and its children 'a', which is visible, and 'b', which is
         * hidden, and an animation with one channel per pointer. Channel i uses sampler i, whose
         * output is accessor 1 + i: the values 1, 0, 1 for the first, 0, 255, 0 for the second.
         *
         * @param {string[]} pointers - The JSON pointers of the animation channels.
         * @param {string} [interpolation] - The interpolation of the samplers. Defaults to STEP.
         * @returns {Promise<object>} The parse result.
         */
        const parseAnimation = (pointers, interpolation = 'STEP') => {
            const gltf = {
                asset: { version: '2.0' },
                extensionsUsed: ['KHR_node_visibility', 'KHR_animation_pointer'],
                scene: 0,
                scenes: [{ nodes: [0] }],
                nodes: [
                    { name: 'root', children: [1, 2] },
                    { name: 'a', extensions: { KHR_node_visibility: { visible: true } } },
                    { name: 'b', extensions: { KHR_node_visibility: { visible: false } } }
                ],
                animations: [{
                    samplers: pointers.map((pointer, i) => ({ input: 0, output: 1 + i, interpolation })),
                    channels: pointers.map((pointer, i) => ({
                        sampler: i,
                        target: {
                            path: 'pointer',
                            extensions: { KHR_animation_pointer: { pointer } }
                        }
                    }))
                }],
                accessors: [
                    { bufferView: 0, componentType: 5126, count: 3, type: 'SCALAR', min: [0], max: [1] },
                    { bufferView: 1, componentType: 5121, count: 3, type: 'SCALAR' },
                    { bufferView: 1, byteOffset: 3, componentType: 5121, count: 3, type: 'SCALAR' }
                ],
                bufferViews: [
                    { buffer: 0, byteOffset: 0, byteLength: times.byteLength },
                    { buffer: 0, byteOffset: times.byteLength, byteLength: values.byteLength }
                ],
                buffers: [{ byteLength: bytes.length, uri: bufferUri }]
            };
            const data = new TextEncoder().encode(JSON.stringify(gltf));

            return new Promise((resolve, reject) => {
                GlbParser.parse('visibility.gltf', '', data, app.graphicsDevice, app.assets, {}, [], (err, result) => {
                    if (err) reject(err);
                    else resolve(result);
                });
            });
        };

        it('creates a step curve of the node visibility for each visibility pointer', async function () {
            const result = await parseAnimation([visibilityPointer(1), visibilityPointer(2)]);
            const track = result.animations[0];

            expect(track.duration).to.equal(1);
            expect(track.curves).to.have.lengthOf(2);
            ['a', 'b'].forEach((name, i) => {
                const curve = track.curves[i];
                expect(curve.paths).to.deep.equal([{
                    entityPath: ['root', name],
                    component: 'graph',
                    propertyPath: ['visible']
                }]);
                expect(curve.interpolation).to.equal(INTERPOLATION_STEP);
                expect(Array.from(track.inputs[curve.input].data)).to.deep.equal([0, 0.5, 1]);
            });

            // the bool values are converted to 0 and 1
            expect(Array.from(track.outputs[track.curves[0].output].data)).to.deep.equal([1, 0, 1]);
            expect(Array.from(track.outputs[track.curves[1].output].data)).to.deep.equal([0, 1, 0]);
        });

        it('uses step interpolation for a visibility pointer of a linear sampler', async function () {
            stub(console, 'warn');
            const result = await parseAnimation([visibilityPointer(1)], 'LINEAR');
            const curve = result.animations[0].curves[0];

            expect(curve.interpolation).not.to.equal(INTERPOLATION_LINEAR);
            expect(curve.interpolation).to.equal(INTERPOLATION_STEP);
        });

        it('ignores channels with an unsupported pointer, or a pointer to a missing node', async function () {
            const warn = stub(console, 'warn');
            const result = await parseAnimation(['/materials/0/pbrMetallicRoughness/metallicFactor', visibilityPointer(7)]);

            expect(result.animations[0].curves).to.be.empty;
            expect(warn.called).to.equal(true);
        });

        it('hides the instantiated entities of hidden nodes, and the animation shows them', async function () {
            const result = await parseAnimation([visibilityPointer(1), visibilityPointer(2)]);
            const container = new GlbContainerResource(result, { name: 'visibility.gltf' }, app.assets, new StandardMaterial());

            const root = container.instantiateRenderEntity();
            app.root.addChild(root);
            const a = root.findByName('a');
            const b = root.findByName('b');

            expect(isNodeVisible(a)).to.equal(true);
            expect(isNodeVisible(b)).to.equal(false);
            expect(b.enabled).to.equal(true);

            root.addComponent('anim', { activate: true });
            root.anim.assignAnimation('flip', container.animations[0].resource);

            app.systems.anim.onAnimationUpdate(0);
            expect(isNodeVisibleInHierarchy(a)).to.equal(true);
            expect(isNodeVisibleInHierarchy(b)).to.equal(false);

            app.systems.anim.onAnimationUpdate(0.6);
            expect(isNodeVisibleInHierarchy(a)).to.equal(false);
            expect(isNodeVisibleInHierarchy(b)).to.equal(true);

            container.destroy();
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
