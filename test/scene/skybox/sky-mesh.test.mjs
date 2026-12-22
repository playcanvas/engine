import { expect } from 'chai';

import { Entity } from '../../../src/framework/entity.js';
import { CULLFACE_FRONT, CULLFACE_NONE } from '../../../src/platform/graphics/constants.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { LAYERID_SKYBOX, SKYTYPE_BOX, SKYTYPE_DOME, SKYTYPE_INFINITE } from '../../../src/scene/constants.js';
import { ImageSky } from '../../../src/scene/sky/image-sky.js';
import { SkyGeometry } from '../../../src/scene/skybox/sky-geometry.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('SkyMesh', function () {

    /** @type {import('../../../src/framework/app-base.js').AppBase} */
    let app;

    /** @type {Texture} */
    let envAtlas;

    const createCamera = (name) => {
        const entity = new Entity(name);
        entity.addComponent('camera');
        app.root.addChild(entity);
        return entity.camera;
    };

    // whether the camera renders the sky in the last frame
    const skyRendered = (cameraComponent) => {
        const layer = app.scene.layers.getLayerById(LAYERID_SKYBOX);
        const { meshInstance } = app.renderer.backgroundRenderer.skyMesh;
        return layer.getCulledInstances(cameraComponent.camera).opaque.includes(meshInstance);
    };

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
        envAtlas = new Texture(app.graphicsDevice, { name: 'EnvAtlas', width: 4, height: 4 });
        app.scene.background.sky = new ImageSky({ envLighting: envAtlas });
    });

    afterEach(function () {
        app.destroy();
        envAtlas.destroy();
        jsdomTeardown();
    });

    it('is rendered only by the cameras rendering the sky of the scene', function () {
        const first = createCamera('First');
        const second = createCamera('Second');
        expect(second.camera.skyVisible).to.equal(true);

        second.camera.skyVisible = false;
        app.render();
        expect(skyRendered(first)).to.equal(true);
        expect(skyRendered(second)).to.equal(false);

        second.camera.skyVisible = true;
        app.render();
        expect(skyRendered(second)).to.equal(true);
    });

    it('is not rendered by a camera with renderBackground off', function () {
        const first = createCamera('First');
        const second = createCamera('Second');
        expect(second.renderBackground).to.equal(true);

        second.renderBackground = false;
        app.render();
        expect(skyRendered(first)).to.equal(true);
        expect(skyRendered(second)).to.equal(false);

        second.renderBackground = true;
        app.render();
        expect(skyRendered(second)).to.equal(true);
    });

    it('keeps renderBackground off when the camera frame lets the camera render the sky', function () {
        const first = createCamera('First');
        const second = createCamera('Second');
        second.renderBackground = false;

        // the camera frame sets its own flag, and never changes the setting of the application
        second.camera.skyVisible = true;
        app.render();
        expect(skyRendered(first)).to.equal(true);
        expect(skyRendered(second)).to.equal(false);
        expect(second.renderBackground).to.equal(false);
    });

    it('stays hidden from a camera when the sky is rebuilt', function () {
        const first = createCamera('First');
        const second = createCamera('Second');
        second.camera.skyVisible = false;
        app.render();
        const { meshInstance } = app.renderer.backgroundRenderer.skyMesh;

        // changing the projection rebuilds the sky mesh
        app.scene.background.projection = SKYTYPE_DOME;
        app.render();
        expect(app.renderer.backgroundRenderer.skyMesh.meshInstance).to.not.equal(meshInstance);
        expect(skyRendered(first)).to.equal(true);
        expect(skyRendered(second)).to.equal(false);
    });

    it('is hidden from a camera which does not frustum cull', function () {
        const first = createCamera('First');
        const second = createCamera('Second');
        first.frustumCulling = false;
        second.frustumCulling = false;
        second.camera.skyVisible = false;
        app.render();
        expect(skyRendered(first)).to.equal(true);
        expect(skyRendered(second)).to.equal(false);
    });

    describe('geometry', function () {

        it('draws the infinite sky as one triangle covering the screen in clip space, without culling', function () {
            createCamera('Camera');
            app.render();
            const { meshInstance } = app.renderer.backgroundRenderer.skyMesh;
            expect(meshInstance.mesh.vertexBuffer.numVertices).to.equal(3);
            expect(meshInstance.material.cull).to.equal(CULLFACE_NONE);

            const positions = [];
            meshInstance.mesh.getPositions(positions);
            expect(positions).to.deep.equal([-1, -1, 0, 3, -1, 0, -1, 3, 0]);
        });

        it('draws a dome or a box as a mesh seen from the inside', function () {
            createCamera('Camera');
            for (const type of [SKYTYPE_DOME, SKYTYPE_BOX]) {
                app.scene.background.projection = type;
                app.render();
                const { meshInstance } = app.renderer.backgroundRenderer.skyMesh;
                expect(meshInstance.mesh.vertexBuffer.numVertices, type).to.be.greaterThan(3);
                expect(meshInstance.material.cull, type).to.equal(CULLFACE_FRONT);
            }
        });

        it('creates the triangle for the infinite type', function () {
            const mesh = SkyGeometry.create(app.graphicsDevice, SKYTYPE_INFINITE);
            expect(mesh.vertexBuffer.numVertices).to.equal(3);
            mesh.destroy();
        });
    });
});
