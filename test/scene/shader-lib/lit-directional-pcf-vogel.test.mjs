import { expect } from 'chai';
import sinon from 'sinon';

import { Preprocessor } from '../../../src/core/preprocessor.js';
import { Entity } from '../../../src/framework/entity.js';
import {
    DITHER_BAYER8, SHADOW_PCF3_16F, SHADOW_PCF3_32F, SHADOW_PCF5_32F, SHADOW_PCF_VOGEL_16F, SHADOW_PCF_VOGEL_32F
} from '../../../src/scene/constants.js';
import { StandardMaterial } from '../../../src/scene/materials/standard-material.js';
import shadowPCFVogelGLSL from '../../../src/scene/shader-lib/glsl/chunks/lit/frag/lighting/shadowPCFVogel.js';
import opacityDitherGLSL from '../../../src/scene/shader-lib/glsl/chunks/standard/frag/opacity-dither.js';
import shadowPCFVogelWGSL from '../../../src/scene/shader-lib/wgsl/chunks/lit/frag/lighting/shadowPCFVogel.js';
import opacityDitherWGSL from '../../../src/scene/shader-lib/wgsl/chunks/standard/frag/opacity-dither.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

describe('PCF Vogel shadows', function () {

    let app;
    let consoleError;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
        consoleError = sinon.spy(console, 'error');

        const camera = new Entity('camera');
        camera.addComponent('camera');
        camera.setPosition(0, 0, 8);
        app.root.addChild(camera);
    });

    afterEach(function () {
        sinon.restore();
        app.destroy();
        jsdomTeardown();
    });

    const createLight = (type, shadowType = SHADOW_PCF_VOGEL_32F) => {
        const entity = new Entity('light');
        entity.addComponent('light', { type, castShadows: true, shadowType });
        app.root.addChild(entity);
        return entity.light;
    };

    // the fragment shader of the forward pass of a box rendered with the given material
    const forwardShader = (material = new StandardMaterial()) => {
        material.update();
        const box = new Entity('box');
        box.addComponent('render', { type: 'box', material });
        app.root.addChild(box);
        app.render();

        const meshInstance = box.render.meshInstances[0];
        const shaders = Array.from(meshInstance._shaderCache.values(), entry => entry.shader);
        const shader = shaders.find(s => s.definition.fshader.includes('combineColor'));
        expect(shader).to.exist;
        expect(shader.failed).to.equal(false);
        expect(consoleError.called, consoleError.args.join('\n')).to.equal(false);
        return shader.definition.fshader;
    };

    describe('Light', function () {

        it('keeps the PCF Vogel shadow types of a directional light', function () {
            for (const shadowType of [SHADOW_PCF_VOGEL_32F, SHADOW_PCF_VOGEL_16F]) {
                const light = createLight('directional', shadowType);
                expect(light.shadowType).to.equal(shadowType);
                expect(light.light._isPcfVogel).to.equal(true);
                expect(light.light._isPcf).to.equal(true);
            }
        });

        it('falls back to PCF3 for omni and spot lights', function () {
            for (const type of ['omni', 'spot']) {
                expect(createLight(type, SHADOW_PCF_VOGEL_32F).shadowType).to.equal(SHADOW_PCF3_32F);
                expect(createLight(type, SHADOW_PCF_VOGEL_16F).shadowType).to.equal(SHADOW_PCF3_16F);
                expect(createLight(type).light._isPcfVogel).to.equal(false);
            }
        });

        it('clears the PCF Vogel flag for other shadow types', function () {
            const light = createLight('directional');
            light.shadowType = SHADOW_PCF5_32F;
            expect(light.light._isPcfVogel).to.equal(false);
        });

        it('passes the sample count, capped to 64, and the radius to the shader', function () {
            const light = createLight('directional');
            light.shadowSamples = 12;
            light.shadowFilterRadius = 3.5;
            expect(Array.from(light.light.getShadowFilterParams())).to.deep.equal([12, 3.5]);

            light.shadowSamples = 200;
            expect(light.light.getShadowFilterParams()[0]).to.equal(64);

            light.shadowSamples = 0;
            expect(light.light.getShadowFilterParams()[0]).to.equal(1);

            light.shadowFilterRadius = -1;
            expect(light.shadowFilterRadius).to.equal(0);
        });

        it('defaults the filter radius to 3, and clones it', function () {
            const light = createLight('directional');
            expect(light.shadowFilterRadius).to.equal(3);

            light.shadowFilterRadius = 5;
            expect(light.light.clone().shadowFilterRadius).to.equal(5);

            const clone = light.entity.clone();
            expect(clone.light.shadowFilterRadius).to.equal(5);
        });

        it('scales the biases with the radius of the filter', function () {
            const light = createLight('directional').light;
            light.shadowFilterRadius = 2;
            expect(light.getShadowKernelRadius(SHADOW_PCF_VOGEL_32F)).to.equal(2.5);
            const slope = light.getShadowDepthBiasSlope(SHADOW_PCF_VOGEL_32F);

            light.shadowFilterRadius = 4.5;
            expect(light.getShadowKernelRadius(SHADOW_PCF_VOGEL_32F)).to.equal(5);
            expect(light.getShadowDepthBiasSlope(SHADOW_PCF_VOGEL_32F)).to.be.closeTo(2 * slope, 1e-9);

            // never below the single bilinear comparison
            light.shadowFilterRadius = 0;
            expect(light.getShadowKernelRadius(SHADOW_PCF_VOGEL_32F)).to.equal(1);
        });
    });

    describe('Jitter uniform', function () {

        // the chunks both declare the jitter, which a shader including both declares once
        const languages = [
            ['GLSL', shadowPCFVogelGLSL, opacityDitherGLSL, /uniform\s+vec4\s+blueNoiseJitter\s*;/g],
            ['WGSL', shadowPCFVogelWGSL, opacityDitherWGSL, /uniform\s+blueNoiseJitter\s*:/g]
        ];

        for (const [language, shadowChunk, ditherChunk, declaration] of languages) {
            it(`is declared once by the shadow and the opacity dither chunks, in ${language}`, function () {
                const includes = new Map([['bayerPS', '']]);
                const source = Preprocessor.run(`#define STD_OPACITY_DITHER BAYER8\n${shadowChunk}\n${ditherChunk}`, includes);
                expect(source.match(declaration)).to.have.lengthOf(1);
            });
        }
    });

    describe('Lit shader', function () {

        it('samples the shadow of a directional light with the filter parameters', function () {
            createLight('directional');
            const source = forwardShader();
            expect(source).to.match(/getShadowPCFVogel\([^;]*shadowFilterParams/);
        });

        it('compiles a material that dithers its opacity too', function () {
            createLight('directional');
            const material = new StandardMaterial();
            material.opacity = 0.5;
            material.opacityDither = DITHER_BAYER8;
            expect(forwardShader(material)).to.contain('opacityDither');
        });
    });
});
