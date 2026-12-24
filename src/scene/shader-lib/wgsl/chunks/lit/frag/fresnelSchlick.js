export default /* wgsl */`
// pow(x, 5) implemented as multiplies to avoid the log2/exp2 pair pow compiles to
fn pow5(x: f32) -> f32 {
    let x2: f32 = x * x;
    return x2 * x2 * x;
}

// Schlick's approximation
fn getFresnel(
        cosTheta: f32,
        gloss: f32,
        specularity: vec3f
    #if defined(LIT_IRIDESCENCE)
        , iridescenceFresnel: vec3f,
        iridescenceIntensity: f32
    #endif
) -> vec3f {
    let fresnel: f32 = pow5(1.0 - saturate(cosTheta));
    let glossSq: f32 = gloss * gloss;

    // F90 is gloss squared for any F0 above about 0.02 (every real dielectric), and falls to
    // 0 as F0 goes to 0 so that a black specular map gives no reflection (Filament's F90)
    let f90: f32 = glossSq * saturate(dot(specularity, vec3f(50.0 * 0.33)));
    let ret: vec3f = specularity + (max(vec3f(f90), specularity) - specularity) * fresnel;

    #if defined(LIT_IRIDESCENCE)
        return mix(ret, iridescenceFresnel, iridescenceIntensity);
    #else
        return ret;
    #endif
}

fn getFresnelCC(cosTheta: f32) -> f32 {
    let fresnel: f32 = pow5(1.0 - saturate(cosTheta));
    return 0.04 + (1.0 - 0.04) * fresnel;
}`;
