export default /* wgsl */`
// Isotropic GGX (glTF 2.0 compliant)
fn calcLightSpecular(roughness: f32, worldNormal: vec3f, viewDir: vec3f, h: vec3f, lightDirNorm: vec3f) -> f32 {
    const PI: f32 = 3.141592653589793;
    let roughness2: f32 = max(roughness * roughness, 0.001);
    let alpha: f32 = roughness2 * roughness2;

    let NoH: f32 = max(dot(worldNormal, h), 0.0);
    let NoV: f32 = max(dot(worldNormal, viewDir), 0.0);
    let NoL: f32 = max(dot(worldNormal, -lightDirNorm), 0.0);

    // GGX Distribution
    let NoH2: f32 = NoH * NoH;
    let denom: f32 = NoH2 * (alpha - 1.0) + 1.0;
    let D: f32 = alpha / (PI * denom * denom);

    // Smith G (height-correlated)
    let alpha2: f32 = alpha * alpha;
    let lambdaV: f32 = NoL * sqrt(NoV * NoV * (1.0 - alpha2) + alpha2);
    let lambdaL: f32 = NoV * sqrt(NoL * NoL * (1.0 - alpha2) + alpha2);
    let G: f32 = 0.5 / max(lambdaV + lambdaL, 0.00001);

    return D * G;
}

fn getLightSpecular(h: vec3f, reflDir: vec3f, worldNormal: vec3f, viewDir: vec3f, lightDirNorm: vec3f, roughness: f32, tbn: mat3x3f) -> f32 {
    return calcLightSpecular(roughness, worldNormal, viewDir, h, lightDirNorm);
}
`;
