import { featureLegacyMaterials } from '../src/framework/features/feature-legacy-materials.js';
import { legacyMaterialMigrations } from '../src/framework/parsers/material/legacy-material-migrations.js';
import { legacyEnvironmentHooks } from '../src/scene/materials/legacy-environment-hooks.js';
import { LitMaterial } from '../src/scene/materials/lit-material.js';
import {
    standardMaterialCubemapParameters, standardMaterialParameterTypes, standardMaterialTextureParameters
} from '../src/scene/materials/standard-material-parameters.js';
import { StandardMaterial } from '../src/scene/materials/standard-material.js';

/**
 * Installs featureLegacyMaterials for the tests of the current suite, and restores the materials and
 * the handling of material data after them, as the feature installs globally.
 */
export const useLegacyMaterials = () => {
    const prototypes = [StandardMaterial.prototype, LitMaterial.prototype];
    let descriptors;
    let migrations;
    let environmentHooks;
    let parameterTypes;

    before(function () {
        descriptors = prototypes.map(prototype => Object.getOwnPropertyDescriptors(prototype));
        migrations = { ...legacyMaterialMigrations };
        environmentHooks = { ...legacyEnvironmentHooks };
        parameterTypes = { ...standardMaterialParameterTypes };
        featureLegacyMaterials.install();
    });

    after(function () {
        prototypes.forEach((prototype, i) => {
            for (const name of Object.getOwnPropertyNames(prototype)) {
                const descriptor = descriptors[i][name];
                if (!descriptor) {
                    delete prototype[name];
                } else if (Object.getOwnPropertyDescriptor(prototype, name).configurable) {
                    Object.defineProperty(prototype, name, descriptor);
                }
            }
        });
        Object.assign(legacyMaterialMigrations, migrations);
        Object.assign(legacyEnvironmentHooks, environmentHooks);
        for (const name of Object.keys(standardMaterialParameterTypes)) {
            if (!(name in parameterTypes)) {
                delete standardMaterialParameterTypes[name];
                for (const names of [standardMaterialTextureParameters, standardMaterialCubemapParameters]) {
                    if (names.includes(name)) names.splice(names.indexOf(name), 1);
                }
            }
        }
    });
};
