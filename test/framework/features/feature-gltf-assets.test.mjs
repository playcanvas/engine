import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { Asset } from '../../../src/framework/asset/asset.js';
import { FEATURE_GLTF_ASSETS, FEATURE_TEXTURE_ASSETS } from '../../../src/framework/features/constants.js';
import { featureGltfAssets } from '../../../src/framework/features/feature-gltf-assets.js';
import { ContainerHandler } from '../../../src/framework/handlers/container.js';
import { ResourceHandler } from '../../../src/framework/handlers/handler.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('glTF assets feature', function () {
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

    it('registers the container handler when listed in the features', function () {
        createAppWith([featureGltfAssets]);
        expect(hasFeature(app.graphicsDevice, FEATURE_GLTF_ASSETS)).to.equal(true);
        expect(app.loader.getHandler('container')).to.be.an.instanceof(ContainerHandler);
    });

    it('does not install the texture assets feature, which glTF files with textures need', function () {
        createAppWith([featureGltfAssets]);
        expect(hasFeature(app.graphicsDevice, FEATURE_TEXTURE_ASSETS)).to.equal(false);
        expect(app.loader.getHandler('texture')).to.equal(undefined);
    });

    it('is not installed when not listed', function () {
        createAppWith([]);
        expect(hasFeature(app.graphicsDevice, FEATURE_GLTF_ASSETS)).to.equal(false);
        expect(app.loader.getHandler('container')).to.equal(undefined);
    });

    it('keeps a container handler the application registered', function () {
        // a custom handler of container assets, listed in the resource handlers
        class CustomContainerHandler extends ResourceHandler {
            constructor(app) {
                super(app, 'container');
            }
        }

        createAppWith([featureGltfAssets], [CustomContainerHandler]);
        expect(hasFeature(app.graphicsDevice, FEATURE_GLTF_ASSETS)).to.equal(true);
        expect(app.loader.getHandler('container')).to.be.an.instanceof(CustomContainerHandler);
    });

    it('reports a container asset loaded without the feature', function () {
        createAppWith([]);
        const errorOnce = sinon.stub(Debug, 'errorOnce');
        const asset = new Asset('my model', 'container', { url: 'model.glb' });
        app.assets.add(asset);
        app.assets.load(asset);

        expect(errorOnce.getCalls().map(call => call.args[0])).to.include(
            'No resource handler for asset type: \'container\' when loading [model.glb]. Add featureGltfAssets to AppOptions#features.'
        );
    });
});
