import { SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL } from '../src/platform/graphics/constants.js';
import { NullGraphicsDevice } from '../src/platform/graphics/null/null-graphics-device.js';
import { webglChunksGLSL } from '../src/platform/graphics/shader-chunks/webgl-chunks-glsl.js';
import { webgpuChunksWGSL } from '../src/platform/graphics/shader-chunks/webgpu-chunks-wgsl.js';
import { WebgpuGraphicsDevice } from '../src/platform/graphics/webgpu/webgpu-graphics-device.js';
import { setProgramLibrary } from '../src/scene/shader-lib/get-program-library.js';
import { areaLightChunksGLSL } from '../src/scene/shader-lib/glsl/collections/area-light-chunks-glsl.js';
import { directionalPcssChunksGLSL } from '../src/scene/shader-lib/glsl/collections/directional-pcss-chunks-glsl.js';
import { directionalShadowChunksGLSL } from '../src/scene/shader-lib/glsl/collections/directional-shadow-chunks-glsl.js';
import { litChunksGLSL } from '../src/scene/shader-lib/glsl/collections/lit-chunks-glsl.js';
import { localShadowChunksGLSL } from '../src/scene/shader-lib/glsl/collections/local-shadow-chunks-glsl.js';
import { shaderChunksGLSL } from '../src/scene/shader-lib/glsl/collections/shader-chunks-glsl.js';
import { shadowChunksGLSL } from '../src/scene/shader-lib/glsl/collections/shadow-chunks-glsl.js';
import { standardChunksGLSL } from '../src/scene/shader-lib/glsl/collections/standard-chunks-glsl.js';
import { vsmChunksGLSL } from '../src/scene/shader-lib/glsl/collections/vsm-chunks-glsl.js';
import { ProgramLibrary } from '../src/scene/shader-lib/program-library.js';
import { ShaderChunks } from '../src/scene/shader-lib/shader-chunks.js';
import { areaLightChunksWGSL } from '../src/scene/shader-lib/wgsl/collections/area-light-chunks-wgsl.js';
import { directionalPcssChunksWGSL } from '../src/scene/shader-lib/wgsl/collections/directional-pcss-chunks-wgsl.js';
import { directionalShadowChunksWGSL } from '../src/scene/shader-lib/wgsl/collections/directional-shadow-chunks-wgsl.js';
import { litChunksWGSL } from '../src/scene/shader-lib/wgsl/collections/lit-chunks-wgsl.js';
import { localShadowChunksWGSL } from '../src/scene/shader-lib/wgsl/collections/local-shadow-chunks-wgsl.js';
import { shaderChunksWGSL } from '../src/scene/shader-lib/wgsl/collections/shader-chunks-wgsl.js';
import { shadowChunksWGSL } from '../src/scene/shader-lib/wgsl/collections/shadow-chunks-wgsl.js';
import { standardChunksWGSL } from '../src/scene/shader-lib/wgsl/collections/standard-chunks-wgsl.js';
import { vsmChunksWGSL } from '../src/scene/shader-lib/wgsl/collections/vsm-chunks-wgsl.js';

/**
 * @typedef {object} WebgpuTestDevice
 * @property {GPU} gpu - The WebGPU entry point.
 * @property {GPUAdapter} adapter - The adapter the shared device was created from.
 * @property {GPUDevice} device - The device shared by every graphics device the tests create.
 * @property {(canvas: object) => GPUCanvasContext} createCanvasContext - Creates a swap chain
 * stand-in for a canvas, as neither jsdom nor mock canvases can provide one.
 */

/**
 * The shared WebGPU objects installed by test/webgpu-device.mjs, or null when the tests run on the
 * null device.
 *
 * @type {WebgpuTestDevice|null}
 */
let webgpu = null;

/**
 * Selects the WebGPU device the tests run on. Called by test/webgpu-device.mjs.
 *
 * @param {WebgpuTestDevice|null} shared - The shared WebGPU objects.
 */
export const setWebgpuTestDevice = (shared) => {
    webgpu = shared;
};

/**
 * The type of graphics device the tests run on: 'null' under `npm test`, 'webgpu' under
 * `npm run test:webgpu`.
 *
 * @returns {'null'|'webgpu'} The device type.
 */
export const getTestDeviceType = () => (webgpu ? 'webgpu' : 'null');

/**
 * Makes a null device process the source of the shaders it creates, as the WebGL and WebGPU devices
 * do, so that tests can check the generated source of shaders, in either language. A null device
 * does not process shaders on its own, as it never compiles them.
 *
 * @param {NullGraphicsDevice} device - The null graphics device.
 * @returns {NullGraphicsDevice} The device.
 */
export const processShaders = (device) => {
    device.processShaders = true;
    device.platformChunksGLSL = webglChunksGLSL;
    device.platformChunksWGSL = webgpuChunksWGSL;
    return device;
};

/**
 * Creates the graphics device the unit tests run on: the null device by default, or an engine
 * WebGPU device on the shared Dawn device under `npm run test:webgpu`. The null device processes
 * the source of its shaders, see {@link processShaders}. Tests that check the behavior of a
 * specific device construct that device directly instead.
 *
 * @param {object} canvas - The canvas, a jsdom canvas or a mock object.
 * @param {object} [options] - The graphics device options.
 * @returns {NullGraphicsDevice|WebgpuGraphicsDevice} The graphics device.
 */
export const createGraphicsDevice = (canvas, options = {}) => {
    if (!webgpu) {
        return processShaders(new NullGraphicsDevice(canvas, options));
    }

    // jsdom canvases return null from getContext('webgpu') and mock canvases have no getContext at
    // all, so give every canvas a texture-backed swap chain
    const context = webgpu.createCanvasContext(canvas);
    const getContext = typeof canvas.getContext === 'function' ? canvas.getContext.bind(canvas) : () => null;
    canvas.getContext = (type, ...args) => (type === 'webgpu' ? context : getContext(type, ...args));

    // the device reads window.navigator.gpu while initializing, and a test may or may not have a
    // jsdom window at that point
    const hadWindow = typeof globalThis.window !== 'undefined';
    if (!hadWindow) {
        globalThis.window = { navigator: { gpu: webgpu.gpu } };
    } else if (!globalThis.window.navigator.gpu) {
        Object.defineProperty(globalThis.window.navigator, 'gpu', { value: webgpu.gpu, configurable: true });
    }

    // the device logs its features on every initialization, which is noise across thousands of tests
    const log = console.log;
    console.log = (...args) => {
        if (typeof args[0] !== 'string' || !args[0].startsWith('WEBGPU')) {
            log(...args);
        }
    };

    try {
        const device = new WebgpuGraphicsDevice(canvas, options);
        return device.initFromGpuDevice(webgpu.adapter, webgpu.device);
    } finally {
        console.log = log;
        if (!hadWindow) {
            delete globalThis.window;
        }
    }
};

/**
 * Sets a graphics device up to compile the engine's shaders, as an application would. Tests that
 * create render passes on a device without an application need it.
 *
 * @param {NullGraphicsDevice|WebgpuGraphicsDevice} device - The graphics device.
 */
export const setupShaderLibrary = (device) => {
    ShaderChunks.get(device, SHADERLANGUAGE_GLSL).add(shaderChunksGLSL);
    ShaderChunks.get(device, SHADERLANGUAGE_WGSL).add(shaderChunksWGSL);
    ShaderChunks.get(device, SHADERLANGUAGE_GLSL).add(litChunksGLSL.chunks);
    ShaderChunks.get(device, SHADERLANGUAGE_WGSL).add(litChunksWGSL.chunks);
    ShaderChunks.get(device, SHADERLANGUAGE_GLSL).add(standardChunksGLSL.chunks);
    ShaderChunks.get(device, SHADERLANGUAGE_WGSL).add(standardChunksWGSL.chunks);
    ShaderChunks.get(device, SHADERLANGUAGE_GLSL).add(shadowChunksGLSL.chunks);
    ShaderChunks.get(device, SHADERLANGUAGE_WGSL).add(shadowChunksWGSL.chunks);
    ShaderChunks.get(device, SHADERLANGUAGE_GLSL).add(vsmChunksGLSL.chunks);
    ShaderChunks.get(device, SHADERLANGUAGE_WGSL).add(vsmChunksWGSL.chunks);
    ShaderChunks.get(device, SHADERLANGUAGE_GLSL).add(directionalShadowChunksGLSL.chunks);
    ShaderChunks.get(device, SHADERLANGUAGE_WGSL).add(directionalShadowChunksWGSL.chunks);
    ShaderChunks.get(device, SHADERLANGUAGE_GLSL).add(localShadowChunksGLSL.chunks);
    ShaderChunks.get(device, SHADERLANGUAGE_WGSL).add(localShadowChunksWGSL.chunks);
    ShaderChunks.get(device, SHADERLANGUAGE_GLSL).add(areaLightChunksGLSL.chunks);
    ShaderChunks.get(device, SHADERLANGUAGE_WGSL).add(areaLightChunksWGSL.chunks);
    ShaderChunks.get(device, SHADERLANGUAGE_GLSL).add(directionalPcssChunksGLSL.chunks);
    ShaderChunks.get(device, SHADERLANGUAGE_WGSL).add(directionalPcssChunksWGSL.chunks);
    setProgramLibrary(device, new ProgramLibrary(device));
};

/**
 * Sets the shading language the engine generates its shaders in on a null device, which never
 * compiles them, so that a test can check the shaders generated for the other language. Real
 * devices have a fixed language.
 *
 * @param {NullGraphicsDevice} device - The null graphics device.
 * @param {string} shaderLanguage - {@link SHADERLANGUAGE_GLSL} or {@link SHADERLANGUAGE_WGSL}.
 */
export const setTestShaderLanguage = (device, shaderLanguage) => {
    device.shaderLanguage = shaderLanguage;
};
