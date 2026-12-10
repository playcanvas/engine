import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../src/core/debug.js';
import { AppBase } from '../../src/framework/app-base.js';
import { AppOptionsBase } from '../../src/framework/app-options-base.js';
import { AppOptions, AppOptionsWebgl, AppOptionsWebgpu } from '../../src/framework/app-options.js';
import { Entity } from '../../src/framework/entity.js';
import { featureAllWebgl, featureAllWebgpu } from '../../src/framework/features/feature-all.js';
import { AppOptions as AppOptionsOfWebgl } from '../../src/index-webgl.js';
import { AppOptions as AppOptionsOfWebgpu } from '../../src/index-webgpu.js';
import { SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL } from '../../src/platform/graphics/constants.js';
import { NullGraphicsDevice } from '../../src/platform/graphics/null/null-graphics-device.js';
import { featureCoreChunksWebgl, featureCoreChunksWebgpu } from '../../src/scene/features/feature-core-chunks.js';
import { ShaderChunks } from '../../src/scene/shader-lib/shader-chunks.js';
import { processShaders } from '../device.mjs';
import { jsdomSetup, jsdomTeardown } from '../jsdom.mjs';

// Each entry point exports AppOptions holding the core shader chunks of the devices it supports,
// which AppBase installs, so that an application built from the entry point of one device does not
// bundle the shader chunks of the other.
describe('AppOptions', function () {

    describe('of each entry point', function () {

        it('the root AppOptions has the core shader chunks of both devices', function () {
            expect(new AppOptions().platformFeatures).to.deep.equal([featureCoreChunksWebgl, featureCoreChunksWebgpu]);
        });

        it('the WebGL and WebGPU entry points export the AppOptions of their device', function () {
            expect(AppOptionsOfWebgl).to.equal(AppOptionsWebgl);
            expect(AppOptionsOfWebgpu).to.equal(AppOptionsWebgpu);
            expect(new AppOptionsWebgl().platformFeatures).to.deep.equal([featureCoreChunksWebgl]);
            expect(new AppOptionsWebgpu().platformFeatures).to.deep.equal([featureCoreChunksWebgpu]);
        });

        it('the AppOptions of each entry point extend the options shared by every entry point', function () {
            for (const Options of [AppOptions, AppOptionsWebgl, AppOptionsWebgpu]) {
                const options = new Options();
                expect(options).to.be.instanceOf(AppOptionsBase);
                expect(options.features).to.deep.equal([]);
                expect(options.devtools).to.equal(true);
            }
        });
    });

    describe('installed by AppBase#init', function () {

        let app;

        beforeEach(function () {
            jsdomSetup();
        });

        afterEach(function () {
            app?.destroy();
            app = null;
            sinon.restore();
            jsdomTeardown();
        });

        const createApp = (options, device = new NullGraphicsDevice(document.createElement('canvas'))) => {
            options.graphicsDevice = device;
            app = new AppBase(device.canvas);
            app.init(options);
            return app;
        };

        it('installs the core shader chunks of the options only', function () {
            createApp(new AppOptionsWebgl());
            const device = app.graphicsDevice;

            expect(device.features.has(featureCoreChunksWebgl)).to.equal(true);
            expect(device.features.has(featureCoreChunksWebgpu)).to.equal(false);
            expect(ShaderChunks.get(device, SHADERLANGUAGE_GLSL).size).to.be.greaterThan(0);
            expect(ShaderChunks.get(device, SHADERLANGUAGE_WGSL).size).to.equal(0);
        });

        it('asserts when a device that processes shaders lacks the core chunks of its language', function () {
            const assert = sinon.spy(Debug, 'assert');

            // a device generating GLSL, with the options of the WebGPU entry point
            createApp(new AppOptionsWebgpu(), processShaders(new NullGraphicsDevice(document.createElement('canvas'))));

            expect(assert.calledWithMatch(false, sinon.match('The core shader chunks of GLSL are not installed'))).to.equal(true);
        });

        it('does not assert for a device that does not process shaders', function () {
            const assert = sinon.spy(Debug, 'assert');

            createApp(new AppOptionsWebgpu());

            expect(assert.calledWithMatch(false, sinon.match('core shader chunks'))).to.equal(false);
        });

        // the null device generates GLSL, but with the options of the WebGPU entry point only the
        // WGSL chunks are installed. It needs no shader chunks, so the application renders, and
        // generates no shader source, without a debug error
        const rendersOnNullDevice = (Options, featureAll) => {
            const assert = sinon.spy(Debug, 'assert');
            const error = sinon.spy(Debug, 'error');
            const errorOnce = sinon.spy(Debug, 'errorOnce');
            const consoleError = sinon.stub(console, 'error');

            const options = new Options();
            options.features = [featureAll];
            createApp(options);

            const camera = new Entity('camera');
            camera.addComponent('camera');
            app.root.addChild(camera);

            const box = new Entity('box');
            box.addComponent('render', { type: 'box' });
            app.root.addChild(box);

            const light = new Entity('light');
            light.addComponent('light', { type: 'omni', castShadows: true });
            app.root.addChild(light);

            const particles = new Entity('particles');
            particles.addComponent('particlesystem');
            app.root.addChild(particles);

            app.update(1 / 60);
            app.render();

            expect(assert.calledWithMatch(false), 'failed debug asserts').to.equal(false);
            expect(error.called, 'debug errors').to.equal(false);
            expect(errorOnce.called, 'debug errors').to.equal(false);
            expect(consoleError.called, 'console errors').to.equal(false);
        };

        for (const [name, Options, featureAll] of [['WebGL', AppOptionsWebgl, featureAllWebgl], ['WebGPU', AppOptionsWebgpu, featureAllWebgpu]]) {
            it(`renders on the null device with the options of the ${name} entry point`, function () {
                rendersOnNullDevice(Options, featureAll);
            });
        }
    });
});
