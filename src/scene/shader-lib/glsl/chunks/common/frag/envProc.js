export default /* glsl */`
// the environments of the scene and of the material
#if defined(LIT_SCENE_REFLECTIONS) || defined(LIT_SCENE_AMBIENT)
    uniform float skyboxIntensity;
#endif
#if defined(LIT_MATERIAL_REFLECTIONS) || defined(LIT_MATERIAL_AMBIENT)
    uniform float material_environmentIntensity;
#endif

// applies the intensity of the environment providing the reflections
vec3 processEnvironment(vec3 color) {
    #if defined(LIT_SCENE_REFLECTIONS)
        return color * skyboxIntensity;
    #elif defined(LIT_MATERIAL_REFLECTIONS)
        return color * material_environmentIntensity;
    #else
        return color;
    #endif
}

// applies the intensity of the environment providing the ambient light
vec3 processAmbient(vec3 color) {
    #if defined(LIT_SCENE_AMBIENT)
        return color * skyboxIntensity;
    #elif defined(LIT_MATERIAL_AMBIENT)
        return color * material_environmentIntensity;
    #else
        return color;
    #endif
}
`;
