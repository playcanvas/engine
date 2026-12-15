import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../src/core/debug.js';
import { AppBase } from '../../src/framework/app-base.js';
import { AppOptions } from '../../src/framework/app-options.js';
import { Entity } from '../../src/framework/entity.js';
import { featureAll } from '../../src/framework/features/feature-all.js';
import { SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL } from '../../src/platform/graphics/constants.js';
import { NullGraphicsDevice } from '../../src/platform/graphics/null/null-graphics-device.js';
import { featureCoreChunks } from '../../src/scene/features/feature-core-chunks.js';
import { ShaderChunks } from '../../src/scene/shader-lib/shader-chunks.js';
import { jsdomSetup, jsdomTeardown } from '../jsdom.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

// the languages of the core chunks that '#chunks/shader' resolves to in node with the given
// package conditions, as a bundler with the same conditions would resolve it
const resolvedLanguages = (conditions) => {
    const script = 'import(\'#chunks/shader\').then(m => console.log(m.shaderChunks.map(c => c.language).join()))';
    return execFileSync(process.execPath, [
        ...conditions.map(condition => `--conditions=${condition}`),
        '--input-type=module', '--eval', script
    ], { cwd: ROOT, encoding: 'utf8' }).trim();
};

describe('AppOptions', function () {

    it('starts with no features, and the devtools enabled', function () {
        const options = new AppOptions();
        expect(options.features).to.deep.equal([]);
        expect(options.devtools).to.equal(true);
    });

    // AppBase#init installs the core shader chunks, whose languages the platform package condition
    // picks, through '#chunks/shader'
    describe('the core shader chunks AppBase#init installs', function () {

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

        it('resolves #chunks/shader to the core chunks of the language of the package condition', function () {
            this.timeout(10000);
            expect(resolvedLanguages([])).to.equal(`${SHADERLANGUAGE_GLSL},${SHADERLANGUAGE_WGSL}`);
            expect(resolvedLanguages(['playcanvas-webgl'])).to.equal(SHADERLANGUAGE_GLSL);
            expect(resolvedLanguages(['playcanvas-webgpu'])).to.equal(SHADERLANGUAGE_WGSL);
        });

        it('installs the core shader chunks of both languages without a package condition', function () {
            createApp(new AppOptions());
            const device = app.graphicsDevice;

            expect(device.features.has(featureCoreChunks)).to.equal(true);
            expect(ShaderChunks.get(device, SHADERLANGUAGE_GLSL).size).to.be.greaterThan(0);
            expect(ShaderChunks.get(device, SHADERLANGUAGE_WGSL).size).to.be.greaterThan(0);
        });

        // the null device needs no shader chunks, so the application renders every feature, and
        // generates no shader source, without a debug error
        it('renders every feature on the null device without a debug error', function () {
            const assert = sinon.spy(Debug, 'assert');
            const error = sinon.spy(Debug, 'error');
            const errorOnce = sinon.spy(Debug, 'errorOnce');
            const consoleError = sinon.stub(console, 'error');

            const options = new AppOptions();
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
        });
    });
});
