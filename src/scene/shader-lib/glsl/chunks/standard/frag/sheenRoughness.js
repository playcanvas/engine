export default /* glsl */`
uniform float material_sheenRoughness;

void getSheenRoughness() {
    // the roughness of the map and the vertex colors
    float sheenRoughnessSource = 1.0;

    #ifdef STD_SHEENROUGHNESS_TEXTURE
    sheenRoughnessSource *= texture2DBias({STD_SHEENROUGHNESS_TEXTURE_NAME}, {STD_SHEENROUGHNESS_TEXTURE_UV}, {STD_TEXTURE_BIAS}).{STD_SHEENROUGHNESS_TEXTURE_CHANNEL};
    #endif

    #ifdef STD_SHEENROUGHNESS_VERTEX
    sheenRoughnessSource *= saturate(vVertexColor.{STD_SHEENROUGHNESS_VERTEX_CHANNEL});
    #endif

    // the map and the vertex colors hold gloss
    #ifdef STD_SHEENROUGHNESS_INVERT
    sheenRoughnessSource = 1.0 - sheenRoughnessSource;
    #endif

    // from 0 to 1 the constant scales the source, from 1 to 2 it blends it towards fully rough
    float sheenRoughnessFactor = material_sheenRoughness;
    sRoughness = saturate(min(sheenRoughnessFactor, 1.0) * sheenRoughnessSource + max(sheenRoughnessFactor - 1.0, 0.0) * (1.0 - sheenRoughnessSource));
}
`;
