import { Debug } from '../../core/debug.js';
import { TEXTUREPROJECTION_OCTAHEDRAL } from '../../platform/graphics/constants.js';
import {
    createEnvLightingAtlas, createLightingSource, prefilterEnvLighting, reprojectLightingSource
} from './env-lighting.js';

/**
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 * @import { Texture } from '../../platform/graphics/texture.js'
 */

/**
 * Generates environment lighting from a cubemap or an equirect image: its reflections prefiltered
 * at each roughness level, and its ambient light, in one atlas texture.
 *
 * Create one generator for a graphics device and keep it while lighting is generated. It keeps the
 * cubemap a source is reprojected into between calls, and releases it in {@link destroy}. The
 * lighting is written into a texture the caller creates with {@link EnvLightingGenerator.createTarget}
 * and owns; generating into it again updates it in place, so whatever uses it sees the new
 * lighting.
 *
 * @category Graphics
 * @example
 * const generator = new EnvLightingGenerator(app.graphicsDevice);
 * const lighting = EnvLightingGenerator.createTarget(app.graphicsDevice, 512);
 * generator.fromTexture(hdrTexture, lighting);
 * app.scene.envAtlas = lighting;
 *
 * // later, regenerate in place, for example from a probe rendered again
 * generator.fromTexture(probeCubemap, lighting);
 *
 * // the generator only releases its own resources, never a target
 * generator.destroy();
 */
class EnvLightingGenerator {
    /**
     * The graphics device the generator renders with.
     *
     * @type {GraphicsDevice}
     * @readonly
     */
    device;

    /**
     * The cubemap a source is reprojected into before it is prefiltered.
     *
     * @type {Texture|null}
     * @private
     */
    _lightingSource = null;

    /**
     * Creates a new EnvLightingGenerator.
     *
     * @param {GraphicsDevice} device - The graphics device used to generate the lighting.
     */
    constructor(device) {
        this.device = device;
    }

    /**
     * Creates a texture to generate environment lighting into: a square 2D texture in the format
     * of runtime environment lighting. The caller owns it, and destroys it when it is no longer
     * used. A larger texture keeps more detail in sharp reflections; a roughness looks the same at
     * every size.
     *
     * @param {GraphicsDevice} device - The graphics device.
     * @param {number} [size] - The width and height of the texture. Defaults to 512.
     * @returns {Texture} The texture.
     */
    static createTarget(device, size = 512) {
        Debug.assert(size > 0, 'EnvLightingGenerator.createTarget: the size must be positive');
        return createEnvLightingAtlas(device, size);
    }

    /**
     * Generates environment lighting from a cubemap or an equirect texture into a target. A 2D
     * texture is read as an equirect, unless its projection is octahedral. A cubemap with mipmaps
     * is prefiltered directly; any other source is first reprojected into a cubemap the generator
     * keeps. Generating into the same target again updates it in place.
     *
     * @param {Texture} source - The cubemap, or the 2D texture in equirect format.
     * @param {Texture} target - The texture to write the lighting into, created by
     * {@link EnvLightingGenerator.createTarget}.
     * @param {object} [options] - The quality options.
     * @param {number} [options.sourceSize] - The width and height of each face of the cubemap a
     * source is reprojected into before it is prefiltered. Defaults to 128. Not used for a cubemap
     * with mipmaps.
     * @param {number} [options.numReflectionSamples] - The number of samples of the rough
     * reflections. Defaults to 1024.
     * @param {number} [options.numAmbientSamples] - The number of samples of the ambient light.
     * Defaults to 2048.
     */
    fromTexture(source, target, options) {
        Debug.assert(!target.cubemap && target.width === target.height,
            'EnvLightingGenerator#fromTexture: the target must be a square 2D texture, see EnvLightingGenerator.createTarget', target);
        Debug.call(() => {
            if (!source.cubemap && source.projection !== TEXTUREPROJECTION_OCTAHEDRAL && source.width !== source.height * 2) {
                Debug.warnOnce(`EnvLightingGenerator#fromTexture: the 2D source ${source.name} is read as an equirect, but is not twice as wide as it is high`);
            }
        });

        // a cubemap with mipmaps can be prefiltered as it is, such as a probe rendered each frame
        if (source.cubemap && source.mipmaps) {
            prefilterEnvLighting(source, target, options);
            return;
        }

        const sourceSize = options?.sourceSize || 128;
        if (this._lightingSource?.width !== sourceSize) {
            this._lightingSource?.destroy();
            this._lightingSource = createLightingSource(this.device, sourceSize);
        }

        reprojectLightingSource(source, this._lightingSource);
        prefilterEnvLighting(this._lightingSource, target, options);
    }

    /**
     * Releases the resources the generator keeps between calls. Targets are owned by the caller,
     * and are not destroyed.
     */
    destroy() {
        this._lightingSource?.destroy();
        this._lightingSource = null;
    }
}

export { EnvLightingGenerator };
