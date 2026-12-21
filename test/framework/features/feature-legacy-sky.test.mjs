import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { FEATURE_LEGACY_SKY } from '../../../src/framework/features/constants.js';
import { featureAll } from '../../../src/framework/features/feature-all.js';
import { featureLegacySky } from '../../../src/framework/features/feature-legacy-sky.js';
import { featureLegacy } from '../../../src/framework/features/feature-legacy.js';
import { PIXELFORMAT_RGBA8, TEXTUREPROJECTION_EQUIRECT, TEXTURETYPE_RGBP } from '../../../src/platform/graphics/constants.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { EnvLightingGenerator } from '../../../src/scene/graphics/env-lighting-generator.js';
import { EnvLighting } from '../../../src/scene/graphics/env-lighting.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';
import { useLegacyMaterials } from '../../legacy-materials.mjs';
import { useLegacySky } from '../../legacy-sky.mjs';

/**
 * @import { AppBase } from '../../../src/framework/app-base.js'
 */

describe('Legacy sky feature', function () {
    /** @type {AppBase} */
    let app;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
    });

    afterEach(function () {
        sinon.restore();
        app?.destroy();
        app = null;
        jsdomTeardown();
    });

    const equirect = () => new Texture(app.graphicsDevice, { width: 64, height: 32, mipmaps: false });

    describe('without the feature', function () {

        it('reports the deprecated calls as removed, naming the feature', function () {
            const errorOnce = sinon.stub(Debug, 'errorOnce');
            const source = equirect();

            expect(EnvLighting.generateSkyboxCubemap(source)).to.equal(null);
            expect(EnvLighting.generateLightingSource(source)).to.equal(null);
            expect(EnvLighting.generateAtlas(source)).to.equal(null);
            expect(errorOnce.callCount).to.equal(3);
            for (const call of errorOnce.getCalls()) {
                expect(call.args[0]).to.match(/featureLegacySky/);
            }

            source.destroy();
        });
    });

    describe('with the feature', function () {

        useLegacySky();

        it('creates a lighting source and an atlas when no target is given, and reports the deprecation', function () {
            const deprecated = sinon.spy(Debug, 'deprecated');
            const source = equirect();

            const lightingSource = EnvLighting.generateLightingSource(source, { size: 32 });
            expect(lightingSource.cubemap).to.equal(true);
            expect(lightingSource.width).to.equal(32);

            const atlas = EnvLighting.generateAtlas(lightingSource, { size: 256 });
            expect(atlas.cubemap).to.equal(false);
            expect(atlas.width).to.equal(256);
            expect(atlas.projection).to.equal(TEXTUREPROJECTION_EQUIRECT);

            expect(deprecated.calledWithMatch(/EnvLighting\.generateLightingSource/)).to.equal(true);
            expect(deprecated.calledWithMatch(/EnvLighting\.generateAtlas/)).to.equal(true);

            atlas.destroy();
            lightingSource.destroy();
            source.destroy();
        });

        it('creates an RGBP skybox cubemap without mipmaps, and reports the deprecation', function () {
            const deprecated = sinon.spy(Debug, 'deprecated');
            const source = equirect();

            const skybox = EnvLighting.generateSkyboxCubemap(source);
            expect(skybox.cubemap).to.equal(true);
            expect(skybox.width).to.equal(16);
            expect(skybox.format).to.equal(PIXELFORMAT_RGBA8);
            expect(skybox.type).to.equal(TEXTURETYPE_RGBP);
            expect(skybox.mipmaps).to.equal(false);

            const sized = EnvLighting.generateSkyboxCubemap(source, 8);
            expect(sized.width).to.equal(8);

            expect(deprecated.calledWithMatch(/EnvLighting\.generateSkyboxCubemap/)).to.equal(true);

            skybox.destroy();
            sized.destroy();
            source.destroy();
        });

        it('writes into a given target', function () {
            const source = equirect();
            const target = EnvLightingGenerator.createLighting(app.graphicsDevice, { size: 128 });
            const lightingSource = EnvLighting.generateLightingSource(source);

            expect(EnvLighting.generateAtlas(lightingSource, { target })).to.equal(target);

            target.destroy();
            lightingSource.destroy();
            source.destroy();
        });
    });

    describe('installation', function () {

        // featureLegacy brings the other deprecated APIs too, which install globally
        useLegacyMaterials();
        useLegacySky();

        it('is installed by itself and by featureLegacy, not by featureAll', function () {
            app.destroy();
            app = createApp({ appOptions: { features: [featureAll] } });
            expect(hasFeature(app.graphicsDevice, FEATURE_LEGACY_SKY)).to.equal(false);

            app.destroy();
            app = createApp({ appOptions: { features: [featureAll, featureLegacySky] } });
            expect(hasFeature(app.graphicsDevice, FEATURE_LEGACY_SKY)).to.equal(true);

            app.destroy();
            app = createApp({ appOptions: { features: [featureAll, featureLegacy] } });
            expect(hasFeature(app.graphicsDevice, FEATURE_LEGACY_SKY)).to.equal(true);
        });
    });
});
