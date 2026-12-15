import { expect } from 'chai';

import { Entity } from '../../../src/framework/entity.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { LAYERID_SKYBOX, SKYTYPE_DOME } from '../../../src/scene/constants.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('Sky', function () {

    /** @type {import('../../../src/framework/application.js').Application} */
    let app;

    /** @type {Texture} */
    let envAtlas;

    const skyLayer = () => app.scene.layers.getLayerById(LAYERID_SKYBOX);

    beforeEach(function () {
        jsdomSetup();
        app = createApp();

        const entity = new Entity('Camera');
        entity.addComponent('camera');
        app.root.addChild(entity);

        envAtlas = new Texture(app.graphicsDevice, { name: 'EnvAtlas', width: 4, height: 4 });
        app.scene.envAtlas = envAtlas;
    });

    afterEach(function () {
        app.destroy();
        envAtlas.destroy();
        jsdomTeardown();
    });

    describe('#enabled', function () {

        it('is enabled by default', function () {
            expect(app.scene.sky.enabled).to.equal(true);
            app.render();
            expect(app.scene.sky.skyMesh).to.not.equal(null);
        });

        it('creates no sky mesh while disabled, the environment atlas still lighting the scene', function () {
            app.scene.sky.enabled = false;
            app.render();
            app.render();
            expect(app.scene.sky.skyMesh).to.equal(null);
            expect(skyLayer().meshInstances).to.have.lengthOf(0);
            expect(app.scene.envAtlas).to.equal(envAtlas);
        });

        it('destroys the sky mesh when disabled, and creates it again when enabled', function () {
            const { sky } = app.scene;
            app.render();
            const { meshInstance } = sky.skyMesh;
            expect(skyLayer().meshInstances).to.include(meshInstance);

            sky.enabled = false;
            expect(sky.skyMesh).to.equal(null);
            expect(skyLayer().meshInstances).to.not.include(meshInstance);

            sky.enabled = true;
            expect(sky.skyMesh).to.not.equal(null);
            expect(skyLayer().meshInstances).to.include(sky.skyMesh.meshInstance);
        });

        it('does not update the shaders of the materials when toggled', function () {
            const { scene } = app;
            app.render();
            expect(scene.updateShaders).to.equal(false);

            scene.sky.enabled = false;
            expect(scene.updateShaders).to.equal(false);
            scene.sky.enabled = true;
            expect(scene.updateShaders).to.equal(false);
        });

        it('keeps the settings changed while disabled for when it is enabled', function () {
            const { sky } = app.scene;
            sky.enabled = false;
            sky.type = SKYTYPE_DOME;
            sky.depthWrite = true;
            app.render();
            expect(sky.skyMesh).to.equal(null);

            sky.enabled = true;
            const { material } = sky.skyMesh.meshInstance;
            expect(material.getDefine('SKYMESH')).to.not.equal(undefined);
            expect(material.depthWrite).to.equal(true);
        });
    });

    describe('#type', function () {

        it('rebuilds the sky mesh without updating the shaders of the materials', function () {
            const { scene } = app;
            app.render();
            const { meshInstance } = scene.sky.skyMesh;

            scene.sky.type = SKYTYPE_DOME;
            expect(scene.updateShaders).to.equal(false);
            expect(scene.sky.skyMesh.meshInstance).to.not.equal(meshInstance);
            expect(scene.sky.skyMesh.meshInstance.material.getDefine('SKYMESH')).to.not.equal(undefined);
        });
    });

    describe('scene settings', function () {

        /** @type {Texture} */
        let cubemap;

        beforeEach(function () {
            cubemap = new Texture(app.graphicsDevice, { name: 'Skybox', cubemap: true, width: 4, height: 4 });
        });

        afterEach(function () {
            cubemap.destroy();
        });

        it('applies the skybox intensity and luminance as a uniform, without rebuilding', function () {
            const { scene } = app;
            const intensityId = app.graphicsDevice.scope.resolve('skyboxIntensity');
            app.render();
            const { meshInstance } = scene.sky.skyMesh;

            scene.skyboxIntensity = 2;
            scene.skyboxLuminance = 5000;
            expect(scene.updateShaders).to.equal(false);
            app.render();
            expect(scene.sky.skyMesh.meshInstance).to.equal(meshInstance);
            expect(intensityId.value).to.equal(2);

            scene.physicalUnits = true;
            app.render();
            expect(intensityId.value).to.equal(5000);
        });

        it('updates the highlight multiplier and mip level of the sky material in place', function () {
            const { scene } = app;
            app.render();
            const { meshInstance } = scene.sky.skyMesh;

            scene.skyboxHighlightMultiplier = 4;
            scene.skyboxMip = 2;
            expect(scene.updateShaders).to.equal(false);
            expect(scene.sky.skyMesh.meshInstance).to.equal(meshInstance);
            expect(meshInstance.material.getParameter('skyboxHighlightMultiplier').data).to.equal(4);
            expect(meshInstance.material.getParameter('mipLevel').data).to.equal(2);
        });

        it('rebuilds the sky mesh, but not the shaders, when the mip level changes the displayed texture', function () {
            const { scene } = app;
            scene.skybox = cubemap;
            app.render();
            expect(scene.sky.skyMesh.texture).to.equal(cubemap);

            // a level above 0 displays the env atlas
            scene.skyboxMip = 1;
            expect(scene.updateShaders).to.equal(false);
            app.render();
            expect(scene.sky.skyMesh.texture).to.equal(envAtlas);
            expect(scene.sky.skyMesh.meshInstance.material.getParameter('mipLevel').data).to.equal(1);

            scene.skyboxMip = 0;
            app.render();
            expect(scene.sky.skyMesh.texture).to.equal(cubemap);
        });

        it('applies settings changed before the sky mesh is created', function () {
            const { scene } = app;
            scene.skyboxHighlightMultiplier = 3;
            scene.skyboxMip = 4;
            app.render();
            const { material } = scene.sky.skyMesh.meshInstance;
            expect(material.getParameter('skyboxHighlightMultiplier').data).to.equal(3);
            expect(material.getParameter('mipLevel').data).to.equal(4);
        });
    });
});
