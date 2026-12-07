import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { Asset } from '../../../src/framework/asset/asset.js';
import { FEATURE_FONT_ASSETS, FEATURE_TEXTURE_ASSETS } from '../../../src/framework/features/constants.js';
import { featureFontAssets } from '../../../src/framework/features/feature-font-assets.js';
import { featureTextureImage } from '../../../src/framework/features/feature-texture-image.js';
import { FontHandler } from '../../../src/framework/handlers/font.js';
import { ResourceHandler } from '../../../src/framework/handlers/handler.js';
import { TextureHandler } from '../../../src/framework/handlers/texture.js';
import { ImgParser } from '../../../src/framework/parsers/texture/img.js';
import { SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL } from '../../../src/platform/graphics/constants.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { ShaderChunks } from '../../../src/scene/shader-lib/shader-chunks.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('Font assets feature', function () {
    let app;

    // an application with only the listed features and resource handlers
    const createAppWith = (features, resourceHandlers = []) => {
        app.destroy();
        app = createApp({ appOptions: { features, resourceHandlers } });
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

    it('registers the font handler when listed in the features', function () {
        createAppWith([featureFontAssets]);
        expect(hasFeature(app.graphicsDevice, FEATURE_FONT_ASSETS)).to.equal(true);
        expect(app.loader.getHandler('font')).to.be.an.instanceof(FontHandler);
    });

    it('loads the texture pages of the fonts, without the public image texture feature', function () {
        createAppWith([featureFontAssets]);
        const handler = app.loader.getHandler('texture');
        expect(hasFeature(app.graphicsDevice, FEATURE_TEXTURE_ASSETS)).to.equal(true);
        expect(handler).to.be.an.instanceof(TextureHandler);
        expect(handler.imgParser).to.be.an.instanceof(ImgParser);
        expect(app.graphicsDevice.features.has(featureTextureImage)).to.equal(false);
    });

    it('adds the shader chunks of MSDF text of both shader languages', function () {
        createAppWith([featureFontAssets]);
        for (const language of [SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL]) {
            const chunks = ShaderChunks.get(app.graphicsDevice, language);
            expect(chunks.has('msdfPS'), `${language} msdfPS`).to.equal(true);
            expect(chunks.has('msdfVS'), `${language} msdfVS`).to.equal(true);
        }
    });

    it('is not installed when not listed', function () {
        createAppWith([]);
        expect(hasFeature(app.graphicsDevice, FEATURE_FONT_ASSETS)).to.equal(false);
        expect(app.loader.getHandler('font')).to.equal(undefined);
        expect(ShaderChunks.get(app.graphicsDevice, SHADERLANGUAGE_GLSL).has('msdfPS')).to.equal(false);
    });

    it('keeps a font handler the application registered', function () {
        // a custom handler of font assets, listed in the resource handlers
        class CustomFontHandler extends ResourceHandler {
            constructor(app) {
                super(app, 'font');
            }
        }

        createAppWith([featureFontAssets], [CustomFontHandler]);
        expect(hasFeature(app.graphicsDevice, FEATURE_FONT_ASSETS)).to.equal(true);
        expect(app.loader.getHandler('font')).to.be.an.instanceof(CustomFontHandler);
    });

    it('reports a font asset loaded without the feature', function () {
        createAppWith([]);
        const errorOnce = sinon.stub(Debug, 'errorOnce');
        const asset = new Asset('my font', 'font', { url: 'font.json' });
        app.assets.add(asset);
        app.assets.load(asset);

        expect(errorOnce.getCalls().map(call => call.args[0])).to.include(
            'No resource handler for asset type: \'font\' when loading [font.json]. Add featureFontAssets to AppOptions#features.'
        );
    });
});
