import { expect } from 'chai';

import { Asset } from '../../../../src/framework/asset/asset.js';
import { Entity } from '../../../../src/framework/entity.js';
import { BatchGroup } from '../../../../src/scene/batching/batch-group.js';
import { LAYERID_WORLD, SHADOW_CASCADE_0, SHADOW_CASCADE_1, SHADOW_CASCADE_ALL } from '../../../../src/scene/constants.js';
import { BoxGeometry } from '../../../../src/scene/geometry/box-geometry.js';
import { StandardMaterial } from '../../../../src/scene/materials/standard-material.js';
import { Mesh } from '../../../../src/scene/mesh.js';
import { Render } from '../../../../src/scene/render.js';
import { createApp } from '../../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../../jsdom.mjs';

describe('RenderComponent', function () {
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

    describe('#onBeforeRemove', function () {

        it('unsubscribes from all four entity hierarchy events', function () {
            const e = new Entity();
            app.root.addChild(e);
            e.addComponent('render', { type: 'box' });

            expect(e.hasEvent('remove')).to.equal(true);
            expect(e.hasEvent('removehierarchy')).to.equal(true);
            expect(e.hasEvent('insert')).to.equal(true);
            expect(e.hasEvent('inserthierarchy')).to.equal(true);

            e.removeComponent('render');

            expect(e.hasEvent('remove')).to.equal(false);
            expect(e.hasEvent('removehierarchy')).to.equal(false);
            expect(e.hasEvent('insert')).to.equal(false);
            expect(e.hasEvent('inserthierarchy')).to.equal(false);
        });

        it('removes the entity from its batch group', function () {
            const group = app.batcher.addGroup('test', false, 100);

            const e = new Entity();
            app.root.addChild(e);
            e.addComponent('render', { type: 'box', batchGroupId: group.id });

            const nodes = app.batcher._batchGroups[group.id]._obj[BatchGroup.RENDER];
            expect(nodes).to.include(e);

            e.removeComponent('render');

            expect(nodes).to.not.include(e);
        });

        it('removes the mesh instances from their layers', function () {
            const e = new Entity();
            app.root.addChild(e);
            e.addComponent('render', { type: 'box' });

            const worldLayer = app.scene.layers.getLayerById(LAYERID_WORLD);
            expect(worldLayer.meshInstances.length).to.equal(1);

            e.removeComponent('render');

            expect(worldLayer.meshInstances.length).to.equal(0);
        });

    });

    describe('#type', function () {

        it('rebuilds the dynamic batch with the new mesh instances', function () {
            const group = app.batcher.addGroup('test', true, 100);

            const entities = ['e1', 'e2'].map((name) => {
                const e = new Entity(name);
                app.root.addChild(e);
                e.addComponent('render', { type: 'box', batchGroupId: group.id });
                return e;
            });
            app.batcher.updateAll();
            expect(app.batcher._batchList.length).to.equal(1);

            // this destroys the mesh instances the batch was built from
            entities[0].render.type = 'sphere';

            expect(() => app.batcher.updateAll()).to.not.throw();
            expect(app.batcher._batchList.length).to.equal(1);
            expect(app.batcher._batchList[0].origMeshInstances).to.include(entities[0].render.meshInstances[0]);
        });

    });

    describe('#shadowCascadeMask', function () {

        it('defaults to all cascades and is assigned to the mesh instances', function () {
            const e = new Entity();
            app.root.addChild(e);
            e.addComponent('render', { type: 'box' });

            expect(e.render.shadowCascadeMask).to.equal(SHADOW_CASCADE_ALL);
            expect(e.render.meshInstances[0].shadowCascadeMask).to.equal(SHADOW_CASCADE_ALL);
        });

        it('can be initialized from the component data', function () {
            const mask = SHADOW_CASCADE_0 | SHADOW_CASCADE_1;

            const e = new Entity();
            app.root.addChild(e);
            e.addComponent('render', { type: 'box', shadowCascadeMask: mask });

            expect(e.render.shadowCascadeMask).to.equal(mask);
            expect(e.render.meshInstances[0].shadowCascadeMask).to.equal(mask);
        });

        it('is applied to the existing mesh instances when set', function () {
            const e = new Entity();
            app.root.addChild(e);
            e.addComponent('render', { type: 'box' });

            e.render.shadowCascadeMask = SHADOW_CASCADE_0;

            expect(e.render.meshInstances[0].shadowCascadeMask).to.equal(SHADOW_CASCADE_0);
        });

        it('is applied to mesh instances created after it was set', function () {
            const e = new Entity();
            app.root.addChild(e);
            e.addComponent('render', { type: 'box' });

            e.render.shadowCascadeMask = SHADOW_CASCADE_0;

            // this recreates the mesh instances
            e.render.type = 'sphere';

            expect(e.render.meshInstances[0].shadowCascadeMask).to.equal(SHADOW_CASCADE_0);
        });

        it('is preserved when the entity is cloned', function () {
            const e = new Entity();
            app.root.addChild(e);
            e.addComponent('render', { type: 'box', shadowCascadeMask: SHADOW_CASCADE_1 });

            const clone = e.clone();
            app.root.addChild(clone);

            expect(clone.render.shadowCascadeMask).to.equal(SHADOW_CASCADE_1);
            expect(clone.render.meshInstances[0].shadowCascadeMask).to.equal(SHADOW_CASCADE_1);
        });

    });

    describe('asset added to the registry again', function () {

        // whether an asset is in the registry by the time the component references it
        const orders = [
            { label: 'registered before it is assigned', registeredFirst: true },
            { label: 'registered after it is assigned', registeredFirst: false }
        ];

        // a loaded render asset of one mesh
        const createRenderAsset = () => {
            const render = new Render();
            render.meshes = [Mesh.fromGeometry(app.graphicsDevice, new BoxGeometry())];
            const asset = new Asset('render', 'render');
            asset.resource = render;
            asset.loaded = true;
            return asset;
        };

        // a loaded material asset
        const createMaterialAsset = () => {
            const asset = new Asset('material', 'material');
            asset.resource = new StandardMaterial();
            asset.loaded = true;
            return asset;
        };

        // adds an entity with a render component, registering the assets before or after
        const createEntity = (data, assets, registeredFirst) => {
            const e = new Entity();
            app.root.addChild(e);
            if (registeredFirst) {
                assets.forEach(asset => app.assets.add(asset));
            }
            e.addComponent('render', data);
            if (!registeredFirst) {
                assets.forEach(asset => app.assets.add(asset));
            }
            return e;
        };

        orders.forEach((order) => {

            it(`renders a render asset ${order.label}, each time it is added again`, function () {
                const asset = createRenderAsset();
                const mesh = asset.resource.meshes[0];
                const data = { type: 'asset', asset: asset.id };
                const e = createEntity(data, [asset], order.registeredFirst);

                const worldLayer = app.scene.layers.getLayerById(LAYERID_WORLD);
                expect(e.render.meshInstances.length).to.equal(1);
                expect(e.render.meshInstances[0].mesh).to.equal(mesh);
                expect(worldLayer.meshInstances).to.have.ordered.members(e.render.meshInstances);

                for (let cycle = 0; cycle < 2; cycle++) {
                    app.assets.remove(asset);
                    expect(e.render.meshInstances.length).to.equal(0);
                    expect(worldLayer.meshInstances.length).to.equal(0);

                    app.assets.add(asset);
                    const { meshInstances } = e.render;
                    expect(meshInstances.length).to.equal(1);
                    expect(meshInstances[0].mesh).to.equal(mesh);
                    expect(worldLayer.meshInstances).to.have.ordered.members(meshInstances);
                }

                // the render asset still drives the component, and through one listener
                const meshes = [mesh, Mesh.fromGeometry(app.graphicsDevice, new BoxGeometry())];
                asset.resource.meshes = meshes;
                expect(e.render.meshInstances.map(mi => mi.mesh)).to.have.ordered.members(meshes);
                expect(worldLayer.meshInstances).to.have.ordered.members(e.render.meshInstances);
                expect(asset.resource._callbacks.get('set:meshes').length).to.equal(1);
            });

            it(`renders with a material asset ${order.label}, each time it is added again`, function () {
                const asset = createMaterialAsset();
                const data = { type: 'box', materialAssets: [asset.id] };
                const e = createEntity(data, [asset], order.registeredFirst);
                const defaultMaterial = app.systems.render.defaultMaterial;

                expect(e.render.meshInstances[0].material).to.equal(asset.resource);
                expect(e.render.material).to.equal(asset.resource);

                for (let cycle = 0; cycle < 2; cycle++) {
                    app.assets.remove(asset);
                    expect(e.render.meshInstances[0].material).to.equal(defaultMaterial);
                    expect(e.render.material).to.equal(defaultMaterial);

                    app.assets.add(asset);
                    expect(e.render.meshInstances[0].material).to.equal(asset.resource);
                    expect(e.render.material).to.equal(asset.resource);
                }
            });

            it(`renders a render asset and its material asset, ${order.label}, added again in either order`, function () {
                const renderAsset = createRenderAsset();
                const materialAsset = createMaterialAsset();
                const e = createEntity({
                    type: 'asset', asset: renderAsset.id, materialAssets: [materialAsset.id]
                }, [renderAsset, materialAsset], order.registeredFirst);

                expect(e.render.meshInstances.length).to.equal(1);
                expect(e.render.meshInstances[0].material).to.equal(materialAsset.resource);

                [[renderAsset, materialAsset], [materialAsset, renderAsset]].forEach((assets) => {
                    assets.forEach(asset => app.assets.remove(asset));
                    expect(e.render.meshInstances.length).to.equal(0);

                    assets.forEach(asset => app.assets.add(asset));
                    expect(e.render.meshInstances.length).to.equal(1);
                    expect(e.render.meshInstances[0].material).to.equal(materialAsset.resource);
                });
            });

        });

        // the type of the component can change to a primitive after the asset is assigned; the
        // slot keeps the asset, which is no longer what the component renders
        describe('component of a primitive type', function () {

            // a registered render asset whose load the test completes, see completeLoad
            const createPendingRenderAsset = () => {
                const asset = new Asset('render', 'render');
                asset.loading = true;
                app.assets.add(asset);
                return asset;
            };

            // completes the load of a pending render asset, firing the events the asset registry
            // fires
            const completeLoad = (asset) => {
                const render = new Render();
                render.meshes = [Mesh.fromGeometry(app.graphicsDevice, new BoxGeometry())];
                asset.resource = render;
                asset.loading = false;
                asset.loaded = true;
                app.assets.fire('load', asset);
                app.assets.fire(`load:${asset.id}`, asset);
                asset.fire('load', asset);
            };

            // whether the component renders the one mesh instance of its primitive
            const expectPrimitive = (e, type, meshInstance) => {
                const worldLayer = app.scene.layers.getLayerById(LAYERID_WORLD);
                expect(e.render.type).to.equal(type);
                expect(e.render.meshInstances).to.have.ordered.members([meshInstance]);
                expect(worldLayer.meshInstances).to.have.ordered.members([meshInstance]);
            };

            orders.forEach((order) => {

                it(`keeps its primitive when a render asset ${order.label} is added again`, function () {
                    const asset = createRenderAsset();
                    const data = { type: 'asset', asset: asset.id };
                    const e = createEntity(data, [asset], order.registeredFirst);

                    e.render.type = 'sphere';
                    const sphere = e.render.meshInstances[0];

                    for (let cycle = 0; cycle < 2; cycle++) {
                        app.assets.remove(asset);
                        expectPrimitive(e, 'sphere', sphere);

                        app.assets.add(asset);
                        expectPrimitive(e, 'sphere', sphere);
                    }
                });

            });

            it('keeps its primitive when the render asset loads', function () {
                const asset = createPendingRenderAsset();
                const e = createEntity({ type: 'asset', asset: asset.id }, [], true);

                e.render.type = 'sphere';
                const sphere = e.render.meshInstances[0];

                completeLoad(asset);
                expectPrimitive(e, 'sphere', sphere);
            });

            it('keeps its primitive when a loaded render asset is assigned', function () {
                const asset = createRenderAsset();
                app.assets.add(asset);
                const e = createEntity({ type: 'box' }, [], true);
                const box = e.render.meshInstances[0];

                e.render.asset = asset;
                expect(e.render.asset).to.equal(asset.id);
                expectPrimitive(e, 'box', box);
            });

            it('loads a render asset it is assigned, which is rendered if the type is asset by then', function () {
                const asset = new Asset('render', 'render');
                app.assets.add(asset);
                const e = createEntity({ type: 'box' }, [], true);

                // the loads the component asks for, which the test completes
                const loads = [];
                app.assets.load = loadedAsset => loads.push(loadedAsset);

                e.render.asset = asset;
                expect(loads).to.deep.equal([asset]);

                e.render.type = 'asset';
                expect(e.render.meshInstances.length).to.equal(0);

                completeLoad(asset);
                expect(e.render.meshInstances.length).to.equal(1);
                expect(e.render.meshInstances[0].mesh).to.equal(asset.resource.meshes[0]);
            });

        });

        it('keeps a render asset added again out of the layers while the component is disabled', function () {
            const asset = createRenderAsset();
            const e = createEntity({ type: 'asset', asset: asset.id }, [asset], true);
            const worldLayer = app.scene.layers.getLayerById(LAYERID_WORLD);

            e.render.enabled = false;
            app.assets.remove(asset);
            app.assets.add(asset);
            expect(e.render.meshInstances.length).to.equal(1);
            expect(worldLayer.meshInstances.length).to.equal(0);

            e.render.enabled = true;
            expect(worldLayer.meshInstances).to.have.ordered.members(e.render.meshInstances);
        });

        it('stops following its assets once the component is removed', function () {
            const renderAsset = createRenderAsset();
            const materialAsset = createMaterialAsset();
            const e = createEntity({
                type: 'asset', asset: renderAsset.id, materialAssets: [materialAsset.id]
            }, [renderAsset, materialAsset], false);

            e.removeComponent('render');
            expect(app.assets.hasEvent(`add:${renderAsset.id}`)).to.equal(false);
            expect(app.assets.hasEvent(`add:${materialAsset.id}`)).to.equal(false);

            const worldLayer = app.scene.layers.getLayerById(LAYERID_WORLD);
            [renderAsset, materialAsset].forEach((asset) => {
                app.assets.remove(asset);
                app.assets.add(asset);
            });
            expect(worldLayer.meshInstances.length).to.equal(0);
        });

    });

    describe('asset out of the registry', function () {

        // the loads of the material assets, which wait for the test to complete them
        let pending;
        const completeLoad = (asset) => {
            const complete = pending.get(asset);
            pending.delete(asset);
            complete();
        };

        beforeEach(function () {
            pending = new Map();
            app.loader.getHandler('material').load = (url, callback, asset) => {
                pending.set(asset, () => callback(null, {}));
            };
        });

        // a material asset in the registry, which loads once the test completes its load
        const addMaterialAsset = (name, id) => {
            const asset = new Asset(name, 'material', { url: `${name}.json` });
            if (id !== undefined) {
                asset.id = id;
            }
            app.assets.add(asset);
            return asset;
        };

        // a loaded render asset of one mesh
        const createRenderAsset = (id) => {
            const render = new Render();
            render.meshes = [Mesh.fromGeometry(app.graphicsDevice, new BoxGeometry())];
            const asset = new Asset('render', 'render');
            if (id !== undefined) {
                asset.id = id;
            }
            asset.resource = render;
            asset.loaded = true;
            return asset;
        };

        const createEntity = (data) => {
            const e = new Entity();
            app.root.addChild(e);
            e.addComponent('render', data);
            return e;
        };

        const expectMaterial = (e, material) => {
            expect(e.render.meshInstances[0].material).to.equal(material);
            expect(e.render.material).to.equal(material);
        };

        it('keeps the default material when a material asset loads after it was removed, and renders with it once it is added again', function () {
            const asset = addMaterialAsset('first');
            const e = createEntity({ type: 'box', materialAssets: [asset.id] });
            const defaultMaterial = app.systems.render.defaultMaterial;
            expect(asset.loading).to.equal(true);

            app.assets.remove(asset);
            completeLoad(asset);
            expect(asset.resource).to.be.an.instanceof(StandardMaterial);
            expectMaterial(e, defaultMaterial);

            // the asset is added already loaded
            app.assets.add(asset);
            expectMaterial(e, asset.resource);
        });

        it('keeps a material assigned since its material asset was removed, when the asset unloads', function () {
            const asset = addMaterialAsset('first');
            const e = createEntity({ type: 'box', materialAssets: [asset.id] });
            completeLoad(asset);
            expectMaterial(e, asset.resource);

            app.assets.remove(asset);
            const material = new StandardMaterial();
            e.render.material = material;

            asset.unload();
            expectMaterial(e, material);
        });

        it('keeps the material of the asset registered under an id, when a removed asset of that id loads and unloads', function () {
            const first = addMaterialAsset('first');
            const e = createEntity({ type: 'box', materialAssets: [first.id] });

            app.assets.remove(first);
            const second = addMaterialAsset('second', first.id);
            completeLoad(second);
            expectMaterial(e, second.resource);

            completeLoad(first);
            expect(first.resource).to.not.equal(second.resource);
            expectMaterial(e, second.resource);

            first.unload();
            expectMaterial(e, second.resource);
        });

        it('keeps the mesh instances of the render asset registered under an id, when a removed asset of that id unloads', function () {
            const first = createRenderAsset();
            app.assets.add(first);
            const e = createEntity({ type: 'asset', asset: first.id });

            app.assets.remove(first);
            const second = createRenderAsset(first.id);
            app.assets.add(second);
            const meshInstances = e.render.meshInstances;
            expect(meshInstances.length).to.equal(1);
            expect(meshInstances[0].mesh).to.equal(second.resource.meshes[0]);

            first.unload();
            expect(e.render.meshInstances).to.equal(meshInstances);
            expect(e.render.meshInstances.length).to.equal(1);
            const worldLayer = app.scene.layers.getLayerById(LAYERID_WORLD);
            expect(worldLayer.meshInstances).to.have.ordered.members(meshInstances);
        });

    });
});
