import { Feature } from '../../scene/features/feature.js';
import { featureLegacyLightDirection } from './feature-legacy-light-direction.js';
import { featureLegacyMaterials } from './feature-legacy-materials.js';
import { featureLegacySky } from './feature-legacy-sky.js';
import { featureLegacyTexture } from './feature-legacy-texture.js';

/**
 * The deprecated APIs of the engine, for code and data written for earlier versions:
 * {@link featureLegacyMaterials}, the gloss and environment APIs of {@link StandardMaterial},
 * {@link featureLegacyLightDirection}, lights shining along the negative y-axis of their entity
 * as in engine V2, {@link featureLegacySky}, the sky and environment API of engine V2, and
 * {@link featureLegacyTexture}, the texture API of engine V2. Add it to
 * {@link AppOptions#features} while an application moves to the current APIs, as {@link featureAll} does not bring it, and remove it once the application no
 * longer uses them.
 * Debug builds report each use of a deprecated API that needs it.
 *
 * @type {Feature}
 * @category Framework
 * @example
 * const options = new AppOptions();
 * options.features = [featureAll, featureLegacy];
 */
export const featureLegacy = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'legacy',
    // #endif
    requires: [featureLegacyMaterials, featureLegacyLightDirection, featureLegacySky, featureLegacyTexture]
});
