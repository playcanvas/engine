import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { AppBase } from '../../../src/framework/app-base.js';
import { AppOptions } from '../../../src/framework/app-options.js';
import { ParticleSystemComponentSystem } from '../../../src/framework/components/particle-system/system.js';
import { Entity } from '../../../src/framework/entity.js';
import { FEATURE_PARTICLES } from '../../../src/framework/features/constants.js';
import { featureParticles } from '../../../src/framework/features/feature-particles.js';
import { SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL } from '../../../src/platform/graphics/constants.js';
import { hasFeature } from '../../../src/scene/features/constants.js';
import { Feature } from '../../../src/scene/features/feature.js';
import { installFeatures } from '../../../src/scene/features/install-features.js';
import { ParticleEmitter } from '../../../src/scene/particle-system/particle-emitter.js';
import {
    particleChunksGLSL, particleChunks as particleChunksGlslTarget
} from '../../../src/scene/shader-lib/glsl/collections/particle-chunks-glsl.js';
import { shaderChunksGLSL } from '../../../src/scene/shader-lib/glsl/collections/shader-chunks-glsl.js';
import { ShaderChunks } from '../../../src/scene/shader-lib/shader-chunks.js';
import {
    particleChunksWGSL, particleChunks as particleChunksWgslTarget
} from '../../../src/scene/shader-lib/wgsl/collections/particle-chunks-wgsl.js';
import { createApp } from '../../app.mjs';
import { createGraphicsDevice } from '../../device.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

const EMITTER_ASSERT = 'A particle emitter needs the particle shader chunks of its device, installed by featureParticles.';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

// the languages of the particle chunks that '#chunks/particle' resolves to in node with the given
// package conditions, as a bundler with the same conditions would resolve it
const resolvedLanguages = (conditions) => {
    const script = 'import(\'#chunks/particle\').then(m => console.log(m.particleChunks.map(c => c.language).join()))';
    return execFileSync(process.execPath, [
        ...conditions.map(condition => `--conditions=${condition}`),
        '--input-type=module', '--eval', script
    ], { cwd: ROOT, encoding: 'utf8' }).trim();
};

// a feature with the particle chunks one target of '#chunks/particle' holds, standing in for
// featureParticles bundled with that target's condition
const featureWithChunks = chunks => new Feature({
    // #if _DEBUG
    name: 'particle-chunks-test',
    // #endif
    chunks
});

describe('Particles feature', function () {

    let app;

    beforeEach(function () {
        jsdomSetup();
    });

    afterEach(function () {
        sinon.restore();
        app?.destroy();
        app = null;
        jsdomTeardown();
    });

    // an application with only the given options, rather than everything the test app registers
    const createMinimalApp = (options) => {
        const canvas = document.createElement('canvas');
        const appOptions = new AppOptions();
        appOptions.graphicsDevice = createGraphicsDevice(canvas);
        Object.assign(appOptions, options);

        const minimal = new AppBase(canvas);
        minimal.init(appOptions);
        return minimal;
    };

    // the messages of the debug asserts that fail while calling a function
    const failedAsserts = (fn) => {
        const assert = sinon.stub(Debug, 'assert');
        try {
            fn();
        } catch (e) {
            // the null device cannot create every resource, only the asserts matter
        }
        assert.restore();
        return assert.getCalls().filter(call => !call.args[0]).map(call => call.args[1]);
    };

    const glslChunk = () => ShaderChunks.get(app.graphicsDevice, SHADERLANGUAGE_GLSL).get('particle_shaderVS');
    const wgslChunk = () => ShaderChunks.get(app.graphicsDevice, SHADERLANGUAGE_WGSL).get('particle_shaderVS');

    it('has the same chunks in both languages, and none of them in the core chunks', function () {
        expect(Object.keys(particleChunksGLSL.chunks)).to.deep.equal(Object.keys(particleChunksWGSL.chunks));
        for (const name of Object.keys(particleChunksGLSL.chunks)) {
            expect(shaderChunksGLSL).to.not.have.property(name);
        }
    });

    it('installs the particle system component system, and the chunks of both languages', function () {
        app = createMinimalApp({ features: [featureParticles] });

        expect(hasFeature(app.graphicsDevice, FEATURE_PARTICLES)).to.equal(true);
        expect(app.systems.particlesystem).to.be.an.instanceof(ParticleSystemComponentSystem);
        expect(glslChunk()).to.equal(particleChunksGLSL.chunks.particle_shaderVS);
        expect(wgslChunk()).to.equal(particleChunksWGSL.chunks.particle_shaderVS);

        const entity = new Entity('Particles', app);
        entity.addComponent('particlesystem');
        expect(entity.particlesystem).to.exist;
    });

    it('resolves #chunks/particle to the chunks of the language of the package condition', function () {
        expect(resolvedLanguages([])).to.equal(`${SHADERLANGUAGE_GLSL},${SHADERLANGUAGE_WGSL}`);
        expect(resolvedLanguages(['playcanvas-webgl'])).to.equal(SHADERLANGUAGE_GLSL);
        expect(resolvedLanguages(['playcanvas-webgpu'])).to.equal(SHADERLANGUAGE_WGSL);
    });

    it('holds one collection of each language in each target of #chunks/particle', function () {
        expect(particleChunksGlslTarget).to.deep.equal([particleChunksGLSL]);
        expect(particleChunksWgslTarget).to.deep.equal([particleChunksWGSL]);
    });

    it('installs the chunks of WebGL only with the WebGL target', function () {
        app = createMinimalApp({});
        installFeatures(app, [featureWithChunks(particleChunksGlslTarget)]);

        expect(glslChunk()).to.equal(particleChunksGLSL.chunks.particle_shaderVS);
        expect(wgslChunk()).to.be.undefined;
    });

    it('installs the chunks of WebGPU only with the WebGPU target', function () {
        app = createMinimalApp({});
        installFeatures(app, [featureWithChunks(particleChunksWgslTarget)]);

        expect(glslChunk()).to.be.undefined;
        expect(wgslChunk()).to.equal(particleChunksWGSL.chunks.particle_shaderVS);
    });

    it('is installed by the test application', function () {
        app = createApp();

        expect(app.systems.particlesystem).to.be.an.instanceof(ParticleSystemComponentSystem);
        expect(hasFeature(app.graphicsDevice, FEATURE_PARTICLES)).to.equal(true);
    });

    it('leaves the application without particle systems when not listed', function () {
        app = createMinimalApp({});

        expect(app.systems.particlesystem).to.be.undefined;
        expect(hasFeature(app.graphicsDevice, FEATURE_PARTICLES)).to.equal(false);
        expect(glslChunk()).to.be.undefined;
        expect(wgslChunk()).to.be.undefined;
    });

    it('asserts when the component system is created without the feature', function () {
        const failed = failedAsserts(() => {
            app = createMinimalApp({});
            app.systems.add(new ParticleSystemComponentSystem(app));
        });

        expect(failed.some(message => message?.includes('needs featureParticles'))).to.equal(true);
    });

    describe('particle emitter', function () {

        // an application with the particle chunks of the language of the device the tests run on,
        // or of the other language, as a bundle built with the wrong package condition would have
        const createEmitterApp = (ownLanguage) => {
            const emitterApp = createMinimalApp({});
            const isWgsl = emitterApp.graphicsDevice.shaderLanguage === SHADERLANGUAGE_WGSL;
            installFeatures(emitterApp, [featureWithChunks(isWgsl === ownLanguage ? particleChunksWgslTarget : particleChunksGlslTarget)]);
            return emitterApp;
        };

        it('asserts when created without the chunks of its device', function () {
            app = createEmitterApp(false);

            const failed = failedAsserts(() => new ParticleEmitter(app.graphicsDevice, {}));
            expect(failed).to.include(EMITTER_ASSERT);
        });

        it('does not assert when created with the chunks of its device', function () {
            app = createEmitterApp(true);

            const failed = failedAsserts(() => new ParticleEmitter(app.graphicsDevice, {}));
            expect(failed).to.not.include(EMITTER_ASSERT);
        });

        // a device generates its shaders in its shader language, which does not follow from its
        // type, for example a null device generating WGSL
        it('looks for the chunks of the shader language of its device', function () {
            app = createMinimalApp({});
            const device = app.graphicsDevice;
            const isWgsl = device.shaderLanguage === SHADERLANGUAGE_WGSL;
            device.shaderLanguage = isWgsl ? SHADERLANGUAGE_GLSL : SHADERLANGUAGE_WGSL;
            installFeatures(app, [featureWithChunks(isWgsl ? particleChunksGlslTarget : particleChunksWgslTarget)]);

            const failed = failedAsserts(() => new ParticleEmitter(device, {}));
            expect(failed).to.not.include(EMITTER_ASSERT);
        });
    });
});
