export default /* wgsl */`
#if defined(LIT_SCENE_REFLECTIONS) || defined(LIT_SCENE_AMBIENT)
uniform cubeMapRotationMatrix: mat3x3f;
#endif

// rotates a direction into the environment providing the reflections
fn cubeMapRotate(refDir: vec3f) -> vec3f {
#ifdef LIT_SCENE_REFLECTIONS
    return refDir * uniform.cubeMapRotationMatrix;
#else
    return refDir;
#endif
}

// rotates a direction into the environment providing the ambient light
fn ambientRotate(dir: vec3f) -> vec3f {
#ifdef LIT_SCENE_AMBIENT
    return dir * uniform.cubeMapRotationMatrix;
#else
    return dir;
#endif
}
`;
