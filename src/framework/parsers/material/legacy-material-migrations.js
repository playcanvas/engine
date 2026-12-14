/**
 * The conversions of material data saved with deprecated properties, which the legacy features
 * set, and {@link JsonStandardMaterialParser#migrate} runs. They are kept apart from the
 * conversions, so that the parser does not import, and bundle, them.
 *
 * @type {{ gloss: ((data: object) => void)|null }}
 * @ignore
 */
export const legacyMaterialMigrations = {
    // converts the gloss properties to roughness, set by featureLegacyMaterials
    gloss: null
};
