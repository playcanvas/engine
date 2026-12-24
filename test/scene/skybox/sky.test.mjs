import { expect } from 'chai';

import { Quat } from '../../../src/core/math/quat.js';
import { Vec3 } from '../../../src/core/math/vec3.js';
import { OrientedBox } from '../../../src/core/shape/oriented-box.js';
import { Entity } from '../../../src/framework/entity.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { LAYERID_SKYBOX, SKYTYPE_BOX, SKYTYPE_DOME } from '../../../src/scene/constants.js';
import { ImageSky } from '../../../src/scene/sky/image-sky.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';
import { createLegacySkyApp, useLegacySky } from '../../legacy-sky.mjs';

// the sky settings and the skybox properties of the scene, which featureLegacySky brings
describe('SkySettings', function () {

    useLegacySky();

    /** @type {import('../../../src/framework/app-base.js').AppBase} */
    let app;

    /** @type {Texture} */
    let envAtlas;

    const skyLayer = () => app.scene.layers.getLayerById(LAYERID_SKYBOX);

    // the mesh drawing the sky, which the background renderer brings in line with the settings of
    // the sky when the scene renders
    const skyMesh = () => app.renderer.backgroundRenderer.skyMesh;

    beforeEach(function () {
        jsdomSetup();
        app = createLegacySkyApp();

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
            expect(skyMesh()).to.not.equal(null);
        });

        it('creates no sky mesh while disabled, the environment atlas still lighting the scene', function () {
            app.scene.sky.enabled = false;
            app.render();
            app.render();
            expect(skyMesh()).to.equal(null);
            expect(skyLayer().meshInstances).to.have.lengthOf(0);
            expect(app.scene.envAtlas).to.equal(envAtlas);
        });

        it('destroys the sky mesh when disabled, and creates it again when enabled', function () {
            const { sky } = app.scene;
            app.render();
            const { meshInstance } = skyMesh();
            expect(skyLayer().meshInstances).to.include(meshInstance);

            sky.enabled = false;
            app.render();
            expect(skyMesh()).to.equal(null);
            expect(skyLayer().meshInstances).to.not.include(meshInstance);

            sky.enabled = true;
            app.render();
            expect(skyMesh()).to.not.equal(null);
            expect(skyLayer().meshInstances).to.include(skyMesh().meshInstance);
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
            expect(skyMesh()).to.equal(null);

            sky.enabled = true;
            app.render();
            const { material } = skyMesh().meshInstance;
            expect(material.getDefine('SKYMESH')).to.not.equal(undefined);
            expect(material.depthWrite).to.equal(true);
        });
    });

    describe('#type', function () {

        it('rebuilds the sky mesh without updating the shaders of the materials', function () {
            const { scene } = app;
            app.render();
            const { meshInstance } = skyMesh();

            scene.sky.type = SKYTYPE_DOME;
            expect(scene.updateShaders).to.equal(false);
            app.render();
            expect(skyMesh().meshInstance).to.not.equal(meshInstance);
            expect(skyMesh().meshInstance.material.getDefine('SKYMESH')).to.not.equal(undefined);
        });
    });

    describe('rotation', function () {

        it('keeps the sky mesh and the shaders of the materials when the sky is rotated', function () {
            const { scene } = app;
            app.render();
            const { meshInstance } = skyMesh();

            scene.skyboxRotation = new Quat().setFromEulerAngles(0, 50, 0);
            expect(scene.updateShaders).to.equal(false);
            expect(skyMesh().meshInstance).to.equal(meshInstance);

            scene.skyboxRotation = Quat.IDENTITY;
            expect(scene.updateShaders).to.equal(false);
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
            const { meshInstance } = skyMesh();

            scene.skyboxIntensity = 2;
            scene.skyboxLuminance = 5000;
            expect(scene.updateShaders).to.equal(false);
            app.render();
            expect(skyMesh().meshInstance).to.equal(meshInstance);
            expect(intensityId.value).to.equal(2);

            scene.physicalUnits = true;
            app.render();
            expect(intensityId.value).to.equal(5000);
        });

        it('updates the highlight multiplier and the blur of the sky material in place', function () {
            const { scene } = app;
            app.render();
            const { meshInstance } = skyMesh();

            scene.skyboxHighlightMultiplier = 4;
            scene.skyboxMip = 2;
            expect(scene.updateShaders).to.equal(false);
            app.render();
            expect(skyMesh().meshInstance).to.equal(meshInstance);
            expect(meshInstance.material.getParameter('skyboxHighlightMultiplier').data).to.equal(4);
            expect(meshInstance.material.getParameter('skyBlur').data).to.equal(2 / 5);
        });

        it('keeps the sky mesh when the mip level changes the displayed texture, firing set:skybox', function () {
            const { scene } = app;
            const textures = [];
            scene.on('set:skybox', texture => textures.push(texture));
            scene.skybox = cubemap;
            app.render();
            const { meshInstance } = skyMesh();
            expect(textures).to.deep.equal([cubemap]);

            // a level above 0 displays the env atlas, through the same shader
            scene.skyboxMip = 1;
            expect(scene.updateShaders).to.equal(false);
            app.render();
            expect(skyMesh().meshInstance).to.equal(meshInstance);
            expect(meshInstance.material.getParameter('skyBlur').data).to.equal(1 / 5);
            expect(textures).to.deep.equal([cubemap, envAtlas]);

            scene.skyboxMip = 0;
            app.render();
            expect(skyMesh().meshInstance).to.equal(meshInstance);
            expect(textures).to.deep.equal([cubemap, envAtlas, cubemap]);
        });

        it('rebuilds the sky mesh when the skybox is added or removed, changing the shader of the sky', function () {
            const { scene } = app;
            app.render();
            const { meshInstance } = skyMesh();
            expect(meshInstance.material.getDefine('IMAGESKY_CUBEMAP')).to.equal(false);
            expect(meshInstance.material.getParameter('sky_envAtlas').data).to.equal(envAtlas);

            scene.skybox = cubemap;
            app.render();
            const { material } = skyMesh().meshInstance;
            expect(skyMesh().meshInstance).to.not.equal(meshInstance);
            expect(material.getDefine('IMAGESKY_CUBEMAP')).to.equal(true);
            expect(material.getParameter('sky_skybox').data).to.equal(cubemap);
        });

        it('keeps the sky mesh when a texture is replaced by one of the same encoding', function () {
            const { scene } = app;
            app.render();
            const { meshInstance } = skyMesh();

            const other = new Texture(app.graphicsDevice, { name: 'EnvAtlas2', width: 4, height: 4 });
            scene.envAtlas = other;
            app.render();
            expect(skyMesh().meshInstance).to.equal(meshInstance);
            expect(meshInstance.material.getParameter('sky_envAtlas').data).to.equal(other);
            scene.envAtlas = envAtlas;
            other.destroy();
        });

        it('defaults the skybox luminance to 20000 when created', function () {
            expect(app.scene.skyboxLuminance).to.equal(20000);
        });

        it('fires set:skybox with the texture the sky displays when it is created', function () {
            const textures = [];
            app.scene.on('set:skybox', texture => textures.push(texture));
            app.render();
            expect(textures).to.deep.equal([envAtlas]);

            // no new sky, so no event
            app.scene.skyboxIntensity = 2;
            app.render();
            expect(textures).to.have.lengthOf(1);
        });

        it('applies settings changed before the sky mesh is created', function () {
            const { scene } = app;
            scene.skyboxHighlightMultiplier = 3;
            scene.skyboxMip = 4;
            app.render();
            const { material } = skyMesh().meshInstance;
            expect(material.getParameter('skyboxHighlightMultiplier').data).to.equal(3);
            expect(material.getParameter('skyBlur').data).to.equal(4 / 5);
        });
    });

    describe('#update', function () {

        it('sets the center of the sky transformed by its node', function () {
            const { sky } = app.scene;
            sky.type = SKYTYPE_DOME;
            sky.center = new Vec3(0, 2, 0);
            sky.node.setLocalPosition(5, 10, 0);
            sky.node.setLocalScale(2, 2, 2);
            app.render();

            const center = app.graphicsDevice.scope.resolve('projectedSkydomeCenter').value;
            expect(Array.from(center)).to.deep.equal([5, 14, 0]);
        });
    });

    describe('scene #applySettings', function () {

        // the settings the scene requires, with the given render settings
        const settings = render => ({
            physics: { gravity: [0, -9.8, 0] },
            render: {
                global_ambient: [0, 0, 0],
                fog: 'none',
                fog_color: [0, 0, 0],
                fog_start: 1,
                fog_end: 1000,
                fog_density: 0.01,
                lightmapSizeMultiplier: 1,
                lightmapMaxResolution: 1024,
                lightmapMode: 1,
                exposure: 1,
                ...render
            }
        });

        it('defaults the skybox luminance to 20000 and the ambient luminance to 0', function () {
            const { scene } = app;
            const { environment } = scene;
            scene.skyboxLuminance = 5;

            // the environment has the luminance of what lights it, a skybox or the ambient color
            const global_ambient = [1, 1, 1];
            scene.applySettings(settings({ global_ambient }));
            expect(scene.skyboxLuminance).to.equal(20000);
            expect(environment.luminance).to.equal(0);
            scene.applySettings(settings({ global_ambient, skybox: 10 }));
            expect(environment.luminance).to.equal(20000);

            scene.applySettings(settings({ global_ambient, skyboxLuminance: 1000, ambientLuminance: 300 }));
            expect(scene.skyboxLuminance).to.equal(1000);
            expect(scene.ambientLuminance).to.equal(300);
            scene.applySettings(settings({ global_ambient, skybox: 10, skyboxLuminance: 1000, ambientLuminance: 300 }));
            expect(environment.luminance).to.equal(1000);
        });

        it('applies the depth write of the sky', function () {
            const { scene } = app;
            scene.applySettings(settings({ skyType: SKYTYPE_DOME, skyDepthWrite: true }));
            expect(scene.sky.depthWrite).to.equal(true);
            app.render();
            expect(skyMesh().meshInstance.material.depthWrite).to.equal(true);

            scene.applySettings(settings({ skyType: SKYTYPE_DOME }));
            expect(scene.sky.depthWrite).to.equal(false);
        });

        it('keeps the center vector of the sky', function () {
            const { sky } = app.scene;
            const center = sky.center;
            app.scene.applySettings(settings({ skyCenter: [1, 2, 3] }));
            expect(sky.center).to.equal(center);
            expect(sky.center.toString()).to.equal('[1, 2, 3]');
        });

        it('applies the skybox to both the environment and the background', function () {
            const { scene } = app;
            const { environment, background } = scene;
            scene.applySettings(settings({ skyboxIntensity: 2, skyboxLuminance: 500, skyboxMip: 3, skyboxRotation: [0, 90, 0] }));
            const rotation = new Quat().setFromEulerAngles(0, 90, 0);
            for (const slot of [environment, background]) {
                expect(slot.intensity).to.equal(2);
                expect(slot.luminance).to.equal(500);
                expect(slot.rotation.equals(rotation)).to.equal(true);
            }
            expect(background.blur).to.equal(0.6);
            expect(scene.skyboxMip).to.equal(3);

            // the rotation is kept when the settings have none, the rest is reset
            scene.applySettings(settings({}));
            expect(environment.intensity).to.equal(1);
            expect(background.blur).to.equal(0);
            expect(background.rotation.equals(rotation)).to.equal(true);
        });

        // the world transform the dome or the box is drawn with, and the point it is projected from
        const drawn = () => {
            app.render();
            return [
                ...skyMesh().meshInstance.node.getWorldTransform().data,
                ...app.graphicsDevice.scope.resolve('projectedSkydomeCenter').value
            ];
        };

        [SKYTYPE_DOME, SKYTYPE_BOX].forEach((skyType) => {
            it(`places a ${skyType} as the background does without the legacy sky`, function () {
                const placement = {
                    skyType,
                    skyMeshPosition: [1, 2, 3],
                    skyMeshRotation: [10, 20, 30],
                    skyMeshScale: [40, 30, 50],
                    skyCenter: [0.1, 0.2, -0.1]
                };
                const { scene } = app;
                const { sky } = scene;
                scene.applySettings(settings(placement));
                expect(scene.background._skySettings).to.equal(sky);
                expect(sky.type).to.equal(skyType);
                expect(sky.node.getLocalScale().toString()).to.equal('[40, 30, 50]');
                expect(sky.center.toString()).to.equal('[0.1, 0.2, -0.1]');
                const legacy = drawn();

                // the same settings in an application without the legacy sky
                app.destroy();
                app = createApp();
                const camera = new Entity('Camera');
                camera.addComponent('camera');
                app.root.addChild(camera);
                app.scene.background.sky = new ImageSky({ envLighting: new Texture(app.graphicsDevice, { width: 4, height: 4 }) });
                app.scene.applySettings(settings(placement));
                expect(app.scene.background._skySettings).to.equal(null);
                drawn().forEach((v, i) => expect(v, `value ${i}`).to.be.closeTo(legacy[i], 1e-4));
            });
        });

        it('leaves a placement set on the background after the settings alone', function () {
            const { scene } = app;
            scene.applySettings(settings({ skyType: SKYTYPE_DOME, skyMeshScale: [40, 30, 50] }));
            const box = new OrientedBox();
            scene.background.projectionBox = box;
            expect(scene.background._skySettings).to.equal(null);
            expect(scene.background.projectionBox).to.equal(box);
        });
    });
});
