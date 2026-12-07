import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { Asset } from '../../../src/framework/asset/asset.js';
import {
    FEATURE_TEXTURE_ASSETS, FEATURE_TEXTURE_BASIS, FEATURE_TEXTURE_DDS, FEATURE_TEXTURE_HDR,
    FEATURE_TEXTURE_IMAGE, FEATURE_TEXTURE_KTX
} from '../../../src/framework/features/constants.js';
import { featureTextureAssets } from '../../../src/framework/features/feature-texture-assets.js';
import { featureTextureDds } from '../../../src/framework/features/feature-texture-dds.js';
import { featureTextureHdr } from '../../../src/framework/features/feature-texture-hdr.js';
import { featureTextureImage } from '../../../src/framework/features/feature-texture-image.js';
import { ResourceHandler } from '../../../src/framework/handlers/handler.js';
import { TextureHandler } from '../../../src/framework/handlers/texture.js';
import { DdsParser } from '../../../src/framework/parsers/texture/dds.js';
import { HdrParser } from '../../../src/framework/parsers/texture/hdr.js';
import { ImgParser } from '../../../src/framework/parsers/texture/img.js';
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

    // the messages of the errors reported while loading a texture asset of a url
    const loadErrors = (url) => {
        const errorOnce = sinon.stub(Debug, 'errorOnce');
        const asset = new Asset('my texture', 'texture', { url });
        app.assets.add(asset);
        app.assets.load(asset);
        return errorOnce.getCalls().map(call => call.args[0]);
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

    it('brings the texture handler and the features of all texture formats', function () {
        createAppWith([featureTextureAssets]);
        expect(app.loader.getHandler('texture')).to.be.an.instanceof(TextureHandler);
        for (const name of [FEATURE_TEXTURE_ASSETS, FEATURE_TEXTURE_IMAGE, FEATURE_TEXTURE_DDS,
            FEATURE_TEXTURE_KTX, FEATURE_TEXTURE_HDR, FEATURE_TEXTURE_BASIS]) {
            expect(hasFeature(app.graphicsDevice, name), name).to.equal(true);
        }
    });

    it('is not installed when not listed', function () {
        createAppWith([]);
        expect(hasFeature(app.graphicsDevice, FEATURE_TEXTURE_ASSETS)).to.equal(false);
        expect(app.loader.getHandler('texture')).to.equal(undefined);
    });

    it('brings the image formats alone with the image texture feature', function () {
        createAppWith([featureTextureImage]);
        const handler = app.loader.getHandler('texture');
        expect(hasFeature(app.graphicsDevice, FEATURE_TEXTURE_IMAGE)).to.equal(true);
        expect(hasFeature(app.graphicsDevice, FEATURE_TEXTURE_DDS)).to.equal(false);
        expect(handler.imgParser).to.be.an.instanceof(ImgParser);
        expect(handler.parsers).to.deep.equal([handler.imgParser]);
    });

    it('registers one texture handler, which every texture format feature adds its parser to', function () {
        createAppWith([featureTextureDds, featureTextureImage, featureTextureHdr]);
        const parsers = app.loader.getHandler('texture').parsers;
        expect(parsers.some(parser => parser instanceof DdsParser)).to.equal(true);
        expect(parsers.some(parser => parser instanceof HdrParser)).to.equal(true);
        expect(parsers.some(parser => parser instanceof ImgParser)).to.equal(true);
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

    it('reports a texture asset loaded without the handler', function () {
        createAppWith([]);
        expect(loadErrors('tex.png')).to.include(
            'No resource handler for asset type: \'texture\' when loading [tex.png]. Add featureTextureAssets to AppOptions#features.'
        );
    });

    it('reports an image file loaded without the image texture feature', function () {
        createAppWith([featureTextureDds]);
        expect(loadErrors('tex.png')).to.include('Texture [my texture] is a .png file, which needs featureTextureImage, listed in AppOptions#features.');
    });

    it('reports a file without an extension loaded without the image texture feature', function () {
        createAppWith([featureTextureDds]);
        expect(loadErrors('texture')).to.include('Texture [my texture] needs featureTextureImage, listed in AppOptions#features.');
    });
});
