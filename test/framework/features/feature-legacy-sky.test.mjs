import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { Color } from '../../../src/core/math/color.js';
import { Asset } from '../../../src/framework/asset/asset.js';
import { FEATURE_LEGACY_SKY } from '../../../src/framework/features/constants.js';
import { featureAll } from '../../../src/framework/features/feature-all.js';
import { featureLegacySky } from '../../../src/framework/features/feature-legacy-sky.js';
import { featureLegacy } from '../../../src/framework/features/feature-legacy.js';
import { PIXELFORMAT_RGBA8, TEXTUREPROJECTION_EQUIRECT, TEXTURETYPE_RGBP } from '../../../src/platform/graphics/constants.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { EnvLightingGenerator } from '../../../src/scene/graphics/env-lighting-generator.js';
import { EnvLighting } from '../../../src/scene/graphics/env-lighting.js';
import { legacySkyAccessors } from '../../../src/scene/scene-legacy-hints.js';
import { ConstantSky } from '../../../src/scene/sky/constant-sky.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';
import { useLegacyMaterials } from '../../legacy-materials.mjs';
import { createLegacySkyApp, useLegacySky } from '../../legacy-sky.mjs';
import { useLegacyTexture } from '../../legacy-texture.mjs';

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

        it('ignores the sky properties, naming the feature and what replaces each', function () {
            const errorOnce = sinon.stub(Debug, 'errorOnce');
            const { scene } = app;
            for (const name of legacySkyAccessors) {
                scene[name] = 1;
                expect(scene[name], name).to.equal(undefined);
            }
            scene.setSkybox([]);
            app.setSkybox(null);

            const names = [...legacySkyAccessors, 'setSkybox'].map(name => `Scene#${name} `).concat('AppBase#setSkybox ');
            for (const name of names) {
                const messages = errorOnce.getCalls().map(call => call.args[0]).filter(message => message.startsWith(name));
                expect(messages, name).to.not.have.lengthOf(0);
                expect(messages[0], name).to.match(/featureLegacySky/).and.to.match(/instead/);
                expect(messages[0], name).to.not.match(/undefined/);
            }
            expect(scene.environment.sky).to.equal(null);
            expect(scene.background.intensity).to.equal(1);
        });
    });

    describe('sky properties of the scene', function () {

        useLegacySky();

        it('report the deprecation, on the scene of the application only', function () {
            const other = createLegacySkyApp();
            const deprecated = sinon.stub(Debug, 'deprecated');
            const errorOnce = sinon.stub(Debug, 'errorOnce');
            for (const name of legacySkyAccessors) {
                expect(other.scene[name], name).to.not.equal(undefined);
                expect(deprecated.lastCall.args[0]).to.include(`Scene#${name} is deprecated`).and.to.not.match(/undefined/);
            }
            expect(errorOnce.called).to.equal(false);

            // the application without the feature is left alone
            expect(app.scene.envAtlas).to.equal(undefined);
            expect(errorOnce.calledOnce).to.equal(true);
            other.destroy();
        });

        it('ambientLight lights the scene as a constant sky while there is no skybox', function () {
            app.destroy();
            app = createLegacySkyApp();
            const { graphicsDevice, scene } = app;
            const { environment } = scene;

            // black by default, set in place or replaced, also before anything reads it
            const { sky } = environment;
            expect(sky).to.be.an.instanceof(ConstantSky);
            expect(sky.color.equals(Color.BLACK)).to.equal(true);
            scene.ambientLight.set(0.5, 0, 1);
            expect(sky.color.equals(new Color(0.5, 0, 1))).to.equal(true);
            scene.ambientLight = new Color(1, 1, 0);
            expect(sky.color.equals(new Color(1, 1, 0))).to.equal(true);
            scene.ambientLuminance = 100;
            expect(environment.luminance).to.equal(100);

            // a skybox lights the scene instead, with its own luminance
            const envLighting = new Texture(graphicsDevice, { width: 4, height: 4, mipmaps: false });
            scene.envAtlas = envLighting;
            scene.skyboxLuminance = 500;
            scene.ambientLuminance = 100;
            expect(environment.sky.envLighting).to.equal(envLighting);
            expect(environment.luminance).to.equal(500);

            scene.envAtlas = null;
            expect(environment.sky).to.equal(sky);

            // which leaves a sky of the current API alone
            const other = new ConstantSky();
            environment.sky = other;
            scene.ambientLight = new Color(0, 1, 0);
            expect(environment.sky).to.equal(other);
            expect(other.color.equals(Color.WHITE)).to.equal(true);
            envLighting.destroy();
        });

        it('app.setSkybox follows a cubemap asset, and removes it', function () {
            app.destroy();
            app = createLegacySkyApp();
            const deprecated = sinon.stub(Debug, 'deprecated');
            const load = sinon.stub(app.assets, 'load');
            const envLighting = new Texture(app.graphicsDevice, { width: 4, height: 4, mipmaps: false });
            const asset = new Asset('sky', 'cubemap');
            asset.resources = [null, envLighting];
            app.assets.add(asset);

            app.setSkybox(asset);
            expect(deprecated.calledWithMatch(/AppBase#setSkybox/)).to.equal(true);
            expect(load.calledWith(asset)).to.equal(true);
            expect(app.scene.envAtlas).to.equal(envLighting);
            expect(app.scene.environment.sky.envLighting).to.equal(envLighting);

            app.setSkybox(null);
            expect(app.scene.environment.sky.color).to.equal(app.scene.ambientLight);
            envLighting.destroy();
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
        useLegacyTexture();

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
