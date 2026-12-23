export default /* wgsl */`

#if LIT_AMBIENT_SOURCE == AMBIENTSH
    uniform ambientSH: array<vec3f, 9>;
#endif


fn addAmbient(worldNormal: vec3f) {

    var ambient: vec3f = vec3f(0.0);

    #ifdef LIT_AMBIENT_SOURCE == AMBIENTSH

        let n: vec3f = ambientRotate(worldNormal);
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

        ambient = processAmbient(max(color, vec3f(0.0)));

    #endif

    #if LIT_AMBIENT_SOURCE == SKY

        // the ambient light of the sky providing it, whose skyAmbient is renamed when another sky
        // provides the reflections
        ambient = processAmbient({skyAmbient}(normalize(ambientRotate(worldNormal)), litArgs_worldPosition));

    #endif

    #if LIT_AMBIENT_SOURCE == CONSTANT

        ambient = uniform.light_globalAmbient;

    #endif

    dDiffuseLight += modifyAmbient(ambient, worldNormal);
}
`;
