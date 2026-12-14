import { featureLegacyMaterials } from '../src/framework/features/feature-legacy-materials.js';
import { legacyMaterialMigrations } from '../src/framework/parsers/material/legacy-material-migrations.js';
import { StandardMaterial } from '../src/scene/materials/standard-material.js';

/**
 * Installs featureLegacyMaterials for the tests of the current suite, and restores the material
 * and the material data conversions after them, as the feature installs globally.
 */
export const useLegacyMaterials = () => {
    let descriptors;
    let migrateGloss;

    before(function () {
        descriptors = Object.getOwnPropertyDescriptors(StandardMaterial.prototype);
        migrateGloss = legacyMaterialMigrations.gloss;
        featureLegacyMaterials.install();
    });

    after(function () {
        const prototype = StandardMaterial.prototype;
        for (const name of Object.getOwnPropertyNames(prototype)) {
            const descriptor = descriptors[name];
            if (!descriptor) {
                delete prototype[name];
            } else if (Object.getOwnPropertyDescriptor(prototype, name).configurable) {
                Object.defineProperty(prototype, name, descriptor);
            }
        }
        legacyMaterialMigrations.gloss = migrateGloss;
    });
};
