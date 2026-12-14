export default /* wgsl */`
#ifdef STD_ROUGHNESS_CONSTANT
    uniform material_roughness: f32;
#endif

fn getRoughness() {
    // the roughness of the map and the vertex colors
    var roughnessSource: f32 = 1.0;

    #ifdef STD_ROUGHNESS_TEXTURE
    roughnessSource = roughnessSource * textureSampleBias({STD_ROUGHNESS_TEXTURE_NAME}, {STD_ROUGHNESS_TEXTURE_NAME}Sampler, {STD_ROUGHNESS_TEXTURE_UV}, {STD_TEXTURE_BIAS}).{STD_ROUGHNESS_TEXTURE_CHANNEL};
    #endif

    #ifdef STD_ROUGHNESS_VERTEX
    roughnessSource = roughnessSource * saturate(vVertexColor.{STD_ROUGHNESS_VERTEX_CHANNEL});
    #endif

    // the map and the vertex colors hold gloss
    #ifdef STD_ROUGHNESS_INVERT
    roughnessSource = 1.0 - roughnessSource;
    #endif

    #ifdef STD_ROUGHNESS_CONSTANT
    // from 0 to 1 the constant scales the source, from 1 to 2 it blends it towards fully rough
    let roughnessFactor = uniform.material_roughness;
    dRoughness = saturate(min(roughnessFactor, 1.0) * roughnessSource + max(roughnessFactor - 1.0, 0.0) * (1.0 - roughnessSource));
    #else
    dRoughness = roughnessSource;
    #endif
}
`;
