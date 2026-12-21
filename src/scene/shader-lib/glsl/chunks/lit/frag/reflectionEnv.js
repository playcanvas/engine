export default /* glsl */`
#ifndef ENV_ATLAS
#define ENV_ATLAS
    uniform sampler2D {LIT_ENV_ATLAS};
#endif
uniform float material_reflectivity;

vec3 calcReflection(vec3 reflDir, float roughness) {
    return processEnvironment(envAtlasReflection({LIT_ENV_ATLAS}, cubeMapProject(reflDir), roughness, textureBias));
}

void addReflection(vec3 reflDir, float roughness) {   
    dReflection += vec4(calcReflection(reflDir, roughness), material_reflectivity);
}
`;
