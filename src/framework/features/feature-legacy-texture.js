import { Feature } from '../../scene/features/feature.js';
import { installLegacyTexture } from '../../platform/graphics/texture-legacy.js';
import { FEATURE_LEGACY_TEXTURE } from './constants.js';

/**
 * The deprecated texture API of engine V2, for code not moved to {@link Texture#write} yet: the
 * `lock` and `unlock` methods of {@link Texture}, its `setSource` and `upload` methods, which
 * {@link VideoTexture} replaces for videos, its `pot` property, and the forms of
 * {@link Texture#getSource} and {@link Texture#read} taking numbers. Add it to
 * {@link AppOptions#features} while an application moves to the current API.
 * {@link featureLegacy} brings it, with the other deprecated APIs. {@link featureAll} does not.
 * Debug builds report each use of a deprecated method or property.
 *
 * The deprecated methods are built on {@link Texture#write}, which never resizes the texture:
 * `setSource` resizes the texture to its source, and `upload` resizes it to the size of a video
 * set as its source when that changes.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureAll, featureLegacyTexture];
 */
export const featureLegacyTexture = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: FEATURE_LEGACY_TEXTURE,
    // #endif
    // defines the deprecated API on the texture, which is global, and installing it again leaves
    // it as it is
    install: () => {
        installLegacyTexture();
    }
});
