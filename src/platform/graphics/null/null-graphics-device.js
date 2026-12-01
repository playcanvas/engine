import {
    DEVICETYPE_NULL
} from '../constants.js';
import { GraphicsDevice } from '../graphics-device.js';
import { RenderTarget } from '../render-target.js';
import { webglChunksGLSL } from '../shader-chunks/webgl-chunks-glsl.js';
import { webgpuChunksWGSL } from '../shader-chunks/webgpu-chunks-wgsl.js';

import { NullIndexBuffer } from './null-index-buffer.js';
import { NullRenderTarget } from './null-render-target.js';
import { NullShader } from './null-shader.js';
import { NullTexture } from './null-texture.js';
import { NullVertexBuffer } from './null-vertex-buffer.js';
import { NullDrawCommands } from './null-draw-commands.js';
import { NullUniformBuffer } from './null-uniform-buffer.js';
import { NullBindGroup } from './null-bind-group.js';
import { NullBindGroupFormat } from './null-bind-group-format.js';
import { NullDynamicBuffers } from './null-dynamic-buffers.js';

/**
 * NullGraphicsDevice extends the base {@link GraphicsDevice} with a device that renders nothing.
 * Resources such as textures, buffers and shaders are created, but nothing is uploaded to a GPU
 * and draw calls have no effect. Use it to run an application without rendering: in headless
 * environments such as Node.js (servers, tests, asset processing), or to test how an application
 * behaves without a GPU. Its {@link GraphicsDevice#deviceType} is {@link DEVICETYPE_NULL}.
 *
 * Unlike the WebGPU and WebGL 2 devices, it is not created by {@link createGraphicsDevice}, but
 * constructed directly.
 *
 * @example
 * // in a browser, with a canvas
 * const device = new NullGraphicsDevice(canvas);
 * @example
 * // in a headless environment, without a canvas
 * const device = new NullGraphicsDevice();
 * @category Graphics
 */
class NullGraphicsDevice extends GraphicsDevice {
    /**
     * Creates a new NullGraphicsDevice instance.
     *
     * @param {HTMLCanvasElement} [canvas] - The canvas the device is created for. Nothing is
     * rendered to it, so it can be omitted, in which case a 1x1 placeholder is used.
     * @param {object} [options] - Options of the device.
     * @param {boolean} [options.depth] - Boolean that indicates that the back buffer has a depth
     * buffer. Defaults to true.
     * @param {boolean} [options.stencil] - Boolean that indicates that the back buffer has a
     * stencil buffer. Defaults to true.
     */
    constructor(canvas, options = {}) {
        // nothing is rendered, so headless environments such as Node.js can omit the canvas
        super(canvas ?? /** @type {HTMLCanvasElement} */ (/** @type {unknown} */ ({ width: 1, height: 1 })), options);
        options = this.initOptions;

        this.isNull = true;
        this._deviceType = DEVICETYPE_NULL;
        this.samples = 1;

        // shaders are created but never compiled, so they can be generated in either language: the
        // engine generates GLSL, the inherited shaderLanguage, and code that asks for a language
        // explicitly can use WGSL
        this.platformChunksGLSL = webglChunksGLSL;
        this.platformChunksWGSL = webgpuChunksWGSL;

        this.backBuffer = new RenderTarget({
            name: 'Framebuffer',
            graphicsDevice: this,
            depth: this.initOptions.depth,
            stencil: this.supportsStencil,
            samples: this.samples
        });

        this.initDeviceCaps();

        // no-op dynamic buffers so the (unconditional) view uniform buffer path runs harmlessly
        this.dynamicBuffers = new NullDynamicBuffers(this);

        this.postInit();
    }

    destroy() {
        super.destroy();
    }

    /** @ignore */
    debugLoseContext(delay = 100) {
    }

    initDeviceCaps() {

        this.disableParticleSystem = true;
        this.precision = 'highp';
        this.maxPrecision = 'highp';
        this.maxSamples = 4;
        this.maxTextures = 16;
        this.maxTextureSize = 4096;
        this.maxCubeMapSize = 4096;
        this.maxVolumeSize = 4096;
        this.maxColorAttachments = 8;
        this.maxPixelRatio = 1;
        this.maxAnisotropy = 16;
        this.usesMeshBindGroups = false;
        this.supportsAreaLights = true;
        this.supportsGpuParticles = false;
        this.textureFloatRenderable = true;
        this.textureHalfFloatRenderable = true;
        this.supportsImageBitmap = false;
    }

    postInit() {
        super.postInit();
    }

    frameStart() {
        super.frameStart();
    }

    frameEnd() {
        super.frameEnd();
    }

    updateBegin() {
    }

    updateEnd() {
    }

    readPixels(x, y, w, h, pixels) {
    }

    createVertexBufferImpl(vertexBuffer, format) {
        return new NullVertexBuffer(vertexBuffer, format);
    }

    createIndexBufferImpl(indexBuffer) {
        return new NullIndexBuffer(indexBuffer);
    }

    createShaderImpl(shader) {
        return new NullShader(shader);
    }

    createUniformBufferImpl(uniformBuffer) {
        return new NullUniformBuffer();
    }

    createBindGroupImpl(bindGroup) {
        return new NullBindGroup();
    }

    createBindGroupFormatImpl(bindGroupFormat) {
        return new NullBindGroupFormat();
    }

    setBindGroup(index, bindGroup, offsets) {
    }

    createTextureImpl(texture) {
        return new NullTexture(texture);
    }

    createRenderTargetImpl(renderTarget) {
        return new NullRenderTarget(renderTarget);
    }

    createDrawCommandImpl(drawCommands) {
        return new NullDrawCommands();
    }

    createUploadStreamImpl(uploadStream) {
        return null;
    }

    draw(primitive, indexBuffer, numInstances, drawCommands, first = true, last = true, firstInstance = 0) {
    }

    setShader(shader, asyncCompile = false) {
    }

    setBlendState(blendState) {
    }

    setDepthState(depthState) {
    }

    setStencilState(stencilFront, stencilBack) {
    }

    setBlendColor(r, g, b, a) {
    }

    setCullMode(cullMode) {
    }

    setFrontFace(frontFace) {
    }

    setAlphaToCoverage(state) {
    }

    initializeContextCaches() {
        super.initializeContextCaches();
    }

    clear(options) {
    }

    setViewport(x, y, w, h) {
    }

    setScissor(x, y, w, h) {
    }

    copyRenderTarget(source, dest, color, depth) {
        return true;
    }

    generateMipmaps(texture) {
    }

    // #if _DEBUG
    pushMarker(name) {
    }

    popMarker() {
    }
    // #endif
}

export { NullGraphicsDevice };
