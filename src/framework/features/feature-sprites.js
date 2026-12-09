import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { SpriteComponentSystem } from '../components/sprite/system.js';
import { FEATURE_SPRITES } from './constants.js';

/**
 * Sprites: the {@link SpriteComponent}, with its component system, which draws a {@link Sprite},
 * or plays its {@link SpriteAnimationClip}s. Add it to {@link AppOptions#features} to use sprite
 * components. Loading the texture atlases and sprites they draw needs
 * {@link featureTextureAtlasAssets} too.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureSprites, featureTextureAtlasAssets];
 */
export const featureSprites = /* #__PURE__ */ new Feature({
    componentSystems: [SpriteComponentSystem]
});
DebugHelper.setName(featureSprites, FEATURE_SPRITES);
