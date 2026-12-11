export default /* glsl */`
#ifndef ENV_ATLAS
    #define ENV_ATLAS
    uniform sampler2D {LIT_ENV_ATLAS};
#endif
uniform samplerCube {LIT_ENV_CUBEMAP};
uniform float material_reflectivity;

vec3 calcReflection(vec3 reflDir, float gloss) {
    vec3 dir = cubeMapProject(reflDir) * vec3(-1.0, 1.0, 1.0);
    vec2 uv = toSphericalUv(dir);

    // calculate roughness level
    float level = saturate(1.0 - gloss) * 5.0;
    float ilevel = floor(level);
    float flevel = level - ilevel;

    vec3 roughA = {reflectionDecode}(texture2D({LIT_ENV_ATLAS}, mapRoughnessUv(uv, ilevel)));
    vec3 roughB = {reflectionDecode}(texture2D({LIT_ENV_ATLAS}, mapRoughnessUv(uv, ilevel + 1.0)));
    vec3 linear = mix(roughA, roughB, flevel);

    // the sharp reflection of the cubemap only contributes below level 1, so it is sampled only
    // there, which skips this fetch for most surfaces. The gradients are taken before the branch,
    // as derivatives are undefined in non-uniform control flow
    vec3 dirDx = dFdx(dir);
    vec3 dirDy = dFdy(dir);
    if (level < 1.0) {
        vec3 sharp = {reflectionCubemapDecode}(textureCubeGrad({LIT_ENV_CUBEMAP}, dir, dirDx, dirDy));
        linear = mix(sharp, linear, level);
    }

    return processEnvironment(linear);
}

void addReflection(vec3 reflDir, float gloss) {   
    dReflection += vec4(calcReflection(reflDir, gloss), material_reflectivity);
}
`;
