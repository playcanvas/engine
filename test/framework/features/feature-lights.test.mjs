import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { AppBase } from '../../../src/framework/app-base.js';
import { AppOptions } from '../../../src/framework/app-options.js';
import { LightComponentSystem } from '../../../src/framework/components/light/system.js';
import { Entity } from '../../../src/framework/entity.js';
import { featureAreaLights } from '../../../src/framework/features/feature-area-lights.js';
import { featureClusteredLights } from '../../../src/framework/features/feature-clustered-lights.js';
import { featureLightsBasic } from '../../../src/framework/features/feature-lights-basic.js';
import { featureLights, featureLightsWebgl } from '../../../src/framework/features/feature-lights.js';
import { featureRender } from '../../../src/framework/features/feature-render.js';
import { SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL } from '../../../src/platform/graphics/constants.js';
import { LIGHTSHAPE_DISK, LIGHTSHAPE_RECT, LIGHTSHAPE_SPHERE } from '../../../src/scene/constants.js';
import { FEATURE_AREA_LIGHTS, hasFeature } from '../../../src/scene/features/constants.js';
import { LitMaterialOptionsBuilder } from '../../../src/scene/materials/lit-material-options-builder.js';
import { clusteredLightChunksGLSL } from '../../../src/scene/shader-lib/glsl/collections/clustered-light-chunks-glsl.js';
import { lightChunksGLSL } from '../../../src/scene/shader-lib/glsl/collections/light-chunks-glsl.js';
import { shaderChunksGLSL } from '../../../src/scene/shader-lib/glsl/collections/shader-chunks-glsl.js';
import { LitShaderOptions } from '../../../src/scene/shader-lib/programs/lit-shader-options.js';
import { ShaderChunks } from '../../../src/scene/shader-lib/shader-chunks.js';
import { clusteredLightChunksWGSL } from '../../../src/scene/shader-lib/wgsl/collections/clustered-light-chunks-wgsl.js';
import { lightChunksWGSL } from '../../../src/scene/shader-lib/wgsl/collections/light-chunks-wgsl.js';
import { shaderChunksWGSL } from '../../../src/scene/shader-lib/wgsl/collections/shader-chunks-wgsl.js';
import { createGraphicsDevice } from '../../device.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

const SYSTEM_ASSERT = 'The light component system needs featureLights, listed in AppOptions#features.';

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

    it('keeps the clustered chunks out of the core and light collections, the same in both languages', function () {
        expect(Object.keys(clusteredLightChunksWGSL.chunks)).to.have.members(Object.keys(clusteredLightChunksGLSL.chunks));
        for (const name of Object.keys(clusteredLightChunksGLSL.chunks)) {
            expect(shaderChunksGLSL, name).to.not.have.property(name);
            expect(lightChunksGLSL.chunks, name).to.not.have.property(name);
        }
    });

    it('an application without it has no lights, and lit shaders evaluate no clustered lights', function () {
        app = createMinimalApp();

        expect(app.systems.light).to.equal(undefined);
        expect(chunks(SHADERLANGUAGE_GLSL).has('lightDiffuseLambertPS')).to.equal(false);
        expect(chunks(SHADERLANGUAGE_WGSL).has('clusteredLightPS')).to.equal(false);

        // clustered lighting is enabled only by featureClusteredLights
        expect(app.scene.clusteredLightingEnabled).to.equal(false);
        expect(clusteredOptions().clusteredLightingEnabled).to.equal(false);
    });

    it('a light component without it reports the feature to add', function () {
        app = createMinimalApp();
        const error = sinon.stub(Debug, 'error');

        expect(new Entity('light', app).addComponent('light')).to.equal(null);
        expect(error.calledWithMatch('Add featureLights to AppOptions#features.')).to.equal(true);
    });

    it('creating the light component system without the feature asserts', function () {
        expect(failedAsserts(() => {
            app = createMinimalApp({});
            app.systems.add(new LightComponentSystem(app));
        })).to.include(SYSTEM_ASSERT);
    });

    it('featureLightsBasic brings the light component and light chunks, without clustering', function () {
        app = createMinimalApp({ features: [featureLightsBasic] });

        expect(app.systems.light).to.be.an.instanceof(LightComponentSystem);
        expect(new Entity('light', app).addComponent('light')).to.not.equal(null);
        expect(chunks(SHADERLANGUAGE_GLSL).has('lightDiffuseLambertPS')).to.equal(true);
        expect(chunks(SHADERLANGUAGE_WGSL).has('clusteredLightPS')).to.equal(false);
        expect(chunks(SHADERLANGUAGE_GLSL).has('shadowPCF3PS')).to.equal(false);

        expect(app.scene.clusteredLightingEnabled).to.equal(false);
        expect(app.renderer.worldClustersAllocator).to.equal(null);
        expect(clusteredOptions().clusteredLightingEnabled).to.equal(false);
    });

    it('featureClusteredLights enables clustered lighting, without the shadows of featureLocalShadows', function () {
        app = createMinimalApp({ features: [featureClusteredLights] });

        expect(app.systems.light).to.be.an.instanceof(LightComponentSystem);
        expect(chunks(SHADERLANGUAGE_GLSL).has('clusteredLightPS')).to.equal(true);
        expect(chunks(SHADERLANGUAGE_WGSL).has('cookieBlitVS')).to.equal(true);
        expect(app.scene.clusteredLightingEnabled).to.equal(true);
        expect(app.renderer.worldClustersAllocator).to.not.equal(null);
        expect(app.renderer.lightTextureAtlas).to.not.equal(null);

        // clustered lights are evaluated, their shadows are not, as their chunks are not installed
        const options = clusteredOptions();
        expect(options.clusteredLightingEnabled).to.equal(true);
        expect(options.clusteredLightingShadowsEnabled).to.equal(false);
    });

    it('omni and spot lights without featureClusteredLights are not rendered on WebGPU', function () {
        app = createMinimalApp({ features: [featureLightsBasic] });
        app.graphicsDevice.isWebGPU = true;
        const warn = sinon.stub(Debug, 'warnOnce');

        const omni = new Entity('omni', app);
        omni.addComponent('light', { type: 'omni' });
        app.root.addChild(omni);
        app.renderer.collectLights(app.scene.layers);

        expect(app.renderer.localLights).to.deep.equal([]);
        expect(warn.calledWithMatch('need featureClusteredLights')).to.equal(true);
    });

    it('the setter of clustered lighting is removed', function () {
        app = createMinimalApp({ features: [featureLightsBasic] });
        const removed = sinon.stub(Debug, 'removed');

        app.scene.clusteredLightingEnabled = true;

        expect(app.scene.clusteredLightingEnabled).to.equal(false);
        expect(removed.calledOnce).to.equal(true);
    });

    it('featureLights brings every light feature but area lights, and the light component system once', function () {
        app = createMinimalApp({ features: [featureLights, featureLightsBasic] });

        expect(app.systems.light).to.be.an.instanceof(LightComponentSystem);
        expect([...app.graphicsDevice.featureNames]).to.include.members([
            'lights', 'lights-all', 'lightsBasic-all', 'directionalShadows-webgpu', 'localShadows-webgl',
            'clusteredLights-webgl', 'clusteredLights-webgpu'
        ]);
        expect(app.scene.clusteredLightingEnabled).to.equal(true);
        expect(clusteredOptions().clusteredLightingShadowsEnabled).to.equal(true);

        // area lights, with their large lookup tables, are a feature of their own
        expect(hasFeature(app.graphicsDevice, FEATURE_AREA_LIGHTS)).to.equal(false);
        expect(chunks(SHADERLANGUAGE_GLSL).has('ltcPS')).to.equal(false);
    });

    // featureAreaLights on its own brings the lights it builds on, as featureLightsBasic does:
    // lights of every type and shape, without shadows or clustered lighting
    it('featureAreaLights on its own renders punctual and area lights, without shadows or clustering', function () {
        app = createMinimalApp({ features: [featureAreaLights, featureRender] });
        const error = sinon.stub(console, 'error');

        expect(app.systems.light).to.be.an.instanceof(LightComponentSystem);
        expect(app.scene.clusteredLightingEnabled).to.equal(false);

        const camera = new Entity('camera', app);
        camera.addComponent('camera');
        app.root.addChild(camera);

        const box = new Entity('box', app);
        box.addComponent('render', { type: 'box' });
        app.root.addChild(box);

        const lights = [
            { type: 'directional' },
            { type: 'directional', shape: LIGHTSHAPE_DISK },
            { type: 'omni', shape: LIGHTSHAPE_SPHERE },
            { type: 'spot', shape: LIGHTSHAPE_RECT }
        ];
        const asserts = failedAsserts(() => {
            for (const data of lights) {
                const light = new Entity('light', app);
                light.addComponent('light', data);
                app.root.addChild(light);
            }
            app.render();
        });

        expect(asserts).to.deep.equal([]);
        expect(error.getCalls().map(call => String(call.args[0])), 'console errors').to.deep.equal([]);

        // the omni and spot lights, which WebGPU renders only with clustered lighting
        expect(app.renderer.localLights).to.have.lengthOf(app.graphicsDevice.isWebGPU ? 0 : 2);
    });

    it('area lights of omni and spot lights without featureClusteredLights are not rendered on WebGPU', function () {
        app = createMinimalApp({ features: [featureAreaLights] });
        app.graphicsDevice.isWebGPU = true;
        const warn = sinon.stub(Debug, 'warnOnce');

        const omni = new Entity('omni', app);
        omni.addComponent('light', { type: 'omni', shape: LIGHTSHAPE_SPHERE });
        app.root.addChild(omni);
        app.renderer.collectLights(app.scene.layers);

        expect(app.renderer.localLights).to.deep.equal([]);
        expect(warn.calledWithMatch('need featureClusteredLights')).to.equal(true);
    });

    it('the feature of a device brings the light chunks of its language only', function () {
        app = createMinimalApp({ features: [featureLightsWebgl] });

        expect(chunks(SHADERLANGUAGE_GLSL).has('lightDiffuseLambertPS')).to.equal(true);
        expect(chunks(SHADERLANGUAGE_WGSL).has('lightDiffuseLambertPS')).to.equal(false);
        expect(app.systems.light).to.be.an.instanceof(LightComponentSystem);
    });
});
