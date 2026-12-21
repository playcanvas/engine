import { SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL } from '../../platform/graphics/constants.js';
import { ChunkUtils } from '../shader-lib/chunk-utils.js';
import { ShaderChunks } from '../shader-lib/shader-chunks.js';
import { Sky } from './sky.js';

/**
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 * @import { Material } from '../materials/material.js'
 * @import { Texture } from '../../platform/graphics/texture.js'
 */

/**
 * A sky made of textures: a sharp cubemap displayed without blur, and environment lighting, the
 * prefiltered atlas that lights the scene and provides the blurred levels. Either can be missing:
 * without a cubemap level 0 of the environment lighting is displayed, and without environment
 * lighting the cubemap is displayed at any blur.
 *
 * @ignore
 */
class ImageSky extends Sky {
    /**
     * The prefiltered environment lighting atlas, or null.
     *
     * @type {Texture|null}
     */
    envLighting = null;

    /**
     * The sharp cubemap, or null.
     *
     * @type {Texture|null}
     */
    skyCubemap = null;

    /**
     * @param {object} [options] - The textures of the sky.
     * @param {Texture|null} [options.envLighting] - The prefiltered environment lighting atlas.
     * @param {Texture|null} [options.skyCubemap] - The sharp cubemap.
     */
    constructor({ envLighting = null, skyCubemap = null } = {}) {
        super();
        this.envLighting = envLighting;
        this.skyCubemap = skyCubemap;
    }

    get providesAmbient() {
        return !!this.envLighting;
    }

    get providesReflections() {
        return !!this.envLighting;
    }

    get providesBlur() {
        return true;
    }

    get shaderKey() {
        const { envLighting, skyCubemap } = this;
        return `${skyCubemap ? skyCubemap.encoding : '-'}_${envLighting ? envLighting.encoding : '-'}`;
    }

    /**
     * @param {GraphicsDevice} device - The graphics device.
     * @param {Material} material - The material including the sky.
     */
    setupMaterial(device, material) {
        const { envLighting, skyCubemap } = this;
        // the chunks of the languages the device has, as only those are installed
        for (const language of [SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL]) {
            const chunk = ShaderChunks.get(device, language).get('imageSkyPS');
            if (chunk) {
                material.getShaderChunks(language).set('skyPS', chunk);
            }
        }
        material.setDefine('IMAGESKY_CUBEMAP', !!skyCubemap);
        material.setDefine('IMAGESKY_ENVLIGHTING', !!envLighting);
        if (skyCubemap) {
            material.setDefine('{skyCubemapDecode}', ChunkUtils.decodeFunc(skyCubemap.encoding));
        }
        if (envLighting) {
            material.setDefine('{envAtlasDecode}', ChunkUtils.decodeFunc(envLighting.encoding));
        }
    }

    /**
     * @param {Material} material - The material including the sky.
     */
    setParameters(material) {
        if (this.skyCubemap) {
            material.setParameter('sky_cubemap', this.skyCubemap);
        }
        if (this.envLighting) {
            material.setParameter('sky_envLighting', this.envLighting);
        }
    }
}

export { ImageSky };
