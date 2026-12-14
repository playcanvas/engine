export default /* wgsl */`
// Anisotropic GGX
fn calcLightSpecular(roughness: f32, worldNormal: vec3f, viewDir: vec3f, h: vec3f, lightDirNorm: vec3f, tbn: mat3x3f) -> f32 {
    let PI: f32 = 3.141592653589793;
    let roughness2: f32 = max(roughness * roughness, 0.001);
    let alphaRoughness: f32 = roughness2 * roughness2;
    let anisotropy: f32 = dAnisotropy;
    let direction: vec2f = dAnisotropyRotation;

    let at: f32 = mix(alphaRoughness, 1.0, anisotropy * anisotropy);
    let ab: f32 = clamp(alphaRoughness, 0.001, 1.0);

    let anisotropicT: vec3f = normalize(tbn * vec3f(direction, 0.0));
    let anisotropicB: vec3f = normalize(cross(tbn[2], anisotropicT));

    let NoH: f32 = dot(worldNormal, h);
    let ToH: f32 = dot(anisotropicT, h);
    let BoH: f32 = dot(anisotropicB, h);

    let a2: f32 = at * ab;
    let v: vec3f = vec3f(ab * ToH, at * BoH, a2 * NoH);
    let v2: f32 = dot(v, v);
    let w2: f32 = a2 / v2;
    let D: f32 = a2 * w2 * w2 * (1.0 / PI);

    let ToV: f32 = dot(anisotropicT, viewDir);
    let BoV: f32 = dot(anisotropicB, viewDir);
    let ToL: f32 = dot(anisotropicT, -lightDirNorm);
    let BoL: f32 = dot(anisotropicB, -lightDirNorm);
    let NoV: f32 = dot(worldNormal, viewDir);
    let NoL: f32 = dot(worldNormal, -lightDirNorm);

    let lambdaV: f32 = NoL * length(vec3f(at * ToV, ab * BoV, NoV));
    let lambdaL: f32 = NoV * length(vec3f(at * ToL, ab * BoL, NoL));
    let G: f32 = 0.5 / (lambdaV + lambdaL);

    return D * G;
}

fn getLightSpecular(h: vec3f, reflDir: vec3f, worldNormal: vec3f, viewDir: vec3f, lightDirNorm: vec3f, roughness: f32, tbn: mat3x3f) -> f32 {
    return calcLightSpecular(roughness, worldNormal, viewDir, h, lightDirNorm, tbn);
}
`;
