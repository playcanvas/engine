import { expect } from 'chai';

import { Asset } from '../../../../src/framework/asset/asset.js';
import { Entity } from '../../../../src/framework/entity.js';
import { LAYERID_WORLD } from '../../../../src/scene/constants.js';
import { GSplatPlacement } from '../../../../src/scene/gsplat-unified/gsplat-placement.js';
import { createApp } from '../../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../../jsdom.mjs';

describe('GSplatComponent', function () {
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

    describe('#addComponent', function () {

        it('creates a component with sensible defaults', function () {
            const e = new Entity();
            e.addComponent('gsplat');

            expect(e.gsplat).to.exist;
            expect(e.gsplat.enabled).to.equal(true);
            expect(e.gsplat.castShadows).to.equal(false);
            expect(e.gsplat.lodRangeMin).to.equal(0);
            expect(e.gsplat.lodRangeMax).to.equal(99);
            expect(e.gsplat.lodBaseDistance).to.equal(5);
            expect(e.gsplat.lodMultiplier).to.equal(3);
        });

        it('initializes LOD properties from data', function () {
            const e = new Entity();
            e.addComponent('gsplat', {
                castShadows: true,
                lodRangeMin: 2,
                lodRangeMax: 7,
                lodBaseDistance: 12,
                lodMultiplier: 2
            });

            expect(e.gsplat.castShadows).to.equal(true);
            expect(e.gsplat.lodRangeMin).to.equal(2);
            expect(e.gsplat.lodRangeMax).to.equal(7);
            expect(e.gsplat.lodBaseDistance).to.equal(12);
            expect(e.gsplat.lodMultiplier).to.equal(2);
        });

        it('clamps the LOD distances to their supported range', function () {
            // a multiplier of 1 or below would collapse every band onto one distance
            const e = new Entity();
            e.addComponent('gsplat');

            e.gsplat.lodBaseDistance = 0;
            expect(e.gsplat.lodBaseDistance).to.equal(0.1);

            e.gsplat.lodMultiplier = 1;
            expect(e.gsplat.lodMultiplier).to.equal(1.2);
        });

        it('forwards the LOD distances to the placement', function () {
            const e = new Entity();
            e.addComponent('gsplat');

            const placement = new GSplatPlacement(null, e);
            e.gsplat._placement = placement;

            e.gsplat.lodBaseDistance = 8;
            e.gsplat.lodMultiplier = 2.5;
            expect(placement.lodBaseDistance).to.equal(8);
            expect(placement.lodMultiplier).to.equal(2.5);
        });

    });

    describe('#parameters', function () {

        it('marks the placement dirty on setParameter and deleteParameter', function () {
            const e = new Entity();
            e.addComponent('gsplat');

            const placement = new GSplatPlacement(null, e);
            e.gsplat._placement = placement;

            const v0 = placement.dirtyVersion;
            e.gsplat.setParameter('uTest', 1);
            expect(e.gsplat.getParameter('uTest')).to.equal(1);
            expect(placement.dirtyVersion).to.be.above(v0);

            const v1 = placement.dirtyVersion;
            e.gsplat.deleteParameter('uTest');
            expect(e.gsplat.getParameter('uTest')).to.be.undefined;
            expect(placement.dirtyVersion).to.be.above(v1);
        });

    });

    describe('#cloneComponent', function () {

        it('copies LOD properties to the clone', function () {
            const e = new Entity();
            e.addComponent('gsplat', {
                castShadows: true,
                lodRangeMin: 3,
                lodRangeMax: 6,
                lodBaseDistance: 20,
                lodMultiplier: 4
            });

            const clone = e.clone();

            expect(clone.gsplat.castShadows).to.equal(true);
            expect(clone.gsplat.lodRangeMin).to.equal(3);
            expect(clone.gsplat.lodRangeMax).to.equal(6);
            expect(clone.gsplat.lodBaseDistance).to.equal(20);
            expect(clone.gsplat.lodMultiplier).to.equal(4);
        });

    });

    describe('asset added to the registry again', function () {

        // a loaded gsplat asset; the placement of the component only holds on to the resource,
        // so an empty object stands in for it
        const createGSplatAsset = () => {
            const asset = new Asset('splat', 'gsplat');
            asset.resource = {};
            asset.loaded = true;
            return asset;
        };

        // whether the asset is in the registry by the time the component references it
        [true, false].forEach((registeredFirst) => {

            const when = registeredFirst ? 'before' : 'after';

            it(`renders a gsplat asset registered ${when} it is assigned, each time it is added again`, function () {
                const asset = createGSplatAsset();
                const e = new Entity();
                app.root.addChild(e);
                if (registeredFirst) {
                    app.assets.add(asset);
                }
                e.addComponent('gsplat', { asset: asset.id });
                if (!registeredFirst) {
                    app.assets.add(asset);
                }

                const worldLayer = app.scene.layers.getLayerById(LAYERID_WORLD);
                const expectRendered = () => {
                    expect(e.gsplat.resource).to.equal(asset.resource);
                    expect(worldLayer.gsplatPlacements.length).to.equal(1);
                    expect(worldLayer.gsplatPlacements[0].resource).to.equal(asset.resource);
                    expect(worldLayer.gsplatPlacements[0].node).to.equal(e);
                };
                expectRendered();

                for (let cycle = 0; cycle < 2; cycle++) {
                    app.assets.remove(asset);
                    expect(e.gsplat.resource).to.equal(null);
                    expect(worldLayer.gsplatPlacements.length).to.equal(0);

                    app.assets.add(asset);
                    expectRendered();
                }
            });

        });

        it('keeps a gsplat asset added again out of the layers while the component is disabled', function () {
            const asset = createGSplatAsset();
            app.assets.add(asset);
            const e = new Entity();
            app.root.addChild(e);
            e.addComponent('gsplat', { asset: asset.id });
            const worldLayer = app.scene.layers.getLayerById(LAYERID_WORLD);

            e.gsplat.enabled = false;
            app.assets.remove(asset);
            app.assets.add(asset);
            expect(e.gsplat.resource).to.equal(asset.resource);
            expect(worldLayer.gsplatPlacements.length).to.equal(0);

            e.gsplat.enabled = true;
            expect(worldLayer.gsplatPlacements.length).to.equal(1);
        });

        it('stops following its asset once a resource is assigned instead', function () {
            const asset = createGSplatAsset();
            const e = new Entity();
            app.root.addChild(e);
            e.addComponent('gsplat', { asset: asset.id });
            app.assets.add(asset);

            const resource = {};
            e.gsplat.resource = resource;
            expect(app.assets.hasEvent(`add:${asset.id}`)).to.equal(false);

            app.assets.remove(asset);
            app.assets.add(asset);
            const worldLayer = app.scene.layers.getLayerById(LAYERID_WORLD);
            expect(e.gsplat.resource).to.equal(resource);
            expect(worldLayer.gsplatPlacements.length).to.equal(1);
            expect(worldLayer.gsplatPlacements[0].resource).to.equal(resource);
        });

    });

    describe('asset out of the registry', function () {

        // a loaded gsplat asset, with an empty object standing in for its resource
        const createGSplatAsset = (id) => {
            const asset = new Asset('splat', 'gsplat');
            if (id !== undefined) {
                asset.id = id;
            }
            asset.resource = {};
            asset.loaded = true;
            return asset;
        };

        it('keeps rendering the gsplat asset registered under an id, when a removed asset of that id unloads', function () {
            const first = createGSplatAsset();
            app.assets.add(first);
            const e = new Entity();
            app.root.addChild(e);
            e.addComponent('gsplat', { asset: first.id });

            app.assets.remove(first);
            const second = createGSplatAsset(first.id);
            app.assets.add(second);

            const worldLayer = app.scene.layers.getLayerById(LAYERID_WORLD);
            const expectRendered = () => {
                expect(e.gsplat.resource).to.equal(second.resource);
                expect(worldLayer.gsplatPlacements.length).to.equal(1);
                expect(worldLayer.gsplatPlacements[0].resource).to.equal(second.resource);
            };
            expectRendered();

            first.unload();
            expectRendered();
        });

    });
});
