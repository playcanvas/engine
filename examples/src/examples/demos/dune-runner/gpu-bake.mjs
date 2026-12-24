// Helpers for making textures on the graphics card, once, as the scene loads.
//
// Every map of the desert is worked out by a shader drawing into a texture. The shaders address the maps by
// texel - `gl_FragCoord` and `pcPosition` - and never by the uv of the quad, so a map comes out the same on
// WebGL2 and on WebGPU, which store render targets a different way up.

import {
    ADDRESS_CLAMP_TO_EDGE,
    ADDRESS_REPEAT,
    FILTER_LINEAR,
    FILTER_LINEAR_MIPMAP_LINEAR,
    FILTER_NEAREST,
    RenderTarget,
    SEMANTIC_POSITION,
    ShaderUtils,
    Texture,
    drawQuadWithShader
} from 'playcanvas';

/**
 * @import { GraphicsDevice, Shader } from 'playcanvas'
 */

/**
 * Creates an empty square map.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @param {string} name - Its name.
 * @param {number} size - Its width and height, in texels.
 * @param {number} format - The pixel format, one of the PIXELFORMAT_ constants.
 * @param {object} [options] - The options.
 * @param {boolean} [options.linear] - Whether it is filtered. Defaults to true.
 * @param {boolean} [options.repeat] - Whether it repeats. Defaults to true.
 * @param {boolean} [options.mipmaps] - Whether it has mipmaps. Defaults to false.
 * @param {number} [options.anisotropy] - How many samples it is filtered with when seen at an angle.
 * @returns {Texture} The map.
 */
export const createMap = (device, name, size, format, options = {}) => {
    const { linear = true, repeat = true, mipmaps = false, anisotropy = 1 } = options;
    const address = repeat ? ADDRESS_REPEAT : ADDRESS_CLAMP_TO_EDGE;
    return new Texture(device, {
        name,
        width: size,
        height: size,
        format,
        mipmaps,
        minFilter: linear ? (mipmaps ? FILTER_LINEAR_MIPMAP_LINEAR : FILTER_LINEAR) : FILTER_NEAREST,
        magFilter: linear ? FILTER_LINEAR : FILTER_NEAREST,
        addressU: address,
        addressV: address,
        anisotropy
    });
};

/**
 * Creates a shader which works out a map, one texel at a time.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @param {string} name - A unique name.
 * @param {string} fragmentGLSL - The GLSL source of the fragment shader.
 * @param {string} fragmentWGSL - The WGSL source of the fragment shader.
 * @returns {Shader} The shader.
 */
export const createBakeShader = (device, name, fragmentGLSL, fragmentWGSL) =>
    ShaderUtils.createShader(device, {
        uniqueName: `Bake${name}`,
        attributes: { aPosition: SEMANTIC_POSITION },
        vertexChunk: 'quadVS',
        fragmentGLSL,
        fragmentWGSL
    });

/**
 * Works out a map, and its mipmaps when it has them.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @param {Texture} map - The map.
 * @param {Shader} shader - The shader, see {@link createBakeShader}.
 * @param {Object<string, any>} [uniforms] - The values of the uniforms and the textures it reads.
 */
export const bakeMap = (device, map, shader, uniforms = {}) => {
    for (const [name, value] of Object.entries(uniforms)) {
        device.scope.resolve(name).setValue(value);
    }
    const target = new RenderTarget({ name: map.name, colorBuffer: map, depth: false, mipLevel: 0 });
    drawQuadWithShader(device, target, shader, undefined, undefined, `Bake${map.name}`);
    target.destroy();
    if (map.mipmaps) {
        map.generateMipmaps();
    }
};

/**
 * Works out a map in many steps, each of them from the result of the one before.
 *
 * @param {GraphicsDevice} device - The graphics device.
 * @param {Texture[]} maps - Two maps to go back and forth between. The first has the starting point in it.
 * @param {Shader} shader - The shader of a step.
 * @param {string} source - The name of the texture the shader reads the last step from.
 * @param {number} steps - The number of steps.
 * @param {(step: number) => Object<string, any>} [uniforms] - Returns the uniforms of a step.
 * @returns {Texture} The one of the maps the result is in.
 */
export const bakeSteps = (device, maps, shader, source, steps, uniforms) => {
    let [from, to] = maps;
    for (let i = 0; i < steps; i++) {
        bakeMap(device, to, shader, { ...uniforms?.(i), [source]: from });
        [from, to] = [to, from];
    }
    return from;
};
