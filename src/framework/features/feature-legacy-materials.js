import { Feature } from '../../scene/features/feature.js';
import { installLegacyGloss } from '../../scene/materials/standard-material-legacy.js';
import { migrateGloss } from '../parsers/material/legacy-gloss-migration.js';
import { legacyMaterialMigrations } from '../parsers/material/legacy-material-migrations.js';

/**
 * The deprecated gloss API of {@link StandardMaterial}, for code and material data written before
 * the material used roughness: the gloss, clear coat gloss and sheen gloss properties with their
 * maps, invert flags and vertex colors, and the shininess, which set the roughness properties,
 * and the conversion of the gloss properties of material assets to roughness on load. Add it to
 * {@link AppOptions#features} while an application moves to the roughness API.
 * {@link featureLegacy} brings it, with the other deprecated APIs. {@link featureAll} does not.
 *
 * @type {Feature}
 * @category Graphics
 * @example
 * const options = new AppOptions();
 * options.features = [featureAll, featureLegacyMaterials];
 */
export const featureLegacyMaterials = /* #__PURE__ */ new Feature({
    // #if _DEBUG
    name: 'legacyMaterials',
    // #endif
    // defines the gloss properties on the material, and converts the gloss properties of
    // material data. Both are global, and installing them again replaces them with the same.
    install: () => {
        installLegacyGloss();
        legacyMaterialMigrations.gloss = migrateGloss;
    }
});
