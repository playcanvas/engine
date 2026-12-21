import { ChunkUtils } from '../shader-lib/chunk-utils.js';
import { ShaderChunks } from '../shader-lib/shader-chunks.js';
import { Sky } from './sky.js';

/**
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 * @import { Texture } from '../../platform/graphics/texture.js'
 */

/**
 * A sky made of textures: a sharp cubemap displayed without blur, and environment lighting, the
 * prefiltered atlas that lights the scene and provides the blurred levels. Either can be missing:
 * without a cubemap level 0 of the environment lighting is displayed, and without environment
 * lighting the cubemap is displayed at any blur, and the sky lights nothing. The chunk names the
 * textures `{SKY}_skybox` and `{SKY}_envAtlas`.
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
     * The defines of the chunk, rebuilt when the shader key changes.
     *
     * @type {Map<string, string|boolean>}
     * @private
     */
    _defines = new Map();

    /**
     * The shader key the defines were built for.
     *
     * @type {string|null}
     * @private
     */
    _definesKey = null;

    /**
     * The names of the textures, for each prefix the chunk is included with.
     *
     * @type {Map<string, string[]>}
     * @private
     */
    _names = new Map();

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
        return `image_${skyCubemap ? skyCubemap.encoding : '-'}_${envLighting ? envLighting.encoding : '-'}`;
    }

    /**
     * @param {GraphicsDevice} device - The graphics device.
     * @param {string} shaderLanguage - The language of the chunk, GLSL or WGSL.
     * @returns {string|undefined} The chunk, or undefined if the device has none in the language.
     */
    getChunk(device, shaderLanguage) {
        return ShaderChunks.get(device, shaderLanguage).get('imageSkyPS');
    }

    /**
     * @type {Map<string, string|boolean>}
     */
    get defines() {
        const key = this.shaderKey;
        if (key !== this._definesKey) {
            this._definesKey = key;

            const { envLighting, skyCubemap } = this;
            const defines = this._defines;
            defines.clear();
            if (skyCubemap) {
                defines.set('IMAGESKY_CUBEMAP', true);
                defines.set('{skyCubemapDecode}', ChunkUtils.decodeFunc(skyCubemap.encoding));
            }
            if (envLighting) {
                defines.set('IMAGESKY_ENVATLAS', true);
                defines.set('{envAtlasDecode}', ChunkUtils.decodeFunc(envLighting.encoding));
            }
        }
        return this._defines;
    }

    /**
     * @param {{ setParameter: (name: string, value: any) => void }} target - Receives the values,
     * such as the material including the sky.
     * @param {string} prefix - The prefix the chunk of the sky is included with.
     */
    setParameters(target, prefix) {
        let names = this._names.get(prefix);
        if (!names) {
            names = [`${prefix}_skybox`, `${prefix}_envAtlas`];
            this._names.set(prefix, names);
        }
        // only the textures the chunk declares, which are the ones the sky has
        const { skyCubemap, envLighting } = this;
        if (skyCubemap) {
            target.setParameter(names[0], skyCubemap);
        }
        if (envLighting) {
            target.setParameter(names[1], envLighting);
        }
    }
}

export { ImageSky };
