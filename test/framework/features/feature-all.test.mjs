import { expect } from 'chai';

import {
    FEATURE_ANIM, FEATURE_BUNDLES, FEATURE_FONT_ASSETS, FEATURE_GLTF_ASSETS, FEATURE_GLTF_DRACO,
    FEATURE_GSPLAT, FEATURE_I18N, FEATURE_PARTICLES, FEATURE_TEXTURE_ASSETS, FEATURE_TEXTURE_BASIS,
    FEATURE_TEXTURE_DDS, FEATURE_TEXTURE_HDR, FEATURE_TEXTURE_IMAGE, FEATURE_TEXTURE_KTX
} from '../../../src/framework/features/constants.js';
import { featureAll, featureAllWebgl, featureAllWebgpu } from '../../../src/framework/features/feature-all.js';
import { FEATURE_AREA_LIGHTS, hasFeature } from '../../../src/scene/features/constants.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

// the names of the features every variant of featureAll installs
const allFeatures = [
    FEATURE_TEXTURE_ASSETS, FEATURE_TEXTURE_IMAGE, FEATURE_TEXTURE_DDS, FEATURE_TEXTURE_KTX,
    FEATURE_TEXTURE_HDR, FEATURE_TEXTURE_BASIS, FEATURE_FONT_ASSETS, FEATURE_GLTF_ASSETS,
    FEATURE_GLTF_DRACO, FEATURE_ANIM, FEATURE_GSPLAT, FEATURE_PARTICLES, FEATURE_BUNDLES, FEATURE_I18N,
    FEATURE_AREA_LIGHTS
];

// the names of the features with shader chunks of one device. Particles are one feature for both
// devices, whose chunks the package condition of the shader language picks, so it is in allFeatures
const deviceFeatures = device => [`fontAssets-${device}`, `gsplat-${device}`, `areaLights-${device}`];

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

    it('installs every feature, with the shader chunks of both devices', function () {
        createAppWith([featureAll]);
        for (const name of [...allFeatures, ...deviceFeatures('webgl'), ...deviceFeatures('webgpu')]) {
            expect(hasFeature(app.graphicsDevice, name), name).to.equal(true);
        }
    });

    it('installs every feature, with the shader chunks of WebGL only, for a WebGL device', function () {
        createAppWith([featureAllWebgl]);
        for (const name of [...allFeatures, ...deviceFeatures('webgl')]) {
            expect(hasFeature(app.graphicsDevice, name), name).to.equal(true);
        }
        for (const name of deviceFeatures('webgpu')) {
            expect(hasFeature(app.graphicsDevice, name), name).to.equal(false);
        }
    });

    it('installs every feature, with the shader chunks of WebGPU only, for a WebGPU device', function () {
        createAppWith([featureAllWebgpu]);
        for (const name of [...allFeatures, ...deviceFeatures('webgpu')]) {
            expect(hasFeature(app.graphicsDevice, name), name).to.equal(true);
        }
        for (const name of deviceFeatures('webgl')) {
            expect(hasFeature(app.graphicsDevice, name), name).to.equal(false);
        }
    });

    it('registers the handlers the features bring', function () {
        createAppWith([featureAll]);
        for (const type of ['texture', 'font', 'container', 'animation', 'animclip', 'animstategraph', 'gsplat', 'bundle']) {
            expect(app.loader.getHandler(type), type).to.not.equal(undefined);
        }
    });
});
