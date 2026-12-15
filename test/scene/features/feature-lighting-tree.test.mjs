import { expect } from 'chai';

import { featureAreaLights } from '../../../src/framework/features/feature-area-lights.js';
import { featureDirectionalPcf } from '../../../src/framework/features/feature-directional-pcf.js';
import { featureDirectionalPcss } from '../../../src/framework/features/feature-directional-pcss.js';
import { featureDirectionalShadows } from '../../../src/framework/features/feature-directional-shadows.js';
import { featureDirectionalVsm } from '../../../src/framework/features/feature-directional-vsm.js';
import { featureLocalShadows } from '../../../src/framework/features/feature-local-shadows.js';
import { localShadowsPlatform as localShadowsWebgl } from '../../../src/framework/features/platform/local-shadows-webgl.js';
import { localShadowsPlatform as localShadowsWebgpu } from '../../../src/framework/features/platform/local-shadows-webgpu.js';
import { SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL } from '../../../src/platform/graphics/constants.js';
import {
    FEATURE_AREA_LIGHTS, FEATURE_DIRECTIONAL_PCSS, FEATURE_DIRECTIONAL_SHADOWS, FEATURE_DIRECTIONAL_VSM, FEATURE_LIGHTS,
    FEATURE_LOCAL_SHADOWS, FEATURE_VSM, hasFeature
} from '../../../src/scene/features/constants.js';
import { installFeatures } from '../../../src/scene/features/install-features.js';
import { Renderer } from '../../../src/scene/renderer/renderer.js';
import { ShadowRendererDirectional } from '../../../src/scene/renderer/shadow-renderer-directional.js';
import { ShadowVsmBlur } from '../../../src/scene/renderer/shadow-vsm-blur.js';
import { Scene } from '../../../src/scene/scene.js';
import { ShaderChunks } from '../../../src/scene/shader-lib/shader-chunks.js';
import { createGraphicsDevice } from '../../device.mjs';

// the public lighting features, whose shader chunks follow the platform package condition, both
// languages without one as in these tests, and the debug names they install
describe('Lighting features', function () {
    let device;
    let scene;
    let renderer;

    const install = features => installFeatures({ graphicsDevice: device, renderer }, features);
    const names = () => [...device.featureNames];

    beforeEach(function () {
        device = createGraphicsDevice({ width: 1, height: 1 });
        scene = new Scene(device);
        renderer = new Renderer(device, scene);
    });

    afterEach(function () {
        renderer.destroy();
        scene.destroy();
        device.destroy();
    });

    it('directional shadows bring the PCF, PCSS and VSM shadow types', function () {
        install([featureDirectionalShadows]);

        expect(hasFeature(device, FEATURE_DIRECTIONAL_SHADOWS)).to.equal(true);
        expect(hasFeature(device, FEATURE_DIRECTIONAL_PCSS)).to.equal(true);
        expect(names()).to.include.members([
            'directionalPcf-all', FEATURE_DIRECTIONAL_PCSS, FEATURE_DIRECTIONAL_VSM, 'directionalShadows-all'
        ]);
        expect(renderer._shadowRendererDirectional).to.be.an.instanceof(ShadowRendererDirectional);
    });

    it('directional PCF brings the directional shadow rendering, without PCSS', function () {
        install([featureDirectionalPcf]);

        expect(hasFeature(device, FEATURE_DIRECTIONAL_SHADOWS)).to.equal(true);
        expect(hasFeature(device, FEATURE_DIRECTIONAL_PCSS)).to.equal(false);
        expect(renderer._shadowRendererDirectional).to.be.an.instanceof(ShadowRendererDirectional);
        expect(ShaderChunks.get(device, SHADERLANGUAGE_GLSL).has('shadowSoftPS')).to.equal(false);
        expect(ShaderChunks.get(device, SHADERLANGUAGE_GLSL).has('shadowEVSMPS')).to.equal(false);
        expect(renderer.shadowRenderer.vsmBlur).to.equal(null);
    });

    it('directional VSM brings the VSM chunks and blur, without PCSS', function () {
        install([featureDirectionalVsm]);

        expect(hasFeature(device, FEATURE_DIRECTIONAL_VSM)).to.equal(true);
        expect(hasFeature(device, FEATURE_VSM)).to.equal(true);
        expect(hasFeature(device, FEATURE_DIRECTIONAL_PCSS)).to.equal(false);
        expect(renderer._shadowRendererDirectional).to.be.an.instanceof(ShadowRendererDirectional);
        expect(renderer.shadowRenderer.vsmBlur).to.be.an.instanceof(ShadowVsmBlur);
        expect(ShaderChunks.get(device, SHADERLANGUAGE_GLSL).has('blurVSMPS')).to.equal(true);
        expect(ShaderChunks.get(device, SHADERLANGUAGE_WGSL).has('shadowEVSMPS')).to.equal(true);
    });

    // '#features/local-shadows' resolves to the part of the platform package condition, and to the
    // part of WebGL without one
    it('the platform part of local shadows brings the VSM of spot lights on WebGL only, which only non-clustered lighting supports', function () {
        install([localShadowsWebgpu]);
        expect(hasFeature(device, FEATURE_VSM)).to.equal(false);

        install([localShadowsWebgl]);
        expect(hasFeature(device, FEATURE_VSM)).to.equal(true);
        expect(ShaderChunks.get(device, SHADERLANGUAGE_GLSL).has('shadowEVSMPS')).to.equal(true);
    });

    it('local shadows bring the VSM of spot lights without a package condition', function () {
        install([featureLocalShadows]);
        expect(hasFeature(device, FEATURE_VSM)).to.equal(true);
        expect(renderer.shadowRenderer.vsmBlur).to.be.an.instanceof(ShadowVsmBlur);
    });

    it('directional PCSS brings the directional shadow rendering, without the directional shadows feature', function () {
        install([featureDirectionalPcss]);

        expect(hasFeature(device, FEATURE_DIRECTIONAL_PCSS)).to.equal(true);
        expect(hasFeature(device, FEATURE_DIRECTIONAL_SHADOWS)).to.equal(true);
        expect(renderer._shadowRendererDirectional).to.be.an.instanceof(ShadowRendererDirectional);
        expect(device.features.has(featureDirectionalShadows)).to.equal(false);
        expect(device.features.has(featureDirectionalPcf)).to.equal(false);
    });

    it('directional PCSS brings the PCF3 chunks it falls back to, for both languages', function () {
        install([featureDirectionalPcss]);

        // a light defaults to PCF3 shadows, and PCSS falls back to PCF3 on a device without
        // renderable and filterable float textures
        expect(ShaderChunks.get(device, SHADERLANGUAGE_GLSL).has('shadowPCF3PS')).to.equal(true);
        expect(ShaderChunks.get(device, SHADERLANGUAGE_WGSL).has('shadowPCF3PS')).to.equal(true);
    });

    it('every lighting feature brings the lights it builds on', function () {
        const leaves = { featureDirectionalPcf, featureDirectionalPcss, featureDirectionalVsm, featureLocalShadows, featureAreaLights };
        for (const [name, feature] of Object.entries(leaves)) {
            const leafDevice = createGraphicsDevice({ width: 1, height: 1 });
            const leafScene = new Scene(leafDevice);
            const leafRenderer = new Renderer(leafDevice, leafScene);
            installFeatures({ graphicsDevice: leafDevice, renderer: leafRenderer }, [feature]);

            expect(hasFeature(leafDevice, FEATURE_LIGHTS), name).to.equal(true);
            expect(ShaderChunks.get(leafDevice, SHADERLANGUAGE_GLSL).has('lightDiffuseLambertPS'), name).to.equal(true);

            leafRenderer.destroy();
            leafScene.destroy();
            leafDevice.destroy();
        }
    });

    it('local shadows and area lights install the chunks of both languages without a package condition', function () {
        install([featureLocalShadows, featureAreaLights]);

        expect(hasFeature(device, FEATURE_LOCAL_SHADOWS)).to.equal(true);
        expect(hasFeature(device, FEATURE_AREA_LIGHTS)).to.equal(true);
        expect(names()).to.include.members([FEATURE_LOCAL_SHADOWS, 'localShadows-webgl', FEATURE_AREA_LIGHTS]);
        for (const language of [SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL]) {
            expect(ShaderChunks.get(device, language).has('shadowEVSMPS'), language).to.equal(true);
        }
    });
});
