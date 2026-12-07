import { expect } from 'chai';

import { FEATURE_GLTF_ASSETS, FEATURE_GLTF_DRACO } from '../../../src/framework/features/constants.js';
import { featureGltfDraco } from '../../../src/framework/features/feature-gltf-draco.js';
import { ContainerHandler } from '../../../src/framework/handlers/container.js';
import { khrDracoMeshCompression } from '../../../src/framework/parsers/glb/extensions/khr-draco-mesh-compression.js';
import { getGlbResourceExtensions } from '../../../src/framework/parsers/glb-resource-extension.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('glTF Draco feature', function () {
    let app;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
    });

    afterEach(function () {
        app.destroy();
        jsdomTeardown();
    });

    it('registers the Draco glTF extension when listed in the features', function () {
        expect(hasFeature(app.graphicsDevice, FEATURE_GLTF_DRACO)).to.equal(true);
        expect(getGlbResourceExtensions(app.loader)).to.include(khrDracoMeshCompression);
    });

    it('brings the container handler, which loads the glTF files', function () {
        app.destroy();
        app = createApp({ appOptions: { features: [featureGltfDraco], resourceHandlers: [] } });
        expect(hasFeature(app.graphicsDevice, FEATURE_GLTF_DRACO)).to.equal(true);
        expect(hasFeature(app.graphicsDevice, FEATURE_GLTF_ASSETS)).to.equal(true);
        expect(app.loader.getHandler('container')).to.be.an.instanceof(ContainerHandler);
    });

    it('is not installed when not listed', function () {
        app.destroy();
        app = createApp({ appOptions: { features: [] } });
        expect(hasFeature(app.graphicsDevice, FEATURE_GLTF_DRACO)).to.equal(false);
        expect(getGlbResourceExtensions(app.loader)).to.not.include(khrDracoMeshCompression);
    });
});
