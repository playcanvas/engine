import {
    ADDRESS_CLAMP_TO_EDGE, FILTER_LINEAR, UNIFORMTYPE_TEXTURE2D, UNIFORMTYPE_TEXTURECUBE
} from '../../platform/graphics/constants.js';
import { ChunkUtils } from '../shader-lib/chunk-utils.js';
import { ShaderChunks } from '../shader-lib/shader-chunks.js';
import { Sky } from './sky.js';

/**
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 * @import { Texture } from '../../platform/graphics/texture.js'
 */

/**
 * A sky made of textures: prefiltered environment lighting, which lights the scene, and a sharp
 * cubemap, blended into the sharp reflections. Assign it to {@link Environment#sky} to light the
 * scene, and to {@link Background#sky} to draw it behind the scene.
 *
 * Without environment lighting it lights nothing, and is drawn sharp at any blur. Without a cubemap
 * it is drawn, and reflected, from the environment lighting alone, which holds less detail.
 *
 * Both textures are made from a loaded image by {@link EnvLightingGenerator}. The sky does not own
 * them: destroy them when they are no longer used. They can be replaced at any time.
 *
 * @category Graphics
 * @example
 * // light the scene from a loaded .hdr
 * const hdr = hdrAsset.resource;
 * app.scene.environment.sky = new ImageSky({
 *     envLighting: EnvLightingGenerator.createLighting(app.graphicsDevice, { source: hdr }),
 *     skyCubemap: EnvLightingGenerator.createSkyCubemap(hdr)
 * });
 */
class ImageSky extends Sky {
    // The chunk names the textures `{SKY}_skybox` and `{SKY}_envAtlas`

    /**
     * The sharp cubemap, or null.
     *
     * @type {Texture|null}
     */
    skyCubemap = null;

    /**
     * @type {Texture|null}
     * @private
     */
    _envLighting = null;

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
     * Creates a new ImageSky.
     *
     * @param {object} [options] - The textures of the sky.
     * @param {Texture|null} [options.envLighting] - The prefiltered environment lighting, see
     * {@link EnvLightingGenerator.createLighting}.
     * @param {Texture|null} [options.skyCubemap] - The sharp cubemap, see
     * {@link EnvLightingGenerator.createSkyCubemap}.
     */
    constructor({ envLighting = null, skyCubemap = null } = {}) {
        super();
        this.envLighting = envLighting;
        this.skyCubemap = skyCubemap;
    }

    /**
     * Sets the prefiltered environment lighting, or null.
     *
     * @type {Texture|null}
     */
    set envLighting(value) {
        if (value !== this._envLighting) {
            this._envLighting = value;

            // the options its regions are sampled with
            if (value) {
                value.addressU = ADDRESS_CLAMP_TO_EDGE;
                value.addressV = ADDRESS_CLAMP_TO_EDGE;
                value.minFilter = FILTER_LINEAR;
                value.magFilter = FILTER_LINEAR;
                value.mipmaps = false;
            }
        }
    }

    /**
     * Gets the prefiltered environment lighting, or null.
     *
     * @type {Texture|null}
     */
    get envLighting() {
        return this._envLighting;
    }

    /** @ignore */
    get visible() {
        return !!(this.envLighting || this.skyCubemap);
    }

    /** @ignore */
    get providesAmbient() {
        return !!this.envLighting;
    }

    /** @ignore */
    get providesReflections() {
        return !!this.envLighting;
    }

    /** @ignore */
    get shaderKey() {
        const { envLighting, skyCubemap } = this;
        return `image_${skyCubemap ? skyCubemap.encoding : '-'}_${envLighting ? envLighting.encoding : '-'}`;
    }

    /**
     * @param {GraphicsDevice} device - The graphics device.
     * @param {string} shaderLanguage - The language of the chunk, GLSL or WGSL.
     * @returns {string|undefined} The chunk, or undefined if the device has none in the language.
     * @ignore
     */
    getChunk(device, shaderLanguage) {
        return ShaderChunks.get(device, shaderLanguage).get('imageSkyPS');
    }

    /**
     * @type {Map<string, string|boolean>}
     * @ignore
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
     * @param {{ setParameter: (name: string, value: any, type: number) => void }} target - Receives the values,
     * such as the material including the sky.
     * @param {string} prefix - The prefix the chunk of the sky is included with.
     * @ignore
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
            target.setParameter(names[0], skyCubemap, UNIFORMTYPE_TEXTURECUBE);
        }
        if (envLighting) {
            target.setParameter(names[1], envLighting, UNIFORMTYPE_TEXTURE2D);
        }
    }

    /**
     * @param {number} blur - The blur.
     * @returns {Texture|null} The texture.
     * @ignore
     */
    getDisplayedTexture(blur) {
        const { skyCubemap, envLighting } = this;
        return blur ? (envLighting || skyCubemap) : (skyCubemap || envLighting);
    }
}

export { ImageSky };
