export default /* glsl */`
// the environments of the scene and of the material
#if defined(LIT_SCENE_REFLECTIONS) || defined(LIT_SCENE_AMBIENT)
uniform mat3 cubeMapRotationMatrix;
#endif
#if defined(LIT_MATERIAL_REFLECTIONS) || defined(LIT_MATERIAL_AMBIENT)
uniform mat3 material_environmentRotation;
#endif

// rotates a direction into the environment providing the reflections
vec3 cubeMapRotate(vec3 refDir) {
#if defined(LIT_SCENE_REFLECTIONS)
    return refDir * cubeMapRotationMatrix;
#elif defined(LIT_MATERIAL_REFLECTIONS)
    return refDir * material_environmentRotation;
#else
    return refDir;
#endif
}

// rotates a direction into the environment providing the ambient light
vec3 ambientRotate(vec3 dir) {
#if defined(LIT_SCENE_AMBIENT)
    return dir * cubeMapRotationMatrix;
#elif defined(LIT_MATERIAL_AMBIENT)
    return dir * material_environmentRotation;
#else
    return dir;
#endif
}
`;
