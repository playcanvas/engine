export default /* wgsl */`
    var light: vec3f = negNormal.x * uniform.lightCube[0] + posNormal.x * uniform.lightCube[1] +
                       negNormal.y * uniform.lightCube[2] + posNormal.y * uniform.lightCube[3] +
                       negNormal.z * uniform.lightCube[4] + posNormal.z * uniform.lightCube[5];

    // the particles do not provide a world position to the sky
    #ifdef AMBIENT_SKY
        light = light + skyAmbient(normalize(normal * uniform.cubeMapRotationMatrix), vec3f(0.0)) * uniform.skyboxIntensity;
    #endif

    rgb = rgb * light;
`;
