// The sky of a HemisphereSky: a vertical gradient between two colors, which blur and roughness do not
// change, as it is smooth already. The ambient light is the same gradient along the normal, the usual
// hemisphere light.
export default /* glsl */`

uniform vec3 {SKY}_hemisphereUp;
uniform vec3 {SKY}_hemisphereDown;

vec3 skyRadiance(vec3 dir, float blur) {
    return mix({SKY}_hemisphereDown, {SKY}_hemisphereUp, normalize(dir).y * 0.5 + 0.5);
}

#ifdef SKY_LIGHTING

    vec3 skyAmbient(vec3 normal, vec3 worldPos) {
        return skyRadiance(normal, 0.0);
    }

    vec3 skyReflection(vec3 dir, float roughness, vec3 worldPos) {
        return skyRadiance(dir, 0.0);
    }

#endif
`;
