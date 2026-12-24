export default /* glsl */`

void addAmbient(vec3 worldNormal) {

    vec3 ambient = vec3(0.0);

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
