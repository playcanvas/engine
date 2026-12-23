import { expect } from 'chai';

import { Asset } from '../../../src/framework/asset/asset.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('Asset', function () {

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

    const DEFAULT_LOCALE_FALLBACKS = {
        'en': 'en-US',
        'es': 'es-ES',
        'zh': 'zh-CN',
        'fr': 'fr-FR',
        'de': 'de-DE',
        'it': 'it-IT',
        'ru': 'ru-RU',
        'ja': 'ja-JP'
    };

    describe('#file', function () {

        const load = (variants, device) => {
            Object.assign(app.graphicsDevice, { extCompressedTextureS3TC: null, extCompressedTextureETC: null }, device);
            const asset = new Asset('asset', 'texture');
            app.assets.add(asset);
            const file = { url: 'original.png', filename: 'original.png', variants: {} };
            for (const name of variants) {
                file.variants[name] = { url: `${name}.dds`, filename: `${name}.dds` };
            }
            asset.file = file;
            return asset.file.url;
        };

        it('uses a variant the device supports', function () {
            expect(load(['pvr', 'dxt', 'etc2'], { extCompressedTextureS3TC: {} })).to.equal('dxt.dds');
            expect(load(['pvr', 'dxt', 'etc2'], { extCompressedTextureETC: {} })).to.equal('etc2.dds');
        });

        it('uses the etc1 variant on a device supporting ETC2, unless there is an etc2 one', function () {
            expect(load(['etc1'], { extCompressedTextureETC: {} })).to.equal('etc1.dds');
            expect(load(['etc1', 'etc2'], { extCompressedTextureETC: {} })).to.equal('etc2.dds');
            expect(load(['etc1'], {})).to.equal('original.png');
        });

        it('uses the original file of an asset with only a pvr variant', function () {
            expect(load(['pvr'], { extCompressedTextureETC: {}, extCompressedTexturePVRTC: {} })).to.equal('original.png');
        });
    });

    describe('#getLocalizedAssetId', function () {

        it('should return null if no localizations exist', function () {
            const asset = new Asset('asset', 'font');
            asset.id = 1000;
            expect(asset.getLocalizedAssetId('en')).to.equal(null);
        });

        it('should return fallback language if available', function () {
            const asset = new Asset('asset', 'font');

            let id = 1000;
            for (const key in DEFAULT_LOCALE_FALLBACKS) {
                asset.addLocalizedAssetId(DEFAULT_LOCALE_FALLBACKS[key], id);
                id++;
            }

            id = 1000;
            for (const key in DEFAULT_LOCALE_FALLBACKS) {
                expect(asset.getLocalizedAssetId(key)).to.equal(id);
                id++;
            }
        });

        it('should return fallback language if available', function () {
            const asset = new Asset('asset', 'font');

            let id = 1000;
            for (const key in DEFAULT_LOCALE_FALLBACKS) {
                asset.addLocalizedAssetId(DEFAULT_LOCALE_FALLBACKS[key], id);
                id++;
            }

            id = 1000;
            for (const key in DEFAULT_LOCALE_FALLBACKS) {
                expect(asset.getLocalizedAssetId(key)).to.equal(id);
                id++;
            }
        });

        it('should return fallback language if available', function () {
            const asset = new Asset('asset', 'font');

            let id = 1;
            for (const key in DEFAULT_LOCALE_FALLBACKS) {
                asset.addLocalizedAssetId(`${key}-test`, 1000 + id); // add other locale with same language which shouldn't be used
                asset.addLocalizedAssetId(DEFAULT_LOCALE_FALLBACKS[key], 2000 + id);
                id++;
            }

            id = 1;
            for (const key in DEFAULT_LOCALE_FALLBACKS) {
                expect(asset.getLocalizedAssetId(key)).to.equal(2000 + id);
                id++;
            }
        });

        it('zh-HK should return zh-HK if it exists', function () {
            const asset = new Asset('asset', 'font');

            asset.addLocalizedAssetId('zh-CN', 1);
            asset.addLocalizedAssetId('zh-HK', 2);
            asset.addLocalizedAssetId('zh-TW', 3);

            expect(asset.getLocalizedAssetId('zh-HK')).to.equal(2);
        });

        it('zh-HK should fallback to zh-TW', function () {
            const asset = new Asset('asset', 'font');

            asset.addLocalizedAssetId('zh-CN', 1);
            asset.addLocalizedAssetId('zh-TW', 2);

            expect(asset.getLocalizedAssetId('zh-HK')).to.equal(2);
        });

        it('zh-TW should fallback to zh-HK', function () {
            const asset = new Asset('asset', 'font');

            asset.addLocalizedAssetId('zh-CN', 1);
            asset.addLocalizedAssetId('zh-HK', 2);

            expect(asset.getLocalizedAssetId('zh-TW')).to.equal(2);
        });

        it('zh-SG should fallback to zh-CN', function () {
            const asset = new Asset('asset', 'font');

            asset.addLocalizedAssetId('zh-HK', 1);
            asset.addLocalizedAssetId('zh-CN', 2);
            asset.addLocalizedAssetId('zh-TW', 2);

            expect(asset.getLocalizedAssetId('zh-SG')).to.equal(2);
        });

        it('es-MX should fallback to es-ES', function () {
            const asset = new Asset('asset', 'font');

            asset.addLocalizedAssetId('en-US', 1);
            asset.addLocalizedAssetId('es-ES', 2);

            expect(asset.getLocalizedAssetId('es-MX')).to.equal(2);
        });

    });

});
