import { expect } from 'chai';
import { restore, stub } from 'sinon';

import { Asset } from '../../../../src/framework/asset/asset.js';
import { Entity } from '../../../../src/framework/entity.js';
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
        restore();
        app?.destroy();
        app = null;
        jsdomTeardown();
    });

    describe('asset id zero', function () {

        const addZeroAsset = () => {
            const asset = new Asset('splat', 'gsplat', null, {});
            asset.id = 0;
            app.assets.add(asset);
            return asset;
        };

        it('loads a gsplat asset with id zero when the entity is enabled', function () {
            const asset = addZeroAsset();

            const entity = new Entity();
            entity.enabled = false;
            app.root.addChild(entity);
            entity.addComponent('gsplat');
            entity.gsplat.asset = 0;

            const load = stub(app.assets, 'load');
            entity.enabled = true;

            expect(load.calledWith(asset)).to.equal(true);
        });

        it('disconnects a gsplat asset with id zero when a resource is set directly', function () {
            addZeroAsset();

            const entity = new Entity();
            entity.enabled = false;
            app.root.addChild(entity);
            entity.addComponent('gsplat');
            entity.gsplat.asset = 0;
            entity.gsplat.resource = {};

            expect(entity.gsplat.asset).to.equal(null);
        });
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
});
