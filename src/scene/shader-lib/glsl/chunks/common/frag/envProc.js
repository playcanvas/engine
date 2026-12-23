export default /* glsl */`
#if defined(LIT_SCENE_REFLECTIONS) || defined(LIT_SCENE_AMBIENT)
    uniform float skyboxIntensity;
#endif

// applies the intensity of the environment providing the reflections
vec3 processEnvironment(vec3 color) {
    #ifdef LIT_SCENE_REFLECTIONS
        return color * skyboxIntensity;
    #else
        return color;
    #endif
}

// applies the intensity of the environment providing the ambient light
vec3 processAmbient(vec3 color) {
    #ifdef LIT_SCENE_AMBIENT
        return color * skyboxIntensity;
    #else
        return color;
    #endif
}
`;
