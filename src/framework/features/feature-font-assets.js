import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { msdfChunksGLSL } from '../../scene/shader-lib/glsl/collections/msdf-chunks-glsl.js';
import { msdfChunksWGSL } from '../../scene/shader-lib/wgsl/collections/msdf-chunks-wgsl.js';
import { FontHandler } from '../handlers/font.js';
import { FEATURE_FONT_ASSETS } from './constants.js';
import { textureImageCore } from './feature-texture-image.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

// The device independent part of font assets, shared by the feature for each device, so that the
// font handler is registered once however many of them an application installs.
const fontAssetsCore = /* #__PURE__ */ new Feature({
    requires: [textureImageCore],
    // registers the handler of font assets, unless the application registered its own, such as a
    // custom handler listed in AppOptions#resourceHandlers
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        if (!app.loader.getHandler('font')) {
            app.loader.addHandler('font', new FontHandler(app));
        }
    }
});
DebugHelper.setName(fontAssetsCore, FEATURE_FONT_ASSETS);

/**
 * Font assets on a WebGL device: {@link featureFontAssets} with the shader chunks of WebGL only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureFontAssetsWebgl = /* #__PURE__ */ new Feature({
    chunks: msdfChunksGLSL,
    requires: [fontAssetsCore]
});
DebugHelper.setName(featureFontAssetsWebgl, 'fontAssets-webgl');

/**
 * Font assets on a WebGPU device: {@link featureFontAssets} with the shader chunks of WebGPU only.
 *
 * @type {Feature}
 * @ignore
 */
export const featureFontAssetsWebgpu = /* #__PURE__ */ new Feature({
    chunks: msdfChunksWGSL,
    requires: [fontAssetsCore]
});
DebugHelper.setName(featureFontAssetsWebgpu, 'fontAssets-webgpu');

/**
 * Font assets: the loading of `font` assets, the bitmap and multi-channel signed distance field
 * (MSDF) fonts of text elements, with the {@link FontHandler}, and the shader chunks that render
 * the text of MSDF fonts, for both WebGL and WebGPU devices. Add it to {@link AppOptions#features}
 * to load font assets and render the text of MSDF fonts. Canvas fonts, which render their glyphs
 * into textures at runtime, do not need it. It loads the texture pages of the fonts itself, so it
 * does not need {@link featureTextureImage}.
 *
 * @type {Feature}
 * @category Asset
 * @example
 * const options = new AppOptions();
 * options.features = [featureFontAssets];
 */
export const featureFontAssets = /* #__PURE__ */ new Feature({
    requires: [featureFontAssetsWebgl, featureFontAssetsWebgpu]
});
DebugHelper.setName(featureFontAssets, 'fontAssets-all');
