import { Feature } from '../../scene/features/feature.js';
import { installLegacyEnvironment } from '../../scene/materials/material-environment-legacy.js';
import { installLegacyGloss } from '../../scene/materials/standard-material-legacy.js';
import { bindCubemap } from '../handlers/material-cubemap-legacy.js';
import { migrateGloss } from '../parsers/material/legacy-gloss-migration.js';
import { legacyMaterialMigrations } from '../parsers/material/legacy-material-migrations.js';

/**
 * The deprecated API of {@link StandardMaterial}, for code and material data not moved to the current
 * API yet:
 *
 * - The gloss API, written before the material used roughness: the gloss, clear coat gloss and sheen
 * gloss properties with their maps, invert flags and vertex colors, and the shininess, which set the
 * roughness properties, and the conversion of the gloss properties of material assets to roughness
 * on load.
 * - The environment API of engine V2: the `envAtlas`, `cubeMap`, `sphereMap`, `ambientSH`,
 * `cubeMapProjection` and `cubeMapProjectionBox` properties, which set
 * {@link StandardMaterial#environment}, and `useSkybox`, which `useEnvironment` replaces, and the
 * loading of these properties of material assets. They light a material as in engine V2: a cubemap
 * which is not prefiltered is reflected, sharp at any roughness, and a cubemap or a sphere map turns
 * off the ambient light of the scene environment.
 *
 * Add it to {@link AppOptions#features} while an application moves to the current API.
 * {@link featureLegacy} brings it, with the other deprecated APIs. {@link featureAll} does not.
 * Debug builds report each use of a deprecated property.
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
    // defines the deprecated properties on the material, and converts or loads those of material data.
    // Both are global, and installing them again replaces them with the same.
    install: () => {
        installLegacyGloss();
        installLegacyEnvironment();
        legacyMaterialMigrations.gloss = migrateGloss;
        legacyMaterialMigrations.bindCubemap = bindCubemap;
    }
});
