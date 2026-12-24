// How to replace each part of the sky API of engine V2 with the current one, for the messages of the
// debug builds: those of featureLegacySky, and those of the scene and the application without it.
// Only messages use it, so release builds drop it.

const replacements = {
    envAtlas: 'Assign an ImageSky with the texture as its envLighting to the sky of Scene#environment and Scene#background instead.',
    skybox: 'Assign an ImageSky with the texture as its skyCubemap to the sky of Scene#environment and Scene#background instead.',
    skyboxIntensity: 'Use the intensity of Scene#environment and Scene#background instead.',
    skyboxLuminance: 'Use the luminance of Scene#environment and Scene#background instead.',
    skyboxRotation: 'Use the rotation of Scene#environment and Scene#background instead.',
    skyboxMip: 'Use Scene#background.setBlurLevel instead.',
    skyboxHighlightMultiplier: 'Use Scene#background.highlightMultiplier instead.',
    ambientLight: 'Assign a ConstantSky with the color to the sky of Scene#environment instead.',
    ambientLuminance: 'Use the luminance of Scene#environment instead, with a ConstantSky as its sky.',
    sky: 'Use the projection, projectionBox, center, depthWrite and fisheye of Scene#background instead, and set its sky to null to not draw it.',
    setSkybox: 'Assign an ImageSky with the textures as its skyCubemap and envLighting to the sky of Scene#environment and Scene#background instead.',
    // of the application
    setSkyboxAsset: 'Assign an ImageSky with the resources of the loaded cubemap asset, [skyCubemap, envLighting], to the sky of Scene#environment and Scene#background instead.'
};

/**
 * The names of the deprecated accessors of the scene.
 *
 * @ignore
 */
const legacySkyAccessors = [
    'envAtlas', 'skybox', 'skyboxIntensity', 'skyboxLuminance', 'skyboxRotation', 'skyboxMip',
    'skyboxHighlightMultiplier', 'ambientLight', 'ambientLuminance', 'sky'
];

/**
 * Returns how to replace a part of the sky API of engine V2, as a sentence.
 *
 * @param {string} name - The name of the property or the method.
 * @returns {string} How to replace it.
 * @ignore
 */
const skyReplacement = name => replacements[name];

export { legacySkyAccessors, skyReplacement };
