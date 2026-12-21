export default /* glsl */`
#ifndef ENV_ATLAS
    #define ENV_ATLAS
    uniform sampler2D {LIT_ENV_ATLAS};
#endif
uniform samplerCube {LIT_ENV_CUBEMAP};
uniform float material_reflectivity;

vec3 calcReflection(vec3 reflDir, float roughness) {
    vec3 dir = cubeMapProject(reflDir);

    // the sharp reflection from the cubemap, blended into the blurred levels of the atlas
    float level = saturate(roughness) * 5.0;
    vec3 sharp = {reflectionCubemapDecode}(textureCube({LIT_ENV_CUBEMAP}, dir * vec3(-1.0, 1.0, 1.0)));
    vec3 rough = envAtlasBlur({LIT_ENV_ATLAS}, dir, level);

    return processEnvironment(mix(sharp, rough, min(level, 1.0)));
}

void addReflection(vec3 reflDir, float roughness) {   
    dReflection += vec4(calcReflection(reflDir, roughness), material_reflectivity);
}
`;
