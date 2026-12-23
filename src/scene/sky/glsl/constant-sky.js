// The sky of a ConstantSky: one color in all directions, which blur and roughness do not change.
export default /* glsl */`

uniform vec3 {SKY}_constant;

vec3 skyRadiance(vec3 dir, float blur) {
    return {SKY}_constant;
}

#ifdef SKY_LIGHTING

    vec3 skyAmbient(vec3 normal, vec3 worldPos) {
        return {SKY}_constant;
    }

    vec3 skyReflection(vec3 dir, float roughness, vec3 worldPos) {
        return {SKY}_constant;
    }

#endif
`;
