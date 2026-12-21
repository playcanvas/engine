export default /* wgsl */`

#if LIT_AMBIENT_SOURCE == AMBIENTSH
    uniform ambientSH: array<vec3f, 9>;
#endif

#if LIT_AMBIENT_SOURCE == ENVALATLAS
    #include "envAtlasSamplePS"

    #ifndef ENV_ATLAS
        #define ENV_ATLAS
        var {LIT_ENV_ATLAS}: texture_2d<f32>;
        var {LIT_ENV_ATLAS}Sampler: sampler;
    #endif
#endif

fn addAmbient(worldNormal: vec3f) {

    var ambient: vec3f = vec3f(0.0);

    #ifdef LIT_AMBIENT_SOURCE == AMBIENTSH

        let n: vec3f = cubeMapRotate(worldNormal);
        let color: vec3f =
            uniform.ambientSH[0] +
            uniform.ambientSH[1] * n.x +
            uniform.ambientSH[2] * n.y +
            uniform.ambientSH[3] * n.z +
            uniform.ambientSH[4] * n.x * n.z +
            uniform.ambientSH[5] * n.z * n.y +
            uniform.ambientSH[6] * n.y * n.x +
            uniform.ambientSH[7] * (3.0 * n.z * n.z - 1.0) +
            uniform.ambientSH[8] * (n.x * n.x - n.y * n.y);

        ambient = processEnvironment(max(color, vec3f(0.0)));

    #endif

    #if LIT_AMBIENT_SOURCE == ENVALATLAS

        let linear: vec3f = envAtlasAmbient({LIT_ENV_ATLAS}, {LIT_ENV_ATLAS}Sampler, normalize(cubeMapRotate(worldNormal)));
        ambient = processEnvironment(linear);

    #endif

    #if LIT_AMBIENT_SOURCE == SKY

        // the ambient light of the sky of the scene environment
        ambient = processEnvironment(skyAmbient(normalize(cubeMapRotate(worldNormal)), litArgs_worldPosition));

    #endif

    #if LIT_AMBIENT_SOURCE == CONSTANT

        ambient = uniform.light_globalAmbient;

    #endif

    dDiffuseLight += modifyAmbient(ambient, worldNormal);
}
`;
