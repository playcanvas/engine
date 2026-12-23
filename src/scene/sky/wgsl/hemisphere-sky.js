// The sky of a HemisphereSky: a vertical gradient between two colors, which blur and roughness do not
// change, as it is smooth already. The ambient light is the same gradient along the normal, the usual
// hemisphere light.
export default /* wgsl */`

uniform {SKY}_hemisphereUp: vec3f;
uniform {SKY}_hemisphereDown: vec3f;

fn skyRadiance(dir: vec3f, blur: f32) -> vec3f {
    return mix(uniform.{SKY}_hemisphereDown, uniform.{SKY}_hemisphereUp, normalize(dir).y * 0.5 + 0.5);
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
