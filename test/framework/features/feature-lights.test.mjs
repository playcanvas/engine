import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { AppBase } from '../../../src/framework/app-base.js';
import { AppOptions } from '../../../src/framework/app-options.js';
import { LightComponentSystem } from '../../../src/framework/components/light/system.js';
import { Entity } from '../../../src/framework/entity.js';
import { featureLightsBasic } from '../../../src/framework/features/feature-lights-basic.js';
import { featureLights, featureLightsWebgl } from '../../../src/framework/features/feature-lights.js';
import { SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL } from '../../../src/platform/graphics/constants.js';
import { LitMaterialOptionsBuilder } from '../../../src/scene/materials/lit-material-options-builder.js';
import { lightChunksGLSL } from '../../../src/scene/shader-lib/glsl/collections/light-chunks-glsl.js';
import { shaderChunksGLSL } from '../../../src/scene/shader-lib/glsl/collections/shader-chunks-glsl.js';
import { LitShaderOptions } from '../../../src/scene/shader-lib/programs/lit-shader-options.js';
import { ShaderChunks } from '../../../src/scene/shader-lib/shader-chunks.js';
import { lightChunksWGSL } from '../../../src/scene/shader-lib/wgsl/collections/light-chunks-wgsl.js';
import { shaderChunksWGSL } from '../../../src/scene/shader-lib/wgsl/collections/shader-chunks-wgsl.js';
import { createGraphicsDevice } from '../../device.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

const SYSTEM_ASSERT = 'The light component system is installed by featureLights. Add it to AppOptions#features instead of listing the system in AppOptions#componentSystems.';

describe('Lights feature', function () {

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
    const createMinimalApp = (options = {}) => {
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
        } finally {
            assert.restore();
        }
        return assert.getCalls().filter(call => !call.args[0]).map(call => call.args[1]);
    };

    const chunks = language => ShaderChunks.get(app.graphicsDevice, language);

    // the clustered lighting options the material option builders give lit shaders of the scene
    const clusteredOptions = () => {
        const options = new LitShaderOptions();
        LitMaterialOptionsBuilder.updateClusteredOptions(options, app.scene, true);
        return options;
    };

    it('keeps the light chunks out of the core collections, the same in both languages', function () {
        // the cookies of non-clustered lights are not supported on WebGPU
        expect(Object.keys(lightChunksWGSL.chunks)).to.have.members(
            Object.keys(lightChunksGLSL.chunks).filter(name => name !== 'cookiePS'));
        for (const name of Object.keys(lightChunksGLSL.chunks)) {
            expect(shaderChunksGLSL, name).to.not.have.property(name);
        }
        for (const name of Object.keys(lightChunksWGSL.chunks)) {
            expect(shaderChunksWGSL, name).to.not.have.property(name);
        }
    });

    it('an application without it has no lights, and lit shaders evaluate no clustered lights', function () {
        app = createMinimalApp();

        expect(app.systems.light).to.equal(undefined);
        expect(chunks(SHADERLANGUAGE_GLSL).has('lightDiffuseLambertPS')).to.equal(false);
        expect(chunks(SHADERLANGUAGE_WGSL).has('clusteredLightPS')).to.equal(false);

        // clustered lighting is enabled by default, but needs the light chunks
        expect(app.scene.clusteredLightingEnabled).to.equal(true);
        expect(clusteredOptions().clusteredLightingEnabled).to.equal(false);
    });

    it('a light component without it reports the feature to add', function () {
        app = createMinimalApp();
        const error = sinon.stub(Debug, 'error');

        expect(new Entity('light', app).addComponent('light')).to.equal(null);
        expect(error.calledWithMatch('Add featureLights to AppOptions#features.')).to.equal(true);
    });

    it('listing the light component system instead of the feature asserts', function () {
        expect(failedAsserts(() => {
            app = createMinimalApp({ componentSystems: [LightComponentSystem] });
        })).to.include(SYSTEM_ASSERT);
    });

    it('featureLightsBasic brings the light component and light chunks, without the shadows of clustered lights', function () {
        app = createMinimalApp({ features: [featureLightsBasic] });

        expect(app.systems.light).to.be.an.instanceof(LightComponentSystem);
        expect(new Entity('light', app).addComponent('light')).to.not.equal(null);
        expect(chunks(SHADERLANGUAGE_GLSL).has('lightDiffuseLambertPS')).to.equal(true);
        expect(chunks(SHADERLANGUAGE_WGSL).has('clusteredLightPS')).to.equal(true);
        expect(chunks(SHADERLANGUAGE_GLSL).has('shadowPCF3PS')).to.equal(false);

        // clustered lights are evaluated, their shadows are not, as their chunks are not installed
        const options = clusteredOptions();
        expect(options.clusteredLightingEnabled).to.equal(true);
        expect(options.clusteredLightingShadowsEnabled).to.equal(false);
    });

    it('featureLights brings every light feature, and the light component system once', function () {
        app = createMinimalApp({ features: [featureLights, featureLightsBasic] });

        expect(app.systems.light).to.be.an.instanceof(LightComponentSystem);
        expect([...app.graphicsDevice.featureNames]).to.include.members([
            'lights', 'lights-all', 'lightsBasic-all', 'directionalShadows-webgpu', 'localShadows-webgl', 'areaLights-webgpu'
        ]);
        expect(clusteredOptions().clusteredLightingShadowsEnabled).to.equal(true);
    });

    it('the feature of a device brings the light chunks of its language only', function () {
        app = createMinimalApp({ features: [featureLightsWebgl] });

        expect(chunks(SHADERLANGUAGE_GLSL).has('lightDiffuseLambertPS')).to.equal(true);
        expect(chunks(SHADERLANGUAGE_WGSL).has('lightDiffuseLambertPS')).to.equal(false);
        expect(app.systems.light).to.be.an.instanceof(LightComponentSystem);
    });
});
