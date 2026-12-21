export default /* glsl */`

#ifdef LIT_AMBIENT_SOURCE == AMBIENTSH
    uniform vec3 ambientSH[9];
#endif

#if LIT_AMBIENT_SOURCE == ENVALATLAS
    #include "envAtlasSamplePS"

    #ifndef ENV_ATLAS
    #define ENV_ATLAS
        uniform sampler2D {LIT_ENV_ATLAS};
    #endif
#endif

void addAmbient(vec3 worldNormal) {

    vec3 ambient = vec3(0.0);

    #ifdef LIT_AMBIENT_SOURCE == AMBIENTSH

        vec3 n = cubeMapRotate(worldNormal);
        vec3 color =
            ambientSH[0] +
            ambientSH[1] * n.x +
            ambientSH[2] * n.y +
            ambientSH[3] * n.z +
            ambientSH[4] * n.x * n.z +
            ambientSH[5] * n.z * n.y +
            ambientSH[6] * n.y * n.x +
            ambientSH[7] * (3.0 * n.z * n.z - 1.0) +
            ambientSH[8] * (n.x * n.x - n.y * n.y);

        ambient = processEnvironment(max(color, vec3(0.0)));

    #endif

    #if LIT_AMBIENT_SOURCE == ENVALATLAS

        vec3 linear = envAtlasAmbient({LIT_ENV_ATLAS}, normalize(cubeMapRotate(worldNormal)));
        ambient = processEnvironment(linear);

    #endif

    #if LIT_AMBIENT_SOURCE == SKY

        // the ambient light of the sky of the scene environment
        ambient = processEnvironment(skyAmbient(normalize(cubeMapRotate(worldNormal)), litArgs_worldPosition));

    #endif

    #if LIT_AMBIENT_SOURCE == CONSTANT

        ambient = light_globalAmbient;

    #endif

    dDiffuseLight += modifyAmbient(ambient, worldNormal);
}
`;
