import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { lightmapperChunksGLSL } from '../../scene/shader-lib/glsl/collections/lightmapper-chunks-glsl.js';
import { lightmapperChunksWGSL } from '../../scene/shader-lib/wgsl/collections/lightmapper-chunks-wgsl.js';
import { Lightmapper } from '../lightmapper/lightmapper.js';
import { FEATURE_LIGHTMAPPER } from './constants.js';
import { lightsCoreWebgl, lightsCoreWebgpu } from './feature-lights-core.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

// The engine code of the lightmapper, installed once when a host installs the features of both
// devices.
const lightmapperCode = /* #__PURE__ */ new Feature({
    // creates the lightmapper of the application, which bakes the lightmaps on the first frame
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        app.lightmapper = new Lightmapper(app.graphicsDevice, app.root, app.scene, app.renderer, app.assets);
        app.once('prerender', () => app.lightmapper?.bake(null, app.scene.lightmapMode));
    }
});
DebugHelper.setName(lightmapperCode, FEATURE_LIGHTMAPPER);

/**
 * {@link featureLightmapper} on a WebGL device, with the shader chunks of WebGL only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureLightmapperWebgl = /* #__PURE__ */ new Feature({
    chunks: lightmapperChunksGLSL,
    requires: [lightsCoreWebgl, lightmapperCode]
});
DebugHelper.setName(featureLightmapperWebgl, 'lightmapper-webgl');

/**
 * {@link featureLightmapper} on a WebGPU device, with the shader chunks of WebGPU only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureLightmapperWebgpu = /* #__PURE__ */ new Feature({
    chunks: lightmapperChunksWGSL,
    requires: [lightsCoreWebgpu, lightmapperCode]
});
DebugHelper.setName(featureLightmapperWebgpu, 'lightmapper-webgpu');

/**
 * The runtime lightmapper: {@link AppBase#lightmapper}, which bakes the lights of the scene, and
 * its ambient light, into lightmaps on the first frame, and again when asked. Lights and their
 * shadows are baked when their features are installed too, such as with {@link featureLights};
 * the shadows of a light type without its feature are not baked. Add it to
 * {@link AppOptions#features} to bake lightmaps at runtime. Lightmaps baked offline need no
 * feature.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureLights, featureLightmapper];
 */
export const featureLightmapper = /* #__PURE__ */ new Feature({
    requires: [featureLightmapperWebgl, featureLightmapperWebgpu]
});
DebugHelper.setName(featureLightmapper, 'lightmapper-all');
