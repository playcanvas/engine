import { expect } from 'chai';

import {
    FEATURE_ANIM, FEATURE_BUNDLES, FEATURE_FONT_ASSETS, FEATURE_GLTF_ASSETS, FEATURE_GLTF_DRACO,
    FEATURE_GSPLAT, FEATURE_I18N, FEATURE_PARTICLES, FEATURE_TEXTURE_ASSETS, FEATURE_TEXTURE_BASIS,
    FEATURE_TEXTURE_DDS, FEATURE_TEXTURE_HDR, FEATURE_TEXTURE_IMAGE, FEATURE_TEXTURE_KTX
} from '../../../src/framework/features/constants.js';
import { featureAll } from '../../../src/framework/features/feature-all.js';
import { FEATURE_AREA_LIGHTS, hasFeature } from '../../../src/scene/features/constants.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

// the names of the features featureAll installs
const allFeatures = [
    FEATURE_TEXTURE_ASSETS, FEATURE_TEXTURE_IMAGE, FEATURE_TEXTURE_DDS, FEATURE_TEXTURE_KTX,
    FEATURE_TEXTURE_HDR, FEATURE_TEXTURE_BASIS, FEATURE_FONT_ASSETS, FEATURE_GLTF_ASSETS,
    FEATURE_GLTF_DRACO, FEATURE_ANIM, FEATURE_GSPLAT, FEATURE_PARTICLES, FEATURE_BUNDLES, FEATURE_I18N,
    FEATURE_AREA_LIGHTS
];

describe('All feature', function () {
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
        app.destroy();
        jsdomTeardown();
    });

    it('installs every feature', function () {
        createAppWith([featureAll]);
        for (const name of allFeatures) {
            expect(hasFeature(app.graphicsDevice, name), name).to.equal(true);
        }
    });

    it('registers the handlers the features bring', function () {
        createAppWith([featureAll]);
        for (const type of ['texture', 'font', 'container', 'animation', 'animclip', 'animstategraph', 'gsplat', 'bundle']) {
            expect(app.loader.getHandler(type), type).to.not.equal(undefined);
        }
    });
});
