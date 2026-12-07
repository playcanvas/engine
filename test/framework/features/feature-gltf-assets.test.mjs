import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { Asset } from '../../../src/framework/asset/asset.js';
import {
    FEATURE_GLTF_ASSETS, FEATURE_GLTF_BASIC, FEATURE_GLTF_DRACO, FEATURE_GLTF_MESHOPT, FEATURE_TEXTURE_ASSETS
} from '../../../src/framework/features/constants.js';
import { featureGltfAssets } from '../../../src/framework/features/feature-gltf-assets.js';
import { featureGltfBasic } from '../../../src/framework/features/feature-gltf-basic.js';
import { featureGltfMeshopt } from '../../../src/framework/features/feature-gltf-meshopt.js';
import { ContainerHandler } from '../../../src/framework/handlers/container.js';
import { ResourceHandler } from '../../../src/framework/handlers/handler.js';
import { khrDracoMeshCompression } from '../../../src/framework/parsers/glb/extensions/khr-draco-mesh-compression.js';
import { meshoptCompression } from '../../../src/framework/parsers/glb/extensions/meshopt-compression.js';
import { getGlbResourceExtensions } from '../../../src/framework/parsers/glb-resource-extension.js';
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

    it('brings the glTF features, with the decoding of Draco and meshopt compressed data', function () {
        createAppWith([featureGltfAssets]);
        for (const name of [FEATURE_GLTF_BASIC, FEATURE_GLTF_DRACO, FEATURE_GLTF_MESHOPT]) {
            expect(hasFeature(app.graphicsDevice, name), name).to.equal(true);
        }
        expect(getGlbResourceExtensions(app.loader)).to.include.members([khrDracoMeshCompression, meshoptCompression]);
    });

    it('loads glTF files without compressed data decoding with the basic glTF feature', function () {
        createAppWith([featureGltfBasic]);
        expect(app.loader.getHandler('container')).to.be.an.instanceof(ContainerHandler);
        expect(hasFeature(app.graphicsDevice, FEATURE_GLTF_DRACO)).to.equal(false);
        expect(hasFeature(app.graphicsDevice, FEATURE_GLTF_MESHOPT)).to.equal(false);
        expect(getGlbResourceExtensions(app.loader)).to.not.include.members([khrDracoMeshCompression]);
        expect(getGlbResourceExtensions(app.loader)).to.not.include.members([meshoptCompression]);
    });

    it('brings the container handler and the meshopt extension with the glTF meshopt feature', function () {
        createAppWith([featureGltfMeshopt]);
        expect(app.loader.getHandler('container')).to.be.an.instanceof(ContainerHandler);
        expect(hasFeature(app.graphicsDevice, FEATURE_GLTF_BASIC)).to.equal(false);
        expect(getGlbResourceExtensions(app.loader)).to.include(meshoptCompression);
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
