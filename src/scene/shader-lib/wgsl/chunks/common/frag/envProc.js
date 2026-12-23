export default /* wgsl */`
#if defined(LIT_SCENE_REFLECTIONS) || defined(LIT_SCENE_AMBIENT)
    uniform skyboxIntensity : f32;
#endif

// applies the intensity of the environment providing the reflections
fn processEnvironment(color : vec3f) -> vec3f {
    #ifdef LIT_SCENE_REFLECTIONS
        return color * uniform.skyboxIntensity;
    #else
        return color;
    #endif
}

// applies the intensity of the environment providing the ambient light
fn processAmbient(color : vec3f) -> vec3f {
    #ifdef LIT_SCENE_AMBIENT
        return color * uniform.skyboxIntensity;
    #else
        return color;
    #endif
}
`;
