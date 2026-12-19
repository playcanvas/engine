import { expect } from 'chai';

import {
    SEMANTIC_COLOR, SEMANTIC_POSITION, SEMANTIC_TEXCOORD0, TYPE_FLOAT32, TYPE_UINT8
} from '../../../../src/platform/graphics/constants.js';
import { ShaderProcessorOptions } from '../../../../src/platform/graphics/shader-processor-options.js';
import { VertexFormat } from '../../../../src/platform/graphics/vertex-format.js';
import { WebgpuShaderProcessorWGSL } from '../../../../src/platform/graphics/webgpu/webgpu-shader-processor-wgsl.js';

describe('WebgpuShaderProcessorWGSL', function () {

    it('preserves flat either interpolation and matches varying locations across stages', function () {
        const color = '@interpolate(flat, either) color: vec4f';
        const id = '@interpolate(flat, either) id: u32';
        const vertex = WebgpuShaderProcessorWGSL.extract(`varying ${color};\nvarying ${id};`);
        const fragment = WebgpuShaderProcessorWGSL.extract(`varying ${id};\nvarying ${color};`);
        const varyingMap = new Map();

        const vertexCode = WebgpuShaderProcessorWGSL.processVaryings(vertex.varyings, varyingMap, true, {});
        const fragmentCode = WebgpuShaderProcessorWGSL.processVaryings(fragment.varyings, varyingMap, false, {});

        for (const code of [vertexCode, fragmentCode]) {
            expect(code).to.contain(`@location(0) ${color},`);
            expect(code).to.contain(`@location(1) ${id},`);
        }
        expect(fragmentCode).to.contain('var<private> color: vec4f;');
        expect(fragmentCode).to.contain('var<private> id: u32;');
        expect(fragmentCode).to.contain('color = input.color;');
        expect(fragmentCode).to.contain('id = input.id;');
    });

    it('generates the same attributes for vertex formats sharing the shader processing key', function () {
        const device = { isWebGPU: true };
        const attributes = { vertex_position: SEMANTIC_POSITION, vertex_color: SEMANTIC_COLOR };
        const lines = ['vertex_position: vec3f', 'vertex_color: vec4f'];
        const position = { semantic: SEMANTIC_POSITION, components: 3, type: TYPE_FLOAT32 };

        const process = (elements) => {
            const options = new ShaderProcessorOptions(null, new VertexFormat(device, elements));
            const { code } = WebgpuShaderProcessorWGSL.processAttributes(lines, attributes, new Map(), options, null, device);
            return { code, key: options.vertexFormat.shaderProcessingHashString };
        };

        // float color, normalized color in another order with an unused uv set
        const a = process([position, { semantic: SEMANTIC_COLOR, components: 4, type: TYPE_FLOAT32 }]);
        const b = process([
            { semantic: SEMANTIC_COLOR, components: 4, type: TYPE_UINT8, normalize: true },
            { semantic: SEMANTIC_TEXCOORD0, components: 2, type: TYPE_FLOAT32 },
            position
        ]);
        expect(b.key).to.equal(a.key);
        expect(b.code).to.equal(a.code);

        // an unnormalized color is converted from integers, and needs a different shader
        const c = process([position, { semantic: SEMANTIC_COLOR, components: 4, type: TYPE_UINT8 }]);
        expect(c.key).to.not.equal(a.key);
        expect(c.code).to.contain('vertex_color: vec4u');
    });

    it('inserts generated declarations after WGSL directives', function () {
        const source = `enable dual_source_blending;
@fragment fn fragmentMain(input: FragmentInput) -> FragmentOutput {
    var output: FragmentOutput;
    return output;
}`;

        const extracted = WebgpuShaderProcessorWGSL.extract(source);
        expect(extracted.src.indexOf('enable dual_source_blending;')).to.be.lessThan(extracted.src.indexOf('@@@'));
        expect(extracted.src.indexOf('@@@')).to.be.lessThan(extracted.src.indexOf('@fragment'));
    });

    it('generates dual-source fragment outputs', function () {
        const source = `
            output.color = vec4f(1.0);
            output.colorSecondary = vec4f(0.5);
        `;
        const result = WebgpuShaderProcessorWGSL.generateFragmentOutputStruct(source, 8, true);

        expect(result).to.contain('@location(0) @blend_src(0) color : pcOutType0');
        expect(result).to.contain('@location(0) @blend_src(1) colorSecondary : pcOutType0');
        expect(result).to.not.contain('@location(1)');
    });

    describe('sample_mask builtin', function () {

        it('adds the sample_mask output when the shader assigns it', function () {
            const source = `
                output.color = vec4f(1.0);
                output.sampleMask = 0x1u;
            `;
            const result = WebgpuShaderProcessorWGSL.generateFragmentOutputStruct(source, 1);
            expect(result).to.contain('@builtin(sample_mask) sampleMask : u32');
        });

        it('does not add the sample_mask output for a comparison', function () {
            const source = `
                output.color = select(vec4f(0.0), vec4f(1.0), input.sampleMask == 3u);
            `;
            const result = WebgpuShaderProcessorWGSL.generateFragmentOutputStruct(source, 1);
            expect(result).to.not.contain('sample_mask');
        });

        it('combines fragDepth and sample_mask outputs', function () {
            const source = `
                output.color = vec4f(1.0);
                output.fragDepth = 0.5;
                output.sampleMask = 0x3u;
            `;
            const result = WebgpuShaderProcessorWGSL.generateFragmentOutputStruct(source, 1);
            expect(result).to.contain('@builtin(frag_depth) fragDepth : f32,');
            expect(result).to.contain('@builtin(sample_mask) sampleMask : u32,');
        });

        it('adds the sample_mask fragment input when read through the input struct', function () {
            const source = 'let coverage = input.sampleMask;';
            const result = WebgpuShaderProcessorWGSL.processVaryings([], new Map(), false, {}, source, 'input');
            expect(result).to.contain('@builtin(sample_mask) sampleMask : u32');
            expect(result).to.contain('var<private> pcSampleMask: u32');
            expect(result).to.contain('pcSampleMask = input.sampleMask;');
        });

        it('adds the sample_mask fragment input when read through the private global', function () {
            const source = 'let coverage = pcSampleMask;';
            const result = WebgpuShaderProcessorWGSL.processVaryings([], new Map(), false, {}, source, 'input');
            expect(result).to.contain('@builtin(sample_mask) sampleMask : u32');
        });

        it('does not add the sample_mask fragment input when unused', function () {
            const source = 'let x = pcPosition.xy;';
            const result = WebgpuShaderProcessorWGSL.processVaryings([], new Map(), false, {}, source, 'input');
            expect(result).to.not.contain('sample_mask');
        });
    });
});
