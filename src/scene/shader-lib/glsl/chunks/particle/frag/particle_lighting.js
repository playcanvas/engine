export default /* glsl */`
    vec3 light = negNormal.x*lightCube[0] + posNormal.x*lightCube[1] +
                        negNormal.y*lightCube[2] + posNormal.y*lightCube[3] +
                        negNormal.z*lightCube[4] + posNormal.z*lightCube[5];

    // the particles do not provide a world position to the sky
    #ifdef AMBIENT_SKY
        light += skyAmbient(normalize(normal * cubeMapRotationMatrix), vec3(0.0)) * skyboxIntensity;
    #endif

    rgb *= light;
`;
