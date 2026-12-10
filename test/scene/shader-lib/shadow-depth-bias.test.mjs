import { expect } from 'chai';

import { Preprocessor } from '../../../src/core/preprocessor.js';
import { Entity } from '../../../src/framework/entity.js';
import { DepthState } from '../../../src/platform/graphics/depth-state.js';
import {
    SHADOW_PCF1_32F, SHADOW_PCF3_32F, SHADOW_PCF5_32F, SHADOW_PCSS_32F, SHADOW_VSM_16F
} from '../../../src/scene/constants.js';
import shadowCasterGLSL from '../../../src/scene/shader-lib/glsl/chunks/common/frag/shadow-caster.js';
import gsplatGLSL from '../../../src/scene/shader-lib/glsl/chunks/gsplat/frag/gsplat.js';
import litShadowMainGLSL from '../../../src/scene/shader-lib/glsl/chunks/lit/frag/pass-shadow/litShadowMain.js';
import shadowCasterWGSL from '../../../src/scene/shader-lib/wgsl/chunks/common/frag/shadow-caster.js';
import gsplatWGSL from '../../../src/scene/shader-lib/wgsl/chunks/gsplat/frag/gsplat.js';
import litShadowMainWGSL from '../../../src/scene/shader-lib/wgsl/chunks/lit/frag/pass-shadow/litShadowMain.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

// Shadows sampled by depth comparison of the rasterized depth use the hardware depth bias. The
// shadows writing their own depth - PCSS and the distance of omni lights - apply the same bias in
// the shader instead, both in the lit shadow pass and in the shadow caster chunk of custom shaders.
describe('Shadow depth bias', function () {

    // the chunks the tested chunks include, which do not affect the depth bias
    const includes = new Map(['linearizeDepthPS', 'litUserMainStartPS', 'litUserMainEndPS', 'shadowEVSMExponentPS'].map(name => [name, '']));
    const run = source => Preprocessor.run(source, includes);

    const languages = [
        ['GLSL', shadowCasterGLSL, litShadowMainGLSL, gsplatGLSL, 'dFdx(depth)'],
        ['WGSL', shadowCasterWGSL, litShadowMainWGSL, gsplatWGSL, 'dpdx(depth)']
    ];

    for (const [language, shadowCaster, litShadowMain, gsplat, derivative] of languages) {

        describe(`shadow caster chunk, in ${language}`, function () {

            it('applies the slope-scaled and the constant depth bias to PCSS shadows', function () {
                const source = run(`#define SHADOW_TYPE PCSS_32F\n${shadowCaster}`);
                expect(source).to.contain('shadow_depthBias');
                expect(source).to.contain(derivative);
            });

            it('applies only the constant depth bias with SHADOW_CASTER_NO_SLOPE_BIAS', function () {
                const source = run(`#define SHADOW_TYPE PCSS_32F\n#define SHADOW_CASTER_NO_SLOPE_BIAS\n${shadowCaster}`);
                expect(source).to.contain('shadow_depthBias');
                expect(source).not.to.contain(derivative);
            });

            for (const type of ['PCF3_32F', 'VSM_16F']) {
                it(`applies no depth bias to ${type} shadows`, function () {
                    const source = run(`#define SHADOW_TYPE ${type}\n${shadowCaster}`);
                    expect(source).not.to.contain('shadow_depthBias');
                });
            }

            it('is included by splats without the slope-scaled depth bias', function () {
                expect(gsplat).to.match(/#define SHADOW_CASTER_NO_SLOPE_BIAS\s+#include "shadowCasterPS"/);
            });
        });

        describe(`lit shadow pass, in ${language}`, function () {

            const cases = [
                ['PCSS shadows of a directional light', '#define PERSPECTIVE_DEPTH\n#define LIGHT_TYPE DIRECTIONAL\n#define SHADOW_TYPE PCSS_32F', true],
                ['PCF shadows of an omni light', '#define LIGHT_TYPE OMNI\n#define SHADOW_TYPE PCF3_32F', true],
                ['PCF shadows of a spot light', '#define PERSPECTIVE_DEPTH\n#define LIGHT_TYPE SPOT\n#define SHADOW_TYPE PCF3_32F', false],
                ['VSM shadows of a spot light', '#define LIGHT_TYPE SPOT\n#define SHADOW_TYPE VSM_16F', false]
            ];

            for (const [name, defines, biased] of cases) {
                it(`${biased ? 'applies' : 'does not apply'} the depth bias for ${name}`, function () {
                    const source = run(`${defines}\n${litShadowMain}`);
                    expect(source.includes('shadow_depthBias')).to.equal(biased);
                    expect(source.includes(derivative)).to.equal(biased);
                });
            }
        });
    }

    describe('Light', function () {

        let app;

        beforeEach(function () {
            jsdomSetup();
            app = createApp();
        });

        afterEach(function () {
            app.destroy();
            jsdomTeardown();
        });

        const createLight = (type, shadowDepthBias = 0.5) => {
            const entity = new Entity();
            entity.addComponent('light', { type, castShadows: true, shadowDepthBias });
            app.root.addChild(entity);
            return entity.light.light;
        };

        it('uses the hardware depth bias for PCF shadows of directional and spot lights', function () {
            for (const type of ['directional', 'spot']) {
                const light = createLight(type);
                const depthState = new DepthState();
                light.setupShadowDepthBias(depthState, SHADOW_PCF3_32F);
                expect(Number.isInteger(depthState.depthBias)).to.equal(true);
                expect(depthState.depthBias).to.be.greaterThan(0);
                expect(depthState.depthBiasSlope).to.equal(light.getShadowDepthBiasSlope(SHADOW_PCF3_32F));

                const shaderBias = [1, 1];
                light.getShadowShaderDepthBias(SHADOW_PCF3_32F, shaderBias);
                expect(shaderBias).to.deep.equal([0, 0]);
            }
        });

        it('uses the shader depth bias for omni lights and PCSS shadows', function () {
            const cases = [['omni', SHADOW_PCF3_32F], ['directional', SHADOW_PCSS_32F], ['spot', SHADOW_PCSS_32F]];
            for (const [type, shadowType] of cases) {
                const light = createLight(type);
                const depthState = new DepthState();
                light.setupShadowDepthBias(depthState, shadowType);
                expect(depthState.depthBias).to.equal(0);
                expect(depthState.depthBiasSlope).to.equal(0);

                const shaderBias = [0, 0];
                light.getShadowShaderDepthBias(shadowType, shaderBias);
                expect(shaderBias[0]).to.equal(light.getShadowDepthBiasSlope(shadowType));
                expect(shaderBias[1]).to.be.greaterThan(0);
            }
        });

        it('applies no depth bias to VSM shadows', function () {
            const light = createLight('directional');
            const depthState = new DepthState();
            light.setupShadowDepthBias(depthState, SHADOW_VSM_16F);
            expect(depthState.depthBias).to.equal(0);
            expect(depthState.depthBiasSlope).to.equal(0);

            const shaderBias = [1, 1];
            light.getShadowShaderDepthBias(SHADOW_VSM_16F, shaderBias);
            expect(shaderBias).to.deep.equal([0, 0]);
        });

        it('scales the slope-scaled depth bias with the bias and the filter size of the shadow type', function () {
            const light = createLight('directional', 0.25);
            const pcf1 = light.getShadowDepthBiasSlope(SHADOW_PCF1_32F);
            const pcf3 = light.getShadowDepthBiasSlope(SHADOW_PCF3_32F);
            const pcf5 = light.getShadowDepthBiasSlope(SHADOW_PCF5_32F);
            expect(pcf1).to.be.greaterThan(0);
            expect(pcf3).to.be.greaterThan(pcf1);
            expect(pcf5).to.be.greaterThan(pcf3);

            light.shadowDepthBias = 0.5;
            expect(light.getShadowDepthBiasSlope(SHADOW_PCF1_32F)).to.be.closeTo(2 * pcf1, 1e-9);

            light.shadowDepthBias = 0;
            expect(light.getShadowDepthBiasSlope(SHADOW_PCF5_32F)).to.equal(0);
        });
    });
});
