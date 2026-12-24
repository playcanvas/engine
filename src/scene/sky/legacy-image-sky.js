import { SHADERLANGUAGE_WGSL } from '../../platform/graphics/constants.js';
import { ImageSky } from './image-sky.js';

/**
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 */

// the sharp reflections of the cubemap at any roughness, added to the chunk of the image sky
const reflectionGLSL = /* glsl */`
#ifdef SKY_LIGHTING
    vec3 skyReflection(vec3 dir, float roughness, vec3 worldPos) {
        return skyRadiance(dir, 0.0);
    }
#endif
`;

const reflectionWGSL = /* wgsl */`
#ifdef SKY_LIGHTING
    fn skyReflection(dir: vec3f, roughness: f32, worldPos: vec3f) -> vec3f {
        return skyRadiance(dir, 0.0);
    }
#endif
`;

/**
 * An image sky as in engine V2, where a cubemap without environment lighting is reflected, sharp at
 * any roughness, and provides no ambient light. Only the legacy features use it.
 *
 * @ignore
 */
class LegacyImageSky extends ImageSky {
    get reflectsCubemap() {
        return !this.envLighting && !!this.skyCubemap;
    }

    get providesReflections() {
        return this.reflectsCubemap || super.providesReflections;
    }

    get shaderKey() {
        return this.reflectsCubemap ? `legacy_${super.shaderKey}` : super.shaderKey;
    }

    /**
     * @param {GraphicsDevice} device - The graphics device.
     * @param {string} shaderLanguage - The language of the chunk, GLSL or WGSL.
     * @returns {string|undefined} The chunk.
     */
    getChunk(device, shaderLanguage) {
        const chunk = super.getChunk(device, shaderLanguage);
        if (!chunk || !this.reflectsCubemap) {
            return chunk;
        }
        return chunk + (shaderLanguage === SHADERLANGUAGE_WGSL ? reflectionWGSL : reflectionGLSL);
    }
}

export { LegacyImageSky };
