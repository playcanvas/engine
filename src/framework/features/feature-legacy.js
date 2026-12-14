import { Feature } from '../../scene/features/feature.js';
import { featureLegacyMaterials } from './feature-legacy-materials.js';

/**
 * The deprecated APIs of the engine, for code and data written for earlier versions:
 * {@link featureLegacyMaterials}, the gloss API of {@link StandardMaterial}. Add it to
 * {@link AppOptions#features} while an application moves to the current APIs, as
 * {@link featureAll} does not bring it, and remove it once the application no longer uses them.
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
    requires: [featureLegacyMaterials]
});
