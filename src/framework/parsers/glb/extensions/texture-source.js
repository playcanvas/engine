// Resolves the image index of a glTF texture, taking the compressed texture source extensions
// into account:
// https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_texture_basisu
// https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Vendor/EXT_texture_webp
//
// The Basis source of KHR_texture_basisu is used when Basis textures can be loaded. Otherwise the
// fallback source is used, the WebP or the plain one, unless the texture has none.
const getTextureSource = (gltfTexture, basisSupported = true) => {
    const basisSource = gltfTexture.extensions?.KHR_texture_basisu?.source;
    const fallbackSource = gltfTexture.extensions?.EXT_texture_webp?.source ?? gltfTexture.source;
    return (basisSource !== undefined && (basisSupported || fallbackSource === undefined)) ? basisSource : fallbackSource;
};

export { getTextureSource };
