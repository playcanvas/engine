import { SHADERLANGUAGE_WGSL, UNIFORMTYPE_TEXTURE2D } from '../../platform/graphics/constants.js';
import { ChunkUtils } from '../shader-lib/chunk-utils.js';
import glslSphereMapSky from '#glsl/scene/sky/glsl/sphere-map-sky.js';
import wgslSphereMapSky from '#wgsl/scene/sky/wgsl/sphere-map-sky.js';
import { Sky } from './sky.js';

/**
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 * @import { Texture } from '../../platform/graphics/texture.js'
 */

/**
 * A sky of a sphere map: a single image of a mirror ball reflecting its surroundings, a cheap source
 * of stylized reflections. The reflected ball always faces the camera, so the reflections turn with
 * it, instead of staying in place in the world.
 *
 * It provides reflections only. The ambient light comes from elsewhere: for the environment of a
 * material from the scene, and for that of the scene from {@link Scene#ambientLight}. The reflections
 * are sharp at any roughness.
 *
 * When drawn by {@link Background}, it stays in place in the world, as any other sky, and is sharp at
 * any blur. It matches the reflections when the camera looks along the negative z axis. The image has
 * the least detail behind the ball, which is the direction of the negative z axis, before the rotation
 * of the background.
 *
 * The ball fills the image, touching its sides, and the first row of the image is the bottom of the
 * ball, so the image looks upside down in an image viewer.
 *
 * @category Graphics
 * @example
 * // reflect a sphere map in a material, still lit by the ambient light of the scene
 * const environment = new Environment();
 * environment.sky = new SphereMapSky(sphereMapAsset.resource);
 * material.environment = environment;
 * material.update();
 */
class SphereMapSky extends Sky {
    // The chunk names the texture `{SKY}_sphereMap`

    /**
     * The sphere map, a 2D texture, or null. The sky does not own it: destroy it when it is no longer
     * used. It can be replaced at any time.
     *
     * @type {Texture|null}
     */
    texture;

    /**
     * The defines of the chunk.
     *
     * @type {Map<string, string|boolean>}
     * @private
     */
    _defines = new Map();

    /**
     * The names of the texture, for each prefix the chunk is included with.
     *
     * @type {Map<string, string>}
     * @private
     */
    _names = new Map();

    /**
     * Creates a new SphereMapSky.
     *
     * @param {Texture|null} [texture] - The sphere map, see {@link SphereMapSky#texture}.
     */
    constructor(texture = null) {
        super();
        this.texture = texture;
    }

    /** @ignore */
    get visible() {
        return !!this.texture;
    }

    /** @ignore */
    get providesReflections() {
        return !!this.texture;
    }

    /** @ignore */
    get shaderKey() {
        return `sphere_${this.texture ? this.texture.encoding : '-'}`;
    }

    /**
     * @param {GraphicsDevice} device - The graphics device.
     * @param {string} shaderLanguage - The language of the chunk, GLSL or WGSL.
     * @returns {string} The chunk.
     * @ignore
     */
    getChunk(device, shaderLanguage) {
        return shaderLanguage === SHADERLANGUAGE_WGSL ? wgslSphereMapSky : glslSphereMapSky;
    }

    /**
     * @type {Map<string, string|boolean>}
     * @ignore
     */
    get defines() {
        this._defines.set('{sphereMapDecode}', ChunkUtils.decodeFunc(this.texture?.encoding));
        return this._defines;
    }

    /**
     * @param {{ setParameter: (name: string, value: any, type: number) => void }} target - Receives the values.
     * @param {string} prefix - The prefix the chunk is included with.
     * @ignore
     */
    setParameters(target, prefix) {
        if (this.texture) {
            let name = this._names.get(prefix);
            if (!name) {
                name = `${prefix}_sphereMap`;
                this._names.set(prefix, name);
            }
            target.setParameter(name, this.texture, UNIFORMTYPE_TEXTURE2D);
        }
    }

    /**
     * @param {number} blur - The blur.
     * @returns {Texture|null} The texture.
     * @ignore
     */
    getDisplayedTexture(blur) {
        return this.texture;
    }
}

export { SphereMapSky };
