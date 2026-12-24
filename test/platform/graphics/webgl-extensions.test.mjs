import { expect } from 'chai';

import { BlendState } from '../../../src/platform/graphics/blend-state.js';
import {
    BLENDEQUATION_ADD, BLENDMODE_ONE, BLENDMODE_ZERO, PIXELFORMAT_DXT1
} from '../../../src/platform/graphics/constants.js';
import { Texture } from '../../../src/platform/graphics/texture.js';
import { WebglGraphicsDevice } from '../../../src/platform/graphics/webgl/webgl-graphics-device.js';

// extensions the device fetches when it is created
const eagerExtensions = [
    'EXT_color_buffer_float',
    'EXT_disjoint_timer_query_webgl2',
    'EXT_float_blend',
    'EXT_texture_filter_anisotropic',
    'KHR_parallel_shader_compile',
    'OES_texture_float_linear',
    'WEBGL_blend_func_extended',
    'WEBGL_debug_renderer_info',
    'WEBGL_multi_draw',
    'WEBGL_provoking_vertex'
];

// extensions fetched on first use, with the property of the device providing them
const lazyExtensions = {
    EXT_color_buffer_half_float: 'extColorBufferHalfFloat',
    EXT_texture_compression_bptc: 'extTextureCompressionBPTC',
    OES_draw_buffers_indexed: 'extDrawBuffersIndexed',
    WEBGL_compressed_texture_astc: 'extCompressedTextureASTC',
    WEBGL_compressed_texture_atc: 'extCompressedTextureATC',
    WEBGL_compressed_texture_etc: 'extCompressedTextureETC',
    WEBGL_compressed_texture_etc1: 'extCompressedTextureETC1',
    WEBGL_compressed_texture_pvrtc: 'extCompressedTexturePVRTC',
    WEBGL_compressed_texture_s3tc: 'extCompressedTextureS3TC',
    WEBGL_compressed_texture_s3tc_srgb: 'extCompressedTextureS3TC_SRGB'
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

        it('reports the features of all supported extensions, fetched or not', function () {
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
            const lostExtension = device.extDrawBuffersIndexed;

            device.gl.lost = true;
            device.loseContext();
            device.gl.lost = false;
            device.restoreContext();

            expect(fetchedBy(device, () => {
                expect(device.extDrawBuffersIndexed).to.not.equal(lostExtension);
            })).to.deep.equal(['OES_draw_buffers_indexed']);
        });

        it('do not remember that a lost context provided no extension', function () {
            const device = createDevice();
            device.gl.lost = true;
            expect(device.extDrawBuffersIndexed).to.be.null;
            device.gl.lost = false;
            expect(device.extDrawBuffersIndexed).to.not.be.null;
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
});
