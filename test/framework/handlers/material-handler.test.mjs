import { expect } from 'chai';

import { Asset } from '../../../src/framework/asset/asset.js';
import { Entity } from '../../../src/framework/entity.js';
import { DdsParser } from '../../../src/framework/parsers/texture/dds.js';
import { PIXELFORMAT_RGBA8, TEXTURETYPE_SWIZZLEGGGR } from '../../../src/platform/graphics/constants.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { CameraShaderParams } from '../../../src/scene/camera-shader-params.js';
import { SHADER_FORWARD } from '../../../src/scene/constants.js';
import { BoxGeometry } from '../../../src/scene/geometry/box-geometry.js';
import { GraphNode } from '../../../src/scene/graph-node.js';
import { LightList } from '../../../src/scene/lighting/light-list.js';
import { StandardMaterial } from '../../../src/scene/materials/standard-material.js';
import { MeshInstance } from '../../../src/scene/mesh-instance.js';
import { Mesh } from '../../../src/scene/mesh.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('MaterialHandler', function () {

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

    // engine-only path: material loaded from a json url
    it('loads a material from a url', function (done) {
        const asset = new Asset('red', 'material', {
            url: '/test/assets/sprites/red-material.json'
        });

        asset.ready(() => {
            const material = asset.resource;
            expect(material).to.be.an.instanceof(StandardMaterial);
            expect(material.diffuse.r).to.equal(1);
            expect(material.diffuse.g).to.equal(0);
            expect(material.diffuse.b).to.equal(0);
            done();
        });
        asset.on('error', err => done(new Error(err)));

        app.assets.add(asset);
        app.assets.load(asset);
    });

    // the url-loaded source data is copied into the asset during patch (the _engine flow), and the
    // asset name is patched over the material name
    it('copies url-loaded data into the asset and patches the name', function (done) {
        const asset = new Asset('red-material-name', 'material', {
            url: '/test/assets/sprites/red-material.json'
        });

        asset.ready(() => {
            expect(asset.data.diffuse).to.deep.equal([1, 0, 0]);
            expect(asset.data.name).to.equal('red-material-name');
            expect(asset.resource.name).to.equal('red-material-name');
            done();
        });
        asset.on('error', err => done(new Error(err)));

        app.assets.add(asset);
        app.assets.load(asset);
    });

    // the editor-dominant path: a material asset with no file is opened directly from its data
    it('opens a material from asset data when there is no file', function (done) {
        const asset = new Asset('green', 'material', null, {
            diffuse: [0, 1, 0]
        });

        asset.ready(() => {
            const material = asset.resource;
            expect(material).to.be.an.instanceof(StandardMaterial);
            expect(material.diffuse.r).to.equal(0);
            expect(material.diffuse.g).to.equal(1);
            expect(material.diffuse.b).to.equal(0);
            done();
        });
        asset.on('error', err => done(new Error(err)));

        app.assets.add(asset);
        app.assets.load(asset);
    });

    // legacy data is migrated on parse (mapping_format is the old name for mappingFormat)
    it('migrates legacy data fields when parsing', function (done) {
        const asset = new Asset('legacy', 'material', null, {
            diffuse: [0, 0, 1],
            mapping_format: 'path'
        });

        asset.ready(() => {
            expect(asset.data.mappingFormat).to.equal('path');
            expect(asset.data.mapping_format).to.be.undefined;
            done();
        });
        asset.on('error', err => done(new Error(err)));

        app.assets.add(asset);
        app.assets.load(asset);
    });

    describe('placeholder textures', function () {

        const lightList = new LightList();
        const cameraShaderParams = new CameraShaderParams();

        const PATH_MAPPED_URL = '/test/assets/materials/path-mapped.json';
        const textureUrl = name => `/test/assets/materials/textures/${name}.png`;

        // a texture asset whose load the test completes, see completeLoad
        const pendingTexture = (name, data = {}, file = { url: textureUrl(name) }, id) => {
            const asset = new Asset(name, 'texture', file, data);
            if (id !== undefined) {
                asset.id = id;
            }
            asset.loading = true;
            app.assets.add(asset);
            return asset;
        };

        // completes the load of a pending texture asset with the texture the texture handler
        // creates for a PNG or JPG image, and fires the events the asset registry fires
        const completeLoad = (asset) => {
            const options = app.loader.getHandler('texture')._getTextureOptions(asset);
            asset.resource = new Texture(app.graphicsDevice, { width: 4, height: 4, format: PIXELFORMAT_RGBA8, ...options });
            asset.loading = false;
            asset.loaded = true;
            app.assets.fire('load', asset);
            app.assets.fire(`load:${asset.id}`, asset);
            app.assets.fire(`load:url:${asset.file.url}`, asset);
            asset.fire('load', asset);
        };

        const loadMaterial = asset => new Promise((resolve, reject) => {
            asset.ready(() => resolve(asset.resource));
            asset.on('error', err => reject(new Error(err)));
            app.assets.add(asset);
            app.assets.load(asset);
        });

        const meshInstance = material => new MeshInstance(Mesh.fromGeometry(app.graphicsDevice, new BoxGeometry()), material, new GraphNode());

        // the shader the renderer draws the mesh instance with in the forward pass
        const drawnShader = (instance) => {
            instance.material.prepareForRender(app.graphicsDevice, app.scene);
            const viewUniformFormat = app.renderer.getViewUniformFormat(false, lightList);
            return instance.getShaderInstance(SHADER_FORWARD, lightList, app.scene, cameraShaderParams, viewUniformFormat).shader;
        };

        // the shader the material needs as it is now, generated again rather than taken from the
        // shaders of the material, which a change it did not detect leaves in place
        const neededShader = (instance) => {
            instance.material.clearVariants();
            return drawnShader(instance);
        };

        // the shader drawn with placeholders is the one the loaded textures need: no shader is
        // generated when they load, and the one drawn is not a stale one
        const expectSameShaderAfterLoad = (material, textureAssets) => {
            const instance = meshInstance(material);
            const shader = drawnShader(instance);
            for (const asset of textureAssets) {
                completeLoad(asset);
                expect(material[asset.name]).to.equal(asset.resource);
                expect(drawnShader(instance)).to.equal(shader);
            }
            expect(neededShader(instance)).to.equal(shader);
        };

        const loadById = (diffuse, gloss) => loadMaterial(new Asset('material', 'material', null, {
            useMetalness: true, diffuseMap: diffuse.id, glossMap: gloss.id
        }));

        // the ways a material references its textures: by the ids of the assets of a project, by
        // the ids of assets created at runtime, which are negative, and by paths from the material
        const referenceKinds = [
            { label: 'asset ids', ids: [1001, 1002], load: loadById },
            { label: 'ids of runtime assets', ids: [undefined, undefined], load: loadById },
            { label: 'paths', ids: [undefined, undefined], load: () => loadMaterial(new Asset('material', 'material', { url: PATH_MAPPED_URL })) }
        ];

        // an sRGB color map and a linear map, the placeholders of which were of one format
        const colorAndGloss = kind => [
            pendingTexture('diffuseMap', { srgb: true }, { url: textureUrl('diffuse') }, kind.ids[0]),
            pendingTexture('glossMap', {}, { url: textureUrl('gloss') }, kind.ids[1])
        ];

        referenceKinds.forEach((kind) => {
            it(`assigns placeholders to maps referencing textures by ${kind.label}, which load without changing the shader`, async function () {
                const [diffuse, gloss] = colorAndGloss(kind);
                const material = await kind.load(diffuse, gloss);

                const placeholders = app.loader.getHandler('material')._placeholders;
                expect(placeholders.has(material.diffuseMap)).to.equal(true);
                expect(placeholders.has(material.glossMap)).to.equal(true);
                expect(material.diffuseMap).to.not.equal(material.glossMap);
                expect(material.diffuseMap.encoding).to.equal('linear');
                expect(material.glossMap.encoding).to.equal('srgb');

                expectSameShaderAfterLoad(material, [gloss, diffuse]);
            });

            it(`keeps the loaded textures of maps referencing them by ${kind.label}`, async function () {
                const [diffuse, gloss] = colorAndGloss(kind);
                completeLoad(diffuse);
                completeLoad(gloss);
                const material = await kind.load(diffuse, gloss);

                expect(material.diffuseMap).to.equal(diffuse.resource);
                expect(material.glossMap).to.equal(gloss.resource);
            });
        });

        it('gives maps referencing one texture asset one placeholder, and others their own', async function () {
            const packed = pendingTexture('packed');
            const normal = pendingTexture('normalMap');
            const material = await loadMaterial(new Asset('material', 'material', null, {
                useMetalness: true, aoMap: packed.id, glossMap: packed.id, metalnessMap: packed.id, normalMap: normal.id
            }));

            const placeholders = app.loader.getHandler('material')._placeholders;
            expect(placeholders.has(material.aoMap)).to.equal(true);
            expect(material.glossMap).to.equal(material.aoMap);
            expect(material.metalnessMap).to.equal(material.aoMap);
            expect(placeholders.has(material.normalMap)).to.equal(true);
            expect(material.normalMap).to.not.equal(material.aoMap);

            const instance = meshInstance(material);
            const shader = drawnShader(instance);
            completeLoad(packed);
            completeLoad(normal);
            expect(material.glossMap).to.equal(packed.resource);
            expect(material.metalnessMap).to.equal(packed.resource);
            expect(drawnShader(instance)).to.equal(shader);
            expect(neededShader(instance)).to.equal(shader);
        });

        // the value the placeholder of a map shows in the channel the map samples, in the range 0..1
        const sampledValue = (material, name) => {
            const index = 'rgba'.indexOf(material[`${name}Channel`]);
            return material[name]._levels[0][index] / 255;
        };

        it('shows the neutral value of each map packed into the channels of one texture asset', async function () {
            const packed = pendingTexture('packed');
            const material = await loadMaterial(new Asset('material', 'material', null, {
                useMetalness: true,
                aoMap: packed.id,
                aoMapChannel: 'r',
                glossMap: packed.id,
                glossMapChannel: 'g',
                metalnessMap: packed.id,
                metalnessMapChannel: 'b'
            }));

            expect(material.glossMap).to.equal(material.aoMap);
            expect(material.metalnessMap).to.equal(material.aoMap);
            expect(sampledValue(material, 'aoMap')).to.equal(1);
            expect(sampledValue(material, 'glossMap')).to.be.closeTo(0.5, 0.01);
            expect(sampledValue(material, 'metalnessMap')).to.equal(0);
        });

        it('shows no metalness where the metalness and the occlusion maps sample one channel', async function () {
            // both sample the green channel by default
            const packed = pendingTexture('packed');
            const material = await loadMaterial(new Asset('material', 'material', null, {
                useMetalness: true, aoMap: packed.id, metalnessMap: packed.id
            }));

            expect(material.metalnessMap).to.equal(material.aoMap);
            expect(sampledValue(material, 'metalnessMap')).to.equal(0);
        });

        it('samples the neutral value of a map using its value from the placeholder of an sRGB texture', async function () {
            const gloss = pendingTexture('glossMap', { srgb: true });
            const material = await loadMaterial(new Asset('material', 'material', null, {
                useMetalness: true, glossMap: gloss.id
            }));

            // the value sampling decodes from the sRGB texel
            const c = sampledValue(material, 'glossMap');
            const value = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
            expect(material.glossMap.encoding).to.equal('linear');
            expect(value).to.be.closeTo(0.5, 0.01);
        });

        it('assigns an .hdr file a placeholder of the rgbe type before the hdr parser records the type', async function () {
            const emissive = pendingTexture('emissiveMap', {}, { url: textureUrl('emissive').replace('.png', '.hdr') });
            const material = await loadMaterial(new Asset('material', 'material', null, {
                emissiveMap: emissive.id, emissive: [1, 1, 1]
            }));
            expect(material.emissiveMap.encoding).to.equal('rgbe');

            // the hdr parser records the type in the asset data as it starts loading the file
            emissive.data.type = 'rgbe';
            expectSameShaderAfterLoad(material, [emissive]);
        });

        it('keeps the placeholder of maps sharing a texture asset shared when the asset is removed', async function () {
            const packed = pendingTexture('packed');
            const material = await loadMaterial(new Asset('material', 'material', null, {
                useMetalness: true, aoMap: packed.id, glossMap: packed.id
            }));
            const placeholder = material.aoMap;

            const instance = meshInstance(material);
            const shader = drawnShader(instance);
            completeLoad(packed);

            app.assets.remove(packed);
            expect(material.aoMap).to.equal(placeholder);
            expect(material.glossMap).to.equal(placeholder);
            expect(drawnShader(instance)).to.equal(shader);
            expect(neededShader(instance)).to.equal(shader);
        });

        // whether the texture asset is in the registry by the time the material references it
        [true, false].forEach((registeredFirst) => {

            const when = registeredFirst ? 'before' : 'after';

            it(`assigns a loaded texture registered ${when} the material loads, each time it is added again`, async function () {
                const diffuse = pendingTexture('diffuseMap', { srgb: true });
                completeLoad(diffuse);
                if (!registeredFirst) {
                    app.assets.remove(diffuse);
                }

                const material = await loadMaterial(new Asset('material', 'material', null, {
                    diffuseMap: diffuse.id
                }));
                if (!registeredFirst) {
                    expect(material.diffuseMap).to.equal(null);
                    app.assets.add(diffuse);
                }
                expect(material.diffuseMap).to.equal(diffuse.resource);

                const placeholders = app.loader.getHandler('material')._placeholders;
                const instance = meshInstance(material);
                const shader = drawnShader(instance);

                for (let cycle = 0; cycle < 2; cycle++) {
                    app.assets.remove(diffuse);
                    expect(placeholders.has(material.diffuseMap)).to.equal(true);
                    const copy = material.clone();

                    // the texture is assigned as it is when it loads: to the copies made of the
                    // material since, and without changing the shader
                    app.assets.add(diffuse);
                    expect(material.diffuseMap).to.equal(diffuse.resource);
                    expect(copy.diffuseMap).to.equal(diffuse.resource);
                    expect(material._pendingCopies).to.equal(null);
                    expect(drawnShader(instance)).to.equal(shader);
                }
                expect(neededShader(instance)).to.equal(shader);
            });

            it(`loads a texture registered ${when} the material loads, each time it is added again unloaded`, async function () {
                const diffuse = pendingTexture('diffuseMap', { srgb: true });
                if (!registeredFirst) {
                    app.assets.remove(diffuse);
                }
                const material = await loadMaterial(new Asset('material', 'material', null, {
                    diffuseMap: diffuse.id
                }));

                // the loads the material asks for, which the test completes
                const loads = [];
                app.assets.load = asset => loads.push(asset);

                if (!registeredFirst) {
                    app.assets.add(diffuse);
                    expect(loads).to.deep.equal([diffuse]);
                    loads.length = 0;
                }
                completeLoad(diffuse);
                expect(material.diffuseMap).to.equal(diffuse.resource);

                for (let cycle = 0; cycle < 2; cycle++) {
                    app.assets.remove(diffuse);
                    diffuse.unload();

                    app.assets.add(diffuse);
                    expect(loads.length).to.equal(cycle + 1);
                    expect(loads[cycle]).to.equal(diffuse);

                    completeLoad(diffuse);
                    expect(material.diffuseMap).to.equal(diffuse.resource);
                }
            });
        });

        it('assigns placeholders of the encoded types, which load without changing the shader', async function () {
            const light = pendingTexture('lightMap', { type: 'rgbm' });
            const emissive = pendingTexture('emissiveMap', { rgbm: true });
            const specular = pendingTexture('specularMap', { type: 'rgbe' });
            const sheen = pendingTexture('sheenMap', { type: 'rgbp' });
            const normal = pendingTexture('normalMap', {}, { url: '/test/assets/materials/textures/normal.basis', opt: 8 });
            const material = await loadMaterial(new Asset('material', 'material', null, {
                lightMap: light.id,
                emissiveMap: emissive.id,
                emissive: [1, 1, 1],
                useMetalness: false,
                specularMap: specular.id,
                sheenMap: sheen.id,
                useSheen: true,
                normalMap: normal.id
            }));

            expect(material.lightMap.encoding).to.equal('rgbm');
            expect(material.emissiveMap.encoding).to.equal('rgbm');
            expect(material.specularMap.encoding).to.equal('rgbe');
            expect(material.sheenMap.encoding).to.equal('rgbp');
            expect(material.normalMap.type).to.equal(TEXTURETYPE_SWIZZLEGGGR);

            expectSameShaderAfterLoad(material, [light, emissive, specular, sheen, normal]);
        });

        it('assigns a placeholder of the environment atlas type', async function () {
            const atlas = pendingTexture('envAtlas', { type: 'rgbp' });
            const material = await loadMaterial(new Asset('material', 'material', null, { envAtlas: atlas.id }));

            expect(material.envAtlas.encoding).to.equal('rgbp');
            expectSameShaderAfterLoad(material, [atlas]);
        });

        it('assigns the same placeholders again when the textures unload', async function () {
            const diffuse = pendingTexture('diffuseMap', { srgb: true });
            const packed = pendingTexture('packed');
            const material = await loadMaterial(new Asset('material', 'material', null, {
                useMetalness: true, diffuseMap: diffuse.id, glossMap: packed.id, metalnessMap: packed.id
            }));
            const placeholders = [material.diffuseMap, material.glossMap];

            const instance = meshInstance(material);
            const shader = drawnShader(instance);
            completeLoad(diffuse);
            completeLoad(packed);

            diffuse.unload();
            packed.unload();
            expect([material.diffuseMap, material.glossMap]).to.eql(placeholders);
            expect(material.metalnessMap).to.equal(material.glossMap);
            expect(drawnShader(instance)).to.equal(shader);
            expect(neededShader(instance)).to.equal(shader);
        });

        describe('copies', function () {

            referenceKinds.forEach((kind) => {
                it(`gives a copy made while the material waits the textures it references by ${kind.label}, without changing the shader of the copy`, async function () {
                    const [diffuse, gloss] = colorAndGloss(kind);
                    const material = await kind.load(diffuse, gloss);
                    const copy = material.clone();

                    expectSameShaderAfterLoad(copy, [gloss, diffuse]);
                    expect(material.diffuseMap).to.equal(diffuse.resource);
                    expect(material.glossMap).to.equal(gloss.resource);
                });
            });

            it('gives copies of copies the textures, and a texture asset referenced by several maps to each of them', async function () {
                const packed = pendingTexture('packed');
                const normal = pendingTexture('normalMap');
                const material = await loadMaterial(new Asset('material', 'material', null, {
                    useMetalness: true, aoMap: packed.id, glossMap: packed.id, normalMap: normal.id
                }));
                const copy = material.clone();
                const copyOfCopy = copy.clone();

                completeLoad(packed);
                completeLoad(normal);
                for (const target of [copy, copyOfCopy]) {
                    expect(target.aoMap).to.equal(packed.resource);
                    expect(target.glossMap).to.equal(packed.resource);
                    expect(target.normalMap).to.equal(normal.resource);
                }
            });

            it('keeps a texture assigned to a copy', async function () {
                const [diffuse, gloss] = colorAndGloss(referenceKinds[0]);
                const material = await loadById(diffuse, gloss);
                const copy = material.clone();
                const texture = new Texture(app.graphicsDevice, { width: 4, height: 4, format: PIXELFORMAT_RGBA8 });
                copy.diffuseMap = texture;

                completeLoad(diffuse);
                completeLoad(gloss);
                expect(copy.diffuseMap).to.equal(texture);
                expect(copy.glossMap).to.equal(gloss.resource);
            });

            it('gives a copy the textures of the material it was copied from last', async function () {
                const [diffuse, gloss] = colorAndGloss(referenceKinds[0]);
                const material = await loadById(diffuse, gloss);
                const other = pendingTexture('other');
                const otherMaterial = await loadMaterial(new Asset('other', 'material', null, { diffuseMap: other.id }));
                const copy = material.clone().copy(otherMaterial);

                completeLoad(diffuse);
                completeLoad(other);
                expect(copy.diffuseMap).to.equal(other.resource);
            });

            // the ways to make a copy of the material of a material asset
            const copyKinds = [
                { label: 'a clone', make: ({ material }) => material.clone() },
                { label: 'a copy', make: ({ material }) => new StandardMaterial().copy(material) },
                {
                    label: 'a dynamic batch',
                    make: ({ materialAsset }) => {
                        const group = app.batcher.addGroup('dynamic', true, 100);
                        for (let i = 0; i < 2; i++) {
                            const entity = new Entity();
                            entity.addComponent('render', { type: 'box', materialAssets: [materialAsset.id], batchGroupId: group.id });
                            app.root.addChild(entity);
                        }
                        app.batcher.updateAll();
                        return app.batcher._batchList[0].meshInstance.material;
                    }
                }
            ];

            // whether no material tracks its copies or is tracked as a copy
            const expectReleased = (...materials) => {
                for (const material of materials) {
                    expect(material._pendingCopies).to.equal(null);
                    expect(material._pendingSource).to.equal(null);
                }
            };

            copyKinds.forEach((copyKind) => {
                it(`gives ${copyKind.label} the textures, when a texture loads from within the load event of another`, async function () {
                    const [diffuse, gloss] = colorAndGloss(referenceKinds[0]);
                    completeLoad(gloss);
                    const materialAsset = new Asset('material', 'material', null, {
                        useMetalness: true, diffuseMap: diffuse.id, glossMap: gloss.id
                    });
                    const material = await loadMaterial(materialAsset);
                    const copy = copyKind.make({ material, materialAsset });

                    // the asset registry fires its load event before the load event of the asset,
                    // which the material handles, so the gloss loads before that of the diffuse
                    app.assets.on('load', (asset) => {
                        if (asset === diffuse) {
                            completeLoad(gloss);
                        }
                    });
                    completeLoad(diffuse);
                    expect(material.diffuseMap).to.equal(diffuse.resource);
                    expect(copy.diffuseMap).to.equal(diffuse.resource);
                    expectReleased(material, copy);
                });
            });

            it('gives a copy the textures after a texture was assigned to the map of the material', async function () {
                const [diffuse, gloss] = colorAndGloss(referenceKinds[0]);
                const material = await loadById(diffuse, gloss);
                const copy = material.clone();
                material.diffuseMap = new Texture(app.graphicsDevice, { width: 4, height: 4, format: PIXELFORMAT_RGBA8 });

                completeLoad(gloss);
                completeLoad(diffuse);
                expect(copy.diffuseMap).to.equal(diffuse.resource);
                expect(copy.glossMap).to.equal(gloss.resource);
                expectReleased(material, copy);
            });

            it('stops tracking the copies once the material has all its textures', async function () {
                const [diffuse, gloss] = colorAndGloss(referenceKinds[0]);
                const material = await loadById(diffuse, gloss);
                const copy = material.clone();

                completeLoad(diffuse);
                expect(material._pendingCopies.size).to.equal(1);
                expect(copy._pendingSource).to.equal(material);

                completeLoad(gloss);
                expectReleased(material, copy, material.clone());
            });

            it('skips a destroyed copy', async function () {
                const [diffuse, gloss] = colorAndGloss(referenceKinds[0]);
                const material = await loadById(diffuse, gloss);
                material.clone().destroy();

                completeLoad(diffuse);
                expect(material.diffuseMap).to.equal(diffuse.resource);
                expect(material._pendingCopies.size).to.equal(0);
            });

            it('gives a copy made while a texture is unloaded the texture when it loads again', async function () {
                const diffuse = pendingTexture('diffuseMap', { srgb: true });
                completeLoad(diffuse);
                const material = await loadMaterial(new Asset('material', 'material', null, { diffuseMap: diffuse.id }));
                expect(material._pendingCopies).to.equal(null);

                diffuse.unload();
                const copy = material.clone();
                completeLoad(diffuse);
                expect(copy.diffuseMap).to.equal(diffuse.resource);
            });

            it('gives a copy made while a texture asset is removed the texture when it is added again, after another texture loads', async function () {
                const [diffuse, gloss] = colorAndGloss(referenceKinds[0]);
                completeLoad(diffuse);
                const material = await loadById(diffuse, gloss);

                app.assets.remove(diffuse);
                const copy = material.clone();
                completeLoad(gloss);

                // the asset is still loaded, so it is assigned as it is added, without a load
                app.assets.add(diffuse);
                expect(material.diffuseMap).to.equal(diffuse.resource);
                expect(copy.diffuseMap).to.equal(diffuse.resource);
            });

            it('stops tracking the copies once the data of the material asset no longer references the textures it waited for', async function () {
                const diffuse = pendingTexture('diffuseMap', { srgb: true });
                const materialAsset = new Asset('material', 'material', null, { diffuseMap: diffuse.id });
                const material = await loadMaterial(materialAsset);
                const copy = material.clone();

                materialAsset.data = { diffuseMap: null };
                expectReleased(material, copy);

                // no copy made since is tracked
                for (let i = 0; i < 100; i++) {
                    material.clone().destroy();
                }
                expect(material._pendingCopies).to.equal(null);
            });

            it('stops tracking the copies once the data of the material asset references loaded textures instead', async function () {
                const diffuse = pendingTexture('diffuseMap', { srgb: true });
                const loaded = pendingTexture('loaded', { srgb: true });
                completeLoad(loaded);
                const materialAsset = new Asset('material', 'material', null, { diffuseMap: diffuse.id });
                const material = await loadMaterial(materialAsset);
                const copy = material.clone();

                materialAsset.data = { diffuseMap: loaded.id };
                expect(material.diffuseMap).to.equal(loaded.resource);
                expectReleased(material, copy);
            });

            it('stops tracking the copies of a material referencing a texture asset which does not exist', async function () {
                const gloss = pendingTexture('glossMap');
                const material = await loadMaterial(new Asset('material', 'material', null, { glossMap: gloss.id, diffuseMap: 987654 }));
                material.clone();

                completeLoad(gloss);
                expect(material._pendingCopies).to.equal(null);
            });

            it('gives a dynamic batch built while the material waits the textures', async function () {
                const diffuse = pendingTexture('diffuseMap', { srgb: true });
                const materialAsset = new Asset('material', 'material', null, { diffuseMap: diffuse.id });
                const material = await loadMaterial(materialAsset);

                const group = app.batcher.addGroup('dynamic', true, 100);
                for (let i = 0; i < 2; i++) {
                    const entity = new Entity();
                    entity.addComponent('render', { type: 'box', materialAssets: [materialAsset.id], batchGroupId: group.id });
                    app.root.addChild(entity);
                }
                app.batcher.updateAll();
                const batchMaterial = app.batcher._batchList[0].meshInstance.material;
                expect(batchMaterial).to.not.equal(material);

                completeLoad(diffuse);
                expect(batchMaterial.diffuseMap).to.equal(diffuse.resource);
            });

            // runs the garbage collector until the referent is gone or the attempts run out; a
            // deref keeps its target alive for the rest of the current job, so gc and deref run
            // in different jobs
            const tick = () => new Promise((resolve) => {
                setTimeout(resolve, 0);
            });
            const collected = async (ref, attempts = 10) => {
                if (attempts === 0) {
                    return false;
                }
                global.gc();
                await tick();
                const alive = ref.deref() !== undefined;
                await tick();
                return alive ? collected(ref, attempts - 1) : true;
            };

            it('lets a copy dropped while the material waits be garbage collected', async function () {
                if (typeof global.gc !== 'function') {
                    this.skip();
                }

                const [diffuse, gloss] = colorAndGloss(referenceKinds[0]);
                const material = await loadById(diffuse, gloss);
                const ref = new WeakRef(material.clone());

                expect(await collected(ref)).to.equal(true);
                completeLoad(diffuse);
                expect(material._pendingCopies.size).to.equal(0);
            });
        });
    });

    describe('assets out of the registry', function () {

        const PATH_MAPPED_URL = '/test/assets/materials/path-mapped.json';
        const DIFFUSE_URL = '/test/assets/materials/textures/diffuse.png';
        const faceUrls = ['posx.png', 'negx.png', 'posy.png', 'negy.png', 'posz.png', 'negz.png'];

        // the image loads, which wait for the test to complete them
        let pendingImages;
        const completeLoads = () => pendingImages.splice(0).forEach(complete => complete());

        beforeEach(function () {
            pendingImages = [];

            // images can't be decoded here, so the image parser skips the decode and creates the
            // texture it would create for a PNG or JPG image
            const imgParser = app.loader.getHandler('texture').imgParser;
            imgParser.load = (url, callback) => pendingImages.push(() => callback(null, {}));
            imgParser.open = (url, data, device, textureOptions) => new Texture(device, {
                width: 4, height: 4, format: PIXELFORMAT_RGBA8, ...textureOptions
            });
        });

        const loadMaterial = asset => new Promise((resolve, reject) => {
            asset.ready(() => resolve(asset.resource));
            asset.on('error', err => reject(new Error(err)));
            app.assets.add(asset);
            app.assets.load(asset);
        });

        // the ways a material references a texture: by the id of its asset, and by a path from
        // the material
        const referenceKinds = [{
            label: 'id',
            load: texture => loadMaterial(new Asset('material', 'material', null, { diffuseMap: texture.id }))
        }, {
            label: 'path',
            load: () => loadMaterial(new Asset('material', 'material', { url: PATH_MAPPED_URL }))
        }];

        // a material whose diffuse map waits for its texture asset, which is loading
        const loadMaterialOfTexture = async (kind) => {
            const texture = new Asset('diffuseMap', 'texture', { url: DIFFUSE_URL }, { srgb: true });
            app.assets.add(texture);
            const material = await kind.load(texture);

            const placeholder = material.diffuseMap;
            expect(app.loader.getHandler('material')._placeholders.has(placeholder)).to.equal(true);
            expect(texture.loading).to.equal(true);
            return { texture, material, placeholder };
        };

        referenceKinds.forEach((kind) => {

            it(`keeps the placeholder of a map referencing a texture by ${kind.label} when the texture loads after its asset was removed, and assigns the texture once the asset is added again`, async function () {
                const { texture, material, placeholder } = await loadMaterialOfTexture(kind);

                app.assets.remove(texture);
                const copy = material.clone();
                completeLoads();
                expect(texture.resource).to.be.an.instanceof(Texture);
                expect(material.diffuseMap).to.equal(placeholder);
                expect(copy.diffuseMap).to.equal(placeholder);
                expect(material._assetReferences.diffuseMap.asset).to.equal(null);

                // the asset is added already loaded
                app.assets.add(texture);
                expect(material.diffuseMap).to.equal(texture.resource);
                expect(copy.diffuseMap).to.equal(texture.resource);
                expect(material._pendingCopies).to.equal(null);
            });

            it(`leaves a map referencing a texture by ${kind.label} alone when a removed asset loads, once another is registered in its place`, async function () {
                const { texture, material } = await loadMaterialOfTexture(kind);

                // the asset which takes the place of the first is loaded
                app.assets.remove(texture);
                const second = new Asset('diffuseMap', 'texture', { url: DIFFUSE_URL }, { srgb: true });
                second.id = texture.id;
                second.resource = new Texture(app.graphicsDevice, { width: 4, height: 4, format: PIXELFORMAT_RGBA8 });
                second.loaded = true;
                app.assets.add(second);
                expect(material.diffuseMap).to.equal(second.resource);

                completeLoads();
                expect(texture.resource).to.not.equal(second.resource);
                expect(material.diffuseMap).to.equal(second.resource);
            });

        });

        // the material no longer follows an asset which is out of the registry, so what is
        // assigned to the map since is not replaced with a placeholder
        it('keeps a texture assigned to a map since its texture asset was removed, when the asset unloads', async function () {
            const { texture, material, placeholder } = await loadMaterialOfTexture(referenceKinds[0]);
            completeLoads();
            expect(material.diffuseMap).to.equal(texture.resource);

            app.assets.remove(texture);
            expect(material.diffuseMap).to.equal(placeholder);
            const assigned = texture.resource;
            material.diffuseMap = assigned;

            texture.unload();
            expect(material.diffuseMap).to.equal(assigned);
        });

        // a cubemap asset of six faces, which loads once the test completes the loads of its faces
        const addCubemap = () => {
            const cubemap = new Asset('sky', 'cubemap', null, { textures: faceUrls });
            cubemap.loadFaces = true;
            app.assets.add(cubemap);
            return cubemap;
        };

        const loadMaterialOfCubemap = cubemap => loadMaterial(new Asset('material', 'material', null, { cubeMap: cubemap.id }));

        it('reflects no cubemap which loads after its asset was removed, and reflects it once the asset is added again', async function () {
            const cubemap = addCubemap();
            const material = await loadMaterialOfCubemap(cubemap);
            expect(cubemap.loading).to.equal(true);
            expect(material.cubeMap).to.equal(null);

            app.assets.remove(cubemap);
            completeLoads();
            expect(cubemap.loaded).to.equal(true);
            expect(cubemap.resource).to.be.an.instanceof(Texture);
            expect(material.cubeMap).to.equal(null);
            expect(material._assetReferences.cubeMap.asset).to.equal(null);

            // the asset is added already loaded
            app.assets.add(cubemap);
            expect(material.cubeMap).to.equal(cubemap.resource);
        });

        it('keeps a cubemap assigned since its cubemap asset was removed, when the asset unloads', async function () {
            const cubemap = addCubemap();
            const material = await loadMaterialOfCubemap(cubemap);
            completeLoads();
            expect(material.cubeMap).to.equal(cubemap.resource);

            app.assets.remove(cubemap);
            expect(material.cubeMap).to.equal(null);
            const assigned = cubemap.resource;
            material.cubeMap = assigned;

            cubemap.unload();
            expect(material.cubeMap).to.equal(assigned);
        });

    });

    describe('cubemaps', function () {

        const faceUrls = ['posx.png', 'negx.png', 'posy.png', 'negy.png', 'posz.png', 'negz.png'];

        beforeEach(function () {
            const textureHandler = app.loader.getHandler('texture');

            // images can't be decoded here, so the image parser skips the decode and creates the
            // texture it would create for a PNG or JPG image
            const imgParser = textureHandler.imgParser;
            imgParser.load = (url, callback) => callback(null, {});
            imgParser.open = (url, data, device, textureOptions) => new Texture(device, {
                width: 4, height: 4, format: PIXELFORMAT_RGBA8, ...textureOptions
            });

            // a dds file of prefiltered data is a cubemap with a mip level for each prefiltered cubemap
            const ddsParser = textureHandler._parsers.find(parser => parser instanceof DdsParser);
            ddsParser.load = (url, callback) => callback(null, {});
            ddsParser.open = (url, data, device, textureOptions) => new Texture(device, {
                ...textureOptions, cubemap: true, width: 128, height: 128, format: PIXELFORMAT_RGBA8, mipmaps: false
            });
        });

        // the ways a cubemap asset provides the reflection of a material
        const cubemapKinds = [
            { label: 'faces', file: null },
            { label: 'faces and an env atlas', file: { url: 'sky.png', filename: 'sky.png' } },
            { label: 'faces and prefiltered cubemaps', file: { url: 'sky.dds', filename: 'sky.dds' } }
        ];

        const loadCubemap = kind => new Promise((resolve, reject) => {
            const asset = new Asset('sky', 'cubemap', kind.file, { textures: faceUrls });
            asset.loadFaces = true;
            asset.ready(resolve);
            asset.once('error', err => reject(new Error(err)));
            app.assets.add(asset);
            app.assets.load(asset);
        });

        // resolves once the asset loads, when loading it again
        const reload = asset => new Promise((resolve) => {
            asset.once('load', resolve);
            app.assets.load(asset);
        });

        const loadMaterial = asset => new Promise((resolve, reject) => {
            asset.ready(() => resolve(asset.resource));
            asset.on('error', err => reject(new Error(err)));
            app.assets.add(asset);
            app.assets.load(asset);
        });

        const loadMaterialOf = cubemap => loadMaterial(new Asset('material', 'material', null, { cubeMap: cubemap.id }));

        // the environment the material reflects, as assigned by the cubemap asset
        const environment = material => ({
            cubeMap: material.cubeMap,
            envAtlas: material.envAtlas,
            prefiltered: material.prefilteredCubemaps.filter(t => t).length
        });

        // what each kind of cubemap asset assigns to the material
        const expectAssigned = (material, cubemap, kind) => {
            const [faces, ...prefiltered] = cubemap.resources;
            expect(material.cubeMap).to.equal(faces);
            if (kind.file === null) {
                expect(material.envAtlas).to.equal(null);
            } else if (prefiltered.every(t => t)) {
                expect(material.prefilteredCubemaps).to.deep.equal(prefiltered);
                expect(material.envAtlas).to.not.equal(null);
            } else {
                expect(material.envAtlas).to.equal(prefiltered[0]);
            }
        };

        const expectReleased = (material) => {
            expect(environment(material)).to.deep.equal({ cubeMap: null, envAtlas: null, prefiltered: 0 });
        };

        cubemapKinds.forEach((kind) => {

            it(`releases a cubemap of ${kind.label} when it unloads, rather than drawing with its destroyed textures`, async function () {
                const cubemap = await loadCubemap(kind);
                const material = await loadMaterialOf(cubemap);
                const resources = cubemap.resources.filter(t => t);
                expectAssigned(material, cubemap, kind);

                cubemap.unload();

                // the asset destroyed its textures
                for (const texture of resources) {
                    expect(texture.device).to.equal(null);
                }
                expectReleased(material);
            });

            it(`assigns a cubemap of ${kind.label} again when it loads after an unload`, async function () {
                const cubemap = await loadCubemap(kind);
                const material = await loadMaterialOf(cubemap);

                cubemap.unload();
                await reload(cubemap);

                expect(material.cubeMap).to.not.equal(null);
                expectAssigned(material, cubemap, kind);
            });

            it(`releases a cubemap of ${kind.label} when it is removed from the registry`, async function () {
                const cubemap = await loadCubemap(kind);
                const material = await loadMaterialOf(cubemap);

                app.assets.remove(cubemap);

                expectReleased(material);
            });

            // whether the cubemap asset is in the registry by the time the material references it
            [true, false].forEach((registeredFirst) => {

                const when = registeredFirst ? 'before' : 'after';

                it(`assigns a loaded cubemap of ${kind.label} registered ${when} the material loads, each time it is added again`, async function () {
                    const cubemap = await loadCubemap(kind);
                    if (!registeredFirst) {
                        app.assets.remove(cubemap);
                    }

                    const material = await loadMaterialOf(cubemap);
                    if (!registeredFirst) {
                        expectReleased(material);
                        app.assets.add(cubemap);
                    }
                    expectAssigned(material, cubemap, kind);

                    for (let cycle = 0; cycle < 2; cycle++) {
                        app.assets.remove(cubemap);
                        expectReleased(material);

                        app.assets.add(cubemap);
                        expectAssigned(material, cubemap, kind);
                    }
                });
            });
        });

        it('draws with the shader it was drawn with before the cubemap loaded, once the cubemap unloads', async function () {
            // the faces load once the test lets them
            const pendingFaces = [];
            app.loader.getHandler('texture').imgParser.load = (url, callback) => pendingFaces.push(() => callback(null, {}));

            const cubemap = new Asset('sky', 'cubemap', null, { textures: faceUrls });
            cubemap.loadFaces = true;
            app.assets.add(cubemap);

            const material = await loadMaterialOf(cubemap);
            expect(material.cubeMap).to.equal(null);
            const instance = new MeshInstance(Mesh.fromGeometry(app.graphicsDevice, new BoxGeometry()), material, new GraphNode());
            const lightList = new LightList();
            const cameraShaderParams = new CameraShaderParams();
            const shader = () => {
                material.prepareForRender(app.graphicsDevice, app.scene);
                const viewUniformFormat = app.renderer.getViewUniformFormat(false, lightList);
                return instance.getShaderInstance(SHADER_FORWARD, lightList, app.scene, cameraShaderParams, viewUniformFormat).shader;
            };

            const before = shader();
            const loaded = new Promise((resolve) => {
                cubemap.ready(resolve);
            });
            pendingFaces.forEach(load => load());
            await loaded;
            expect(material.cubeMap).to.equal(cubemap.resource);
            expect(shader()).to.not.equal(before);

            cubemap.unload();
            expect(shader()).to.equal(before);
        });

        it('releases a cubemap from each material referencing it', async function () {
            const cubemap = await loadCubemap(cubemapKinds[1]);
            const materials = [await loadMaterialOf(cubemap), await loadMaterialOf(cubemap)];

            cubemap.unload();

            materials.forEach(expectReleased);
        });

        it('keeps a cubemap assigned to the material since the cubemap asset loaded', async function () {
            const cubemap = await loadCubemap(cubemapKinds[0]);
            const material = await loadMaterialOf(cubemap);

            const other = new Texture(app.graphicsDevice, { cubemap: true, width: 4, height: 4, format: PIXELFORMAT_RGBA8 });
            material.cubeMap = other;
            cubemap.unload();

            expect(material.cubeMap).to.equal(other);
        });

        it('keeps the cubemap of another asset, once the material asset references it instead', async function () {
            const first = await loadCubemap(cubemapKinds[1]);
            const second = await loadCubemap(cubemapKinds[1]);
            const materialAsset = new Asset('material', 'material', null, { cubeMap: first.id });
            const material = await loadMaterial(materialAsset);

            materialAsset.data = { cubeMap: second.id };
            expectAssigned(material, second, cubemapKinds[1]);

            first.unload();
            expectAssigned(material, second, cubemapKinds[1]);
        });

        it('releases the env atlas of a cubemap asset once its cubemap was replaced', async function () {
            const cubemap = await loadCubemap(cubemapKinds[1]);
            const material = await loadMaterialOf(cubemap);

            const other = new Texture(app.graphicsDevice, { cubemap: true, width: 4, height: 4, format: PIXELFORMAT_RGBA8 });
            material.cubeMap = other;
            cubemap.unload();

            expect(material.cubeMap).to.equal(other);
            expect(material.envAtlas).to.equal(null);
        });

        it('releases the prefiltered cubemaps of a cubemap asset once its cubemap was replaced', async function () {
            const cubemap = await loadCubemap(cubemapKinds[2]);
            const material = await loadMaterialOf(cubemap);

            const other = new Texture(app.graphicsDevice, { cubemap: true, width: 4, height: 4, format: PIXELFORMAT_RGBA8 });
            material.cubeMap = other;
            cubemap.unload();

            expect(material.cubeMap).to.equal(other);
            expect(material.envAtlas).to.equal(null);
            expect(material.prefilteredCubemaps.filter(t => t).length).to.equal(0);
        });

        it('keeps prefiltered cubemaps assigned since the cubemap asset loaded, and the env atlas generated from them', async function () {
            const cubemap = await loadCubemap(cubemapKinds[2]);
            const material = await loadMaterialOf(cubemap);

            const replacement = [128, 64, 32, 16, 8, 4].map(size => new Texture(app.graphicsDevice, {
                cubemap: true, width: size, height: size, format: PIXELFORMAT_RGBA8, mipmaps: false
            }));
            material.prefilteredCubemaps = replacement;
            const envAtlas = material.envAtlas;
            expect(envAtlas).to.not.equal(null);

            cubemap.unload();

            expect(material.cubeMap).to.equal(null);
            expect(material.prefilteredCubemaps).to.deep.equal(replacement);
            expect(material.envAtlas).to.equal(envAtlas);
            expect(envAtlas.device).to.not.equal(null);
        });

        it('keeps an env atlas assigned since the cubemap asset of prefiltered cubemaps loaded', async function () {
            const cubemap = await loadCubemap(cubemapKinds[2]);
            const material = await loadMaterialOf(cubemap);
            const generated = material.envAtlas;

            const envAtlas = new Texture(app.graphicsDevice, { width: 8, height: 8, format: PIXELFORMAT_RGBA8 });
            material.envAtlas = envAtlas;
            cubemap.unload();

            expect(material.cubeMap).to.equal(null);
            expect(material.prefilteredCubemaps.filter(t => t).length).to.equal(0);
            expect(material.envAtlas).to.equal(envAtlas);
            expect(envAtlas.device).to.not.equal(null);

            // the env atlas generated from the prefiltered cubemaps is destroyed instead
            expect(generated).to.not.equal(envAtlas);
            expect(generated.device).to.equal(null);
        });

        it('destroys the env atlas generated from the prefiltered cubemaps of a cubemap asset, once the env atlas of the material was cleared', async function () {
            const cubemap = await loadCubemap(cubemapKinds[2]);
            const material = await loadMaterialOf(cubemap);
            const generated = material.envAtlas;
            expect(generated.device).to.not.equal(null);

            material.envAtlas = null;
            cubemap.unload();

            expect(material.envAtlas).to.equal(null);
            expect(generated.device).to.equal(null);
        });

        it('destroys the env atlas generated from the prefiltered cubemaps of a cubemap asset when it unloads', async function () {
            const cubemap = await loadCubemap(cubemapKinds[2]);
            const material = await loadMaterialOf(cubemap);
            const generated = material.envAtlas;

            cubemap.unload();

            expect(material.envAtlas).to.equal(null);
            expect(generated.device).to.equal(null);
        });

        it('keeps an env atlas assigned since the cubemap asset loaded', async function () {
            const cubemap = await loadCubemap(cubemapKinds[1]);
            const material = await loadMaterialOf(cubemap);

            const envAtlas = new Texture(app.graphicsDevice, { width: 8, height: 8, format: PIXELFORMAT_RGBA8 });
            material.envAtlas = envAtlas;
            cubemap.unload();

            expect(material.cubeMap).to.equal(null);
            expect(material.envAtlas).to.equal(envAtlas);
        });
    });
});
