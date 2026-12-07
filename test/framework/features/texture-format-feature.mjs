import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { Asset } from '../../../src/framework/asset/asset.js';
import { FEATURE_TEXTURE_ASSETS } from '../../../src/framework/features/constants.js';
import { featureTextureAssets } from '../../../src/framework/features/feature-texture-assets.js';
import { featureTextureImage } from '../../../src/framework/features/feature-texture-image.js';
import { TextureHandler } from '../../../src/framework/handlers/texture.js';
import { ImgParser } from '../../../src/framework/parsers/texture/img.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

/**
 * @import { Feature } from '../../../src/scene/features/feature.js'
 */

/**
 * Describes the tests of the feature of a texture file format, which adds the parser of the
 * format to the texture handler.
 *
 * @param {object} options - The options.
 * @param {string} options.format - The name of the format, such as `DDS`.
 * @param {string} options.ext - The file extension of the format, such as `dds`.
 * @param {Feature} options.feature - The feature.
 * @param {string} options.featureName - The exported name of the feature, such as
 * `featureTextureDds`.
 * @param {string} options.name - The name the feature is installed by, one of the `FEATURE_*`
 * constants.
 * @param {Function} options.Parser - The class of the parser of the format.
 */
export const describeTextureFormatFeature = ({ format, ext, feature, featureName, name, Parser }) => {

    describe(`${format} texture feature`, function () {
        let app;

        // an application without the feature, which loads the image formats the browser decodes
        const createAppWithoutFeature = () => {
            app.destroy();
            app = createApp({ appOptions: { features: [featureTextureImage] } });
        };

        // the parser the texture handler selects for a url
        const parserFor = (url) => {
            const handler = app.loader.getHandler('texture');
            return handler._selectParser(handler._makeContext({ load: url, original: url }));
        };

        // the messages of the errors reported while loading a texture asset of a url, with the
        // loading of the parsers stubbed, so that nothing is fetched. The image parser reports a
        // file of a format whose feature is not installed, so only its loading of the image is
        // stubbed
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

        it(`the texture handler has no ${format} parser of its own`, function () {
            const handler = new TextureHandler(app);
            expect(handler.parsers.some(parser => parser instanceof Parser)).to.equal(false);
        });

        it(`adds the ${format} parser to the texture handler when listed in the features`, function () {
            expect(hasFeature(app.graphicsDevice, name)).to.equal(true);
            expect(parserFor(`tex.${ext}`)).to.be.an.instanceof(Parser);
            expect(parserFor('tex.png')).to.be.an.instanceof(ImgParser);
            expect(app.loader.getHandler('texture').hasFormatParser(ext)).to.equal(true);
            expect(parserFor('tex.png')).to.be.an.instanceof(ImgParser);
        });

        it('is not installed when not listed', function () {
            createAppWithoutFeature();
            expect(hasFeature(app.graphicsDevice, name)).to.equal(false);
            // the image parser does not claim files of the formats with parsers of their own
            expect(parserFor(`tex.${ext}`)).to.equal(null);
            expect(app.loader.getHandler('texture').hasFormatParser(ext)).to.equal(false);
        });

        it(`reports a ${format} file loaded without the feature`, function () {
            createAppWithoutFeature();
            expect(loadErrors(`tex.${ext}`)).to.include(`Texture [my texture] is a .${ext} file, which needs ${featureName}, listed in AppOptions#features.`);
        });

        it(`does not report a ${format} file loaded with the feature`, function () {
            expect(loadErrors(`tex.${ext}`)).to.deep.equal([]);
        });

        it(`does not report a ${format} file a user registered a parser for`, function () {
            createAppWithoutFeature();
            app.loader.getHandler('texture').addParser(new Parser());
            expect(loadErrors(`tex.${ext}`)).to.deep.equal([]);
        });

        it('does not report a file the browser decodes', function () {
            createAppWithoutFeature();
            expect(loadErrors('tex.png')).to.deep.equal([]);
        });

        it('registers the texture handler, without the parser of the image formats', function () {
            app.destroy();
            app = createApp({ appOptions: { features: [feature] } });

            expect(hasFeature(app.graphicsDevice, FEATURE_TEXTURE_ASSETS)).to.equal(true);
            expect(app.loader.getHandler('texture')).to.be.an.instanceof(TextureHandler);
            expect(parserFor(`tex.${ext}`)).to.be.an.instanceof(Parser);
            expect(parserFor('tex.png')).to.equal(null);
        });

        it('is brought by the texture assets feature', function () {
            app.destroy();
            app = createApp({ appOptions: { features: [featureTextureAssets] } });

            expect(hasFeature(app.graphicsDevice, name)).to.equal(true);
            expect(parserFor(`tex.${ext}`)).to.be.an.instanceof(Parser);
        });
    });
};
