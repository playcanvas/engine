import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { Entity } from '../../../src/framework/entity.js';
import { featureBackground } from '../../../src/framework/features/feature-background.js';
import { featureLegacySky } from '../../../src/framework/features/feature-legacy-sky.js';
import { featureRender } from '../../../src/framework/features/feature-render.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { LayerComposition } from '../../../src/scene/composition/layer-composition.js';
import { LAYERID_SKYBOX, SKYTYPE_DOME } from '../../../src/scene/constants.js';
import { FEATURE_BACKGROUND, hasFeature } from '../../../src/scene/features/constants.js';
import { Layer } from '../../../src/scene/layer.js';
import { ImageSky } from '../../../src/scene/sky/image-sky.js';
import { BackgroundRenderer } from '../../../src/scene/skybox/background-renderer.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';
import { useLegacySky } from '../../legacy-sky.mjs';

/**
 * @import { AppBase } from '../../../src/framework/app-base.js'
 */

describe('Background feature', function () {
    /** @type {AppBase} */
    let app;

    /** @type {Texture} */
    let envAtlas;

    const setUp = (features) => {
        app = createApp({ appOptions: { features } });
        const camera = new Entity('Camera');
        camera.addComponent('camera');
        app.root.addChild(camera);
        envAtlas = new Texture(app.graphicsDevice, { name: 'EnvAtlas', width: 4, height: 4 });
        const sky = new ImageSky({ envLighting: envAtlas });
        app.scene.environment.sky = sky;
        app.scene.background.sky = sky;
    };

    beforeEach(function () {
        jsdomSetup();
    });

    afterEach(function () {
        sinon.restore();
        app?.destroy();
        app = null;
        envAtlas?.destroy();
        envAtlas = null;
        jsdomTeardown();
    });

    describe('without the feature', function () {

        it('keeps the background settings and draws nothing, and a debug build names the feature', function () {
            const warnOnce = sinon.stub(Debug, 'warnOnce');
            setUp([featureRender]);
            app.scene.background.projection = SKYTYPE_DOME;
            app.render();

            expect(app.renderer.backgroundRenderer).to.equal(null);
            expect(hasFeature(app.graphicsDevice, FEATURE_BACKGROUND)).to.equal(false);
            expect(app.scene.layers.getLayerById(LAYERID_SKYBOX).meshInstances).to.have.lengthOf(0);
            expect(app.scene.background.projection).to.equal(SKYTYPE_DOME);
            expect(warnOnce.calledWithMatch(/featureBackground/)).to.equal(true);
        });

        it('does not warn without a background, as the environment only lights the scene', function () {
            const warnOnce = sinon.stub(Debug, 'warnOnce');
            setUp([featureRender]);
            app.scene.background.sky = null;
            app.render();
            expect(warnOnce.calledWithMatch(/featureBackground/)).to.equal(false);
        });
    });

    describe('with the feature', function () {

        it('draws the sky with the background renderer it installs', function () {
            setUp([featureRender, featureBackground]);
            app.render();

            const { backgroundRenderer } = app.renderer;
            expect(backgroundRenderer).to.be.an.instanceOf(BackgroundRenderer);
            expect(hasFeature(app.graphicsDevice, FEATURE_BACKGROUND)).to.equal(true);
            const layer = app.scene.layers.getLayerById(LAYERID_SKYBOX);
            expect(layer.meshInstances).to.include(backgroundRenderer.skyMesh.meshInstance);
        });

        it('moves the sky to the skybox layer of a new layer composition', function () {
            setUp([featureRender, featureBackground]);
            app.render();
            const { meshInstance } = app.renderer.backgroundRenderer.skyMesh;

            const layers = new LayerComposition('replacement');
            const skyLayer = new Layer({ id: LAYERID_SKYBOX, name: 'Skybox' });
            layers.push(skyLayer);
            layers.push(app.scene.layers.getLayerByName('World'));
            app.scene.layers = layers;
            app.render();

            const skyMesh = app.renderer.backgroundRenderer.skyMesh;
            expect(skyMesh.meshInstance).to.not.equal(meshInstance);
            expect(skyLayer.meshInstances).to.include(skyMesh.meshInstance);
        });

        it('releases the sky when the application is destroyed', function () {
            setUp([featureRender, featureBackground]);
            app.render();
            const { backgroundRenderer } = app.renderer;
            const destroy = sinon.spy(backgroundRenderer.skyMesh, 'destroy');
            app.destroy();
            app = null;
            expect(destroy.calledOnce).to.equal(true);
            expect(backgroundRenderer.skyMesh).to.equal(null);
        });
    });

    describe('with the legacy sky feature', function () {

        useLegacySky();

        it('draws the sky, as the legacy feature requires the background', function () {
            setUp([featureRender, featureLegacySky]);
            app.render();
            expect(hasFeature(app.graphicsDevice, FEATURE_BACKGROUND)).to.equal(true);
            expect(app.renderer.backgroundRenderer.skyMesh).to.not.equal(null);
        });
    });
});
