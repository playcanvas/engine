import { expect } from 'chai';

import { BlendState } from '../../../src/platform/graphics/blend-state.js';
import {
    BLENDEQUATION_ADD, BLENDMODE_ONE, BLENDMODE_ONE_MINUS_SRC1_ALPHA, BLENDMODE_SRC1_COLOR, BLENDMODE_ZERO,
    FILTER_LINEAR, FILTER_NEAREST, FILTER_NEAREST_MIPMAP_NEAREST,
    PIXELFORMAT_DXT1, PIXELFORMAT_R32F, PIXELFORMAT_RG32F, PIXELFORMAT_RGB32F, PIXELFORMAT_RGBA16F,
    PIXELFORMAT_RGBA32F, PIXELFORMAT_RGBA8, PRIMITIVE_TRIANGLES, SEMANTIC_POSITION, SHADERLANGUAGE_GLSL
} from '../../../src/platform/graphics/constants.js';
import { ShaderDefinitionUtils } from '../../../src/platform/graphics/shader-definition-utils.js';
import { Shader } from '../../../src/platform/graphics/shader.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { WebglGraphicsDevice } from '../../../src/platform/graphics/webgl/webgl-graphics-device.js';

// extensions the device fetches when it is created
const eagerExtensions = [
    'EXT_color_buffer_float',
    'EXT_float_blend',
    'EXT_texture_filter_anisotropic',
    'KHR_parallel_shader_compile',
    'WEBGL_debug_renderer_info',
    'WEBGL_provoking_vertex'
];

// extensions fetched on first use, with the property of the device providing them
const lazyExtensions = {
    EXT_color_buffer_half_float: 'extColorBufferHalfFloat',
    EXT_disjoint_timer_query_webgl2: 'extDisjointTimerQuery',
    EXT_texture_compression_bptc: 'extTextureCompressionBPTC',
    OES_draw_buffers_indexed: 'extDrawBuffersIndexed',
    OES_texture_float_linear: 'extTextureFloatLinear',
    WEBGL_blend_func_extended: 'extBlendFuncExtended',
    WEBGL_compressed_texture_astc: 'extCompressedTextureASTC',
    WEBGL_compressed_texture_atc: 'extCompressedTextureATC',
    WEBGL_compressed_texture_etc: 'extCompressedTextureETC',
    WEBGL_compressed_texture_etc1: 'extCompressedTextureETC1',
    WEBGL_compressed_texture_pvrtc: 'extCompressedTexturePVRTC',
    WEBGL_compressed_texture_s3tc: 'extCompressedTextureS3TC',
    WEBGL_compressed_texture_s3tc_srgb: 'extCompressedTextureS3TC_SRGB',
    WEBGL_multi_draw: 'extMultiDraw'
};

const allExtensions = [...eagerExtensions, ...Object.keys(lazyExtensions)];

/**
 * A WebGL2 context which records its calls and the extensions it provides. Constants get a unique
 * value each, and the functions not implemented here return nothing.
 *
 * @param {string[]} extensions - The names of the supported extensions.
 * @returns {object} The context, with the recorded `calls` and `fetched` extensions, and a `lost`
 * flag to simulate a context loss.
 */
const createGl = (extensions) => {
    const calls = [];
    const constants = new Map();
    const functions = new Map();
    const constant = (name) => {
        if (!constants.has(name)) {
            constants.set(name, 0x10000 + constants.size);
        }
        return constants.get(name);
    };

    const recorder = (implementation = {}) => new Proxy(implementation, {
        get(target, name) {
            if (typeof name !== 'string' || name in target) {
                return target[name];
            }
            if (/^[A-Z][A-Z0-9_]*(?:_[a-z0-9]+)*$/.test(name)) {
                return constant(name);
            }
            if (!functions.has(name)) {
                functions.set(name, (...args) => {
                    calls.push([name, ...args]);
                    return name.startsWith('create') ? { name } : undefined;
                });
            }
            return functions.get(name);
        }
    });

    const state = {
        lost: false,
        calls,
        fetched: [],
        isContextLost: () => state.lost,
        getSupportedExtensions: () => (state.lost ? null : extensions.slice()),
        getExtension: (name) => {
            state.fetched.push(name);
            calls.push(['getExtension', name]);
            return state.lost ? null : recorder({ extensionName: name });
        },
        getParameter: name => (name === constant('UNMASKED_RENDERER_WEBGL') || name === constant('UNMASKED_VENDOR_WEBGL') ? 'Test' : 16),
        getShaderPrecisionFormat: () => ({ precision: 23 }),

        // HTML-in-Canvas, which is not supported by this context
        texElementImage2D: null,
        texElementSubImage2D: null
    };

    return recorder(state);
};

describe('WebglGraphicsDevice extensions', function () {

    let devices;

    beforeEach(function () {
        devices = [];
    });

    afterEach(function () {
        devices.forEach(device => device.destroy());
    });

    /**
     * @param {string[]} [extensions] - The names of the supported extensions. Defaults to all.
     * @returns {WebglGraphicsDevice} The device, destroyed after the test.
     */
    const createDevice = (extensions = allExtensions) => {
        const canvas = {
            width: 4,
            height: 4,
            addEventListener: () => {},
            removeEventListener: () => {}
        };
        const device = new WebglGraphicsDevice(canvas, { gl: createGl(extensions) });
        devices.push(device);
        return device;
    };

    // the extensions fetched while running the function
    const fetchedBy = (device, fn) => {
        device.gl.fetched.length = 0;
        fn();
        return device.gl.fetched.slice();
    };

    const without = name => allExtensions.filter(extension => extension !== name);

    describe('on creation', function () {

        it('fetches only the extensions needed from the start', function () {
            const device = createDevice();
            expect(device.gl.fetched).to.have.members(eagerExtensions);
        });

        it('reports the features of the extensions it has not fetched', function () {
            const device = createDevice();
            expect(device.supportsMultiDraw).to.be.true;
            expect(device.supportsDualSourceBlending).to.be.true;
            expect(device.supportsIndependentBlending).to.be.true;
            expect(device.textureFloatFilterable).to.be.true;
            expect(device.textureHalfFloatRenderable).to.be.true;
        });

        it('reports the features of missing extensions as unsupported', function () {
            const device = createDevice([]);
            expect(device.gl.fetched).to.be.empty;
            expect(device.supportsMultiDraw).to.be.false;
            expect(device.supportsDualSourceBlending).to.be.false;
            expect(device.supportsIndependentBlending).to.be.false;
            expect(device.textureFloatFilterable).to.be.false;
            expect(device.textureHalfFloatRenderable).to.be.false;
        });

        it('fetches EXT_color_buffer_half_float without EXT_color_buffer_float', function () {
            const device = createDevice(without('EXT_color_buffer_float'));
            expect(device.gl.fetched).to.include('EXT_color_buffer_half_float');
            expect(device.textureFloatRenderable).to.be.false;
            expect(device.textureHalfFloatRenderable).to.be.true;
        });
    });

    describe('properties', function () {

        it('fetch each extension once, on first use', function () {
            const device = createDevice();
            for (const [name, property] of Object.entries(lazyExtensions)) {
                let extension;
                expect(fetchedBy(device, () => {
                    extension = device[property];
                })).to.deep.equal([name]);
                expect(extension.extensionName).to.equal(name);

                expect(fetchedBy(device, () => {
                    expect(device[property]).to.equal(extension);
                })).to.be.empty;
            }
        });

        it('are null for the extensions which are not supported', function () {
            const device = createDevice([]);
            for (const property of Object.values(lazyExtensions)) {
                expect(device[property], property).to.be.null;
            }
            expect(device.gl.fetched).to.be.empty;
        });

        it('fetch the extension again after the context has been restored', function () {
            const device = createDevice();
            const lostExtension = device.extMultiDraw;

            device.gl.lost = true;
            device.loseContext();
            device.gl.lost = false;
            device.restoreContext();

            expect(fetchedBy(device, () => {
                expect(device.extMultiDraw).to.not.equal(lostExtension);
            })).to.deep.equal(['WEBGL_multi_draw']);
        });

        it('do not remember that a lost context provided no extension', function () {
            const device = createDevice();
            device.gl.lost = true;
            expect(device.extMultiDraw).to.be.null;
            device.gl.lost = false;
            expect(device.extMultiDraw).to.not.be.null;
        });
    });

    describe('OES_texture_float_linear', function () {

        // the extensions fetched by the first use of a texture
        const fetchedByTexture = (options, change) => {
            const device = createDevice();
            const texture = new Texture(device, { width: 4, height: 4, mipmaps: false, ...options });
            device.setTexture(texture, 0);
            if (change) {
                device.gl.fetched.length = 0;
                change(texture);
                device.setTexture(texture, 0);
            }
            return device.gl.fetched.filter(name => !eagerExtensions.includes(name));
        };

        const nearest = { minFilter: FILTER_NEAREST, magFilter: FILTER_NEAREST };

        it('is fetched by a filtered 32-bit float texture', function () {
            for (const format of [PIXELFORMAT_R32F, PIXELFORMAT_RGB32F, PIXELFORMAT_RGBA32F]) {
                for (const filter of ['minFilter', 'magFilter']) {
                    expect(fetchedByTexture({ format, ...nearest, [filter]: FILTER_LINEAR })).to.deep.equal(['OES_texture_float_linear']);
                }
            }
        });

        it('is not fetched by a 32-bit float texture which is not filtered', function () {
            expect(fetchedByTexture({ format: PIXELFORMAT_RGBA32F, ...nearest })).to.be.empty;
            expect(fetchedByTexture({ format: PIXELFORMAT_RGBA32F, ...nearest, minFilter: FILTER_NEAREST_MIPMAP_NEAREST })).to.be.empty;
        });

        it('is not fetched by textures of other formats', function () {
            for (const format of [PIXELFORMAT_RGBA8, PIXELFORMAT_RGBA16F]) {
                expect(fetchedByTexture({ format, minFilter: FILTER_LINEAR, magFilter: FILTER_LINEAR })).to.be.empty;
            }
        });

        it('is fetched by a 32-bit float texture with mipmaps, which only filterable formats can generate', function () {
            expect(fetchedByTexture({
                format: PIXELFORMAT_RGBA32F, mipmaps: true, minFilter: FILTER_NEAREST_MIPMAP_NEAREST, magFilter: FILTER_NEAREST
            })).to.deep.equal(['OES_texture_float_linear']);
        });

        it('is fetched when the filter or the mipmaps of a texture change to need it', function () {
            const options = { format: PIXELFORMAT_RGBA32F, ...nearest };
            for (const [property, value] of [['minFilter', FILTER_LINEAR], ['magFilter', FILTER_LINEAR], ['mipmaps', true]]) {
                expect(fetchedByTexture(options, (texture) => {
                    texture[property] = value;
                }), property).to.deep.equal(['OES_texture_float_linear']);
            }
        });

        it('is fetched to generate the mipmaps of a rendered texture whose parameters are still pending', function () {
            for (const format of [PIXELFORMAT_R32F, PIXELFORMAT_RG32F, PIXELFORMAT_RGBA32F]) {
                const device = createDevice();
                const texture = new Texture(device, { width: 4, height: 4, format, mipmaps: false, ...nearest });
                device.setTexture(texture, 0);

                // render passes generate the mipmaps without setting the texture first
                device.gl.calls.length = 0;
                texture.mipmaps = true;
                device.generateMipmaps(texture);

                const names = device.gl.calls.map(call => (call[0] === 'getExtension' ? call[1] : call[0]));
                expect(names).to.include.members(['OES_texture_float_linear', 'generateMipmap']);
                expect(names.indexOf('OES_texture_float_linear')).to.be.below(names.indexOf('generateMipmap'));
            }
        });

        it('is not fetched to generate the mipmaps of other formats', function () {
            const device = createDevice();
            const texture = new Texture(device, { width: 4, height: 4, format: PIXELFORMAT_RGBA16F, mipmaps: true });
            device.setTexture(texture, 0);
            device.generateMipmaps(texture);
            expect(device.gl.fetched).to.not.include('OES_texture_float_linear');
        });
    });

    describe('compressed textures', function () {

        const createTexture = device => new Texture(device, {
            width: 4, height: 4, format: PIXELFORMAT_DXT1, mipmaps: false, levels: [new Uint8Array(8)]
        });

        it('fetch the extension of their format', function () {
            const device = createDevice();
            expect(fetchedBy(device, () => {
                const texture = createTexture(device);
                device.setTexture(texture, 0);
                expect(texture.impl._glInternalFormat).to.equal(device.extCompressedTextureS3TC.COMPRESSED_RGB_S3TC_DXT1_EXT);
            })).to.deep.equal(['WEBGL_compressed_texture_s3tc']);
        });

        it('can be used before the device knows that the context is lost', function () {
            const device = createDevice();
            const texture = createTexture(device);
            texture.impl._glTexture = null;

            device.gl.lost = true;
            device.setTexture(texture, 0);
            device.loseContext();
            device.gl.lost = false;
            device.restoreContext();

            device.setTexture(texture, 0);
            expect(texture.impl._glInternalFormat).to.equal(device.extCompressedTextureS3TC.COMPRESSED_RGB_S3TC_DXT1_EXT);
        });
    });

    describe('blending', function () {

        const opaque = [BLENDEQUATION_ADD, BLENDMODE_ONE, BLENDMODE_ZERO];

        it('fetches no extension for the common blend states', function () {
            const device = createDevice();
            expect(fetchedBy(device, () => {
                device.setBlendState(BlendState.ALPHABLEND);
                device.setBlendState(BlendState.ADDBLEND);
            })).to.be.empty;
        });

        it('fetches WEBGL_blend_func_extended for the factors using the secondary source', function () {
            const device = createDevice();
            const blendState = new BlendState(true, BLENDEQUATION_ADD, BLENDMODE_SRC1_COLOR, BLENDMODE_ONE_MINUS_SRC1_ALPHA);
            expect(fetchedBy(device, () => {
                device.setBlendState(blendState);
            })).to.deep.equal(['WEBGL_blend_func_extended']);

            // the values the extension specifies
            expect(device.gl.calls.findLast(call => call[0] === 'blendFuncSeparate').slice(1, 3)).to.deep.equal([0x88F9, 0x88FB]);
        });

        it('fetches OES_draw_buffers_indexed for an attachment with its own state', function () {
            const device = createDevice();
            const blendState = new BlendState(true, ...opaque);
            blendState.setAttachment(1, new BlendState(true, BLENDEQUATION_ADD, BLENDMODE_ONE, BLENDMODE_ONE));
            expect(fetchedBy(device, () => {
                device.setBlendState(blendState);
            })).to.deep.equal(['OES_draw_buffers_indexed']);
            expect(device.gl.calls.filter(call => call[0] === 'blendFuncSeparateiOES').map(call => call[1])).to.deep.equal([1]);
        });

        it('can use an attachment with its own state before the device knows that the context is lost', function () {
            const device = createDevice();
            const blendState = new BlendState(true, ...opaque);
            blendState.setAttachment(1, new BlendState(true, BLENDEQUATION_ADD, BLENDMODE_ONE, BLENDMODE_ONE));
            device.gl.lost = true;
            expect(() => device.setBlendState(blendState)).to.not.throw();
        });
    });

    describe('shaders', function () {

        // the sources passed to WebGL
        const compiledSources = device => device.gl.calls.filter(call => call[0] === 'shaderSource').map(call => call[2]);

        const createShader = (device, options) => new Shader(device, ShaderDefinitionUtils.createDefinition(device, {
            name: 'ExtensionTest',
            attributes: { aPosition: SEMANTIC_POSITION },
            vertexCode: 'attribute vec4 aPosition;\nvoid main(void) { gl_Position = aPosition; }',
            fragmentCode: 'void main(void) { gl_FragColor = vec4(1.0); }',
            ...options
        }));

        const drawIdShader = {
            vertexCode: 'attribute vec4 aPosition;\n#include "offsetVS"\nvoid main(void) { gl_Position = aPosition + offset(); }',
            vertexIncludes: new Map([['offsetVS', 'vec4 offset() { return vec4(gl_DrawID); }']])
        };

        it('fetch no extension by default, and do not enable any in the source', function () {
            const device = createDevice();
            let shader;
            expect(fetchedBy(device, () => {
                shader = createShader(device);
            })).to.be.empty;
            const sources = compiledSources(device);
            expect(sources).to.have.lengthOf(2);
            sources.forEach(source => expect(source).to.not.include('#extension'));
            shader.destroy();
        });

        it('fetch WEBGL_multi_draw before compiling a vertex shader using gl_DrawID, and enable it in the source', function () {
            const device = createDevice();
            let shader;
            expect(fetchedBy(device, () => {
                shader = createShader(device, drawIdShader);
            })).to.deep.equal(['WEBGL_multi_draw']);
            expect(compiledSources(device)[0]).to.match(/^#version 300 es\n#extension GL_ANGLE_multi_draw : enable\n/);

            // compile errors are looked up in the source which was compiled
            expect(shader.impl._vsource).to.equal(compiledSources(device)[0]);
            shader.destroy();
        });

        it('do not enable multi-draw in the source when it is not supported', function () {
            const device = createDevice(without('WEBGL_multi_draw'));
            const shader = createShader(device, drawIdShader);
            expect(compiledSources(device)[0]).to.not.include('#extension');
            shader.destroy();
        });

        // a shader which only uses gl_DrawID if the preprocessor finds the extension
        const optionalDrawIdShader = {
            vertexCode: `
                attribute vec4 aPosition;
                void main(void) {
                    #ifdef GL_ANGLE_multi_draw
                        gl_Position = aPosition + vec4(gl_DrawID);
                    #else
                        gl_Position = aPosition;
                    #endif
                }`
        };

        it('can test for multi-draw with #ifdef GL_ANGLE_multi_draw', function () {
            const device = createDevice();
            let shader;
            expect(fetchedBy(device, () => {
                shader = createShader(device, optionalDrawIdShader);
            })).to.deep.equal(['WEBGL_multi_draw']);
            expect(compiledSources(device)[0]).to.include('gl_DrawID');
            expect(compiledSources(device)[0]).to.include('#extension GL_ANGLE_multi_draw : enable');
            shader.destroy();
        });

        it('use the fallback of #ifdef GL_ANGLE_multi_draw when it is not supported', function () {
            const device = createDevice(without('WEBGL_multi_draw'));
            const shader = createShader(device, optionalDrawIdShader);
            expect(compiledSources(device)[0]).to.not.include('gl_DrawID');
            expect(compiledSources(device)[0]).to.not.include('#extension');
            shader.destroy();
        });

        it('fetch WEBGL_multi_draw for a source which requires it, and keep its directive', function () {
            const directive = '#extension GL_ANGLE_multi_draw : require';
            for (const position of ['aPosition', 'aPosition + vec4(gl_DrawID)']) {
                const device = createDevice();
                const shader = new Shader(device, {
                    name: 'RequireTest',
                    shaderLanguage: SHADERLANGUAGE_GLSL,
                    attributes: { aPosition: SEMANTIC_POSITION },
                    vshader: `#version 300 es\n${directive}\nin vec4 aPosition;\nvoid main(void) { gl_Position = ${position}; }`,
                    fshader: '#version 300 es\nprecision highp float;\nout vec4 color;\nvoid main(void) { color = vec4(1.0); }'
                });
                expect(compiledSources(device)[0]).to.include(directive);
                expect(compiledSources(device)[0].match(/#extension/g)).to.have.lengthOf(1);

                const names = device.gl.calls.map(call => (call[0] === 'getExtension' ? call[1] : call[0]));
                expect(names.indexOf('WEBGL_multi_draw')).to.be.within(0, names.indexOf('compileShader'));
                shader.destroy();
            }
        });

        it('fetch WEBGL_blend_func_extended before compiling a shader using dual source blending', function () {
            const device = createDevice();
            let shader;
            expect(fetchedBy(device, () => {
                shader = createShader(device, { useDualSourceBlending: true });
            })).to.deep.equal(['WEBGL_blend_func_extended']);
            expect(compiledSources(device)[1]).to.include('#extension GL_EXT_blend_func_extended : require');
            shader.destroy();
        });

        it('fetch the extensions again to compile after the context has been restored', function () {
            const device = createDevice();
            const shader = createShader(device, { ...drawIdShader, useDualSourceBlending: true });

            device.gl.lost = true;
            device.loseContext();
            device.gl.lost = false;
            device.gl.calls.length = 0;

            expect(fetchedBy(device, () => device.restoreContext()).filter(name => !eagerExtensions.includes(name)))
            .to.have.members(['WEBGL_multi_draw', 'WEBGL_blend_func_extended']);
            expect(compiledSources(device)[0]).to.include('#extension GL_ANGLE_multi_draw : enable');
            shader.destroy();
        });
    });

    describe('GPU profiler', function () {

        it('fetches the timer query extension once it is enabled', function () {
            const device = createDevice();
            const { gpuProfiler } = device;
            const frame = () => {
                gpuProfiler.frameStart();
                gpuProfiler.frameEnd();
            };
            expect(fetchedBy(device, frame)).to.be.empty;

            gpuProfiler.enabled = true;
            expect(fetchedBy(device, frame)).to.deep.equal(['EXT_disjoint_timer_query_webgl2']);
            expect(device.gl.calls.filter(call => call[0] === 'beginQuery')).to.have.lengthOf(1);
        });
    });

    describe('multi-draw', function () {

        const draw = (device) => {
            const impl = { glCounts: [3], glOffsetsBytes: [0], glInstanceCounts: [1], count: 1 };
            device.shader = { ready: true, attributes: new Map(), impl: { samplers: [], uniforms: [] } };
            device.shaderValid = true;
            device.activateShader = () => {};
            device.draw({ type: PRIMITIVE_TRIANGLES, base: 0, count: 3, indexed: false }, undefined, 0, {
                impl, count: 1, getPrimitiveCount: () => 1
            });
        };

        it('fetches WEBGL_multi_draw for the first multi-draw call', function () {
            const device = createDevice();
            expect(fetchedBy(device, () => {
                draw(device);
                draw(device);
            })).to.deep.equal(['WEBGL_multi_draw']);
            expect(device.gl.calls.filter(call => call[0] === 'multiDrawArraysWEBGL')).to.have.lengthOf(2);
        });
    });
});
