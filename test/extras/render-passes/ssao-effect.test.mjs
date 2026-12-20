import { expect } from 'chai';

import { Color } from '../../../src/core/math/color.js';
import { CameraFrame } from '../../../src/extras/render-passes/camera-frame.js';
import { SSAOTYPE_COMBINE } from '../../../src/extras/render-passes/constants.js';
import { Entity } from '../../../src/framework/entity.js';
import { PIXELFORMAT_RGBA8 } from '../../../src/platform/graphics/constants.js';
import { RenderTarget } from '../../../src/platform/graphics/render-target.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { GAMMA_NONE } from '../../../src/scene/constants.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

// Dawn's null backend validates the API and compiles the shaders, but executes no GPU work, so the
// pixels the shaders render are only checked on a backend which runs them
const executesGpuWork = !!process.env.PC_WEBGPU_BACKEND && process.env.PC_WEBGPU_BACKEND !== 'null';

describe('SsaoEffect', function () {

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

        it('leaves a flat floor unoccluded up to the edges of the screen', async function () {

            // a floor seen from a height of 1.6 units, receding past the top edge of the screen, with
            // the default radius of the occlusion reaching past every edge. A flat floor occludes
            // nothing, and the samples past the edges have no depth to occlude it with
            const floor = new Entity('Floor');
            floor.addComponent('render', { type: 'plane' });
            floor.setLocalScale(400, 1, 400);
            app.root.addChild(floor);

            const width = 64;
            const height = 64;
            const output = new Texture(app.graphicsDevice, { name: 'Output', width, height, format: PIXELFORMAT_RGBA8, mipmaps: false });
            const renderTarget = new RenderTarget({ colorBuffer: output, depth: true });
            const camera = new Entity('Camera');
            camera.addComponent('camera', { clearColor: new Color(0, 0, 0, 1), gammaCorrection: GAMMA_NONE, renderTarget });
            camera.setPosition(0, 1.6, 0);
            camera.setEulerAngles(-35, 0, 0);
            app.root.addChild(camera);

            // the debug view displays the occlusion, 1 where nothing occludes
            const frame = new CameraFrame(app, camera.camera);
            frame.ssao.type = SSAOTYPE_COMBINE;
            frame.debug = 'ssao';
            frame.update();
            app.render();

            if (executesGpuWork) {
                const pixels = await output.read(0, 0, width, height, { renderTarget, immediate: true });
                let darkest = 255;
                for (let i = 0; i < pixels.length; i += 4) {
                    darkest = Math.min(darkest, pixels[i]);
                }
                expect(darkest).to.be.at.least(250);
            }

            frame.destroy();
            camera.destroy();
            renderTarget.destroy();
            output.destroy();
        });
    });
});
