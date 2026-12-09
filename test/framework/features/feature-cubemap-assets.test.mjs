import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { FEATURE_CUBEMAP_ASSETS } from '../../../src/framework/features/constants.js';
import { featureCubemapAssets } from '../../../src/framework/features/feature-cubemap-assets.js';
import { CubemapHandler } from '../../../src/framework/handlers/cubemap.js';
import { TextureHandler } from '../../../src/framework/handlers/texture.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('Cubemap assets feature', function () {

    let app;

    // an application with the given features only
    const recreateApp = (features) => {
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

    it('brings the cubemap handler, and the texture handler with its image parser the faces load with', function () {
        recreateApp([featureCubemapAssets]);

        expect(hasFeature(app.graphicsDevice, FEATURE_CUBEMAP_ASSETS)).to.equal(true);
        expect(app.loader.getHandler('cubemap')).to.be.an.instanceof(CubemapHandler);
        expect(app.loader.getHandler('texture')).to.be.an.instanceof(TextureHandler);
        expect(app.loader.getHandler('texture').imgParser).to.exist;
    });

    it('is not installed when not listed', function () {
        recreateApp([]);

        expect(hasFeature(app.graphicsDevice, FEATURE_CUBEMAP_ASSETS)).to.equal(false);
        expect(app.loader.getHandler('cubemap')).to.equal(undefined);
    });

    it('names the feature when a cubemap asset is loaded without it', function () {
        recreateApp([]);
        const errorOnce = sinon.stub(Debug, 'errorOnce');

        app.loader.load('sky.json', 'cubemap', () => {});

        expect(errorOnce.calledWithMatch('Add featureCubemapAssets to AppOptions#features')).to.equal(true);
    });

    it('asserts when the cubemap handler is created without the feature', function () {
        recreateApp([]);
        const assert = sinon.stub(Debug, 'assert');

        expect(new CubemapHandler(app)).to.exist;

        const failed = assert.getCalls().filter(call => !call.args[0]).map(call => call.args[1]);
        expect(failed).to.include('The cubemap handler needs featureCubemapAssets, listed in AppOptions#features.');
    });
});
