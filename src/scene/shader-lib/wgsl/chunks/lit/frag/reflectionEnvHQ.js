export default /* wgsl */`
#ifndef ENV_ATLAS
    #define ENV_ATLAS
    var {LIT_ENV_ATLAS}: texture_2d<f32>;
    var {LIT_ENV_ATLAS}Sampler: sampler;
#endif

var {LIT_ENV_CUBEMAP}: texture_cube<f32>;
var {LIT_ENV_CUBEMAP}Sampler: sampler;
uniform material_reflectivity: f32;

fn calcReflection(reflDir: vec3f, roughness: f32) -> vec3f {
    let dir: vec3f = cubeMapProject(reflDir);

    // the sharp reflection from the cubemap, blended into the blurred levels of the atlas
    let level: f32 = saturate(roughness) * 5.0;
    let sharp: vec3f = {reflectionCubemapDecode}(textureSample({LIT_ENV_CUBEMAP}, {LIT_ENV_CUBEMAP}Sampler, dir * vec3f(-1.0, 1.0, 1.0)));
    let rough: vec3f = envAtlasBlur({LIT_ENV_ATLAS}, {LIT_ENV_ATLAS}Sampler, dir, level);

    return processEnvironment(mix(sharp, rough, min(level, 1.0)));
}

fn addReflection(reflDir: vec3f, roughness: f32) {
    dReflection = dReflection + vec4f(calcReflection(reflDir, roughness), uniform.material_reflectivity);
}
`;
