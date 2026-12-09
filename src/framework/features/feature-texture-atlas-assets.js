import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { SpriteHandler } from '../handlers/sprite.js';
import { TextureAtlasHandler } from '../handlers/texture-atlas.js';
import { FEATURE_TEXTURE_ATLAS_ASSETS } from './constants.js';

/**
 * @import { AppBase } from '../app-base.js'
 */

/**
 * The loading of `textureatlas` assets, each a {@link TextureAtlas}, including sprite sheets
 * exported by TexturePacker and Aseprite, and of the `sprite` assets that reference them, each a
 * {@link Sprite}. Add it to {@link AppOptions#features} to load texture atlases, such as the ones
 * image elements and sprite components draw from. Sprites created from a texture atlas in code need
 * no feature.
 *
 * @type {Feature}
 * @category Asset
 * @example
 * const options = new AppOptions();
 * options.features = [featureUi, featureTextureAtlasAssets];
 */
export const featureTextureAtlasAssets = /* #__PURE__ */ new Feature({
    // the handlers of texture atlas and sprite assets
    install: (host) => {
        const app = /** @type {AppBase} */ (host);
        app.loader.addHandler('textureatlas', new TextureAtlasHandler(app));
        app.loader.addHandler('sprite', new SpriteHandler(app));
    }
});
DebugHelper.setName(featureTextureAtlasAssets, FEATURE_TEXTURE_ATLAS_ASSETS);
