export default /* wgsl */`
uniform material_reflectivity: f32;

// the reflections of the sky of the scene environment
fn calcReflection(reflDir: vec3f, roughness: f32) -> vec3f {
    return processEnvironment(skyReflection(cubeMapProject(reflDir), roughness, litArgs_worldPosition));
}

fn addReflection(reflDir: vec3f, roughness: f32) {
    dReflection = dReflection + vec4f(calcReflection(reflDir, roughness), uniform.material_reflectivity);
}
`;
