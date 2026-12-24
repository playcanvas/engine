// The sky of an ShSky: the ambient light of each direction, stored as spherical harmonics of three
// bands. It is reflected and drawn as the ambient light itself, a soft sky, which blur and roughness do
// not change.
export default /* glsl */`

uniform vec3 {SKY}_sh[9];

vec3 skyRadiance(vec3 dir, float blur) {
    vec3 n = normalize(dir);
    vec3 color =
        {SKY}_sh[0] +
        {SKY}_sh[1] * n.x +
        {SKY}_sh[2] * n.y +
        {SKY}_sh[3] * n.z +
        {SKY}_sh[4] * n.x * n.z +
        {SKY}_sh[5] * n.z * n.y +
        {SKY}_sh[6] * n.y * n.x +
        {SKY}_sh[7] * (3.0 * n.z * n.z - 1.0) +
        {SKY}_sh[8] * (n.x * n.x - n.y * n.y);

    // the harmonics can ring below zero opposite a bright light
    return max(color, vec3(0.0));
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
