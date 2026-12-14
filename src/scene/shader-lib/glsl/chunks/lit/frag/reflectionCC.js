export default /* glsl */`
#ifdef LIT_CLEARCOAT
void addReflectionCC(vec3 reflDir, float roughness) {
    ccReflection += calcReflection(reflDir, roughness);
}
#endif
`;
