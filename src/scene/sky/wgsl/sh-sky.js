// The sky of an ShSky: the ambient light of each direction, stored as spherical harmonics of three
// bands. It is reflected and drawn as the ambient light itself, a soft sky, which blur and roughness do
// not change.
export default /* wgsl */`

uniform {SKY}_sh: array<vec3f, 9>;

fn skyRadiance(dir: vec3f, blur: f32) -> vec3f {
    let n: vec3f = normalize(dir);
    let color: vec3f =
        uniform.{SKY}_sh[0] +
        uniform.{SKY}_sh[1] * n.x +
        uniform.{SKY}_sh[2] * n.y +
        uniform.{SKY}_sh[3] * n.z +
        uniform.{SKY}_sh[4] * n.x * n.z +
        uniform.{SKY}_sh[5] * n.z * n.y +
        uniform.{SKY}_sh[6] * n.y * n.x +
        uniform.{SKY}_sh[7] * (3.0 * n.z * n.z - 1.0) +
        uniform.{SKY}_sh[8] * (n.x * n.x - n.y * n.y);

    // the harmonics can ring below zero opposite a bright light
    return max(color, vec3f(0.0));
}

#ifdef SKY_LIGHTING

    fn skyAmbient(normal: vec3f, worldPos: vec3f) -> vec3f {
        return skyRadiance(normal, 0.0);
    }

    fn skyReflection(dir: vec3f, roughness: f32, worldPos: vec3f) -> vec3f {
        return skyRadiance(dir, 0.0);
    }

#endif
`;
