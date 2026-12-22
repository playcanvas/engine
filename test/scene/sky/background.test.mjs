import { expect } from 'chai';

import { Mat4 } from '../../../src/core/math/mat4.js';
import { Quat } from '../../../src/core/math/quat.js';
import { Vec3 } from '../../../src/core/math/vec3.js';
import { OrientedBox } from '../../../src/core/shape/oriented-box.js';
import { Entity } from '../../../src/framework/entity.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { SKYTYPE_BOX, SKYTYPE_DOME, SKYTYPE_INFINITE } from '../../../src/scene/constants.js';
import { ImageSky } from '../../../src/scene/sky/image-sky.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';
import { createLegacySkyApp, useLegacySky } from '../../legacy-sky.mjs';

describe('Background', function () {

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
    const skyMesh = () => app.renderer.backgroundRenderer.skyMesh;
    const parameter = name => skyMesh().meshInstance.material.getParameter(name)?.data;

    // where the dome or the box is drawn, and the point it is projected from
    const placement = () => {
        app.render();
        return [
            ...skyMesh().meshInstance.node.getWorldTransform().data,
            ...app.graphicsDevice.scope.resolve('projectedSkydomeCenter').value
        ];
    };

    const expectClose = (actual, expected) => {
        actual.forEach((value, i) => expect(value, `value ${i}`).to.be.closeTo(expected[i], 1e-4));
    };

    const addCamera = () => {
        const camera = new Entity('Camera');
        camera.addComponent('camera');
        app.root.addChild(camera);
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

    it('is owned by the scene, and draws nothing by default', function () {
        const { background } = app.scene;
        expect(app.scene.background).to.equal(background);
        expect(background.sky).to.equal(null);
        expect(background.intensity).to.equal(1);
        expect(background.luminance).to.equal(20000);
        expect(background.blur).to.equal(0);
        expect(background.projection).to.equal(SKYTYPE_INFINITE);
        app.render();
        expect(skyMesh()).to.equal(null);
    });

    it('draws a sky without lighting the scene', function () {
        const envLighting = texture('lighting');
        app.scene.background.sky = new ImageSky({ envLighting });
        app.render();
        expect(parameter('sky_envAtlas')).to.equal(envLighting);
        expect(app.scene.environment.sky).to.equal(null);
        expect(app.graphicsDevice.scope.resolve('scene_envAtlas').value).to.equal(null);

        app.scene.background.sky = null;
        app.render();
        expect(skyMesh()).to.equal(null);
    });

    it('draws one sky while another lights the scene', function () {
        const lighting = texture('lighting');
        const drawn = cubemap('drawn');
        app.scene.environment.sky = new ImageSky({ envLighting: lighting });
        app.scene.background.sky = new ImageSky({ skyCubemap: drawn });
        app.render();
        expect(parameter('sky_skybox')).to.equal(drawn);
        expect(app.graphicsDevice.scope.resolve('scene_envAtlas').value).to.equal(lighting);
    });

    it('does not draw a sky without textures', function () {
        const sky = new ImageSky();
        app.scene.background.sky = sky;
        app.render();
        expect(skyMesh()).to.equal(null);

        sky.envLighting = texture('lighting');
        app.render();
        expect(skyMesh()).to.not.equal(null);
    });

    it('changes to another sky of the same shader without rebuilding', function () {
        const { background } = app.scene;
        background.sky = new ImageSky({ envLighting: texture('first') });
        app.render();
        const { meshInstance } = skyMesh();

        const second = texture('second');
        background.sky = new ImageSky({ envLighting: second });
        app.render();
        expect(skyMesh().meshInstance).to.equal(meshInstance);
        expect(parameter('sky_envAtlas')).to.equal(second);
    });

    it('sets its values on the drawn sky without rebuilding', function () {
        const { scene } = app;
        const { background } = scene;
        background.sky = new ImageSky({ envLighting: texture('lighting') });
        app.render();
        const { meshInstance } = skyMesh();

        background.intensity = 2;
        background.blur = 0.3;
        background.highlightMultiplier = 4;
        background.rotation = new Quat().setFromEulerAngles(0, 90, 0);
        app.render();
        expect(parameter('skyIntensity')).to.equal(2);
        expect(parameter('skyBlur')).to.equal(0.3);
        expect(parameter('skyboxHighlightMultiplier')).to.equal(4);
        expect(Array.from(parameter('skyRotation'))).to.deep.equal(Array.from(background.rotationMatrix.data));
        expect(background.rotationMatrix.isIdentity()).to.equal(false);

        background.luminance = 500;
        scene.physicalUnits = true;
        app.render();
        expect(parameter('skyIntensity')).to.equal(500);
        expect(skyMesh().meshInstance).to.equal(meshInstance);

        // the lighting is left alone
        expect(scene.environment.intensity).to.equal(1);
        expect(scene.environment.rotation.equals(Quat.IDENTITY)).to.equal(true);
    });

    it('sets the blur by a level of the sky', function () {
        const { background } = app.scene;
        background.setBlurLevel(2);
        expect(background.blur).to.equal(2 / 5);
        background.sky = new ImageSky();
        background.setBlurLevel(5);
        expect(background.blur).to.equal(1);
    });

    it('fires set:skybox with the texture drawn', function () {
        const drawn = [];
        const envLighting = texture('lighting');
        const skyCubemap = cubemap('cubemap');
        app.scene.on('set:skybox', t => drawn.push(t));
        app.scene.background.sky = new ImageSky({ envLighting, skyCubemap });
        app.render();
        app.scene.background.blur = 0.5;
        app.render();
        app.render();
        expect(drawn).to.deep.equal([skyCubemap, envLighting]);
    });

    describe('projection', function () {

        beforeEach(function () {
            app.scene.background.sky = new ImageSky({ envLighting: texture('lighting') });
        });

        // the corners of the bounds of the mesh, in world space
        const bounds = () => {
            app.render();
            const { center, halfExtents } = skyMesh().meshInstance.aabb;
            return [center.x, center.y, center.z, halfExtents.x, halfExtents.y, halfExtents.z];
        };

        it('fills the projection box with the dome or the box', function () {
            const { background } = app.scene;
            background.projectionBox = new OrientedBox(new Mat4().setTranslate(1, 2, 3), new Vec3(10, 4, 20));
            for (const projection of [SKYTYPE_DOME, SKYTYPE_BOX]) {
                background.projection = projection;
                bounds().forEach((value, i) => {
                    expect(value, `${projection} ${i}`).to.be.closeTo([1, 2, 3, 10, 4, 20][i], 0.03);
                });
            }
        });

        it('follows a projection box changed in place', function () {
            const { background } = app.scene;
            const box = new OrientedBox();
            background.projection = SKYTYPE_BOX;
            background.projectionBox = box;
            app.render();
            box.worldTransform = new Mat4().setTranslate(0, 7, 0);
            expect(bounds()[1]).to.be.closeTo(7, 1e-5);
        });

        it('is centered in the space of the projection box', function () {
            const { background } = app.scene;
            const transform = new Mat4().setTRS(new Vec3(5, 0, 0), new Quat().setFromEulerAngles(0, 90, 0), Vec3.ONE);
            background.projection = SKYTYPE_BOX;
            background.projectionBox = new OrientedBox(transform, new Vec3(10, 4, 20));
            background.center = new Vec3(0.5, -0.5, 0);
            expectClose(placement().slice(16), [5, -2, -5]);
        });

    });

    describe('with featureLegacySky, the properties of the scene', function () {

        useLegacySky();

        beforeEach(function () {
            app.destroy();
            app = createLegacySkyApp();
            addCamera();
        });

        it('place a dome or a box as the projection box does', function () {
            const { background, sky } = app.scene;
            background.sky = new ImageSky({ envLighting: texture('lighting') });
            const rotation = new Quat().setFromEulerAngles(10, 30, 0);
            for (const [projection, height] of [[SKYTYPE_DOME, 0.55], [SKYTYPE_BOX, 1]]) {
                sky.type = projection;
                sky.node.setLocalPosition(5, 10, 0);
                sky.node.setLocalRotation(rotation);
                sky.node.setLocalScale(20, 10, 30);
                sky.center = new Vec3(0.1, 0.05, 0);
                const expected = placement();

                const middle = sky.node.getWorldTransform().transformPoint(new Vec3(0, height / 2, 0));
                background.projection = projection;
                background.projectionBox = new OrientedBox(new Mat4().setTRS(middle, rotation, Vec3.ONE), new Vec3(10, 5 * height, 15));
                background.center = new Vec3(0.2, 0.1 / height - 1, 0);
                const actual = placement();
                expect(skyMesh().node).to.not.equal(sky.node);
                expectClose(actual, expected);
            }
        });

        it('are set on the background, and read from it', function () {
            const { scene } = app;
            const { background } = scene;
            scene.skyboxIntensity = 3;
            scene.skyboxLuminance = 400;
            scene.skyboxHighlightMultiplier = 5;
            scene.skyboxMip = 2;
            scene.skyboxRotation = new Quat().setFromEulerAngles(0, 40, 0);
            scene.sky.type = SKYTYPE_DOME;
            scene.sky.depthWrite = true;
            scene.sky.fisheye = 0.4;
            expect(background.intensity).to.equal(3);
            expect(background.luminance).to.equal(400);
            expect(background.highlightMultiplier).to.equal(5);
            expect(background.blur).to.equal(2 / 5);
            expect(background.rotation.equals(scene.skyboxRotation)).to.equal(true);
            expect(background.projection).to.equal(SKYTYPE_DOME);
            expect(background.depthWrite).to.equal(true);
            expect(background.fisheye).to.equal(0.4);

            background.intensity = 6;
            background.projection = SKYTYPE_BOX;
            expect(scene.skyboxIntensity).to.equal(6);
            expect(scene.sky.type).to.equal(SKYTYPE_BOX);

            // the same level again replaces a blur given to the background since
            background.blur = 1;
            scene.skyboxMip = 2;
            expect(background.blur).to.equal(2 / 5);
        });

        it('assign their own sky, and leave another one alone when removed', function () {
            const { scene } = app;
            const { background } = scene;
            const other = new ImageSky({ envLighting: texture('other') });
            background.sky = other;
            scene.setSkybox(null);
            expect(background.sky).to.equal(other);

            scene.envAtlas = texture('atlas');
            expect(background.sky).to.equal(scene.environment.sky);
            expect(background.sky).to.not.equal(other);
            scene.envAtlas = null;
            expect(background.sky).to.equal(null);
        });

        it('disable only their own sky', function () {
            const { scene } = app;
            scene.envAtlas = texture('atlas');
            scene.sky.enabled = false;
            app.render();
            expect(skyMesh()).to.equal(null);

            scene.background.sky = new ImageSky({ envLighting: texture('other') });
            app.render();
            expect(skyMesh()).to.not.equal(null);
        });
    });
});
