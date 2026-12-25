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

const SIZE = 64;

// the darkest of the occlusion values
const darkest = occlusion => occlusion.reduce((min, value) => Math.min(min, value), 255);

// the noise of the occlusion, from 0 to 1: the root mean square of the difference of each pixel
// from the mean of the 3x3 pixels around it
const noiseOf = (occlusion) => {
    let sum = 0;
    let count = 0;
    for (let y = 1; y < SIZE - 1; y++) {
        for (let x = 1; x < SIZE - 1; x++) {
            let mean = 0;
            for (let j = -1; j <= 1; j++) {
                for (let i = -1; i <= 1; i++) {
                    mean += occlusion[(y + j) * SIZE + x + i];
                }
            }
            const difference = (occlusion[y * SIZE + x] - mean / 9) / 255;
            sum += difference * difference;
            count++;
        }
    }
    return Math.sqrt(sum / count);
};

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

    const addPlane = (name, position, angles, scale) => {
        const plane = new Entity(name);
        plane.addComponent('render', { type: 'plane' });
        plane.setPosition(...position);
        plane.setEulerAngles(...angles);
        plane.setLocalScale(...scale);
        app.root.addChild(plane);
    };

    // a camera which renders the occlusion the debug view displays, into a texture of its own
    const createView = ({ position = [0, 0, 0], angles = [0, 0, 0], radius, samples, blur = true }) => {
        const output = new Texture(app.graphicsDevice, { name: 'Output', width: SIZE, height: SIZE, format: PIXELFORMAT_RGBA8, mipmaps: false });
        const renderTarget = new RenderTarget({ colorBuffer: output, depth: true });
        const camera = new Entity('Camera');
        camera.addComponent('camera', { clearColor: new Color(0, 0, 0, 1), gammaCorrection: GAMMA_NONE, renderTarget });
        camera.setPosition(...position);
        camera.setEulerAngles(...angles);
        app.root.addChild(camera);

        const frame = new CameraFrame(app, camera.camera);
        frame.ssao.type = SSAOTYPE_COMBINE;
        frame.ssao.radius = radius ?? frame.ssao.radius;
        frame.ssao.samples = samples ?? frame.ssao.samples;
        frame.ssao.blurEnabled = blur;
        frame.debug = 'ssao';
        frame.update();

        return {
            // the occlusion rendered, one value per pixel, 255 where nothing occludes. Null on a
            // backend which runs no GPU work
            read: async () => {
                if (!executesGpuWork) {
                    return null;
                }
                const pixels = await output.read(0, 0, SIZE, SIZE, { renderTarget, immediate: true });
                return pixels.filter((value, index) => index % 4 === 0);
            },

            destroy: () => {
                frame.destroy();
                camera.destroy();
                renderTarget.destroy();
                output.destroy();
            }
        };
    };

    // renders the scene through a single camera, and returns the occlusion it renders
    const renderOcclusion = async (options) => {
        const view = createView(options);
        app.render();
        const occlusion = await view.read();
        view.destroy();
        return occlusion;
    };

    describe('#samples', function () {

        it('is rounded to a whole number and clamped to 1-64', function () {

            for (const [samples, expected] of [[0, 1], [-3, 1], [12.4, 12], [12.6, 13], [100, 64]]) {
                const view = createView({ samples });
                app.render();

                // the number of samples the pass rendered with, and its reciprocal
                const sampleCount = app.graphicsDevice.scope.resolve('uSampleCount').value;
                expect(sampleCount[0], `samples ${samples}`).to.equal(expected);
                expect(sampleCount[1], `samples ${samples}`).to.be.closeTo(1 / expected, 1e-6);
                view.destroy();
            }
        });
    });

    describe('occlusion', function () {

        it('leaves a flat floor unoccluded up to the edges of the screen', async function () {

            // a floor seen from a height of 1.6 units, receding past the top edge of the screen, with
            // the default radius of the occlusion reaching past every edge. A flat floor occludes
            // nothing, and the samples past the edges have no depth to occlude it with
            addPlane('Floor', [0, 0, 0], [0, 0, 0], [400, 1, 400]);

            const occlusion = await renderOcclusion({ position: [0, 1.6, 0], angles: [-35, 0, 0] });
            if (occlusion) {
                expect(darkest(occlusion)).to.be.at.least(250);
            }
        });

        it('leaves the sky unoccluded above the horizon', async function () {

            // the far edge of a floor at the horizon, with the sky above it. Neither the sky nor
            // the flat floor is occluded
            addPlane('Floor', [0, 0, 0], [0, 0, 0], [400, 1, 400]);

            const occlusion = await renderOcclusion({ position: [0, 1.6, 0], angles: [-10, 0, 0], blur: false });
            if (occlusion) {
                expect(darkest(occlusion)).to.be.at.least(250);
            }
        });

        it('leaves the background unoccluded around the outline of an object', async function () {

            // a square 1 unit in front of a wall, beyond the radius of the occlusion, so that the
            // square occludes no part of the wall beside any of its four sides
            addPlane('Wall', [0, 0, -5], [90, 0, 0], [40, 1, 40]);
            addPlane('Square', [0, 0, -4], [90, 0, 0], [1, 1, 1]);

            const occlusion = await renderOcclusion({ radius: 0.5, blur: false });
            if (occlusion) {
                expect(darkest(occlusion)).to.be.at.least(250);
            }
        });

        it('is less noisy with each rise in the number of samples', async function () {

            // an inside corner, where the occlusion fades smoothly away from the crease, so that
            // what changes from one pixel to the next is the noise of the samples
            addPlane('Floor', [0, 0, 0], [0, 0, 0], [20, 1, 20]);
            addPlane('Wall', [0, 0, -2], [90, 0, 0], [20, 1, 20]);

            // a camera for each number of samples, rendered together
            const counts = [8, 12, 16, 24, 32];
            const views = counts.map(samples => createView({ position: [0, 1, 1], angles: [-25, 0, 0], radius: 1, samples, blur: false }));
            app.render();
            const occlusions = await Promise.all(views.map(view => view.read()));
            views.forEach(view => view.destroy());

            if (executesGpuWork) {
                const noise = occlusions.map(noiseOf);
                for (let i = 1; i < counts.length; i++) {
                    expect(noise[i], `noise of ${counts[i]} samples, against ${counts[i - 1]}`).to.be.below(noise[i - 1]);
                }
            }
        });
    });
});
