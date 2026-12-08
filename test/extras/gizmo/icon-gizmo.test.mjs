import { expect } from 'chai';

import { CameraGizmo } from '../../../src/extras/gizmo/handle/camera-gizmo.js';
import { IconGizmo } from '../../../src/extras/gizmo/icon-gizmo.js';
import { Entity } from '../../../src/framework/entity.js';
import { PROJECTION_ORTHOGRAPHIC } from '../../../src/scene/constants.js';
import { Layer } from '../../../src/scene/layer.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('IconGizmo', function () {

    let app;
    let camera;
    let layer;
    let light;
    let gizmo;

    // the canvas center, where the light at the origin shows
    const X = 50;
    const Y = 50;

    const pickAt = (x = X, y = Y) => gizmo.getIconNode(gizmo._getSelection(x, y)[0]);

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
        app.graphicsDevice.clientRect.width = 100;
        app.graphicsDevice.clientRect.height = 100;

        camera = new Entity('camera');
        camera.addComponent('camera');
        camera.setPosition(0, 0, 10);
        app.root.addChild(camera);

        light = new Entity('light');
        light.addComponent('light');
        app.root.addChild(light);

        layer = new Layer({ name: 'Gizmo' });
        app.scene.layers.push(layer);
        gizmo = new IconGizmo(camera.camera, layer);
        gizmo.attach([light]);
    });

    afterEach(function () {
        gizmo.destroy();
        app.destroy();
        app = null;
        jsdomTeardown();
    });

    describe('near clip', function () {

        it('shows no icon at the camera', function () {
            light.setPosition(0, 0, 10);
            gizmo.prerender();
            expect(gizmo._renderer.icons._placed.count).to.equal(0);
        });

        it('shows no icon within the near clip', function () {
            light.setPosition(0, 0, 10 - 0.5 * camera.camera.nearClip);
            gizmo.prerender();
            expect(gizmo._renderer.icons._placed.count).to.equal(0);
        });

        it('shows no icon behind the camera', function () {
            light.setPosition(0, 0, 20);
            gizmo.prerender();
            expect(gizmo._renderer.icons._placed.count).to.equal(0);
            expect(gizmo._getSelection(X, Y)).to.deep.equal([]);
        });

        it('shows an icon beyond the near clip', function () {
            light.setPosition(0, 0, 10 - 2 * camera.camera.nearClip);
            gizmo.prerender();
            expect(gizmo._renderer.icons._placed.count).to.equal(1);
        });

        it('shows no orthographic icon at or behind the camera with a negative near clip', function () {
            camera.camera.projection = PROJECTION_ORTHOGRAPHIC;
            camera.camera.nearClip = -5;
            light.setPosition(0, 0, 10);
            gizmo.prerender();
            expect(gizmo._renderer.icons._placed.count).to.equal(0);

            light.setPosition(0, 0, 9);
            gizmo.prerender();
            expect(gizmo._renderer.icons._placed.count).to.equal(1);
            expect(pickAt()).to.equal(light);
        });

        it('shows no orthographic icon within a positive near clip', function () {
            camera.camera.projection = PROJECTION_ORTHOGRAPHIC;
            camera.camera.nearClip = 2;
            light.setPosition(0, 0, 9);
            gizmo.prerender();
            expect(gizmo._renderer.icons._placed.count).to.equal(0);
        });

        it('shows no camera gizmo icon for a camera the view sits on', function () {
            const other = new Entity('other');
            other.addComponent('camera');
            other.setPosition(0, 0, 10 - 0.5 * camera.camera.nearClip);
            app.root.addChild(other);

            const cameraGizmo = new CameraGizmo(camera.camera, layer);
            cameraGizmo.attach([other]);
            expect(cameraGizmo.enabled).to.equal(true);
            cameraGizmo.prerender();
            expect(cameraGizmo._renderer.icons._placed.count).to.equal(0);

            other.setPosition(0, 0, 0);
            cameraGizmo.update();
            cameraGizmo.prerender();
            expect(cameraGizmo._renderer.icons._placed.count).to.equal(1);
            cameraGizmo.destroy();
        });

    });

});
