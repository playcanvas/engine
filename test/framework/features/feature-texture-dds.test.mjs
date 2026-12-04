import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { Asset } from '../../../src/framework/asset/asset.js';
import { FEATURE_TEXTURE_DDS } from '../../../src/framework/features/constants.js';
import { featureTextureDds } from '../../../src/framework/features/feature-texture-dds.js';
import { TextureHandler } from '../../../src/framework/handlers/texture.js';
import { DdsParser } from '../../../src/framework/parsers/texture/dds.js';
import { ImgParser } from '../../../src/framework/parsers/texture/img.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('DDS texture feature', function () {
    let app;

    // an application without the DDS texture feature
    const createAppWithoutDds = () => {
        app.destroy();
        app = createApp({ appOptions: { features: [] } });
    };

    // the parser the texture handler selects for a url
    const parserFor = (url) => {
        const handler = app.loader.getHandler('texture');
        return handler._selectParser(handler._makeContext({ load: url, original: url }));
    };

    // the messages of the errors reported while loading a texture asset of a url, with the
    // loading of the parsers stubbed, so that nothing is fetched. The image parser reports a file
    // of a format whose feature is not installed, so only its loading of the image is stubbed
    const loadErrors = (url) => {
        const errorOnce = sinon.stub(Debug, 'errorOnce');
        const handler = app.loader.getHandler('texture');
        for (const parser of handler.parsers) {
            if (parser instanceof ImgParser) {
                sinon.stub(parser, '_loadImageBitmap');
                sinon.stub(parser, '_loadImage');
            } else {
                sinon.stub(parser, 'load');
            }
        }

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

    it('the texture handler has no DDS parser of its own', function () {
        const handler = new TextureHandler(app);
        expect(handler.parsers.some(parser => parser instanceof DdsParser)).to.equal(false);
    });

    it('adds the DDS parser to the texture handler when listed in the features', function () {
        expect(hasFeature(app.graphicsDevice, FEATURE_TEXTURE_DDS)).to.equal(true);
        expect(parserFor('tex.dds')).to.be.an.instanceof(DdsParser);
        expect(parserFor('tex.png')).to.be.an.instanceof(ImgParser);
    });

    it('is not installed when not listed', function () {
        createAppWithoutDds();
        expect(hasFeature(app.graphicsDevice, FEATURE_TEXTURE_DDS)).to.equal(false);
        expect(parserFor('tex.dds')).to.be.an.instanceof(ImgParser);
    });

    it('reports a DDS file loaded without the feature', function () {
        createAppWithoutDds();
        expect(loadErrors('tex.dds')).to.include('Texture [my texture] is a .dds file, which needs featureTextureDds, listed in AppOptions#features.');
    });

    it('does not report a DDS file loaded with the feature', function () {
        expect(loadErrors('tex.dds')).to.deep.equal([]);
    });

    it('does not report a DDS file a user registered a parser for', function () {
        createAppWithoutDds();
        app.loader.getHandler('texture').addParser(new DdsParser());
        expect(loadErrors('tex.dds')).to.deep.equal([]);
    });

    it('does not report a file the browser decodes', function () {
        createAppWithoutDds();
        expect(loadErrors('tex.png')).to.deep.equal([]);
    });

    it('asserts when installed without the texture handler', function () {
        app.destroy();
        const assert = sinon.stub(Debug, 'assert');
        app = createApp({ appOptions: { resourceHandlers: [], features: [featureTextureDds] } });

        const failed = assert.getCalls().filter(call => !call.args[0]).map(call => call.args[1]);
        expect(failed).to.include('featureTextureDds loads DDS files with the texture handler. List TextureHandler in AppOptions#resourceHandlers.');
    });
});
