import { Debug } from '../../core/debug.js';
import { MIPMAPFILTER_NONE, RENDERTARGET_ORIGIN_BOTTOM, SEMANTIC_POSITION } from '../../platform/graphics/constants.js';
import { BlendState } from '../../platform/graphics/blend-state.js';
import { DebugGraphics } from '../../platform/graphics/debug-graphics.js';
import { RenderTarget } from '../../platform/graphics/render-target.js';
import { ChunkUtils } from '../shader-lib/chunk-utils.js';
import { getProgramLibrary } from '../shader-lib/get-program-library.js';
import { ShaderUtils } from '../shader-lib/shader-utils.js';
import { drawQuadWithShader } from './quad-render-utils.js';

/**
 * @import { Sky } from '../sky/sky.js'
 * @import { Texture } from '../../platform/graphics/texture.js'
 */

// the prefix the sky is included in the face shader with
const SKY_PREFIX = 'skySource';

// the uv of the quad, unmodified
const _uvMod = [1, 1, 0, 0];

/**
 * Renders the radiance of a sky, without blur, into each face of a cubemap, encoded for it. A
 * cubemap with mipmaps gets them generated as each face is rendered.
 *
 * @param {Sky} sky - The sky.
 * @param {Texture} target - The cubemap.
 */
const renderSkyToCubemap = (sky, target) => {
    Debug.assert(target.cubemap, 'renderSkyToCubemap: the target must be a cubemap', target);
    const device = target.device;

    const encodeFunc = ChunkUtils.encodeFunc(target.encoding);
    const shaderKey = `SkyToCubemap:${sky.shaderKey}_${encodeFunc}`;

    let shader = getProgramLibrary(device).getCachedShader(shaderKey);
    if (!shader) {
        const chunk = sky.getChunk(device, device.shaderLanguage);
        Debug.assert(chunk !== undefined || !device.processShaders, `renderSkyToCubemap: the sky has no shader chunk for the device, ${sky.constructor.name}`);

        const defines = new Map(sky.defines);
        defines.set('{SKY}', SKY_PREFIX);

        // lets the sky leave out what already lights the scene as a light, such as its sun
        defines.set('SKY_LIGHTING_SOURCE', true);
        defines.set('{ENCODE_FUNC}', encodeFunc);

        shader = ShaderUtils.createShader(device, {
            uniqueName: shaderKey,
            attributes: { vertex_position: SEMANTIC_POSITION },
            vertexChunk: 'reprojectVS',
            fragmentChunk: 'skyToCubemapPS',
            fragmentIncludes: new Map([['skyPS', chunk ?? '']]),
            fragmentDefines: defines
        });
    }

    DebugGraphics.pushGpuMarker(device, 'SkyToCubemap');

    device.setBlendState(BlendState.NOBLEND);
    const scope = device.scope;
    scope.resolve('uvMod').setValue(_uvMod);

    // the values of the sky, set right before they are read
    sky.setParameters({
        setParameter: (name, value) => scope.resolve(name).setValue(value)
    }, SKY_PREFIX);

    // the faces are rendered without generating the mipmaps, which are generated once after them,
    // as WebGL generates the mipmaps of all faces of a cubemap each time
    const faceId = scope.resolve('skyCubemapFace');
    for (let face = 0; face < 6; face++) {
        const renderTarget = new RenderTarget({
            colorBuffer: target,
            face: face,
            mipLevel: 0,
            depth: false,
            origin: RENDERTARGET_ORIGIN_BOTTOM
        });
        faceId.setValue(face);
        drawQuadWithShader(device, renderTarget, shader, undefined, undefined, 'SkyToCubemap');
        renderTarget.destroy();
    }

    if (target.mipmaps && target.mipmapFilter !== MIPMAPFILTER_NONE) {
        target.generateMipmaps();
    }

    DebugGraphics.popGpuMarker(device);
};

export { renderSkyToCubemap };
