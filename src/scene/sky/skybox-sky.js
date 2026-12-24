import { ImageSky } from './image-sky.js';

/**
 * @import { Scene } from '../scene.js'
 * @import { Texture } from '../../platform/graphics/texture.js'
 */

// The sky made of the skybox of the scene: the cubemap asset of its settings, and the skybox
// properties of engine V2, which both set the textures of the same sky. Only the features of
// cubemap assets and of the legacy sky import this module, so other applications do not bundle it.

/**
 * Assigns the sky made of the skybox to the environment and the background, after a texture of it
 * was set. Removing a texture leaves another sky given to either alone, and removing both leaves
 * them without a sky, or with the ambient light of engine V2 when the legacy sky feature is used.
 *
 * @param {Scene} scene - The scene.
 * @param {Texture|null} texture - The texture set.
 * @ignore
 */
const assignSkyboxSky = (scene, texture) => {
    const { _skyboxSky: sky, environment, background } = scene;
    if (texture) {
        environment.sky = sky;
        background.sky = sky;
    } else if (!sky.envLighting && !sky.skyCubemap) {
        if (environment.sky === sky) {
            environment.sky = sky.ambientSky ?? null;
        }
        if (background.sky === sky) {
            background.sky = null;
        }
    }
};

/**
 * Sets the textures of the sky made of the skybox. The first textures assign it to the environment
 * and the background, and without textures it is removed from them. Replacing its textures, as when
 * the faces of the asset load, leaves another sky assigned since in place.
 *
 * @param {Scene} scene - The scene.
 * @param {Texture[]|null} [textures] - The resources of a cubemap asset: the cubemap, followed by
 * the environment lighting.
 * @ignore
 */
const setSkyboxTextures = (scene, textures) => {
    const sky = (scene._skyboxSky ??= new ImageSky());
    const replaced = sky.skyCubemap ?? sky.envLighting;
    sky.skyCubemap = textures?.[0] || null;
    sky.envLighting = textures?.[1] || null;
    const texture = sky.skyCubemap ?? sky.envLighting;
    if (!replaced || !texture) {
        assignSkyboxSky(scene, texture);
    }
};

export { assignSkyboxSky, setSkyboxTextures };
