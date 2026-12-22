import { expect } from 'chai';
import sinon from 'sinon';

import { Mat3 } from '../../../src/core/math/mat3.js';
import { Mat4 } from '../../../src/core/math/mat4.js';
import { Quat } from '../../../src/core/math/quat.js';
import { Vec3 } from '../../../src/core/math/vec3.js';
import { OrientedBox } from '../../../src/core/shape/oriented-box.js';
import { Entity } from '../../../src/framework/entity.js';
import { ADDRESS_CLAMP_TO_EDGE, ADDRESS_REPEAT, FILTER_LINEAR, FILTER_NEAREST } from '../../../src/platform/graphics/constants.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import {
    CUBEPROJ_BOX, REFLECTIONSRC_CUBEMAP, REFLECTIONSRC_NONE, REFLECTIONSRC_SKY, SKYTYPE_BOX, SKYTYPE_DOME, SKYTYPE_INFINITE
} from '../../../src/scene/constants.js';
import { LitMaterialOptionsBuilder } from '../../../src/scene/materials/lit-material-options-builder.js';
import { LitMaterial } from '../../../src/scene/materials/lit-material.js';
import { StandardMaterial } from '../../../src/scene/materials/standard-material.js';
import { ImageSky } from '../../../src/scene/sky/image-sky.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';
import { createLegacySkyApp, useLegacySky } from '../../legacy-sky.mjs';

describe('Environment', function () {

    /** @type {import('../../../src/framework/app-base.js').AppBase} */
    let app;

    /** @type {Texture[]} */
    let textures;

    const texture = (name, options) => {
        const result = new Texture(app.graphicsDevice, { name, width: 4, height: 4, mipmaps: false, ...options });
        textures.push(result);
        return result;
    };

    const cubemap = name => texture(name, { cubemap: true });
    const value = name => app.graphicsDevice.scope.resolve(name).value;

    // for each frame rendered since, if it rebuilt the shaders
    const recordRebuilds = () => {
        const rebuilds = [];
        const beginFrame = app.renderer.beginFrame;
        app.renderer.beginFrame = function (...args) {
            rebuilds.push(app.scene.updateShaders);
            return beginFrame.apply(this, args);
        };
        return rebuilds;
    };
    const skyMaterial = () => app.renderer.backgroundRenderer.skyMesh.meshInstance.material;

    const addCamera = () => {
        const camera = new Entity('Camera');
        camera.addComponent('camera');
        app.root.addChild(camera);
    };

    // the source of the reflections of a material using the scene environment
    const reflections = () => {
        const options = { litOptions: {} };
        const material = new StandardMaterial();
        material.shaderOptBuilder._updateEnvOptions(options, material, app.scene, {});
        return options.litOptions.reflectionSource;
    };

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
        textures = [];
        addCamera();
    });

    afterEach(function () {
        app.destroy();
        textures.forEach(t => t.destroy());
        jsdomTeardown();
    });

    it('is owned by the scene, and has no sky by default', function () {
        const { environment } = app.scene;
        expect(app.scene.environment).to.equal(environment);
        expect(environment.sky).to.equal(null);
        expect(environment.intensity).to.equal(1);
        expect(environment.luminance).to.equal(20000);
        expect(environment.rotation.equals(Quat.IDENTITY)).to.equal(true);
        expect(() => app.render()).to.not.throw();
    });

    it('lights the scene without drawing a sky', function () {
        const envLighting = texture('lighting');
        app.scene.environment.sky = new ImageSky({ envLighting });
        app.render();
        expect(value('scene_envAtlas')).to.equal(envLighting);
        expect(value('scene_skybox')).to.equal(null);
        expect(app.renderer.backgroundRenderer.skyMesh).to.equal(null);

        app.scene.environment.sky = null;
        app.render();
        expect(value('scene_envAtlas')).to.equal(null);
    });

    describe('brightness and rotation', function () {

        it('are separate from those of the drawn sky', function () {
            const { scene } = app;
            const sky = new ImageSky({ envLighting: texture('atlas') });
            scene.environment.sky = sky;
            scene.background.sky = sky;
            scene.environment.intensity = 0.5;
            scene.environment.rotation = new Quat().setFromEulerAngles(0, 90, 0);
            app.render();
            expect(value('skyboxIntensity')).to.equal(0.5);
            expect(value('cubeMapRotationMatrix')).to.equal(scene.environment.rotationMatrix.data);
            expect(skyMaterial().getParameter('skyIntensity').data).to.equal(1);
            expect(Array.from(skyMaterial().getParameter('skyRotation').data)).to.deep.equal(Array.from(Mat3.IDENTITY.data));

            scene.environment.luminance = 100;
            scene.physicalUnits = true;
            app.render();
            expect(value('skyboxIntensity')).to.equal(100);
            expect(skyMaterial().getParameter('skyIntensity').data).to.equal(20000);
        });

        it('follows a rotation changed in place', function () {
            const { environment } = app.scene;
            environment.rotation.setFromEulerAngles(0, 45, 0);
            const expected = new Mat3().invertMat4(new Mat4().setTRS(Vec3.ZERO, environment.rotation, Vec3.ONE));
            expect(Array.from(environment.rotationMatrix.data)).to.deep.equal(Array.from(expected.data));

            environment.rotation.set(0, 0, 0, 1);
            expect(environment.rotationMatrix.isIdentity()).to.equal(true);
        });
    });

    describe('projection', function () {

        const projected = (setup) => {
            const options = { litOptions: {} };
            const material = new StandardMaterial();
            setup?.(material);
            material.shaderOptBuilder._updateEnvOptions(options, material, app.scene, {});
            return options.litOptions.useEnvironmentBox;
        };

        const matrix = () => new Mat4().set(Array.from(value('environmentBoxMatrix')));
        const expectVec3 = (v, x, y, z) => {
            expect(v.x).to.be.closeTo(x, 1e-5);
            expect(v.y).to.be.closeTo(y, 1e-5);
            expect(v.z).to.be.closeTo(z, 1e-5);
        };

        it('is infinite by default', function () {
            const { environment } = app.scene;
            expect(environment.projection).to.equal(SKYTYPE_INFINITE);
            expect(environment.projectionBox).to.be.an.instanceof(OrientedBox);
            expect(environment.center.equals(Vec3.ZERO)).to.equal(true);
            environment.sky = new ImageSky({ envLighting: texture('lighting') });
            expect(projected()).to.equal(false);
        });

        it('gives the shaders the transform into the box, and the center in world space', function () {
            const { environment } = app.scene;
            const transform = new Mat4().setTRS(new Vec3(10, 2, -5), new Quat().setFromEulerAngles(0, 90, 0), Vec3.ONE);
            const halfExtents = new Vec3(4, 2, 3);
            environment.sky = new ImageSky({ envLighting: texture('lighting') });
            environment.projection = SKYTYPE_BOX;
            environment.projectionBox = new OrientedBox(transform, halfExtents);
            environment.center = new Vec3(0.5, -0.5, 1);
            app.render();

            // the corners of the box are the corners of a cube from -1 to 1
            expectVec3(matrix().transformPoint(transform.transformPoint(new Vec3(4, 2, 3))), 1, 1, 1);
            expectVec3(matrix().transformPoint(transform.transformPoint(new Vec3(-4, 2, -3))), -1, 1, -1);
            const center = transform.transformPoint(new Vec3(2, -1, 3));
            expectVec3(new Vec3(...value('environmentBoxCenter')), center.x, center.y, center.z);
        });

        it('follows a box and a center changed in place, without rebuilding shaders', function () {
            const { environment } = app.scene;
            environment.sky = new ImageSky({ envLighting: texture('lighting') });
            environment.projection = SKYTYPE_BOX;
            app.render();

            const rebuilds = recordRebuilds();
            environment.projectionBox.worldTransform = new Mat4().setTranslate(3, 0, 0);
            environment.center.set(1, 0, 0);
            app.render();
            expectVec3(matrix().transformPoint(new Vec3(3.5, 0, 0)), 1, 0, 0);
            expectVec3(new Vec3(...value('environmentBoxCenter')), 3.5, 0, 0);

            environment.projection = SKYTYPE_INFINITE;
            app.render();
            app.render();
            expect(rebuilds).to.deep.equal([false, true, false]);
        });

        it('does not rebuild shaders without a sky', function () {
            app.render();
            const rebuilds = recordRebuilds();
            app.scene.environment.projection = SKYTYPE_BOX;
            app.render();
            expect(rebuilds).to.deep.equal([false]);
        });

        it('applies to the materials reflecting the scene environment', function () {
            const { environment } = app.scene;
            environment.projection = SKYTYPE_BOX;
            expect(projected()).to.equal(false);

            environment.sky = new ImageSky({ envLighting: texture('lighting') });
            expect(projected()).to.equal(true);
            const litOptions = {};
            LitMaterialOptionsBuilder.updateEnvOptions(litOptions, new LitMaterial(), app.scene, {});
            expect(litOptions.useEnvironmentBox).to.equal(true);

            // not to those with a projection or an environment of their own
            expect(projected((m) => {
                m.cubeMapProjection = CUBEPROJ_BOX;
            })).to.equal(false);
            expect(projected((m) => {
                m.useSkybox = false;
            })).to.equal(false);
            expect(projected((m) => {
                m.envAtlas = texture('own');
            })).to.equal(false);
            expect(projected((m) => {
                m.cubeMap = cubemap('own cubemap');
            })).to.equal(false);

            // which has the ambient light of the environment, and planar reflections
            expect(projected((m) => {
                m.planarReflectionMap = texture('planar');
            })).to.equal(false);

            environment.projection = SKYTYPE_DOME;
            expect(projected()).to.equal(false);
        });

        it('is separate from the projection of the background', function () {
            const { environment, background } = app.scene;
            background.projection = SKYTYPE_BOX;
            expect(environment.projection).to.equal(SKYTYPE_INFINITE);
        });
    });

    describe('sky', function () {

        it('rebuilds the shaders only when the shader of the sky changes', function () {
            const { scene } = app;
            const sky = new ImageSky({ envLighting: texture('first') });
            const rebuilds = recordRebuilds();
            app.render();

            scene.environment.sky = sky;
            app.render();

            // another texture, or another sky, of the same shader
            sky.envLighting = texture('second');
            app.render();
            scene.environment.sky = new ImageSky({ envLighting: texture('third') });
            app.render();

            // the sharp cubemap changes the shader
            scene.environment.sky.skyCubemap = cubemap('cubemap');
            app.render();
            app.render();
            expect(rebuilds).to.deep.equal([true, true, false, false, true, false]);
        });

        it('sets the sampling its lighting is read with', function () {
            const lighting = texture('lighting', {
                addressU: ADDRESS_REPEAT, addressV: ADDRESS_REPEAT, minFilter: FILTER_NEAREST, magFilter: FILTER_NEAREST
            });
            const sky = new ImageSky();
            sky.envLighting = lighting;
            expect(sky.envLighting).to.equal(lighting);
            expect(lighting.addressU).to.equal(ADDRESS_CLAMP_TO_EDGE);
            expect(lighting.addressV).to.equal(ADDRESS_CLAMP_TO_EDGE);
            expect(lighting.minFilter).to.equal(FILTER_LINEAR);
            expect(lighting.magFilter).to.equal(FILTER_LINEAR);
        });
    });

    describe('with featureLegacySky', function () {

        useLegacySky();

        beforeEach(function () {
            app.destroy();
            app = createLegacySkyApp();
            addCamera();
        });

        it('are both set by the skybox properties of the scene', function () {
            const { scene } = app;
            const rotation = new Quat().setFromEulerAngles(10, 20, 30);
            scene.envAtlas = texture('atlas');
            scene.skyboxIntensity = 3;
            scene.skyboxLuminance = 500;
            scene.skyboxRotation = rotation;
            expect(scene.environment.intensity).to.equal(3);
            expect(scene.environment.luminance).to.equal(500);
            expect(scene.environment.rotation.equals(rotation)).to.equal(true);
            app.render();
            expect(skyMaterial().getParameter('skyIntensity').data).to.equal(3);
            expect(Array.from(skyMaterial().getParameter('skyRotation').data)).to.deep.equal(Array.from(value('cubeMapRotationMatrix')));

            // the same value again replaces a rotation given to the environment since
            scene.environment.rotation = Quat.IDENTITY;
            scene.skyboxRotation = rotation;
            expect(scene.environment.rotation.equals(rotation)).to.equal(true);
        });

        it('is set by the skybox and the environment atlas of the scene', function () {
            const { scene } = app;
            const { environment } = scene;
            const atlas = texture('atlas');
            const skybox = cubemap('skybox');

            scene.envAtlas = atlas;
            scene.skybox = skybox;
            const skyboxSky = environment.sky;
            expect(skyboxSky.envLighting).to.equal(atlas);
            expect(skyboxSky.skyCubemap).to.equal(skybox);
            expect(reflections()).to.equal(REFLECTIONSRC_SKY);

            // the last one set is used
            const other = new ImageSky({ envLighting: texture('other') });
            environment.sky = other;
            expect(scene.envAtlas).to.equal(atlas);
            scene.envAtlas = atlas;
            expect(environment.sky).to.equal(skyboxSky);

            // removing one texture keeps the sky with the other, and removing both removes it
            scene.skybox = null;
            expect(environment.sky).to.equal(skyboxSky);
            scene.envAtlas = null;
            expect(environment.sky).to.equal(null);

            // removing them leaves another sky alone
            scene.setSkybox([skybox, atlas]);
            expect(environment.sky).to.equal(skyboxSky);
            environment.sky = other;
            scene.setSkybox(null);
            expect(environment.sky).to.equal(other);
        });

        it('reflects a cubemap without lighting only when it is the skybox of the scene', function () {
            const { scene } = app;
            const skybox = cubemap('skybox');
            scene.skybox = skybox;
            expect(reflections()).to.equal(REFLECTIONSRC_CUBEMAP);

            app.render();

            // the shader of the sky is the same, but the materials no longer reflect it
            const beginFrame = sinon.spy(app.renderer, 'beginFrame');
            let rebuilt = null;
            const updateShaders = app.renderer.updateShaders;
            app.renderer.updateShaders = function (...args) {
                rebuilt = true;
                return updateShaders.apply(this, args);
            };
            scene.environment.sky = new ImageSky({ skyCubemap: skybox });
            expect(reflections()).to.equal(REFLECTIONSRC_NONE);
            app.render();
            expect(beginFrame.calledOnce).to.equal(true);
            expect(rebuilt).to.equal(true);
            sinon.restore();
        });

        it('keeps its projection when the sky settings change that of the background', function () {
            app.scene.sky.type = SKYTYPE_DOME;
            expect(app.scene.background.projection).to.equal(SKYTYPE_DOME);
            expect(app.scene.environment.projection).to.equal(SKYTYPE_INFINITE);
        });
    });
});
