export default /* wgsl */`
uniform material_invAttenuationDistance: f32;
uniform material_attenuation: vec3f;

fn evalRefractionColor(refractionVector: vec3f, roughness: f32, refractionIndex: f32) -> vec3f {

    // The refraction point is the entry point + vector to exit point
    let pointOfRefraction: vec4f = vec4f(litArgs_worldPosition + refractionVector, 1.0);

    // Project to texture space so we can sample it
    let projectionPoint: vec4f = uniform.matrix_viewProjection * pointOfRefraction;

    // use built-in getGrabScreenPos function to convert screen position to grab texture uv coords
    let uv: vec2f = getGrabScreenPos(projectionPoint);

    // Use IOR and roughness to select mip
    let iorToRoughness: f32 = roughness * clamp((1.0 / refractionIndex) * 2.0 - 2.0, 0.0, 1.0);
    let refractionLod: f32 = log2(uniform.screen_size.x) * iorToRoughness;
    var refraction: vec3f = textureSampleLevel(uSceneColorMap, uSceneColorMapSampler, uv, refractionLod).rgb;

    // Convert from gamma to linear space if needed
    #ifdef SCENE_COLORMAP_GAMMA
        refraction = decodeGamma3(refraction);
    #endif

    return refraction;
}

fn addRefraction(
    worldNormal: vec3f,
    viewDir: vec3f,
    thickness: f32,
    roughness: f32,
    specularity: vec3f,
    albedo: vec3f,
    transmission: f32,
    refractionIndex: f32,
    dispersion: f32,
#if defined(LIT_IRIDESCENCE)
    iridescenceFresnel: vec3f,
    iridescenceIntensity: f32
#endif
) {

    // Calculate the refraction vector, scaled by the thickness and the scale of the model matrix,
    // passed from the vertex shader
    let scale: vec3f = thickness * vModelScale;
    var refractionVector = normalize(refract(-viewDir, worldNormal, refractionIndex)) * scale;
    var refraction = evalRefractionColor(refractionVector, roughness, refractionIndex);

    #ifdef LIT_DISPERSION
        // based on the dispersion material property, calculate modified refraction index values
        // for R and B channels and evaluate the refraction color for them.
        let halfSpread: f32 = (1.0 / refractionIndex - 1.0) * 0.025 * dispersion;

        let refractionIndexR: f32 = refractionIndex - halfSpread;
        refractionVector = normalize(refract(-viewDir, worldNormal, refractionIndexR)) * scale;
        refraction.r = evalRefractionColor(refractionVector, roughness, refractionIndexR).r;

        let refractionIndexB: f32 = refractionIndex + halfSpread;
        refractionVector = normalize(refract(-viewDir, worldNormal, refractionIndexB)) * scale;
        refraction.b = evalRefractionColor(refractionVector, roughness, refractionIndexB).b;
    #endif

    // Transmittance is our final refraction color
    var transmittance: vec3f;
    if (uniform.material_invAttenuationDistance != 0.0)
    {
        let attenuation: vec3f = -log(uniform.material_attenuation) * uniform.material_invAttenuationDistance;
        transmittance = exp(-attenuation * length(refractionVector));
    }
    else
    {
        transmittance = vec3f(1.0);
    }

    // Apply fresnel effect on refraction
    let fresnel: vec3f = vec3f(1.0) -
        getFresnel(
            dot(viewDir, worldNormal),
            roughness,
            specularity
        #if defined(LIT_IRIDESCENCE)
            , iridescenceFresnel,
            iridescenceIntensity
        #endif
        );
    dDiffuseLight = mix(dDiffuseLight, refraction * transmittance * fresnel, transmission);
}
`;
