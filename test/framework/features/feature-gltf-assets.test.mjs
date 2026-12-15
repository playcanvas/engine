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
import { GltfHandler } from '../../../src/framework/handlers/gltf.js';
import { ResourceHandler } from '../../../src/framework/handlers/handler.js';
import { khrDracoMeshCompression } from '../../../src/framework/parsers/glb/extensions/khr-draco-mesh-compression.js';
import { meshoptCompression } from '../../../src/framework/parsers/glb/extensions/meshopt-compression.js';
import { getGlbResourceExtensions } from '../../../src/framework/parsers/glb-resource-extension.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('glTF assets feature', function () {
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

    it('registers the glTF handler when listed in the features', function () {
        createAppWith([featureGltfAssets]);
        expect(hasFeature(app.graphicsDevice, FEATURE_GLTF_ASSETS)).to.equal(true);
        expect(app.loader.getHandler('gltf')).to.be.an.instanceof(GltfHandler);
    });

    it('registers the glTF handler for the container type, the older name of the gltf type', function () {
        createAppWith([featureGltfAssets]);
        expect(app.loader.getHandler('container')).to.equal(app.loader.getHandler('gltf'));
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
        expect(app.loader.getHandler('gltf')).to.be.an.instanceof(GltfHandler);
        expect(hasFeature(app.graphicsDevice, FEATURE_GLTF_DRACO)).to.equal(false);
        expect(hasFeature(app.graphicsDevice, FEATURE_GLTF_MESHOPT)).to.equal(false);
        expect(getGlbResourceExtensions(app.loader)).to.not.include.members([khrDracoMeshCompression]);
        expect(getGlbResourceExtensions(app.loader)).to.not.include.members([meshoptCompression]);
    });

    it('brings the container handler and the meshopt extension with the glTF meshopt feature', function () {
        createAppWith([featureGltfMeshopt]);
        expect(app.loader.getHandler('gltf')).to.be.an.instanceof(GltfHandler);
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

    it('an application replaces the container handler with ResourceLoader#addHandler', function () {
        // a custom handler of container assets
        class CustomContainerHandler extends ResourceHandler {
            constructor(app) {
                super(app, 'container');
            }
        }

        createAppWith([featureGltfAssets]);
        app.loader.addHandler('container', new CustomContainerHandler(app));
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
