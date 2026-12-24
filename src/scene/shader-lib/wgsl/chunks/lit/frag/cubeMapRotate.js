export default /* wgsl */`
// the environments of the scene and of the material
#if defined(LIT_SCENE_REFLECTIONS) || defined(LIT_SCENE_AMBIENT)
uniform cubeMapRotationMatrix: mat3x3f;
#endif
#if defined(LIT_MATERIAL_REFLECTIONS) || defined(LIT_MATERIAL_AMBIENT)
uniform material_environmentRotation: mat3x3f;
#endif

// rotates a direction into the environment providing the reflections
fn cubeMapRotate(refDir: vec3f) -> vec3f {
#if defined(LIT_SCENE_REFLECTIONS)
    return refDir * uniform.cubeMapRotationMatrix;
#elif defined(LIT_MATERIAL_REFLECTIONS)
    return refDir * uniform.material_environmentRotation;
#else
    return refDir;
#endif
}

// rotates a direction into the environment providing the ambient light
fn ambientRotate(dir: vec3f) -> vec3f {
#if defined(LIT_SCENE_AMBIENT)
    return dir * uniform.cubeMapRotationMatrix;
#elif defined(LIT_MATERIAL_AMBIENT)
    return dir * uniform.material_environmentRotation;
#else
    return dir;
#endif
}
`;
