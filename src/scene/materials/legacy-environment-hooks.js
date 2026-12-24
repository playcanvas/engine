/**
 * @import { LitShaderOptions } from '../shader-lib/programs/lit-shader-options.js'
 * @import { Scene } from '../scene.js'
 */

/**
 * The rules of engine V2 for the environment properties of the materials, which
 * {@link featureLegacyMaterials} sets, and the shader options builders run. They are kept apart from
 * their implementation, so that the builders do not import, and bundle, it.
 *
 * @type {{ updateOptions: ((litOptions: LitShaderOptions, material: any, scene: Scene) => void)|null, isSpecular: ((material: any) => boolean)|null }}
 * @ignore
 */
export const legacyEnvironmentHooks = {
    // changes the skies chosen for a material with an environment made of the properties
    updateOptions: null,

    // whether the properties make a material specular
    isSpecular: null
};
