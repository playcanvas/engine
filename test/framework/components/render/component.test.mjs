import { expect } from 'chai';
import { restore, stub } from 'sinon';

import { Asset } from '../../../../src/framework/asset/asset.js';
import { Entity } from '../../../../src/framework/entity.js';
import { BatchGroup } from '../../../../src/scene/batching/batch-group.js';
import { LAYERID_WORLD, SHADOW_CASCADE_0, SHADOW_CASCADE_1, SHADOW_CASCADE_ALL } from '../../../../src/scene/constants.js';
import { StandardMaterial } from '../../../../src/scene/materials/standard-material.js';
import { createApp } from '../../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../../jsdom.mjs';

describe('RenderComponent', function () {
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

    describe('asset id zero', function () {

        it('assigns a material asset with id zero', function () {
            const materialAsset = new Asset('material', 'material', null, {});
            materialAsset.id = 0;
            materialAsset.resource = new StandardMaterial();
            materialAsset.loaded = true;
            app.assets.add(materialAsset);

            const entity = new Entity();
            app.root.addChild(entity);
            entity.addComponent('render', { type: 'box' });
            entity.render.materialAssets = [0];

            expect(entity.render.materialAssets).to.deep.equal([0]);
            expect(entity.render.meshInstances[0].material).to.equal(materialAsset.resource);
        });

        it('loads a render asset with id zero when the entity is enabled', function () {
            const renderAsset = new Asset('render', 'render', null, {});
            renderAsset.id = 0;
            app.assets.add(renderAsset);

            const entity = new Entity();
            entity.enabled = false;
            app.root.addChild(entity);
            entity.addComponent('render', { type: 'asset' });
            entity.render.asset = 0;

            const load = stub(app.assets, 'load');
            entity.enabled = true;

            expect(load.calledWith(renderAsset)).to.equal(true);
        });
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
});
