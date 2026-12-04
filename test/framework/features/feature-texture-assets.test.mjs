import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { Asset } from '../../../src/framework/asset/asset.js';
import { FEATURE_TEXTURE_ASSETS } from '../../../src/framework/features/constants.js';
import { featureTextureAssets } from '../../../src/framework/features/feature-texture-assets.js';
import { featureTextureDds } from '../../../src/framework/features/feature-texture-dds.js';
import { featureTextureHdr } from '../../../src/framework/features/feature-texture-hdr.js';
import { ResourceHandler } from '../../../src/framework/handlers/handler.js';
import { TextureHandler } from '../../../src/framework/handlers/texture.js';
import { DdsParser } from '../../../src/framework/parsers/texture/dds.js';
import { HdrParser } from '../../../src/framework/parsers/texture/hdr.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('Texture assets feature', function () {
    let app;

    // an application with only the listed features
    const createAppWith = (features) => {
        app.destroy();
        app = createApp({ appOptions: { features } });
    };

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
    });

    afterEach(function () {
        sinon.restore();
        app.destroy();
        jsdomTeardown();
    });

    it('registers the texture handler when listed in the features', function () {
        createAppWith([featureTextureAssets]);
        expect(hasFeature(app.graphicsDevice, FEATURE_TEXTURE_ASSETS)).to.equal(true);
        expect(app.loader.getHandler('texture')).to.be.an.instanceof(TextureHandler);
    });

    it('is not installed when not listed', function () {
        createAppWith([]);
        expect(hasFeature(app.graphicsDevice, FEATURE_TEXTURE_ASSETS)).to.equal(false);
        expect(app.loader.getHandler('texture')).to.equal(undefined);
    });

    it('registers one texture handler, which every texture format feature adds its parser to', function () {
        createAppWith([featureTextureDds, featureTextureAssets, featureTextureHdr]);
        const parsers = app.loader.getHandler('texture').parsers;
        expect(parsers.some(parser => parser instanceof DdsParser)).to.equal(true);
        expect(parsers.some(parser => parser instanceof HdrParser)).to.equal(true);
    });

    it('keeps a texture handler the application registered, which the texture format features add their parsers to', function () {
        // a custom handler of texture assets, listed in the resource handlers
        class CustomTextureHandler extends ResourceHandler {
            constructor(app) {
                super(app, 'texture');
            }
        }

        app.destroy();
        app = createApp({ appOptions: { resourceHandlers: [CustomTextureHandler], features: [featureTextureDds] } });

        const handler = app.loader.getHandler('texture');
        expect(hasFeature(app.graphicsDevice, FEATURE_TEXTURE_ASSETS)).to.equal(true);
        expect(handler).to.be.an.instanceof(CustomTextureHandler);
        expect(handler.parsers.some(parser => parser instanceof DdsParser)).to.equal(true);
    });

    it('reports a texture asset loaded without the feature', function () {
        createAppWith([]);
        const errorOnce = sinon.stub(Debug, 'errorOnce');
        const asset = new Asset('my texture', 'texture', { url: 'tex.png' });
        app.assets.add(asset);
        app.assets.load(asset);

        expect(errorOnce.getCalls().map(call => call.args[0])).to.include(
            'No resource handler for asset type: \'texture\' when loading [tex.png]. Add featureTextureAssets to AppOptions#features.'
        );
    });
});
