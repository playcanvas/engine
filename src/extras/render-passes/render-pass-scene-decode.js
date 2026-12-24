import { SEMANTIC_POSITION, SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL } from '../../platform/graphics/constants.js';
import { RenderPassShaderQuad } from '../../scene/graphics/render-pass-shader-quad.js';
import { ShaderChunks } from '../../scene/shader-lib/shader-chunks.js';
import { ShaderUtils } from '../../scene/shader-lib/shader-utils.js';
import glslSceneDecodePS from './glsl/scene-decode-ps.js';
import wgslSceneDecodePS from './wgsl/scene-decode-ps.js';

/**
 * @import { Texture } from '../../platform/graphics/texture.js'
 */

/**
 * Render pass which decodes the scene, rendered gamma encoded, to linear space, for the passes
 * which follow it. See {@link CameraFrame#rendering}.
 *
 * @ignore
 */
class RenderPassSceneDecode extends RenderPassShaderQuad {
    /**
     * The gamma encoded scene texture, of the size of the render target.
     *
     * @type {Texture|null}
     */
    sourceTexture = null;

    constructor(device) {
        super(device);

        ShaderChunks.get(device, SHADERLANGUAGE_GLSL).set('sceneDecodePS', glslSceneDecodePS);
        ShaderChunks.get(device, SHADERLANGUAGE_WGSL).set('sceneDecodePS', wgslSceneDecodePS);

        this.shader = ShaderUtils.createShader(device, {
            uniqueName: 'SceneDecodeShader',
            attributes: { aPosition: SEMANTIC_POSITION },
            vertexChunk: 'quadVS',
            fragmentChunk: 'sceneDecodePS'
        });

        this.sourceTextureId = device.scope.resolve('sourceTexture');
    }

    execute() {
        this.sourceTextureId.setValue(this.sourceTexture);
        super.execute();
    }
}

export { RenderPassSceneDecode };
