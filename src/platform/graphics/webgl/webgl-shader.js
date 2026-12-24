import { Debug } from '../../../core/debug.js';
import { TRACEID_SHADER_COMPILE } from '../../../core/constants.js';
import { now } from '../../../core/time.js';
import { WebglShaderInput } from './webgl-shader-input.js';
import { bindGroupNames, TRANSFORM_FEEDBACK_SEPARATE, SHADERTAG_MATERIAL, semanticToLocation } from '../constants.js';
import { DeviceCache } from '../device-cache.js';
import { DebugGraphics } from '../debug-graphics.js';
import { WebglShaderProcessorGLSL } from './webgl-shader-processor-glsl.js';

/**
 * @import { Shader } from '../shader.js'
 * @import { WebglGraphicsDevice } from './webgl-graphics-device.js'
 */

let _totalCompileTime = 0;

const _vertexShaderBuiltins = new Set([
    'gl_VertexID',
    'gl_InstanceID',
    'gl_DrawID',
    'gl_BaseVertex',
    'gl_BaseInstance'
]);

// matches the directives enabling multi-draw where it is supported, as the vertex header does
const ENABLE_MULTI_DRAW = /^[ \t]*#extension[ \t]+GL_ANGLE_multi_draw[ \t]*:[ \t]*enable\b.*\n?/gm;

// matches what needs multi-draw to be enabled, once those directives are removed
const USES_MULTI_DRAW = /gl_DrawID|GL_ANGLE_multi_draw/;

// class used to hold compiled WebGL vertex or fragment shaders in the device cache
class CompiledShaderCache {
    // maps shader source to a compiled WebGL shader
    map = new Map();

    // destroy all created shaders when the device is destroyed
    destroy(device) {
        this.map.forEach((shader) => {
            device.gl.deleteShader(shader);
        });
    }

    // just empty the cache when the context is lost
    loseContext(device) {
        this.map.clear();
    }
}

const _vertexShaderCache = new DeviceCache();
const _fragmentShaderCache = new DeviceCache();

/**
 * A WebGL implementation of the Shader.
 *
 * @ignore
 */
class WebglShader {
    compileDuration = 0;

    constructor(shader) {
        this.init();

        // kick off vertex and fragment shader compilation
        this.compile(shader.device, shader);

        // kick off linking, as this is non-blocking too
        this.link(shader.device, shader);
    }

    /**
     * Free the WebGL resources associated with a shader.
     *
     * @param {Shader} shader - The shader to free.
     */
    destroy(shader) {
        if (this.glProgram) {
            shader.device.gl.deleteProgram(this.glProgram);
            this.glProgram = null;
        }
    }

    init() {
        this.uniforms = [];
        this.samplers = [];
        this.attributes = [];

        this.glProgram = null;
        this.glVertexShader = null;
        this.glFragmentShader = null;

        // the GLSL sources actually compiled (post-processing), used for error reporting
        this._vsource = null;
        this._fsource = null;
    }

    /**
     * Dispose the shader when the context has been lost.
     */
    loseContext() {
        this.init();
    }

    /**
     * Restore shader after the context has been obtained.
     *
     * @param {WebglGraphicsDevice} device - The graphics device.
     * @param {Shader} shader - The shader to restore.
     */
    restoreContext(device, shader) {
        this.compile(device, shader);
        this.link(device, shader);
    }

    /**
     * Compile shader programs.
     *
     * @param {WebglGraphicsDevice} device - The graphics device.
     * @param {Shader} shader - The shader to compile.
     */
    compile(device, shader) {

        const definition = shader.definition;

        // shaders generated with processing options are run through the WebGL2 shader processor,
        // which injects the view uniform buffer block (mirrors WebgpuShader's processingOptions gate)
        let vsource = definition.vshader;
        let fsource = definition.fshader;
        if (definition.processingOptions) {
            const processed = WebglShaderProcessorGLSL.run(device, definition, shader);
            vsource = processed.vshader;
            fsource = processed.fshader;

            // keep reference to processed shaders in debug mode
            Debug.call(() => {
                this.processed = processed;
            });
        }

        // The vertex header enables multi-draw in all shaders. Those using gl_DrawID, or requiring
        // the extension themselves, need it enabled on the context as well. The others do without
        // the directive, which would log a warning.
        const vsourceWithoutMultiDraw = vsource.replace(ENABLE_MULTI_DRAW, '');
        if (USES_MULTI_DRAW.test(vsourceWithoutMultiDraw)) {
            device.getExtension('WEBGL_multi_draw');
        } else {
            vsource = vsourceWithoutMultiDraw;
        }

        // the directive of a shader using dual source blending needs the extension enabled
        if (fsource.includes('GL_EXT_blend_func_extended')) {
            device.getExtension('WEBGL_blend_func_extended');
        }

        // the sources actually compiled - used for error reporting so line numbers match
        this._vsource = vsource;
        this._fsource = fsource;

        this.glVertexShader = this._compileShaderSource(device, vsource, true);
        this.glFragmentShader = this._compileShaderSource(device, fsource, false);
    }

    /**
     * Link shader programs. This is called at a later stage, to allow many shaders to compile in parallel.
     *
     * @param {WebglGraphicsDevice} device - The graphics device.
     * @param {Shader} shader - The shader to compile.
     */
    link(device, shader) {

        // if the shader was already linked
        if (this.glProgram) {
            return;
        }

        // if the device is lost, silently ignore
        const gl = device.gl;
        if (gl.isContextLost()) {
            return;
        }

        let startTime = 0;
        Debug.call(() => {
            this.compileDuration = 0;
            startTime = now();
        });

        const glProgram = gl.createProgram();
        this.glProgram = glProgram;

        gl.attachShader(glProgram, this.glVertexShader);
        gl.attachShader(glProgram, this.glFragmentShader);

        const definition = shader.definition;
        const attrs = definition.attributes;
        if (definition.useTransformFeedback) {
            let outNames = definition.feedbackVaryings;

            if (!outNames) {
                outNames = [];

                // Collect all "out_" attributes and use them for output
                for (const attr in attrs) {
                    if (attrs.hasOwnProperty(attr)) {
                        outNames.push(`out_${attr}`);
                    }
                }
            }

            /** @type {number} */
            let bufferMode = gl.INTERLEAVED_ATTRIBS;
            if (definition.feedbackVaryingsMode === TRANSFORM_FEEDBACK_SEPARATE) {
                bufferMode = gl.SEPARATE_ATTRIBS;
            }

            gl.transformFeedbackVaryings(glProgram, outNames, bufferMode);
        }

        // map all vertex input attributes to fixed locations
        const locations = {};
        for (const attr in attrs) {
            if (attrs.hasOwnProperty(attr)) {
                const semantic = attrs[attr];
                const loc = semanticToLocation[semantic];
                Debug.assert(!locations.hasOwnProperty(loc), `WARNING: Two attributes are mapped to the same location in a shader: ${locations[loc]} and ${attr}`);

                locations[loc] = attr;
                gl.bindAttribLocation(glProgram, loc, attr);
            }
        }

        gl.linkProgram(glProgram);

        Debug.call(() => {
            this.compileDuration = now() - startTime;
        });

        device._shaderStats.linked++;
        if (definition.tag === SHADERTAG_MATERIAL) {
            device._shaderStats.materialShaders++;
        }
    }

    /**
     * Compiles an individual shader.
     *
     * @param {WebglGraphicsDevice} device - The graphics device.
     * @param {string} src - The shader source code.
     * @param {boolean} isVertexShader - True if the shader is a vertex shader, false if it is a
     * fragment shader.
     * @returns {WebGLShader|null} The compiled shader, or null if the device is lost.
     * @private
     */
    _compileShaderSource(device, src, isVertexShader) {
        const gl = device.gl;

        // if the device is lost, silently ignore
        if (gl.isContextLost()) {
            return null;
        }

        // device cache for current device, containing cache of compiled shaders
        const shaderDeviceCache = isVertexShader ? _vertexShaderCache : _fragmentShaderCache;
        const shaderCache = shaderDeviceCache.get(device, () => {
            return new CompiledShaderCache();
        });

        // try to get compiled shader from the cache
        let glShader = shaderCache.map.get(src);

        if (!glShader) {
            const startTime = now();
            device.fire('shader:compile:start', {
                timestamp: startTime,
                target: device
            });

            glShader = gl.createShader(isVertexShader ? gl.VERTEX_SHADER : gl.FRAGMENT_SHADER);

            gl.shaderSource(glShader, src);
            gl.compileShader(glShader);

            shaderCache.map.set(src, glShader);

            const endTime = now();
            device.fire('shader:compile:end', {
                timestamp: endTime,
                target: device
            });
            device._shaderStats.compileTime += endTime - startTime;

            if (isVertexShader) {
                device._shaderStats.vsCompiled++;
            } else {
                device._shaderStats.fsCompiled++;
            }
        }

        return glShader;
    }

    /**
     * Link the shader, and extract its attributes and uniform information.
     *
     * @param {WebglGraphicsDevice} device - The graphics device.
     * @param {Shader} shader - The shader to query.
     * @returns {boolean} True if the shader was successfully queried and false otherwise.
     */
    finalize(device, shader) {

        // if the device is lost, silently ignore
        const gl = device.gl;
        if (gl.isContextLost()) {
            return true;
        }

        const glProgram = this.glProgram;
        const definition = shader.definition;

        const startTime = now();
        device.fire('shader:link:start', {
            timestamp: startTime,
            target: device
        });

        // this is the main thead blocking part of the shader compilation, time it
        let linkStartTime = 0;
        Debug.call(() => {
            linkStartTime = now();
        });

        // check the link status of a shader - this is a blocking operation waiting for the shader
        // to finish compiling and linking
        const linkStatus = gl.getProgramParameter(glProgram, gl.LINK_STATUS);
        if (!linkStatus) {

            // Check for compilation errors (use the actually-compiled sources so line numbers match)
            if (!this._isCompiled(device, shader, this.glVertexShader, this._vsource, 'vertex')) {
                return false;
            }

            if (!this._isCompiled(device, shader, this.glFragmentShader, this._fsource, 'fragment')) {
                return false;
            }

            const message = `Failed to link shader program. Error: ${gl.getProgramInfoLog(glProgram)}`;

            // #if _DEBUG

            // log translated shaders
            definition.translatedFrag = gl.getExtension('WEBGL_debug_shaders')?.getTranslatedShaderSource(this.glFragmentShader);
            definition.translatedVert = gl.getExtension('WEBGL_debug_shaders')?.getTranslatedShaderSource(this.glVertexShader);

            console.error(message, definition);
            // #else
            console.error(message);
            // #endif

            return false;
        }

        // Query the program for each vertex buffer input (GLSL 'attribute')
        const numAttributes = gl.getProgramParameter(glProgram, gl.ACTIVE_ATTRIBUTES);
        shader.attributes.clear();
        for (let i = 0; i < numAttributes; i++) {
            const info = gl.getActiveAttrib(glProgram, i);
            const location = gl.getAttribLocation(glProgram, info.name);

            // a built-in attributes for which we do not need to provide any data
            if (_vertexShaderBuiltins.has(info.name)) {
                continue;
            }

            // Check attributes are correctly linked up
            if (definition.attributes[info.name] === undefined) {
                console.error(`Vertex shader attribute "${info.name}" is not mapped to a semantic in shader definition, shader [${shader.label}]`, shader);
                shader.failed = true;
            } else {
                shader.attributes.set(location, info.name);
            }
        }

        // Query the program for each shader state (GLSL 'uniform')
        const samplerTypes = device._samplerTypes;
        const numUniforms = gl.getProgramParameter(glProgram, gl.ACTIVE_UNIFORMS);
        for (let i = 0; i < numUniforms; i++) {
            const info = gl.getActiveUniform(glProgram, i);
            const location = gl.getUniformLocation(glProgram, info.name);

            // a built-in variables reported as uniforms for which we do not need to provide any data
            if (_vertexShaderBuiltins.has(info.name)) {
                continue;
            }

            // uniforms that are members of a uniform block have no individual location - they are
            // supplied through a bound uniform buffer, so skip them from the per-uniform commit path
            if (location === null) {
                continue;
            }

            const shaderInput = new WebglShaderInput(device, info.name, device.pcUniformType[info.type], location);

            if (samplerTypes.has(info.type)) {
                this.samplers.push(shaderInput);
            } else {
                this.uniforms.push(shaderInput);
            }
        }

        // Link uniform blocks to their binding points. By convention a block is named
        // 'ub_<bindGroupName>' (e.g. 'ub_view', 'ub_mesh_ub') and is bound to the matching bind
        // group index, which is used as its GL uniform buffer binding point (see
        // WebglGraphicsDevice.setBindGroup). A block not following this convention cannot be
        // matched to a binding point - it is asserted in debug builds and ignored otherwise.
        const numBlocks = gl.getProgramParameter(glProgram, gl.ACTIVE_UNIFORM_BLOCKS);
        for (let i = 0; i < numBlocks; i++) {
            const blockName = gl.getActiveUniformBlockName(glProgram, i);
            const shortName = blockName.startsWith('ub_') ? blockName.substring(3) : blockName;
            const bindGroupIndex = bindGroupNames.indexOf(shortName);

            Debug.assert(bindGroupIndex >= 0,
                `Shader [${shader.label}] declares an unsupported uniform block [${blockName}] - user uniform buffers are not supported.`,
                shader);

            const bindingPoint = bindGroupIndex >= 0 ? bindGroupIndex : i;
            gl.uniformBlockBinding(glProgram, i, bindingPoint);
        }

        shader.ready = true;

        const endTime = now();
        device.fire('shader:link:end', {
            timestamp: endTime,
            target: device
        });
        device._shaderStats.compileTime += endTime - startTime;

        Debug.call(() => {
            const duration = now() - linkStartTime;
            this.compileDuration += duration;
            _totalCompileTime += this.compileDuration;
            Debug.trace(TRACEID_SHADER_COMPILE, `[id: ${shader.id}] ${shader.name}: ${this.compileDuration.toFixed(1)}ms, TOTAL: ${_totalCompileTime.toFixed(1)}ms`);
        });

        return true;
    }

    /**
     * Check the compilation status of a shader.
     *
     * @param {WebglGraphicsDevice} device - The graphics device.
     * @param {Shader} shader - The shader to query.
     * @param {WebGLShader} glShader - The WebGL shader.
     * @param {string} source - The shader source code.
     * @param {string} shaderType - The shader type. Can be 'vertex' or 'fragment'.
     * @returns {boolean} True if the shader compiled successfully, false otherwise.
     * @private
     */
    _isCompiled(device, shader, glShader, source, shaderType) {
        const gl = device.gl;

        if (!gl.getShaderParameter(glShader, gl.COMPILE_STATUS)) {
            const infoLog = gl.getShaderInfoLog(glShader);
            const [code, error] = this._processError(source, infoLog);
            const message = `Failed to compile ${shaderType} shader:\n\n${infoLog}\n${code} while rendering ${DebugGraphics.toString()}`;
            // #if _DEBUG
            error.shader = shader;
            console.error(message, error);
            // #else
            console.error(message);
            // #endif
            return false;
        }
        return true;
    }

    /**
     * Check the linking status of a shader.
     *
     * @param {WebglGraphicsDevice} device - The graphics device.
     * @returns {boolean} True if the shader is already linked, false otherwise. Note that unless the
     * device supports the KHR_parallel_shader_compile extension, this will always return true.
     */
    isLinked(device) {

        const { extParallelShaderCompile } = device;
        if (extParallelShaderCompile) {
            return device.gl.getProgramParameter(this.glProgram, extParallelShaderCompile.COMPLETION_STATUS_KHR);
        }

        return true;
    }

    /**
     * Truncate the WebGL shader compilation log to just include the error line plus the 5 lines
     * before and after it.
     *
     * @param {string} src - The shader source code.
     * @param {string} infoLog - The info log returned from WebGL on a failed shader compilation.
     * @returns {Array} An array where the first element is the 10 lines of code around the first
     * detected error, and the second element an object storing the error message, line number and
     * complete shader source.
     * @private
     */
    _processError(src, infoLog) {
        const error = { };
        let code = '';

        if (src) {
            const lines = src.split('\n');
            let from = 0;
            let to = lines.length;

            // if error is in the code, only show nearby lines instead of whole shader code
            if (infoLog && infoLog.startsWith('ERROR:')) {
                const match = infoLog.match(/^ERROR:\s(\d+):(\d+):\s*(.+)/);
                if (match) {
                    error.message = match[3];
                    error.line = parseInt(match[2], 10);

                    from = Math.max(0, error.line - 6);
                    to = Math.min(lines.length, error.line + 5);
                }
            }

            // Chrome reports shader errors on lines indexed from 1
            for (let i = from; i < to; i++) {
                const linePrefix = (i + 1 === error.line) ? '> ' : '  ';
                code += `${linePrefix}${i + 1}:\t${lines[i]}\n`;
            }

            error.source = src;
        }

        return [code, error];
    }

    // #if _DEBUG
    /**
     * See {@link Shader#debugReadsUniform}.
     *
     * @param {Shader} shader - The shader.
     * @param {string} name - The name of the uniform.
     * @returns {boolean} Whether the linked program has the uniform active.
     */
    debugReadsUniform(shader, name) {
        return this.uniforms.some(uniform => uniform.scopeId.name === name);
    }
    // #endif
}

export { WebglShader };
