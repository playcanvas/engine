export default /* glsl */`

float sheenD(vec3 normal, vec3 h, float roughness) {
    const float PI = 3.141592653589793;
    // the floor on alpha keeps the distribution finite as the roughness reaches zero
    float invR = 1.0 / max(roughness * roughness, 0.001);
    float cos2h = max(dot(normal, h), 0.0);
    cos2h *= cos2h;
    float sin2h = max(1.0 - cos2h, 0.0078125);
    return (2.0 + invR) * pow(sin2h, invR * 0.5) / (2.0 * PI);
}

float sheenV(vec3 normal, vec3 viewDir, vec3 light) {
    float NoV = max(dot(normal, viewDir), 0.000001);
    float NoL = max(dot(normal, light), 0.000001);
    return 1.0 / (4.0 * (NoL + NoV - NoL * NoV));
}

float getLightSpecularSheen(vec3 h, vec3 worldNormal, vec3 viewDir, vec3 lightDirNorm, float sheenRoughness) {
    float D = sheenD(worldNormal, h, sheenRoughness);
    float V = sheenV(worldNormal, viewDir, -lightDirNorm);
    return D * V;
}
`;
