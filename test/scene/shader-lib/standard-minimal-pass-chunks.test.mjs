import { expect } from 'chai';

import {
    SEMANTIC_NORMAL, SEMANTIC_POSITION, TYPE_FLOAT32
} from '../../../src/platform/graphics/constants.js';
import { VertexFormat } from '../../../src/platform/graphics/vertex-format.js';
import { CameraShaderParams } from '../../../src/scene/camera-shader-params.js';
import {
    LIGHTTYPE_DIRECTIONAL, SHADER_FORWARD, SHADER_PICK, SHADER_PREPASS, SHADOW_PCF3_32F
} from '../../../src/scene/constants.js';
import { StandardMaterial } from '../../../src/scene/materials/standard-material.js';
import { ShaderPass } from '../../../src/scene/shader-pass.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

// Minimal passes (depth prepass, shadow, pick) do not run the forward shading chunks, so
// forward-only chunk overrides such as diffusePS should not split shader variants in those passes,
// while overrides affecting vertex position or fragment coverage must stay distinct.
describe('Standard material shader chunks in the minimal passes', function () {

    let app;
    let shadowPass;

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
        app.scene.clusteredLightingEnabled = false;

        // allocated as by the ShadowRenderer for a directional light
        shadowPass = ShaderPass.get(app.graphicsDevice).allocate('ShadowPass_0_0', {
            isShadow: true,
            lightType: LIGHTTYPE_DIRECTIONAL,
            shadowType: SHADOW_PCF3_32F
        }).index;
    });

    afterEach(function () {
        app.destroy();
        app = null;
        jsdomTeardown();
    });

    const createMaterial = (setup) => {
        const material = new StandardMaterial();
        setup?.(material);
        material.update();
        return material;
    };

    /**
     * @param {StandardMaterial} material - The material.
     * @param {number} pass - The shader pass.
     * @returns {import('../../../src/platform/graphics/shader.js').Shader} The shader variant.
     */
    const getShader = (material, pass) => {
        const device = app.graphicsDevice;
        return material.getShaderVariant({
            device,
            scene: app.scene,
            objDefs: 0,
            pass,
            cameraShaderParams: new CameraShaderParams(),
            vertexFormat: new VertexFormat(device, [
                { semantic: SEMANTIC_POSITION, components: 3, type: TYPE_FLOAT32 },
                { semantic: SEMANTIC_NORMAL, components: 3, type: TYPE_FLOAT32 }
            ])
        });
    };

    it('shares depth, shadow and pick shaders when only a forward-only chunk is overridden', function () {
        const plain = createMaterial();
        const red = createMaterial((m) => {
            m.shaderChunksVersion = '2.8';
            m.getShaderChunks().set('diffusePS', 'void getAlbedo() { dAlbedo = vec3(1.0, 0.0, 0.0); }');
        });

        expect(getShader(red, SHADER_PREPASS)).to.equal(getShader(plain, SHADER_PREPASS));
        expect(getShader(red, shadowPass)).to.equal(getShader(plain, shadowPass));
        expect(getShader(red, SHADER_PICK)).to.equal(getShader(plain, SHADER_PICK));
        expect(getShader(red, SHADER_FORWARD)).to.not.equal(getShader(plain, SHADER_FORWARD));
    });

    it('keeps distinct depth and shadow shaders for vertex chunk overrides', function () {
        const windChunk = 'dPositionW.x += 0.1;';
        const plain = createMaterial();
        const wind = createMaterial((m) => {
            m.getShaderChunks().set('litUserMainEndVS', windChunk);
        });
        const windRed = createMaterial((m) => {
            m.getShaderChunks().set('litUserMainEndVS', windChunk);
            m.getShaderChunks().set('diffusePS', 'void getAlbedo() { dAlbedo = vec3(1.0, 0.0, 0.0); }');
        });

        expect(getShader(wind, SHADER_PREPASS)).to.not.equal(getShader(plain, SHADER_PREPASS));
        expect(getShader(wind, shadowPass)).to.not.equal(getShader(plain, shadowPass));
        expect(getShader(windRed, SHADER_PREPASS)).to.equal(getShader(wind, SHADER_PREPASS));
        expect(getShader(windRed, shadowPass)).to.equal(getShader(wind, shadowPass));
        expect(getShader(windRed, SHADER_FORWARD)).to.not.equal(getShader(wind, SHADER_FORWARD));
    });

    it('keeps distinct depth and shadow shaders for fragment coverage changes', function () {
        const opaque = createMaterial();
        const cutout = createMaterial((m) => {
            m.alphaTest = 0.5;
        });
        const cutoutRed = createMaterial((m) => {
            m.alphaTest = 0.5;
            m.getShaderChunks().set('diffusePS', 'void getAlbedo() { dAlbedo = vec3(1.0, 0.0, 0.0); }');
        });
        const customAlphaTest = createMaterial((m) => {
            m.alphaTest = 0.5;
            m.getShaderChunks().set('alphaTestPS', 'void alphaTest(float a) { if (a <= 0.25) discard; }');
        });
        const customOpacity = createMaterial((m) => {
            m.shaderChunksVersion = '2.8';
            m.getShaderChunks().set('opacityPS', 'void getOpacity() { dAlpha = 0.5; if (vPositionW.y < 0.0) discard; }');
        });

        expect(getShader(cutout, SHADER_PREPASS)).to.not.equal(getShader(opaque, SHADER_PREPASS));
        expect(getShader(cutout, shadowPass)).to.not.equal(getShader(opaque, shadowPass));

        expect(getShader(cutoutRed, SHADER_PREPASS)).to.equal(getShader(cutout, SHADER_PREPASS));
        expect(getShader(cutoutRed, shadowPass)).to.equal(getShader(cutout, shadowPass));
        expect(getShader(cutoutRed, SHADER_FORWARD)).to.not.equal(getShader(cutout, SHADER_FORWARD));

        expect(getShader(customAlphaTest, SHADER_PREPASS)).to.not.equal(getShader(cutout, SHADER_PREPASS));
        expect(getShader(customAlphaTest, shadowPass)).to.not.equal(getShader(cutout, shadowPass));

        expect(getShader(customOpacity, SHADER_PREPASS)).to.not.equal(getShader(opaque, SHADER_PREPASS));
        expect(getShader(customOpacity, shadowPass)).to.not.equal(getShader(opaque, shadowPass));
    });

    it('retains custom helper chunks included by minimal-pass overrides', function () {
        const plain = createMaterial();
        const wind = createMaterial((m) => {
            const chunks = m.getShaderChunks();
            chunks.set('windHelperVS', 'float getWindOffset() { return 0.1; }');
            chunks.set('litUserCodeVS', '#include "windHelperVS"');
            chunks.set('litUserMainEndVS', 'dPositionW.x += getWindOffset();');
            chunks.set('diffusePS', 'void getAlbedo() { dAlbedo = vec3(1.0, 0.0, 0.0); }');
        });

        const prepassShader = getShader(wind, SHADER_PREPASS);
        const shadowShader = getShader(wind, shadowPass);

        expect(prepassShader.failed).to.equal(false);
        expect(shadowShader.failed).to.equal(false);
        expect(prepassShader.definition.vshader).to.contain('getWindOffset');
        expect(shadowShader.definition.vshader).to.contain('getWindOffset');
        expect(prepassShader).to.not.equal(getShader(plain, SHADER_PREPASS));
        expect(shadowShader).to.not.equal(getShader(plain, shadowPass));
    });
});
