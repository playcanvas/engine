import { expect } from 'chai';

import { Color } from '../../../src/core/math/color.js';
import { math } from '../../../src/core/math/math.js';
import { Vec3 } from '../../../src/core/math/vec3.js';
import { LensFlareEffect } from '../../../src/extras/effects/lens-flare/lens-flare-effect.js';
import { LensFlare } from '../../../src/extras/effects/lens-flare/lens-flare.js';
import { CameraFrame } from '../../../src/extras/render-passes/camera-frame.js';
import { Entity } from '../../../src/framework/entity.js';
import { PIXELFORMAT_RGBA8 } from '../../../src/platform/graphics/constants.js';
import { RenderTarget } from '../../../src/platform/graphics/render-target.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { GAMMA_NONE, TONEMAP_NONE } from '../../../src/scene/constants.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

// Dawn's null backend validates the API and compiles the shaders, but executes no GPU work, so the
// pixels the shaders render are only checked on a backend which runs them
const executesGpuWork = !!process.env.PC_WEBGPU_BACKEND && process.env.PC_WEBGPU_BACKEND !== 'null';

describe('LensFlareEffect', function () {

    /** @type {import('../../../src/framework/application.js').Application} */
    let app;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
    });

    afterEach(function () {
        app.destroy();
        jsdomTeardown();
    });

    describe('occlusion', function () {

        // each edge of the screen, with a source close to it, in normalized device coordinates, and
        // the position of a box covering the middle of the opposite edge
        const edges = [
            ['left', [-0.98, 0], [4, 0, -4]],
            ['right', [0.98, 0], [-4, 0, -4]],
            ['top', [0, 0.98], [0, -2, -4]],
            ['bottom', [0, -0.98], [0, 2, -4]]
        ];

        // renders the white flare of a source at the given position, in normalized device coordinates,
        // and a black box at the given position, and returns the brightest pixel, which is the
        // flare's: 255 when fully visible
        const renderFlare = async (source, boxPosition) => {

            // a black box at the opposite edge, out of the way of the source
            const box = new Entity('Box');
            box.addComponent('render', { type: 'box' });
            box.setPosition(...boxPosition);
            box.setLocalScale(2, 2, 1);
            app.root.addChild(box);

            const width = 64;
            const height = 32;
            const output = new Texture(app.graphicsDevice, { name: 'Output', width, height, format: PIXELFORMAT_RGBA8, mipmaps: false });
            const renderTarget = new RenderTarget({ colorBuffer: output, depth: true });
            const camera = new Entity('Camera');
            camera.addComponent('camera', { clearColor: new Color(0, 0, 0, 1), gammaCorrection: GAMMA_NONE, renderTarget });
            app.root.addChild(camera);

            const frame = new CameraFrame(app, camera.camera);
            frame.rendering.toneMapping = TONEMAP_NONE;
            const effect = new LensFlareEffect(app.graphicsDevice);
            frame.addEffect(effect);

            // a white flare, fully visible unless occluded, with samples of its visibility
            // reaching past the edge
            const white = new Texture(app.graphicsDevice, { name: 'White', width: 4, height: 4, format: PIXELFORMAT_RGBA8, mipmaps: false });
            white.lock().fill(255);
            white.unlock();
            effect.shapes = { resolution: 64, shapes: { white } };

            const distance = 10;
            const halfHeight = distance * Math.tan(0.5 * camera.camera.fov * math.DEG_TO_RAD);
            const position = new Vec3(source[0] * halfHeight * width / height, source[1] * halfHeight, -distance);
            const flare = new LensFlare({ elements: [{ shape: 'white', size: 0.2 }] }, { position });
            flare.edgeFade = 0;
            flare.occlusionFade = 0;
            flare.occlusionRadius = 0.1;
            effect.add(flare);

            frame.update();
            app.render();

            // the flare is the only thing lit
            let brightest = 0;
            if (executesGpuWork) {
                const pixels = await output.read(0, 0, width, height, { renderTarget, immediate: true });
                for (let i = 0; i < pixels.length; i += 4) {
                    brightest = Math.max(brightest, pixels[i]);
                }
            }

            effect.destroy();
            frame.destroy();
            white.destroy();
            camera.destroy();
            box.destroy();
            renderTarget.destroy();
            output.destroy();
            return brightest;
        };

        for (const [edge, source, boxPosition] of edges) {

            it(`is not occluded by geometry at the opposite edge of the screen, for a source at the ${edge} edge`, async function () {
                const brightest = await renderFlare(source, boxPosition);
                if (executesGpuWork) {
                    expect(brightest).to.be.at.least(250);
                }
            });
        }
    });
});
