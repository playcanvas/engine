export default /* glsl */`
#if defined(LIT_SCENE_REFLECTIONS) || defined(LIT_SCENE_AMBIENT)
uniform mat3 cubeMapRotationMatrix;
#endif

// rotates a direction into the environment providing the reflections
vec3 cubeMapRotate(vec3 refDir) {
#ifdef LIT_SCENE_REFLECTIONS
    return refDir * cubeMapRotationMatrix;
#else
    return refDir;
#endif
}

// rotates a direction into the environment providing the ambient light
vec3 ambientRotate(vec3 dir) {
#ifdef LIT_SCENE_AMBIENT
    return dir * cubeMapRotationMatrix;
#else
    return dir;
#endif
}
`;
