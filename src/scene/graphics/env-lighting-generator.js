import { Debug } from '../../core/debug.js';
import { TEXTUREPROJECTION_OCTAHEDRAL } from '../../platform/graphics/constants.js';
import {
    createEnvLightingAtlas, createLightingSource, createSkyCubemapTexture, prefilterEnvLighting,
    reprojectLightingSource, reprojectSkyCubemap, skyCubemapSize
} from './env-lighting.js';
import { renderSkyToCubemap } from './sky-to-cubemap.js';

/**
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 * @import { Sky } from '../sky/sky.js'
 * @import { Texture } from '../../platform/graphics/texture.js'
 */

/**
 * Lets a texture generated on the GPU from a source render itself again after a lost context is
 * restored, see {@link Texture#regenerate}. The source is held weakly, so the texture does not
 * keep it alive: once it is destroyed or released, the texture stays empty after a restore.
 *
 * @param {Texture} texture - The generated texture.
 * @param {Texture} source - The texture it is generated from.
 * @param {(source: Texture) => void} generate - Generates the texture from the source.
 */
const regenerateOnRestore = (texture, source, generate) => {
    const sourceRef = new WeakRef(source);
    texture.regenerate = () => {
        const alive = sourceRef.deref();
        if (alive?.device) {
            generate(alive);
        }
    };
};

/**
 * Generates environment lighting from a cubemap or an equirect image: its reflections prefiltered
 * at each roughness level, and its ambient light, in one atlas texture. It also converts an image
 * into the cubemap a sky is drawn from.
 *
 * Lighting made once, such as from a loaded .hdr, needs no generator instance:
 * {@link EnvLightingGenerator.createLighting} given a source creates and fills it, and
 * {@link EnvLightingGenerator.createSkyCubemap} creates the sky cubemap. Both return a texture the
 * caller owns, and destroys when it is no longer used. They are rendered on the GPU, and render
 * themselves again from their source when a lost graphics device is restored, as long as the
 * source is kept.
 *
 * Lighting generated again, such as from a probe rendered again, is regenerated in place with an
 * instance: {@link EnvLightingGenerator#lightingFromTexture} writes into a texture from
 * {@link EnvLightingGenerator.createLighting}, so whatever uses it sees the new lighting. Keep one
 * generator for a graphics device while lighting is generated. It keeps the cubemap a source is
 * reprojected into between calls, and releases it in {@link destroy}.
 *
 * @category Graphics
 * @example
 * // made once, from a loaded .hdr
 * const hdr = hdrAsset.resource;
 * const sky = new ImageSky({
 *     envLighting: EnvLightingGenerator.createLighting(app.graphicsDevice, { source: hdr }),
 *     skyCubemap: EnvLightingGenerator.createSkyCubemap(hdr, { halfFloat: true })
 * });
 * app.scene.environment.sky = sky;
 * app.scene.background.sky = sky;
 * @example
 * // regenerated in place, for example from a probe rendered again
 * const generator = new EnvLightingGenerator(app.graphicsDevice);
 * const lighting = EnvLightingGenerator.createLighting(app.graphicsDevice);
 * generator.lightingFromTexture(probeCubemap, lighting);
 * app.scene.environment.sky = new ImageSky({ envLighting: lighting });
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
     * The cubemap a source is reprojected or a sky rendered into before it is prefiltered.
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
     * Creates environment lighting: a square RGBP texture holding the prefiltered reflections and
     * the ambient light. Given a source, it is generated from it at once; otherwise it is empty,
     * to generate into with {@link EnvLightingGenerator#lightingFromTexture}. The caller owns it,
     * and destroys it when it is no longer used. A larger texture keeps more detail in sharp
     * reflections; a roughness looks the same at every size.
     *
     * Generate lighting from the original image rather than from its RGBP sky cubemap, which
     * clips the brightest values, such as the sun. Lighting created from a source is generated
     * again when a lost graphics device is restored, as long as the source is kept.
     *
     * @param {GraphicsDevice} device - The graphics device.
     * @param {object} [options] - The options.
     * @param {number} [options.size] - The width and height of the texture. Defaults to 512.
     * @param {Texture} [options.source] - The cubemap, or the 2D texture in equirect format, to
     * generate the lighting from, read as by {@link EnvLightingGenerator#lightingFromTexture}.
     * @param {number} [options.sourceSize] - The quality options of
     * {@link EnvLightingGenerator#lightingFromTexture}, used with a source.
     * @param {number} [options.numReflectionSamples] - See options.sourceSize.
     * @param {number} [options.numAmbientSamples] - See options.sourceSize.
     * @returns {Texture} The environment lighting.
     * @example
     * const envLighting = EnvLightingGenerator.createLighting(device, { source: hdr });
     */
    static createLighting(device, options = {}) {
        const size = options.size ?? 512;
        Debug.assert(size > 0, 'EnvLightingGenerator.createLighting: the size must be positive');
        const lighting = createEnvLightingAtlas(device, size);
        if (options.source) {
            // the quality options only, as the source is held weakly to regenerate
            const quality = {
                sourceSize: options.sourceSize,
                numReflectionSamples: options.numReflectionSamples,
                numAmbientSamples: options.numAmbientSamples
            };
            const generate = (source) => {
                const generator = new EnvLightingGenerator(device);
                generator.lightingFromTexture(source, lighting, quality);
                generator.destroy();
            };
            generate(options.source);
            regenerateOnRestore(lighting, options.source, generate);
        }
        return lighting;
    }

    /**
     * Creates the cubemap a sky is drawn from, and takes sharp reflections from, converted on the
     * GPU from a cubemap or an equirect texture, such as a loaded .hdr. The caller owns it, and
     * destroys it when it is no longer used.
     *
     * It is RGBP by default, without mipmaps, as RGBP values cannot be averaged. With halfFloat it
     * is half float with mipmaps where the device can render half float, and RGBP otherwise: twice
     * the memory, for correct filtering and the full brightness of the sun in sharp reflections.
     *
     * It is generated again when a lost graphics device is restored, as long as the source is
     * kept.
     *
     * @param {Texture} source - The cubemap, or the 2D texture in equirect format. A 2D texture is
     * read as an equirect, unless its projection is octahedral.
     * @param {object} [options] - The options.
     * @param {number} [options.size] - The width and height of each face. Defaults to the size of
     * a cubemap source, or a quarter of the width of an equirect, about as sharp at the horizon.
     * @param {boolean} [options.halfFloat] - Whether to make it half float where the device can
     * render it. Defaults to false.
     * @returns {Texture} The sky cubemap.
     * @example
     * const skyCubemap = EnvLightingGenerator.createSkyCubemap(hdr, { halfFloat: true });
     * app.scene.background.sky = new ImageSky({ skyCubemap });
     */
    static createSkyCubemap(source, options = {}) {
        const size = options.size ?? skyCubemapSize(source);
        Debug.assert(size > 0, 'EnvLightingGenerator.createSkyCubemap: the size must be positive');
        const cubemap = createSkyCubemapTexture(source.device, size, !!options.halfFloat);
        const generate = from => reprojectSkyCubemap(from, cubemap);
        generate(source);
        regenerateOnRestore(cubemap, source, generate);
        return cubemap;
    }

    /**
     * Generates environment lighting from a cubemap or an equirect texture into a target. A 2D
     * texture is read as an equirect, unless its projection is octahedral. A cubemap with mipmaps
     * is prefiltered directly; any other source is first reprojected into a cubemap the generator
     * keeps. Generating into the same target again updates it in place.
     *
     * @param {Texture} source - The cubemap, or the 2D texture in equirect format.
     * @param {Texture} target - The texture to write the lighting into, created by
     * {@link EnvLightingGenerator.createLighting}.
     * @param {object} [options] - The quality options.
     * @param {number} [options.sourceSize] - The width and height of each face of the cubemap a
     * source is reprojected into before it is prefiltered. Defaults to 128. Not used for a cubemap
     * with mipmaps.
     * @param {number} [options.numReflectionSamples] - The number of samples of the rough
     * reflections. Defaults to 1024.
     * @param {number} [options.numAmbientSamples] - The number of samples of the ambient light.
     * Defaults to 2048.
     */
    lightingFromTexture(source, target, options) {
        Debug.assert(!target.cubemap && target.width === target.height,
            'EnvLightingGenerator#lightingFromTexture: the target must be a square 2D texture, see EnvLightingGenerator.createLighting', target);
        Debug.call(() => {
            if (!source.cubemap && source.projection !== TEXTUREPROJECTION_OCTAHEDRAL && source.width !== source.height * 2) {
                Debug.warnOnce(`EnvLightingGenerator#lightingFromTexture: the 2D source ${source.name} is read as an equirect, but is not twice as wide as it is high`);
            }
        });

        // a cubemap with mipmaps can be prefiltered as it is, such as a probe rendered each frame
        if (source.cubemap && source.mipmaps) {
            prefilterEnvLighting(source, target, options);
            return;
        }

        const lightingSource = this._getLightingSource(options?.sourceSize || 128);
        reprojectLightingSource(source, lightingSource);
        prefilterEnvLighting(lightingSource, target, options);
    }

    /**
     * Generates environment lighting from the radiance of a sky into a target, in one frame: the
     * sky is rendered without blur into a cubemap the generator keeps, which is then prefiltered.
     * The lighting matches what the sky draws, as both come from its radiance, apart from what the
     * sky leaves out as it already lights the scene as a light, such as its sun, see {@link Sky}.
     * Generating into the same target again updates it in place, such as when the sky changes; when
     * to do so is up to the caller.
     *
     * @param {Sky} sky - The sky.
     * @param {Texture} target - The texture to write the lighting into, created by
     * {@link EnvLightingGenerator.createLighting}.
     * @param {object} [options] - The quality options.
     * @param {number} [options.sourceSize] - The width and height of each face of the cubemap the
     * sky is rendered into. Defaults to 128.
     * @param {number} [options.numReflectionSamples] - The number of samples of the rough
     * reflections. Defaults to 1024.
     * @param {number} [options.numAmbientSamples] - The number of samples of the ambient light.
     * Defaults to 2048.
     * @ignore
     */
    lightingFromSky(sky, target, options) {
        Debug.assert(!target.cubemap && target.width === target.height,
            'EnvLightingGenerator#lightingFromSky: the target must be a square 2D texture, see EnvLightingGenerator.createLighting', target);

        const lightingSource = this._getLightingSource(options?.sourceSize || 128);
        renderSkyToCubemap(sky, lightingSource);
        prefilterEnvLighting(lightingSource, target, options);
    }

    /**
     * Returns the cubemap a source is reprojected or rendered into before it is prefiltered, of
     * the given size.
     *
     * @param {number} size - The width and height of each face.
     * @returns {Texture} The cubemap.
     * @private
     */
    _getLightingSource(size) {
        if (this._lightingSource?.width !== size) {
            this._lightingSource?.destroy();
            this._lightingSource = createLightingSource(this.device, size);
        }
        return this._lightingSource;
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
