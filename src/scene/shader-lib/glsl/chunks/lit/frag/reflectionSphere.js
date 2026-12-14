export default /* glsl */`
#ifndef VIEWMATRIX
    #define VIEWMATRIX
    uniform mat4 matrix_view;
#endif
uniform sampler2D texture_sphereMap;
uniform float material_reflectivity;

vec3 calcReflection(vec3 reflDir, float roughness) {
    vec3 reflDirV = (mat3(matrix_view) * reflDir);

    float m = 2.0 * sqrt(dot(reflDirV.xy, reflDirV.xy) + (reflDirV.z + 1.0) * (reflDirV.z + 1.0));
    vec2 sphereMapUv = reflDirV.xy / m + 0.5;

    return {reflectionDecode}(texture2D(texture_sphereMap, sphereMapUv));
}

void addReflection(vec3 reflDir, float roughness) {   
    dReflection += vec4(calcReflection(reflDir, roughness), material_reflectivity);
}
`;
