export default /* wgsl */`
#ifdef LIT_CLEARCOAT
fn addReflectionCC(reflDir: vec3f, roughness: f32) {
    ccReflection = ccReflection + calcReflection(reflDir, roughness);
}
#endif
`;
