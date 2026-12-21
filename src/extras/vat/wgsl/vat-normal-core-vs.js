// Replacement for the engine 'normalCoreVS' chunk. See the GLSL version.
export default /* wgsl */`

    attribute vertex_normal: vec3f;

    fn getLocalNormal(vertexNormal: vec3f) -> vec3f {
        return vatNormal();
    }

    // the upper 3x3 of the instanced model matrix, exact for the uniform scale of a character
    fn getNormalMatrix(modelMatrix: mat4x4f) -> mat3x3f {
        return mat3x3f(modelMatrix[0].xyz, modelMatrix[1].xyz, modelMatrix[2].xyz);
    }
`;
