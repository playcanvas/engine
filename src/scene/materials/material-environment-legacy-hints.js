// How to replace each environment property of the materials of engine V2, for the messages of the debug
// builds: those of featureLegacyMaterials, and those of the materials without it. Only messages use
// it, so release builds drop it.

const replacements = {
    envAtlas: 'Assign an Environment with an ImageSky, with the texture as its envLighting, to the environment of the material instead.',
    cubeMap: 'Assign an Environment with an ImageSky, with the texture as its skyCubemap and its prefiltered lighting as its envLighting, to the environment of the material instead.',
    sphereMap: 'Assign an Environment with a SphereMapSky to the environment of the material instead.',
    ambientSH: 'Assign an Environment with an ShSky to the environment of the material instead.',
    cubeMapProjection: 'Use the projection of the environment of the material, or of Scene#environment, instead.',
    cubeMapProjectionBox: 'Use the projectionBox of the environment of the material, or of Scene#environment, instead.',
    useSkybox: 'Use useEnvironment instead, which also turns off the environment of the material.'
};

/**
 * The names of the environment properties of engine V2 of a {@link StandardMaterial}.
 *
 * @ignore
 */
const legacyEnvironmentProperties = Object.keys(replacements);

/**
 * The names of the environment properties of engine V2 of a {@link LitMaterial}.
 *
 * @ignore
 */
const legacyLitEnvironmentProperties = ['ambientSH', 'useSkybox'];

/**
 * Returns how to replace an environment property of the materials of engine V2, as a sentence.
 *
 * @param {string} name - The name of the property.
 * @returns {string} How to replace it.
 * @ignore
 */
const environmentReplacement = name => replacements[name];

export { environmentReplacement, legacyEnvironmentProperties, legacyLitEnvironmentProperties };
