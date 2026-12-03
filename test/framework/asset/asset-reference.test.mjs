import { expect } from 'chai';
import { fake, restore } from 'sinon';

import { AssetReference } from '../../../src/framework/asset/asset-reference.js';
import { Asset } from '../../../src/framework/asset/asset.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('AssetReference', function () {
    let app;
    let parent;
    let load;
    let remove;
    let add;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();

        parent = fake();
        load = fake();
        remove = fake();
        add = fake();
    });

    afterEach(function () {
        app?.destroy();
        app = null;
        jsdomTeardown();

        restore();
    });

    it('should call load callback when asset is loaded', function (done) {
        const reg = new AssetReference('propName', parent, app.assets, {
            load: load
        });

        const asset = new Asset('Reference Test', 'texture', {
            url: 'test/assets/test.png'
        });

        reg.id = asset.id;

        asset.once('load', function () {
            expect(load.callCount).to.equal(1);
            expect(load.args[0][0]).to.equal('propName');
            expect(load.args[0][1]).to.equal(parent);
            expect(load.args[0][2].id).to.equal(asset.id);
            done();
        });

        app.assets.add(asset);
        app.assets.load(asset);
    });

    it('should call add callback when asset is added', function (done) {
        const reg = new AssetReference('propName', parent, app.assets, {
            add: add
        });

        const asset = new Asset('Reference Test', 'texture', {
            url: 'test/assets/test.png'
        });

        reg.id = asset.id;

        app.assets.once('add', function () {
            setTimeout(function () {
                expect(add.callCount).to.equal(1);
                expect(add.args[0][0]).to.equal('propName');
                expect(add.args[0][1]).to.equal(parent);
                expect(add.args[0][2].id).to.equal(asset.id);
                done();
            }, 0);
        });

        app.assets.add(asset);
    });

    it('should call remove callback when asset is removed', function (done) {
        const reg = new AssetReference('propName', parent, app.assets, {
            remove: remove
        });

        const asset = new Asset('Reference Test', 'texture', {
            url: 'test/assets/test.png'
        });

        reg.id = asset.id;

        asset.once('remove', function () {
            setTimeout(function () {
                expect(remove.callCount).to.equal(1);
                expect(remove.args[0][0]).to.equal('propName');
                expect(remove.args[0][1]).to.equal(parent);
                expect(remove.args[0][2].id).to.equal(asset.id);
                done();
            }, 0);
        });

        app.assets.add(asset);
        app.assets.remove(asset);
    });

    describe('asset added to the registry again', function () {

        const url = 'test/assets/test.png';
        const otherUrl = 'test/assets/other.png';

        // the ways a reference points at its asset
        const kinds = [{
            label: 'id',
            point: (reference, asset) => {
                reference.id = asset.id;
            },
            clear: (reference) => {
                reference.id = null;
            }
        }, {
            label: 'url',
            point: (reference, asset) => {
                reference.url = asset.file.url;
            },
            clear: (reference) => {
                reference.url = null;
            }
        }];

        // whether the asset is in the registry by the time the reference points at it
        const orders = [
            { label: 'registered before the reference is set', registeredFirst: true },
            { label: 'registered after the reference is set', registeredFirst: false }
        ];

        const createReference = () => new AssetReference('propName', parent, app.assets, {
            add: add,
            remove: remove
        });

        kinds.forEach((kind) => {

            orders.forEach((order) => {

                it(`follows an asset referenced by ${kind.label}, ${order.label}, each time it is added again`, function () {
                    const reference = createReference();
                    const asset = new Asset('Reference Test', 'texture', { url });

                    if (order.registeredFirst) {
                        app.assets.add(asset);
                        kind.point(reference, asset);
                    } else {
                        kind.point(reference, asset);
                        app.assets.add(asset);
                    }

                    // the add callback is for an asset which arrives after the reference is set
                    const added = order.registeredFirst ? 0 : 1;
                    expect(add.callCount).to.equal(added);
                    expect(reference.asset).to.equal(asset);

                    for (let cycle = 1; cycle <= 2; cycle++) {
                        app.assets.remove(asset);
                        expect(remove.callCount).to.equal(cycle);
                        expect(reference.asset).to.equal(null);

                        app.assets.add(asset);
                        expect(add.callCount).to.equal(added + cycle);
                        expect(add.lastCall.args[0]).to.equal('propName');
                        expect(add.lastCall.args[1]).to.equal(parent);
                        expect(add.lastCall.args[2]).to.equal(asset);
                        expect(reference.asset).to.equal(asset);
                    }
                });

            });

            it(`follows another asset registered under the same ${kind.label} once the first is removed`, function () {
                const reference = createReference();
                const first = new Asset('First', 'texture', { url });
                const second = new Asset('Second', 'texture', { url });
                second.id = first.id;

                kind.point(reference, first);
                app.assets.add(first);
                app.assets.remove(first);

                app.assets.add(second);
                expect(add.callCount).to.equal(2);
                expect(add.lastCall.args[2]).to.equal(second);
                expect(reference.asset).to.equal(second);
            });

            it(`stops following an asset referenced by ${kind.label} once the reference is cleared`, function () {
                const reference = createReference();
                const asset = new Asset('Reference Test', 'texture', { url });

                kind.point(reference, asset);
                app.assets.add(asset);
                expect(add.callCount).to.equal(1);

                kind.clear(reference);
                expect(reference.asset).to.equal(null);

                app.assets.remove(asset);
                app.assets.add(asset);
                expect(add.callCount).to.equal(1);
                expect(remove.callCount).to.equal(0);
                expect(reference.asset).to.equal(null);

                // the reference leaves no listener behind in the registry
                expect(app.assets.hasEvent(`add:${asset.id}`)).to.equal(false);
                expect(app.assets.hasEvent(`add:url:${url}`)).to.equal(false);
            });

        });

        it('follows the asset of the id it points at now, rather than one it pointed at before', function () {
            const reference = createReference();
            const first = new Asset('First', 'texture', { url });
            const second = new Asset('Second', 'texture', { url: otherUrl });

            reference.id = first.id;
            app.assets.add(first);
            reference.id = second.id;
            expect(add.callCount).to.equal(1);

            app.assets.remove(first);
            app.assets.add(first);
            expect(add.callCount).to.equal(1);
            expect(reference.asset).to.not.equal(first);

            for (let cycle = 1; cycle <= 2; cycle++) {
                app.assets.add(second);
                expect(add.callCount).to.equal(1 + cycle);
                expect(reference.asset).to.equal(second);
                app.assets.remove(second);
            }
        });

        it('lets the add callback point the reference at another asset', function () {
            const first = new Asset('First', 'texture', { url });
            const second = new Asset('Second', 'texture', { url: otherUrl });
            app.assets.add(second);

            const added = [];
            const reference = new AssetReference('propName', parent, app.assets, {
                add: (propertyName, owner, asset) => {
                    added.push(asset);
                    reference.id = second.id;
                },
                remove: remove
            });

            reference.id = first.id;
            app.assets.add(first);
            expect(added).to.deep.equal([first]);
            expect(reference.asset).to.equal(second);

            // the first asset is no longer followed
            app.assets.remove(first);
            app.assets.add(first);
            expect(added).to.deep.equal([first]);
            expect(remove.callCount).to.equal(0);

            app.assets.remove(second);
            app.assets.add(second);
            expect(added).to.deep.equal([first, second]);
            expect(reference.asset).to.equal(second);
        });

    });

    describe('asset out of the registry', function () {

        const url = 'test/assets/reference.txt';
        const otherUrl = 'test/assets/other.txt';

        // the ways a reference points at its asset, each with an asset which takes the place of
        // the first in the registry: under its id, or under its url
        const kinds = [{
            label: 'id',
            point: (reference, asset) => {
                reference.id = asset.id;
            },
            replacement: (first) => {
                const second = new Asset('Second', 'text', { url: otherUrl });
                second.id = first.id;
                return second;
            }
        }, {
            label: 'url',
            point: (reference, asset) => {
                reference.url = asset.file.url;
            },
            replacement: () => new Asset('Second', 'text', { url })
        }];

        let unload;

        // the loads of the text assets, which wait for the test to complete them
        let pending;
        const completeLoads = () => pending.splice(0).forEach(complete => complete());

        beforeEach(function () {
            unload = fake();
            pending = [];
            app.loader.getHandler('text').load = (url, callback) => {
                pending.push(() => callback(null, 'text'));
            };
        });

        const createReference = () => new AssetReference('propName', parent, app.assets, {
            load: load,
            add: add,
            remove: remove,
            unload: unload
        });

        // an asset the reference points at, which is loading
        const createLoadingAsset = (reference, kind) => {
            const asset = new Asset('First', 'text', { url });
            app.assets.add(asset);
            kind.point(reference, asset);
            app.assets.load(asset);
            expect(asset.loading).to.equal(true);
            return asset;
        };

        const expectLoadCallback = (count, asset) => {
            expect(load.callCount).to.equal(count);
            expect(load.lastCall.args[0]).to.equal('propName');
            expect(load.lastCall.args[1]).to.equal(parent);
            expect(load.lastCall.args[2]).to.equal(asset);
        };

        kinds.forEach((kind) => {

            it(`does not call the load callback for an asset referenced by ${kind.label} which loads after it was removed`, function () {
                const reference = createReference();
                const asset = createLoadingAsset(reference, kind);

                app.assets.remove(asset);
                expect(remove.callCount).to.equal(1);

                completeLoads();
                expect(asset.loaded).to.equal(true);
                expect(load.callCount).to.equal(0);
                expect(reference.asset).to.equal(null);
            });

            it(`calls the add callback for an asset referenced by ${kind.label} which loaded while it was removed, and the load callback when it loads since`, function () {
                const reference = createReference();
                const asset = createLoadingAsset(reference, kind);

                app.assets.remove(asset);
                completeLoads();

                // the asset is added already loaded, which the add callback is there to handle
                app.assets.add(asset);
                expect(add.callCount).to.equal(1);
                expect(add.lastCall.args[2]).to.equal(asset);
                expect(asset.loaded).to.equal(true);
                expect(load.callCount).to.equal(0);
                expect(reference.asset).to.equal(asset);

                asset.unload();
                app.assets.load(asset);
                completeLoads();
                expectLoadCallback(1, asset);
            });

            it(`does not call the load callback for a removed asset, once another is registered under its ${kind.label}`, function () {
                const reference = createReference();
                const first = createLoadingAsset(reference, kind);

                app.assets.remove(first);
                const second = kind.replacement(first);
                app.assets.add(second);
                expect(reference.asset).to.equal(second);

                completeLoads();
                expect(first.loaded).to.equal(true);
                expect(load.callCount).to.equal(0);

                app.assets.load(second);
                completeLoads();
                expectLoadCallback(1, second);
            });

            // a reference with no add callback does not learn of an asset registered after it is
            // set, so its asset property stays empty, and its load callback is called all the same
            it(`calls the load callback of a reference by ${kind.label} which has no add callback, set before the asset is registered`, function () {
                const reference = new AssetReference('propName', parent, app.assets, {
                    load: load
                });
                const asset = new Asset('First', 'text', { url });

                kind.point(reference, asset);
                app.assets.add(asset);
                app.assets.load(asset);
                completeLoads();

                expectLoadCallback(1, asset);
            });

        });

        it('does not call the unload callback for an asset which unloads after it was removed', function () {
            const reference = createReference();
            const asset = createLoadingAsset(reference, kinds[0]);
            completeLoads();
            expectLoadCallback(1, asset);

            app.assets.remove(asset);
            asset.unload();
            expect(asset.loaded).to.equal(false);
            expect(unload.callCount).to.equal(0);

            // the asset is followed again once it is back in the registry
            app.assets.add(asset);
            app.assets.load(asset);
            completeLoads();
            expectLoadCallback(2, asset);

            asset.unload();
            expect(unload.callCount).to.equal(1);
            expect(unload.lastCall.args[0]).to.equal('propName');
            expect(unload.lastCall.args[1]).to.equal(parent);
            expect(unload.lastCall.args[2]).to.equal(asset);
        });

        it('does not call the unload callback for a removed asset, once another is registered under its id', function () {
            const reference = createReference();
            const first = createLoadingAsset(reference, kinds[0]);
            completeLoads();

            app.assets.remove(first);
            const second = kinds[0].replacement(first);
            app.assets.add(second);
            app.assets.load(second);
            completeLoads();
            expectLoadCallback(2, second);

            first.unload();
            expect(unload.callCount).to.equal(0);

            second.unload();
            expect(unload.callCount).to.equal(1);
            expect(unload.lastCall.args[2]).to.equal(second);
        });

    });

});
