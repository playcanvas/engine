import { extractTextureTransform } from './khr-texture-transform.js';

// https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_materials_clearcoat
const KHR_materials_clearcoat = {
    apply(data, material, textures) {
        if (data.hasOwnProperty('clearcoatFactor')) {
            material.clearCoat = data.clearcoatFactor * 0.25; // TODO: remove temporary workaround for replicating glTF clear-coat visuals
        } else {
            material.clearCoat = 0;
        }
        if (data.hasOwnProperty('clearcoatTexture')) {
            const clearcoatTexture = data.clearcoatTexture;
            material.clearCoatMap = textures[clearcoatTexture.index];
            material.clearCoatMapChannel = 'r';

            extractTextureTransform(clearcoatTexture, material, ['clearCoat']);
        }
        material.clearCoatRoughness = data.hasOwnProperty('clearcoatRoughnessFactor') ? data.clearcoatRoughnessFactor : 0;
        if (data.hasOwnProperty('clearcoatRoughnessTexture')) {
            const clearcoatRoughnessTexture = data.clearcoatRoughnessTexture;
            material.clearCoatRoughnessMap = textures[clearcoatRoughnessTexture.index];
            material.clearCoatRoughnessMapChannel = 'g';

            extractTextureTransform(clearcoatRoughnessTexture, material, ['clearCoatRoughness']);
        }
        if (data.hasOwnProperty('clearcoatNormalTexture')) {
            const clearcoatNormalTexture = data.clearcoatNormalTexture;
            material.clearCoatNormalMap = textures[clearcoatNormalTexture.index];

            extractTextureTransform(clearcoatNormalTexture, material, ['clearCoatNormal']);

            if (clearcoatNormalTexture.hasOwnProperty('scale')) {
                material.clearCoatBumpiness = clearcoatNormalTexture.scale;
            } else {
                material.clearCoatBumpiness = 1;
            }
        }
    }
};

export { KHR_materials_clearcoat };
