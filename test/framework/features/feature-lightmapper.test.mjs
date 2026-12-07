import { expect } from 'chai';
import sinon from 'sinon';

import { Debug } from '../../../src/core/debug.js';
import { AppBase } from '../../../src/framework/app-base.js';
import { AppOptions } from '../../../src/framework/app-options.js';
import { LightComponentSystem } from '../../../src/framework/components/light/system.js';
import { Entity } from '../../../src/framework/entity.js';
import { featureLightmapper, featureLightmapperWebgl } from '../../../src/framework/features/feature-lightmapper.js';
import { featureLightsBasic } from '../../../src/framework/features/feature-lights-basic.js';
import { featureLights } from '../../../src/framework/features/feature-lights.js';
import { BakeLightAmbient } from '../../../src/framework/lightmapper/bake-light-ambient.js';
import { BakeLightSimple } from '../../../src/framework/lightmapper/bake-light-simple.js';
import { BakeLight } from '../../../src/framework/lightmapper/bake-light.js';
import { Lightmapper } from '../../../src/framework/lightmapper/lightmapper.js';
import { SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL } from '../../../src/platform/graphics/constants.js';
import { LIGHTTYPE_DIRECTIONAL, LIGHTTYPE_OMNI } from '../../../src/scene/constants.js';
import { lightmapperChunksGLSL } from '../../../src/scene/shader-lib/glsl/collections/lightmapper-chunks-glsl.js';
import { shaderChunksGLSL } from '../../../src/scene/shader-lib/glsl/collections/shader-chunks-glsl.js';
import { ShaderChunks } from '../../../src/scene/shader-lib/shader-chunks.js';
import { lightmapperChunksWGSL } from '../../../src/scene/shader-lib/wgsl/collections/lightmapper-chunks-wgsl.js';
import { createGraphicsDevice } from '../../device.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('Lightmapper feature', function () {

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

    const chunks = language => ShaderChunks.get(app.graphicsDevice, language);

    it('keeps the lightmapper chunks out of the core collections, the same in both languages', function () {
        expect(Object.keys(lightmapperChunksWGSL.chunks)).to.have.members(Object.keys(lightmapperChunksGLSL.chunks));
        for (const name of Object.keys(lightmapperChunksGLSL.chunks)) {
            expect(shaderChunksGLSL, name).to.not.have.property(name);
        }
    });

    it('an application without it has no lightmapper', function () {
        app = createMinimalApp();

        expect(app.lightmapper).to.equal(null);
        expect(chunks(SHADERLANGUAGE_GLSL).has('bakeLmEndPS')).to.equal(false);
    });

    it('creates the lightmapper, with its chunks and the light component system', function () {
        app = createMinimalApp({ features: [featureLightmapper] });

        expect(app.lightmapper).to.be.an.instanceof(Lightmapper);
        expect(app.systems.light).to.be.an.instanceof(LightComponentSystem);
        expect(chunks(SHADERLANGUAGE_GLSL).has('bakeLmEndPS')).to.equal(true);
        expect(chunks(SHADERLANGUAGE_WGSL).has('dilatePS')).to.equal(true);
    });

    it('the feature of a device brings the chunks of its language only', function () {
        app = createMinimalApp({ features: [featureLightmapperWebgl] });

        expect(chunks(SHADERLANGUAGE_GLSL).has('bilateralDeNoisePS')).to.equal(true);
        expect(chunks(SHADERLANGUAGE_WGSL).has('bilateralDeNoisePS')).to.equal(false);
    });

    it('uses the shadow renderers of the light features installed after it', function () {
        app = createMinimalApp({ features: [featureLightmapper, featureLights] });

        expect(app.lightmapper.shadowRendererDirectional).to.equal(app.renderer._shadowRendererDirectional);
        expect(app.lightmapper.shadowRendererLocal).to.equal(app.renderer._shadowRendererLocal);
        expect(app.lightmapper.shadowRendererLocal).to.not.equal(null);
    });

    it('bakes the shadows of a light type only when its shadows feature is installed', function () {
        app = createMinimalApp({ features: [featureLightsBasic, featureLightmapper] });
        expect(BakeLight.canBakeShadows(app.scene, LIGHTTYPE_DIRECTIONAL)).to.equal(false);
        expect(BakeLight.canBakeShadows(app.scene, LIGHTTYPE_OMNI)).to.equal(false);
        app.destroy();

        app = createMinimalApp({ features: [featureLights, featureLightmapper] });
        expect(BakeLight.canBakeShadows(app.scene, LIGHTTYPE_DIRECTIONAL)).to.equal(true);
        expect(BakeLight.canBakeShadows(app.scene, LIGHTTYPE_OMNI)).to.equal(true);
    });

    it('bakes a bake-only light without its shadows when its shadows feature is not installed', function () {
        app = createMinimalApp({ features: [featureLightmapper] });
        const warn = sinon.stub(Debug, 'warnOnce');

        const entity = new Entity('light', app);
        entity.addComponent('light', { type: 'omni', bake: true, affectDynamic: false, affectLightmapped: false });
        app.root.addChild(entity);

        // set the stored flag directly, as the castShadows setter asserts the missing feature
        const light = entity.light.light;
        light._castShadows = true;

        const bakeLight = new BakeLightSimple(app.lightmapper, light);
        expect(light._castShadows).to.equal(false);
        expect(warn.calledWithMatch('without their shadows')).to.equal(true);

        bakeLight.restore();
        expect(light._castShadows).to.equal(true);
    });

    it('bakes the ambient light without occlusion when directional shadows are not installed', function () {
        app = createMinimalApp({ features: [featureLightmapper] });
        const warn = sinon.stub(Debug, 'warnOnce');

        const ambient = new BakeLightAmbient(app.lightmapper);

        expect(ambient.light.castShadows).to.equal(false);
        expect(warn.calledWithMatch('without its occlusion')).to.equal(true);
        ambient.light._node.destroy();
    });

    it('the lightmapper option is removed', function () {
        const removed = sinon.stub(Debug, 'removed');

        app = createMinimalApp({ lightmapper: Lightmapper });

        expect(app.lightmapper).to.equal(null);
        expect(removed.calledWithMatch('AppOptions#lightmapper is removed')).to.equal(true);
    });
});
