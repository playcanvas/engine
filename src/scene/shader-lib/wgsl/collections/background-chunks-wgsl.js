import { SHADERLANGUAGE_WGSL } from '../../../../platform/graphics/constants.js';
import imageSkyPS from '../chunks/skybox/frag/imageSky.js';
import skyboxPS from '../chunks/skybox/frag/skybox.js';
import skyboxVS from '../chunks/skybox/vert/skybox.js';

/**
 * @import { ShaderChunkCollection } from '../../../../platform/graphics/shader-chunk-collection.js'
 */

/**
 * The WGSL shader chunks of the background: the sky drawn behind the scene.
 *
 * @type {ShaderChunkCollection}
 * @ignore
 */
export const backgroundChunksWGSL = {
    language: SHADERLANGUAGE_WGSL,
    chunks: {
        imageSkyPS,
        skyboxPS,
        skyboxVS
    }
};

/**
 * The background chunks that `#chunks/background` resolves to under the `playcanvas-webgpu` package
 * condition: WGSL only. Each target of `#chunks/background` exports `backgroundChunks`, so the module
 * that imports it does not depend on which one the bundler picked.
 *
 * @type {ShaderChunkCollection[]}
 * @ignore
 */
export const backgroundChunks = [backgroundChunksWGSL];
