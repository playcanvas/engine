export default /* glsl */`

#ifdef LIT_AMBIENT_SOURCE == AMBIENTSH
    uniform vec3 ambientSH[9];
#endif


void addAmbient(vec3 worldNormal) {

    vec3 ambient = vec3(0.0);

    #ifdef LIT_AMBIENT_SOURCE == AMBIENTSH

        vec3 n = ambientRotate(worldNormal);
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

        ambient = processAmbient(max(color, vec3(0.0)));

    #endif

    #if LIT_AMBIENT_SOURCE == SKY

        // the ambient light of the sky providing it, whose skyAmbient is renamed when another sky
        // provides the reflections
        ambient = processAmbient({skyAmbient}(normalize(ambientRotate(worldNormal)), litArgs_worldPosition));

    #endif

    #if LIT_AMBIENT_SOURCE == CONSTANT

        ambient = light_globalAmbient;

    #endif

    dDiffuseLight += modifyAmbient(ambient, worldNormal);
}
`;
