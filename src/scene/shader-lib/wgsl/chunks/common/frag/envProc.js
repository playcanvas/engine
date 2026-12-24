export default /* wgsl */`
// the environments of the scene and of the material
#if defined(LIT_SCENE_REFLECTIONS) || defined(LIT_SCENE_AMBIENT)
    uniform skyboxIntensity : f32;
#endif
#if defined(LIT_MATERIAL_REFLECTIONS) || defined(LIT_MATERIAL_AMBIENT)
    uniform material_environmentIntensity: f32;
#endif

// applies the intensity of the environment providing the reflections
fn processEnvironment(color : vec3f) -> vec3f {
    #if defined(LIT_SCENE_REFLECTIONS)
        return color * uniform.skyboxIntensity;
    #elif defined(LIT_MATERIAL_REFLECTIONS)
        return color * uniform.material_environmentIntensity;
    #else
        return color;
    #endif
}

// applies the intensity of the environment providing the ambient light
fn processAmbient(color : vec3f) -> vec3f {
    #if defined(LIT_SCENE_AMBIENT)
        return color * uniform.skyboxIntensity;
    #elif defined(LIT_MATERIAL_AMBIENT)
        return color * uniform.material_environmentIntensity;
    #else
        return color;
    #endif
}
`;
