import { expect } from 'chai';
import { restore, stub } from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { createZipArchive } from '../../../src/core/zip-archive.js';
import { Asset } from '../../../src/framework/asset/asset.js';
import { SogTextureCache } from '../../../src/framework/parsers/sog-texture-cache.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { http } from '../../../src/platform/net/http.js';
import { GSplatSogResource } from '../../../src/scene/gsplat/gsplat-sog-resource.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

const BASE_URL = 'http://localhost:3210/static/';
const SPLATS = `${BASE_URL}assets/splats/`;
const PALETTE_URL = `${SPLATS}shared/shN_centroids.webp`;

const codebook = offset => Array.from({ length: 256 }, (_, i) => (i - 128 + offset) / 64);

// a v2 SOG meta with 2 SH bands whose palette lives at `palette`, relative to the meta.json
const makeMeta = (palette, shNCodebook = codebook(0)) => ({
    version: 2,
    count: 1,
    means: { mins: [0, 0, 0], maxs: [1, 1, 1], files: ['means_l.webp', 'means_u.webp'] },
    quats: { files: ['quats.webp'] },
    scales: { codebook: codebook(1), files: ['scales.webp'] },
    sh0: { codebook: codebook(2), files: ['sh0.webp'] },
    shN: { count: 1, bands: 2, codebook: shNCodebook, files: [palette, 'shN_labels.webp'] }
});

const destroyed = texture => texture.device === null;

// a SOG bundle with the meta, and with placeholders for the textures it embeds
const createBundle = (meta, textures = []) => createZipArchive([
    { filename: 'meta.json', data: new TextEncoder().encode(JSON.stringify(meta)) },
    ...textures.map(name => ({ filename: `${name}.webp`, data: new Uint8Array(4) }))
]);

describe('SogTextureCache', function () {
    let app;
    let cache;

    // urls of the texture loads the registry was asked for, in order
    let loads;

    // texture assets whose load is held back, by url
    let pending;

    // when set, texture loads stay pending until completeLoad()
    let deferLoads;

    // urls whose texture load fails
    let failing;

    // completes a held-back texture load and returns the texture it created
    const completeLoad = (url) => {
        const asset = pending.get(url);
        pending.delete(url);
        const texture = new Texture(app.graphicsDevice, { width: asset.file.url.includes('centroids') ? 512 : 1, height: 1 });
        asset.resource = texture;
        asset.loaded = true;
        asset.loading = false;
        asset.fire('load', asset);
        return texture;
    };

    beforeEach(function () {
        jsdomSetup();

        const base = document.createElement('base');
        base.href = BASE_URL;
        document.head.appendChild(base);

        app = createApp();

        // no centers readback on the null device
        app.scene.gsplatCentersEnabled = false;

        cache = app.loader.getHandler('gsplat').sogTextureCache;
        loads = [];
        pending = new Map();
        deferLoads = false;
        failing = new Set();

        const load = app.assets.load;
        stub(app.assets, 'load').callsFake((asset) => {
            if (asset.type !== 'texture') {
                load.call(app.assets, asset);
                return;
            }

            const url = asset.file.url;
            loads.push(url);
            asset.loading = true;
            pending.set(url, asset);

            if (failing.has(url)) {
                pending.delete(url);
                asset.loaded = true;
                asset.loading = false;
                asset.fire('error', 'decode failed', asset);
            } else if (!deferLoads) {
                completeLoad(url);
            }
        });
    });

    afterEach(function () {
        app?.destroy();
        app = null;
        jsdomTeardown();
        restore();
    });

    // acquires the palette for one holder; returns the handle and the texture's entry, kept here
    // because releasing a handle empties its entries
    const acquirePalette = (extra = {}) => {
        const handle = cache.acquire([{ url: PALETTE_URL, filename: 'shN_centroids.webp', ...extra }]);
        return { handle, entry: handle.entries[0] };
    };

    describe('#acquire', function () {
        it('loads a url once and hands every holder the same texture', async function () {
            const a = acquirePalette();
            const b = acquirePalette();

            const [ta, tb] = await Promise.all([a.entry.promise, b.entry.promise]);
            expect(loads).to.deep.equal([PALETTE_URL]);
            expect(ta).to.be.an.instanceof(Texture);
            expect(tb).to.equal(ta);
            expect(b.entry).to.equal(a.entry);
            expect(a.entry.texture).to.equal(ta);
            expect(a.entry.refCount).to.equal(2);
            expect(app.assets.getByUrl(PALETTE_URL)).to.equal(a.entry.asset);
        });

        it('joins a load that is still in flight', async function () {
            deferLoads = true;
            const a = acquirePalette();
            const b = acquirePalette();
            expect(loads).to.deep.equal([PALETTE_URL]);

            completeLoad(PALETTE_URL);
            expect(await b.entry.promise).to.equal(await a.entry.promise);
        });

        it('acquires several textures with one handle, in order', async function () {
            const other = `${SPLATS}shared/other.webp`;
            const handle = cache.acquire([
                { url: PALETTE_URL, filename: 'shN_centroids.webp' },
                { url: other, filename: 'other.webp' }
            ]);
            const [palette, second] = handle.entries;
            expect(palette.url).to.equal(PALETTE_URL);
            expect(second.url).to.equal(other);

            const textures = await Promise.all(handle.entries.map(entry => entry.promise));
            handle.release();
            expect(handle.entries).to.be.empty;
            expect(textures.every(destroyed)).to.be.true;
            expect(cache._entries.size).to.equal(0);
        });

        it('uses the given contents and drops them once decoded', async function () {
            deferLoads = true;
            const contents = new Uint8Array(4);
            const { entry } = acquirePalette({ contents });
            expect(entry.asset.name).to.equal('shN_centroids.webp');
            expect(entry.asset.file.contents).to.equal(contents);

            completeLoad(PALETTE_URL);
            await entry.promise;
            expect(entry.asset.file.contents).to.equal(null);
        });
    });

    describe('#release', function () {
        it('destroys the texture only when its last holder releases it', async function () {
            const a = acquirePalette();
            const b = acquirePalette();
            const texture = await a.entry.promise;
            const asset = a.entry.asset;

            a.handle.release();
            expect(destroyed(texture)).to.be.false;
            expect(b.entry.refCount).to.equal(1);
            expect(cache._entries.size).to.equal(1);

            b.handle.release();
            expect(destroyed(texture)).to.be.true;
            expect(cache._entries.size).to.equal(0);
            expect(app.assets.list()).to.not.include(asset);
            expect(app.loader.getFromCache(PALETTE_URL, 'texture')).to.equal(undefined);
        });

        it('ignores a second release of the same handle', async function () {
            const a = acquirePalette();
            const b = acquirePalette();
            const texture = await a.entry.promise;

            a.handle.release();
            a.handle.release();
            expect(destroyed(texture)).to.be.false;

            b.handle.release();
            expect(destroyed(texture)).to.be.true;
        });

        it('loads the url again after its texture was destroyed', async function () {
            const a = acquirePalette();
            const first = await a.entry.promise;
            a.handle.release();

            const b = acquirePalette();
            const second = await b.entry.promise;
            expect(loads).to.deep.equal([PALETTE_URL, PALETTE_URL]);
            expect(second).to.not.equal(first);
            expect(destroyed(second)).to.be.false;
        });

        it('destroys a texture released while loading once the load completes', async function () {
            deferLoads = true;
            const a = acquirePalette();
            a.handle.release();

            // kept until the load completes, so a request meanwhile can revive it
            expect(cache._entries.size).to.equal(1);

            completeLoad(PALETTE_URL);
            const texture = await a.entry.promise;
            expect(destroyed(texture)).to.be.true;
            expect(cache._entries.size).to.equal(0);
            expect(app.assets.list()).to.not.include(a.entry.asset);
        });

        it('revives a texture released while loading when its url is requested again', async function () {
            deferLoads = true;
            const a = acquirePalette();
            a.handle.release();
            const b = acquirePalette();
            expect(b.entry).to.equal(a.entry);
            expect(loads).to.deep.equal([PALETTE_URL]);

            completeLoad(PALETTE_URL);
            const texture = await b.entry.promise;
            expect(destroyed(texture)).to.be.false;

            b.handle.release();
            expect(destroyed(texture)).to.be.true;
        });
    });

    describe('failed loads', function () {
        it('rejects every holder and loads again on the next request', async function () {
            failing.add(PALETTE_URL);
            const a = acquirePalette();
            const results = await Promise.allSettled([a.entry.promise]);
            expect(results[0].status).to.equal('rejected');
            expect(cache._entries.size).to.equal(0);

            failing.delete(PALETTE_URL);
            const b = acquirePalette();
            expect(await b.entry.promise).to.be.an.instanceof(Texture);
            expect(loads).to.deep.equal([PALETTE_URL, PALETTE_URL]);

            // releasing the failed handle leaves the new texture alone
            a.handle.release();
            expect(destroyed(b.entry.texture)).to.be.false;
        });
    });

    describe('#releaseSource', function () {
        it('drops the CPU source when the holder that loaded the texture asks', async function () {
            const a = acquirePalette();
            const b = acquirePalette();
            const texture = await a.entry.promise;

            // a holder that joined later does not decide
            b.handle.releaseSource();
            expect(texture.releaseSourceAfterUpload).to.not.equal(true);

            a.handle.releaseSource();
            expect(texture.releaseSourceAfterUpload).to.equal(true);
        });

        it('keeps it when the holder that loaded it never asks', async function () {
            const a = acquirePalette();
            const texture = await a.entry.promise;
            const b = acquirePalette();

            a.handle.release();
            b.handle.releaseSource();
            expect(texture.releaseSourceAfterUpload).to.not.equal(true);
        });

        it('lets the holder that revives a released texture decide', async function () {
            deferLoads = true;
            const a = acquirePalette();
            a.handle.release();
            const b = acquirePalette();

            completeLoad(PALETTE_URL);
            const texture = await b.entry.promise;
            b.handle.releaseSource();
            expect(texture.releaseSourceAfterUpload).to.equal(true);
        });
    });

    describe('SOG files sharing an SH palette', function () {
        const META_A = `${SPLATS}a/meta.json`;
        const META_B = `${SPLATS}b/meta.json`;

        let metas;

        const loadSog = (url) => {
            const asset = new Asset(url, 'gsplat', { url });
            app.assets.add(asset);
            return new Promise((resolve, reject) => {
                asset.once('load', () => resolve(asset));
                asset.once('error', reject);
                app.assets.load(asset);
            });
        };

        beforeEach(function () {
            metas = new Map([
                [META_A, makeMeta('../shared/shN_centroids.webp')],
                [META_B, makeMeta('../shared/shN_centroids.webp')]
            ]);
            stub(http, 'get').callsFake((url, options, callback) => callback(null, metas.get(url)));
        });

        it('load the palette once and share its texture', async function () {
            const [a, b] = await Promise.all([loadSog(META_A), loadSog(META_B)]);
            const ra = /** @type {GSplatSogResource} */ (a.resource);
            const rb = /** @type {GSplatSogResource} */ (b.resource);

            expect(ra).to.be.an.instanceof(GSplatSogResource);
            expect(loads.filter(url => url === PALETTE_URL)).to.have.lengthOf(1);
            expect(ra.gsplatData.sh_centroids).to.equal(rb.gsplatData.sh_centroids);
            expect(ra.gsplatData.shBands).to.equal(2);

            // labels and the other per-splat textures stay per file
            expect(ra.gsplatData.sh_labels).to.not.equal(rb.gsplatData.sh_labels);
            expect(ra.gsplatData.means_l).to.not.equal(rb.gsplatData.means_l);
        });

        it('keep the palette while any file using it is loaded', async function () {
            const [a, b] = await Promise.all([loadSog(META_A), loadSog(META_B)]);
            const da = a.resource.gsplatData;
            const db = b.resource.gsplatData;
            const palette = da.sh_centroids;

            a.unload();
            expect(destroyed(da.means_l)).to.be.true;
            expect(destroyed(da.sh_labels)).to.be.true;
            expect(destroyed(palette)).to.be.false;
            expect(destroyed(db.means_l)).to.be.false;

            // a file loaded now reuses the palette still held by the second one
            const c = await loadSog(META_A);
            expect(c.resource.gsplatData.sh_centroids).to.equal(palette);
            expect(loads.filter(url => url === PALETTE_URL)).to.have.lengthOf(1);

            b.unload();
            c.unload();
            expect(destroyed(palette)).to.be.true;
            expect(cache._entries.size).to.equal(0);
            expect(app.assets.list().filter(asset => asset.type === 'texture')).to.be.empty;
        });

        it('keep the palette when a file sharing it unloads while loading', async function () {
            const a = await loadSog(META_A);
            const palette = a.resource.gsplatData.sh_centroids;

            deferLoads = true;
            const b = new Asset(META_B, 'gsplat', { url: META_B });
            app.assets.add(b);
            app.assets.load(b);
            await new Promise((resolve) => {
                setTimeout(resolve);
            });
            b.unload();

            expect(destroyed(palette)).to.be.false;
            expect(a.resource.gsplatData.sh_centroids).to.equal(palette);

            // the cancelled file's own textures are destroyed as their loads complete, leaving
            // the first file's six and the palette
            const cancelled = [...pending.keys()];
            expect(cancelled).to.have.lengthOf(6);
            const textures = cancelled.map(url => completeLoad(url));
            expect(textures.every(destroyed)).to.be.true;
            expect(app.assets.list().filter(asset => asset.type === 'texture')).to.have.lengthOf(7);
        });

        it('keep a palette the application holds while no file uses it', async function () {
            const hold = acquirePalette();
            const a = await loadSog(META_A);
            const palette = a.resource.gsplatData.sh_centroids;
            expect(palette).to.equal(hold.entry.texture);

            a.unload();
            expect(destroyed(palette)).to.be.false;

            const b = await loadSog(META_B);
            expect(b.resource.gsplatData.sh_centroids).to.equal(palette);
            expect(loads.filter(url => url === PALETTE_URL)).to.have.lengthOf(1);

            b.unload();
            hold.handle.release();
            expect(destroyed(palette)).to.be.true;
        });

        it('share a palette between a SOG bundle and a meta.json', async function () {
            // the bundle embeds its own textures and points at the palette by its absolute url
            const bundleMeta = makeMeta(PALETTE_URL);
            const archive = createBundle(bundleMeta, ['means_l', 'means_u', 'quats', 'scales', 'sh0', 'shN_labels']);
            const bundleUrl = `${SPLATS}c.sog`;
            const bundle = new Asset(bundleUrl, 'gsplat', { url: bundleUrl, contents: archive.buffer });
            app.assets.add(bundle);

            const loaded = new Promise((resolve, reject) => {
                bundle.once('load', resolve);
                bundle.once('error', reject);
            });
            app.assets.load(bundle);
            const [a] = await Promise.all([loadSog(META_A), loaded]);

            expect(bundle.resource.gsplatData.sh_centroids).to.equal(a.resource.gsplatData.sh_centroids);
            expect(loads.filter(url => url === PALETTE_URL)).to.have.lengthOf(1);
        });

        it('release their textures when a malformed meta fails the load', async function () {
            // no means: the other textures load, then building the data throws
            const malformed = makeMeta('../shared/shN_centroids.webp');
            delete malformed.means;
            metas.set(META_B, malformed);

            const archive = createBundle(malformed);
            const bundleUrl = `${SPLATS}c.sog`;
            const bundle = new Asset(bundleUrl, 'gsplat', { url: bundleUrl, contents: archive.buffer });
            app.assets.add(bundle);
            const bundleFailed = new Promise((resolve, reject) => {
                bundle.once('load', () => reject(new Error('loaded')));
                bundle.once('error', resolve);
            });
            app.assets.load(bundle);

            const a = await loadSog(META_A);
            const err = await loadSog(META_B).then(() => null, e => e);
            expect(String(err)).to.contain('TypeError');
            expect(String(await bundleFailed)).to.contain('TypeError');

            // only the healthy file's textures are left, the palette held by it alone
            expect(app.assets.list().filter(asset => asset.type === 'texture')).to.have.lengthOf(7);
            a.unload();
            expect(cache._entries.size).to.equal(0);
        });

        it('are released, and the palette destroyed, when the app is destroyed', async function () {
            const [a] = await Promise.all([loadSog(META_A), loadSog(META_B)]);
            const palette = a.resource.gsplatData.sh_centroids;

            // nothing destroys the cache itself: the app unloads every registered asset, the
            // texture assets and the files whose resources release their handles alike
            app.destroy();
            app = null;

            expect(destroyed(palette)).to.be.true;
            expect(cache._entries.size).to.equal(0);
        });

        it('leave a texture the application still holds to the app teardown', async function () {
            const hold = acquirePalette();
            const palette = await hold.entry.promise;

            app.destroy();
            app = null;

            // the texture asset was registered, so the teardown destroyed its texture; the entry
            // stays until the holder releases it, which no longer touches the destroyed app
            expect(destroyed(palette)).to.be.true;
            expect(cache._entries.size).to.equal(1);
            expect(() => hold.handle.release()).to.not.throw();
            expect(cache._entries.size).to.equal(0);
        });

        it('warn when files sharing a palette disagree on its codebook', async function () {
            metas.set(META_B, makeMeta('../shared/shN_centroids.webp', codebook(5)));
            const warn = stub(Debug, 'warnOnce');

            await Promise.all([loadSog(META_A), loadSog(META_B)]);
            expect(warn.calledOnce).to.be.true;
            expect(warn.firstCall.args[0]).to.contain(PALETTE_URL);
        });

        it('do not warn when they agree', async function () {
            const warn = stub(Debug, 'warnOnce');
            await Promise.all([loadSog(META_A), loadSog(META_B)]);
            expect(warn.called).to.be.false;
        });
    });

    it('is created per app by the gsplat handler', function () {
        expect(cache).to.be.an.instanceof(SogTextureCache);
        expect(cache._entries.size).to.equal(0);
    });
});

// The real asset registry and resource loader, which merge requests for one url into a single
// load. Only the texture handler is replaced, by one whose loads complete when the test says so.
describe('SogTextureCache with the resource loader', function () {
    let app;
    let cache;

    // callbacks of the loads the handler was asked for
    let requests;

    const acquirePalette = () => {
        const handle = cache.acquire([{ url: PALETTE_URL, filename: 'shN_centroids.webp' }]);
        return { handle, entry: handle.entries[0] };
    };

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
        cache = app.loader.getHandler('gsplat').sogTextureCache;

        requests = [];
        app.loader.addHandler('texture', {
            load: (url, callback) => requests.push(callback),
            open: (url, data) => data,
            patch: () => {}
        });
    });

    afterEach(function () {
        app?.destroy();
        app = null;
        jsdomTeardown();
    });

    it('gives a holder that joins a cancelled load a live texture', async function () {
        const a = acquirePalette();
        a.handle.release();
        const b = acquirePalette();

        expect(requests).to.have.lengthOf(1);
        requests[0](null, new Texture(app.graphicsDevice, { width: 1, height: 1 }));

        const texture = await b.entry.promise;
        expect(destroyed(texture)).to.be.false;
        expect(b.entry.refCount).to.equal(1);

        b.handle.release();
        expect(destroyed(texture)).to.be.true;
        expect(app.loader.getFromCache(PALETTE_URL, 'texture')).to.equal(undefined);
    });

    it('destroys a cancelled load once it completes, and loads the url again later', async function () {
        const a = acquirePalette();
        a.handle.release();

        requests[0](null, new Texture(app.graphicsDevice, { width: 1, height: 1 }));
        const first = await a.entry.promise;
        expect(destroyed(first)).to.be.true;
        expect(cache._entries.size).to.equal(0);
        expect(app.assets.list()).to.be.empty;

        const b = acquirePalette();
        expect(requests).to.have.lengthOf(2);
        requests[1](null, new Texture(app.graphicsDevice, { width: 1, height: 1 }));
        expect(destroyed(await b.entry.promise)).to.be.false;
    });

    it('removes a cancelled load that fails', async function () {
        const a = acquirePalette();
        a.handle.release();

        requests[0]('not found');
        const results = await Promise.allSettled([a.entry.promise]);
        expect(results[0].status).to.equal('rejected');
        expect(cache._entries.size).to.equal(0);
        expect(app.assets.list()).to.be.empty;
    });
});
