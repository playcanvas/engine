import { expect } from 'chai';

import { Asset } from '../../../../src/framework/asset/asset.js';
import { SoundSlot } from '../../../../src/framework/components/sound/slot.js';
import { Entity } from '../../../../src/framework/entity.js';
import { Sound } from '../../../../src/platform/sound/sound.js';
import { createApp } from '../../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../../jsdom.mjs';

function createSlot(options = {}) {
    const asset = { resource: new Sound({ duration: 4 }) };
    const component = {
        system: {
            app: {
                assets: {
                    get: () => asset
                }
            },
            manager: {}
        }
    };

    return new SoundSlot(component, 'Test', { asset: 1, ...options });
}

describe('SoundSlot', function () {
    describe('#duration', function () {
        it('returns the asset duration when no duration is specified', function () {
            expect(createSlot().duration).to.equal(4);
        });

        it('returns a duration shorter than the asset', function () {
            expect(createSlot({ duration: 2 }).duration).to.equal(2);
        });

        it('returns the asset duration when the durations match', function () {
            expect(createSlot({ duration: 4 }).duration).to.equal(4);
        });

        it('clamps a duration longer than the asset', function () {
            expect(createSlot({ duration: 6 }).duration).to.equal(4);
        });

        it('clamps the duration to the time remaining after startTime', function () {
            expect(createSlot({ startTime: 2, duration: 6 }).duration).to.equal(2);
            expect(createSlot({ startTime: 2, duration: 3 }).duration).to.equal(2);
        });

        it('normalizes startTime before clamping the duration', function () {
            expect(createSlot({ startTime: 6, duration: 6 }).duration).to.equal(2);
            expect(createSlot({ startTime: 4, duration: 6 }).duration).to.equal(4);
        });
    });

    describe('#play', function () {
        let app;

        beforeEach(function () {
            jsdomSetup();
            app = createApp();
            // keep assets unloaded until a test finishes loading them
            app.assets.load = () => {};
        });

        afterEach(function () {
            app?.destroy();
            app = null;
            jsdomTeardown();
        });

        const addAsset = (name) => {
            const asset = new Asset(name, 'audio');
            app.assets.add(asset);
            return asset;
        };

        const finishLoad = (asset, duration) => {
            asset.resource = new Sound({ duration });
            asset.loaded = true;
            asset.fire('load', asset);
        };

        it('plays each asset that was not loaded when overlapping', function () {
            const a = addAsset('a');
            const b = addAsset('b');

            const e = new Entity();
            app.root.addChild(e);
            e.addComponent('sound');
            const slot = e.sound.addSlot('shot', { overlap: true });

            slot.asset = a.id;
            const instanceA = slot.play();
            slot.asset = b.id;
            const instanceB = slot.play();

            finishLoad(a, 1);
            finishLoad(b, 2);

            expect(instanceA.sound).to.equal(a.resource);
            expect(instanceB.sound).to.equal(b.resource);
        });

        it('plays an asset that loads after the slot asset changed', function () {
            const a = addAsset('a');
            const b = addAsset('b');

            const e = new Entity();
            app.root.addChild(e);
            e.addComponent('sound');
            const slot = e.sound.addSlot('shot', { overlap: true });

            slot.asset = a.id;
            const instanceA = slot.play();
            slot.asset = b.id;

            finishLoad(a, 1);

            expect(instanceA.sound).to.equal(a.resource);
        });

        it('plays an asset that is added to the registry after play', function () {
            const e = new Entity();
            app.root.addChild(e);
            e.addComponent('sound');
            const slot = e.sound.addSlot('shot', { overlap: true });

            const a = new Asset('a', 'audio');
            slot.asset = a.id;
            const instanceA = slot.play();

            app.assets.add(a);
            finishLoad(a, 1);

            expect(instanceA.sound).to.equal(a.resource);
        });
    });
});
