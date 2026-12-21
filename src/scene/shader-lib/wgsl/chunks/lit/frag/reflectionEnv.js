export default /* wgsl */`
#ifndef ENV_ATLAS
#define ENV_ATLAS
    var {LIT_ENV_ATLAS}: texture_2d<f32>;
    var {LIT_ENV_ATLAS}Sampler: sampler;
#endif
uniform material_reflectivity: f32;

fn calcReflection(reflDir: vec3f, roughness: f32) -> vec3f {
    return processEnvironment(envAtlasReflection({LIT_ENV_ATLAS}, {LIT_ENV_ATLAS}Sampler, cubeMapProject(reflDir), roughness, uniform.textureBias));
}

fn addReflection(reflDir: vec3f, roughness: f32) {
    dReflection = dReflection + vec4f(calcReflection(reflDir, roughness), uniform.material_reflectivity);
}
`;
