export default /* wgsl */`
uniform material_clearCoatRoughness: f32;

fn getClearCoatRoughness() {
    // the roughness of the map and the vertex colors
    var clearCoatRoughnessSource: f32 = 1.0;

    #ifdef STD_CLEARCOATROUGHNESS_TEXTURE
    clearCoatRoughnessSource = clearCoatRoughnessSource * textureSampleBias({STD_CLEARCOATROUGHNESS_TEXTURE_NAME}, {STD_CLEARCOATROUGHNESS_TEXTURE_NAME}Sampler, {STD_CLEARCOATROUGHNESS_TEXTURE_UV}, {STD_TEXTURE_BIAS}).{STD_CLEARCOATROUGHNESS_TEXTURE_CHANNEL};
    #endif

    #ifdef STD_CLEARCOATROUGHNESS_VERTEX
    clearCoatRoughnessSource = clearCoatRoughnessSource * saturate(vVertexColor.{STD_CLEARCOATROUGHNESS_VERTEX_CHANNEL});
    #endif

    // the map and the vertex colors hold gloss
    #ifdef STD_CLEARCOATROUGHNESS_INVERT
    clearCoatRoughnessSource = 1.0 - clearCoatRoughnessSource;
    #endif

    // from 0 to 1 the constant scales the source, from 1 to 2 it blends it towards fully rough
    let clearCoatRoughnessFactor = uniform.material_clearCoatRoughness;
    ccRoughness = saturate(min(clearCoatRoughnessFactor, 1.0) * clearCoatRoughnessSource + max(clearCoatRoughnessFactor - 1.0, 0.0) * (1.0 - clearCoatRoughnessSource));
}
`;
