/**
 * @import { Asset } from '../../asset/asset.js'
 * @import { AssetRegistry } from '../../asset/asset-registry.js'
 * @import { MaterialHandler } from '../../handlers/material.js'
 */

/**
 * The handling of material data saved with deprecated properties, which the legacy features set,
 * and {@link JsonStandardMaterialParser#migrate} and {@link MaterialHandler} run. It is kept apart
 * from its implementation, so that the parser and the handler do not import, and bundle, it.
 *
 * @type {{ gloss: ((data: object) => void)|null, bindCubemap: ((handler: MaterialHandler, materialAsset: Asset, assets: AssetRegistry) => void)|null }}
 * @ignore
 */
export const legacyMaterialMigrations = {
    // converts the gloss properties to roughness, set by featureLegacyMaterials
    gloss: null,

    // loads the cubemap of a material, one of the environment properties of engine V2, which are only
    // loaded when it is set, by featureLegacyMaterials
    bindCubemap: null
};
