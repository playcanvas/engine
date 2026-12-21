export default /* glsl */`
uniform float material_reflectivity;

// the reflections of the sky of the scene environment
vec3 calcReflection(vec3 reflDir, float roughness) {
    return processEnvironment(skyReflection(cubeMapProject(reflDir), roughness, litArgs_worldPosition));
}

void addReflection(vec3 reflDir, float roughness) {
    dReflection += vec4(calcReflection(reflDir, roughness), material_reflectivity);
}
`;
