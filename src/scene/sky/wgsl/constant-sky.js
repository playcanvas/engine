// The sky of a ConstantSky: one color in all directions, which blur and roughness do not change.
export default /* wgsl */`

uniform {SKY}_constant: vec3f;

fn skyRadiance(dir: vec3f, blur: f32) -> vec3f {
    return uniform.{SKY}_constant;
}

#ifdef SKY_LIGHTING

    fn skyAmbient(normal: vec3f, worldPos: vec3f) -> vec3f {
        return uniform.{SKY}_constant;
    }

    fn skyReflection(dir: vec3f, roughness: f32, worldPos: vec3f) -> vec3f {
        return uniform.{SKY}_constant;
    }

#endif
`;
