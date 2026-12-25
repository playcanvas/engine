import { expect } from 'chai';

import { Color } from '../../../src/core/math/color.js';
import { CameraFrame } from '../../../src/extras/render-passes/camera-frame.js';
import { Entity } from '../../../src/framework/entity.js';
import {
    CULLFACE_NONE, FILTER_NEAREST, PIXELFORMAT_RGBA16F, PIXELFORMAT_RGBA32F, SEMANTIC_POSITION
} from '../../../src/platform/graphics/constants.js';
import { RenderTarget } from '../../../src/platform/graphics/render-target.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { TONEMAP_LINEAR } from '../../../src/scene/constants.js';
import { ShaderMaterial } from '../../../src/scene/materials/shader-material.js';
import { createApp } from '../../app.mjs';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

// Dawn's null backend validates the API and compiles the shaders, but executes no GPU work, so what
// the shaders compute is only checked on a backend which runs them
const executesGpuWork = !!process.env.PC_WEBGPU_BACKEND && process.env.PC_WEBGPU_BACKEND !== 'null';

const WIDTH = 64;
const HEIGHT = 4;
const COLUMNS = 8;

// a screen filling quad of known linear HDR colors: uParams.x is the pattern, 0 for a column of each
// of the COLUMNS colors, 1 for an edge from the first to the second color at the middle of the
// screen, 2 for a ramp from the first color at its left to the second at its right, and uParams.y
// the screen width
const vertexGLSL = /* glsl */`
    attribute vec3 vertex_position;
    void main(void) {
        gl_Position = vec4(vertex_position.x * 2.0, vertex_position.z * 2.0, 0.5, 1.0);
    }
`;

const fragmentGLSL = /* glsl */`
    uniform vec4 uColors[8];
    uniform vec2 uParams;
    void main(void) {
        float x = gl_FragCoord.x / uParams.y;
        vec3 color;
        if (uParams.x > 1.5) {
            color = mix(uColors[0].rgb, uColors[1].rgb, x);
        } else if (uParams.x > 0.5) {
            color = x < 0.5 ? uColors[0].rgb : uColors[1].rgb;
        } else {
            color = uColors[min(int(x * 8.0), 7)].rgb;
        }
        gl_FragColor = vec4(color, 1.0);
    }
`;

const vertexWGSL = /* wgsl */`
    attribute vertex_position: vec3f;
    @vertex fn vertexMain(input: VertexInput) -> VertexOutput {
        var output: VertexOutput;
        output.position = vec4f(input.vertex_position.x * 2.0, input.vertex_position.z * 2.0, 0.5, 1.0);
        return output;
    }
`;

const fragmentWGSL = /* wgsl */`
    uniform uColors: array<vec4f, 8>;
    uniform uParams: vec2f;
    @fragment fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let x = pcPosition.x / uniform.uParams.y;
        var color: vec3f;
        if (uniform.uParams.x > 1.5) {
            color = mix(uniform.uColors[0].rgb, uniform.uColors[1].rgb, x);
        } else if (uniform.uParams.x > 0.5) {
            color = select(uniform.uColors[1].rgb, uniform.uColors[0].rgb, x < 0.5);
        } else {
            color = uniform.uColors[min(i32(x * 8.0), 7)].rgb;
        }
        output.color = vec4f(color, 1.0);
        return output;
    }
`;

const srgbToLinear = v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));

// expects the components of a color to match, within a relative tolerance
const expectColor = (actual, expected, tolerance = 2e-3) => {
    for (let i = 0; i < 3; i++) {
        expect(actual[i]).to.be.closeTo(expected[i], Math.abs(expected[i]) * tolerance + 1e-4);
    }
};

describe('Color effects of the composition', function () {

    /** @type {import('../../../src/framework/application.js').Application} */
    let app;

    /** @type {CameraFrame} */
    let cameraFrame;

    /** @type {Entity} */
    let camera;

    /** @type {ShaderMaterial} */
    let material;

    /** @type {Texture} */
    let output;

    /** @type {RenderTarget} */
    let renderTarget;

    const params = new Float32Array(2);
    const colorData = new Float32Array(COLUMNS * 4);

    beforeEach(function () {
        jsdomSetup();
        app = createApp();
        app.graphicsDevice.maxPixelRatio = 1;

        // the composition writes the display values, sRGB encoded, to a float target read back
        output = new Texture(app.graphicsDevice, {
            name: 'Output',
            width: WIDTH,
            height: HEIGHT,
            format: PIXELFORMAT_RGBA32F,
            mipmaps: false,
            minFilter: FILTER_NEAREST,
            magFilter: FILTER_NEAREST
        });
        renderTarget = new RenderTarget({ colorBuffer: output, depth: true });

        camera = new Entity('Camera');
        camera.addComponent('camera', { clearColor: new Color(0, 0, 0, 1), renderTarget });
        camera.setLocalPosition(0, 0, 5);
        app.root.addChild(camera);

        material = new ShaderMaterial({
            uniqueName: 'ColorEffectsPattern',
            vertexGLSL,
            fragmentGLSL,
            vertexWGSL,
            fragmentWGSL,
            attributes: { vertex_position: SEMANTIC_POSITION }
        });
        material.cull = CULLFACE_NONE;
        material.depthTest = false;
        material.depthWrite = false;
        material.update();

        const quad = new Entity('Quad');
        quad.addComponent('render', { type: 'plane', material });
        quad.render.meshInstances[0].cull = false;
        app.root.addChild(quad);

        // linear tone mapping, which displays the exposed color itself
        cameraFrame = new CameraFrame(app, camera.camera);
        cameraFrame.rendering.renderFormats = [PIXELFORMAT_RGBA16F];
        cameraFrame.rendering.toneMapping = TONEMAP_LINEAR;
        cameraFrame.update();
    });

    afterEach(function () {
        cameraFrame.destroy();
        material.destroy();
        renderTarget.destroy();
        output.destroy();
        app.destroy();
        jsdomTeardown();
    });

    // sets the exposure: a number for the exposure of the scene, or 'physical' for the exposure of
    // the physical camera with physical units, and returns it
    const setExposure = (exposure) => {
        app.scene.physicalUnits = exposure === 'physical';
        app.scene.exposure = exposure === 'physical' ? 1 : exposure;
        return exposure === 'physical' ? camera.camera.camera.getExposure() : exposure;
    };

    // renders the pattern of scene colors, and returns the linear display colors of the middle row,
    // or null when no GPU work is executed
    const render = async (pattern, sceneColors) => {
        params[0] = pattern;
        params[1] = WIDTH;
        colorData.fill(0);
        sceneColors.forEach((color, i) => colorData.set(color, i * 4));
        material.setParameter('uParams', params);
        material.setParameter('uColors[0]', colorData);
        cameraFrame.update();
        app.render();
        app.render();

        if (!executesGpuWork) {
            return null;
        }
        const pixels = await output.read(0, 0, WIDTH, HEIGHT, { renderTarget, immediate: true });
        const row = [];
        const offset = (HEIGHT >> 1) * WIDTH * 4;
        for (let x = 0; x < WIDTH; x++) {
            const i = offset + x * 4;
            row.push([srgbToLinear(pixels[i]), srgbToLinear(pixels[i + 1]), srgbToLinear(pixels[i + 2])]);
        }
        return row;
    };

    // the display colors of a column of each color, the colors given as displayed at the exposure
    const display = async (displayed, exposure) => {
        const scale = setExposure(exposure);
        const row = await render(0, displayed.map(color => color.map(v => v / scale)));
        return row && displayed.map((color, i) => row[(i + 0.5) * WIDTH / COLUMNS]);
    };

    // expects the display colors of a column of each color to match the expected ones
    const expectColors = (actual, expected) => {
        if (actual) {
            actual.forEach((color, i) => expectColor(color, expected[i]));
        }
    };

    const gray = v => [v, v, v];

    describe('GradingEffect and ColorEnhanceEffect', function () {

        it('leave the image unchanged at their defaults', async function () {
            cameraFrame.grading.enabled = true;
            cameraFrame.colorEnhance.enabled = true;
            const colors = [gray(0.05), gray(0.18), gray(4), [0.4, 0.2, 0.1]];
            expectColors(await display(colors, 1), colors);
        });
    });

    describe('GradingEffect', function () {

        [1, 8, 'physical'].forEach((exposure) => {
            it(`keeps middle gray with contrast, in log space around it, at exposure ${exposure}`, async function () {
                cameraFrame.grading.enabled = true;
                cameraFrame.grading.contrast = 1.2;
                const values = [0.05, 0.18, 0.5];
                const expected = values.map(v => gray(0.18 * Math.pow(v / 0.18, 1.2)));
                expectColors(await display(values.map(gray), exposure), expected);
            });
        });

        it('desaturates to the luminance, also of HDR colors', async function () {
            cameraFrame.grading.enabled = true;
            cameraFrame.grading.saturation = 0;
            const colors = [[1, 0, 0], [0, 1, 0], [0, 0, 1], gray(16)];
            expectColors(await display(colors, 1), [gray(0.2126), gray(0.7152), gray(0.0722), gray(16)]);
        });

        [1, 8].forEach((exposure) => {
            it(`saturates a color until its lowest channel reaches zero, keeping its hue and luminance, at exposure ${exposure}`, async function () {
                cameraFrame.grading.enabled = true;
                cameraFrame.grading.saturation = 2;

                // the saturation the lowest channel reaches zero at, below the 2 requested
                const color = [0.8, 0.4, 0.1];
                const luminance = 0.2126 * 0.8 + 0.7152 * 0.4 + 0.0722 * 0.1;
                const saturation = luminance / (luminance - 0.1);
                expectColors(await display([color], exposure), [color.map(c => luminance + (c - luminance) * saturation)]);
            });
        });

        [0, 2].forEach((saturation) => {
            it(`leaves neutral colors unchanged at saturation ${saturation}, also HDR ones`, async function () {
                cameraFrame.grading.enabled = true;
                cameraFrame.grading.saturation = saturation;
                const colors = [gray(0.5), gray(4), gray(16)];
                expectColors(await display(colors, 1), colors);
            });
        });
    });

    describe('ColorEnhanceEffect', function () {

        [-1, 1].forEach((vibrance) => {
            it(`leaves neutral colors unchanged at vibrance ${vibrance}`, async function () {
                cameraFrame.colorEnhance.enabled = true;
                cameraFrame.colorEnhance.vibrance = vibrance;
                const colors = [gray(0.02), gray(0.18), gray(2)];
                expectColors(await display(colors, 1), colors);
            });
        });

        const settings = [
            ['shadows', 2, gray(0.05)],
            ['highlights', -2, gray(0.5)],
            ['midtones', 1, gray(0.18)],
            ['vibrance', 1, [0.4, 0.2, 0.1]],
            ['dehaze', 0.5, gray(0.18)]
        ];
        settings.forEach(([name, value, color]) => {
            it(`gives the same result at any exposure, with the ${name} at ${value}`, async function () {
                cameraFrame.colorEnhance.enabled = true;
                cameraFrame.colorEnhance[name] = value;
                const atOne = await display([color], 1);
                const atEight = await display([color], 8);
                const physical = await display([color], 'physical');
                if (atOne) {
                    // the adjustment changes the color, the same way at every exposure
                    expect(Math.abs(atOne[0][0] - color[0]) + Math.abs(atOne[0][2] - color[2])).to.be.above(0.01);
                    expectColors(atEight, atOne);
                    expectColors(physical, atOne);
                }
            });
        });
    });

    describe('CasEffect', function () {

        // the display values of the four pixels around an edge from the left to the right value
        const edge = async (left, right, exposure) => {
            const scale = setExposure(exposure);
            const row = await render(1, [gray(left / scale), gray(right / scale)]);
            return row?.slice((WIDTH >> 1) - 2, (WIDTH >> 1) + 2).map(color => color[1]);
        };

        it('sharpens the same at any exposure', async function () {
            cameraFrame.rendering.sharpness = 1;
            const atOne = await edge(0.1, 0.4, 1);
            const atEight = await edge(0.1, 0.4, 8);
            const physical = await edge(0.1, 0.4, 'physical');
            if (atOne) {
                // the pixels next to the edge darkened and brightened, the others unchanged
                expect(atOne[0]).to.be.closeTo(0.1, 1e-3);
                expect(atOne[1]).to.be.below(0.09);
                expect(atOne[2]).to.be.above(0.45);
                expect(atOne[3]).to.be.closeTo(0.4, 1e-3);
                atOne.forEach((value, i) => {
                    expect(atEight[i]).to.be.closeTo(value, value * 2e-3 + 1e-4);
                    expect(physical[i]).to.be.closeTo(value, value * 2e-3 + 1e-4);
                });
            }
        });

        it('limits the overshoot of a bright edge to 1 + 2x the brightness of the pixel', async function () {
            cameraFrame.rendering.sharpness = 1;
            const result = await edge(1, 99, 1);
            if (result) {
                // without the limit, the inverse tone mapping expands the overshoot to about 10000
                expect(result[2]).to.be.above(99);
                expect(result[2]).to.be.at.most(199 * 1.002);
            }
        });

        it('keeps a gradient of bright HDR colors smooth', async function () {
            cameraFrame.rendering.sharpness = 1;
            setExposure(1);
            const row = await render(2, [gray(1000), gray(3000)]);
            if (row) {
                // a linear ramp is left as it is, also where the tone mapping takes it close to 1,
                // which half precision computations would posterize
                for (let x = 1; x < WIDTH - 1; x++) {
                    const expected = 1000 + 2000 * (x + 0.5) / WIDTH;
                    expect(row[x][1]).to.be.closeTo(expected, expected * 0.01);
                }
            }
        });
    });
});
