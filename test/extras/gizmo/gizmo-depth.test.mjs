import { expect } from 'chai';

import { Color } from '../../../src/core/math/color.js';
import { Gizmo } from '../../../src/extras/gizmo/gizmo.js';
import { CameraGizmo } from '../../../src/extras/gizmo/handle/camera-gizmo.js';
import { RotateGizmo } from '../../../src/extras/gizmo/transform/rotate-gizmo.js';
import { ScaleGizmo } from '../../../src/extras/gizmo/transform/scale-gizmo.js';
import { TranslateGizmo } from '../../../src/extras/gizmo/transform/translate-gizmo.js';
import { Entity } from '../../../src/framework/entity.js';
import { PIXELFORMAT_RGBA8 } from '../../../src/platform/graphics/constants.js';
import { RenderTarget } from '../../../src/platform/graphics/render-target.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

// the null device and Dawn's null backend render no pixels to compare
const executesGpuWork = !!process.env.PC_WEBGPU_BACKEND && process.env.PC_WEBGPU_BACKEND !== 'null';

const SIZE = 128;
const BACKGROUND = 40;

describe('Gizmo depth', function () {

    let app;
    let camera;
    let target;
    let output;
    let renderTarget;
    let gizmo;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();

        // jsdom has no layout, and the size of the canvas sets the thickness of the lines
        app.graphicsDevice.canvas.getBoundingClientRect = () => ({ x: 0, y: 0, width: SIZE, height: SIZE });
        app.graphicsDevice.updateClientRect();

        output = new Texture(app.graphicsDevice, { name: 'Output', width: SIZE, height: SIZE, format: PIXELFORMAT_RGBA8, mipmaps: false });
        renderTarget = new RenderTarget({ colorBuffer: output, depth: true });

        camera = new Entity('camera');
        const level = BACKGROUND / 255;
        camera.addComponent('camera', { clearColor: new Color(level, level, level), fov: 35, renderTarget });
        camera.setPosition(-2.4, 1.1, 2.6);
        camera.lookAt(0, 0, 0);
        app.root.addChild(camera);

        target = new Entity('target');
        app.root.addChild(target);
    });

    afterEach(function () {
        gizmo.destroy();
        renderTarget.destroy();
        output.destroy();
        app.destroy();
        app = null;
        jsdomTeardown();
    });

    // renders the gizmo and returns its image, or null when there is nothing to read
    const render = async (reverseZ, nearClip, farClip) => {
        Object.assign(camera.camera, { reverseZ, nearClip, farClip });
        app.update(0.016);
        app.render();
        return executesGpuWork ? await output.read(0, 0, SIZE, SIZE, { renderTarget, immediate: true }) : null;
    };

    const isDrawn = (pixels, i) => [0, 1, 2].some(c => Math.abs(pixels[i + c] - BACKGROUND) > 8);
    const isDifferent = (a, b, i) => [0, 1, 2].some(c => Math.abs(a[i + c] - b[i + c]) > 8);

    const countPixels = (test) => {
        let count = 0;
        for (let i = 0; i < SIZE * SIZE * 4; i += 4) {
            if (test(i)) count++;
        }
        return count;
    };

    const createTransformGizmo = (GizmoClass) => {
        gizmo = new GizmoClass(camera.camera, Gizmo.createLayer(app));
        gizmo.size = 6;
        gizmo.attach([target]);
        app.update(0.016);
    };

    const gizmos = {
        'the planes of TranslateGizmo': () => {
            createTransformGizmo(TranslateGizmo);
            gizmo.flipPlanes = false;
        },
        'the planes of ScaleGizmo': () => {
            createTransformGizmo(ScaleGizmo);
            gizmo.flipPlanes = false;
        },
        'the angle guide of RotateGizmo': () => {
            createTransformGizmo(RotateGizmo);
            gizmo._selectedAxis = 'y';
            gizmo._selectionStartPoint.set(-1, 0, 0);
            gizmo._storeGuidePoints();
            gizmo._updateGuidePoints(60);
            gizmo._angleGuide(true);
        },
        'the lines of CameraGizmo': () => {
            target.addComponent('camera', { enabled: false, nearClip: 0.2, farClip: 0.8, fov: 60 });
            gizmo = new CameraGizmo(camera.camera, Gizmo.createLayer(app, 'Overlays', undefined, true));
            gizmo.attach([target]);
        }
    };

    Object.entries(gizmos).forEach(([name, create]) => {
        [['between the clip planes', 0.1, 100], ['beyond the far plane', 0.1, 1], ['in front of the near plane', 10, 100]].forEach(([place, nearClip, farClip]) => {
            it(`renders ${name} ${place} the same with reverse-z`, async function () {
                create();
                const standard = await render(false, nearClip, farClip);
                const reverse = await render(true, nearClip, farClip);
                if (executesGpuWork) {
                    // clip planes the gizmo is outside of must not clip it
                    expect(countPixels(i => isDrawn(standard, i))).to.be.within(200, 0.5 * SIZE * SIZE);
                    expect(countPixels(i => isDifferent(standard, reverse, i))).to.equal(0);
                }
            });
        });
    });

    [['beyond the far plane', 0.1, 1], ['in front of the near plane', 10, 100]].forEach(([place, nearClip, farClip]) => {
        it(`does not cull the angle guide of RotateGizmo ${place}`, async function () {
            gizmos['the angle guide of RotateGizmo']();
            const instances = gizmo._guideAngleLines.map(line => line.entity.render.meshInstances[0]);
            instances.forEach((instance) => {
                instance.visibleThisFrame = false;
            });
            await render(false, nearClip, farClip);
            expect(instances.map(instance => instance.visibleThisFrame)).to.deep.equal([true, true]);
        });
    });
});
