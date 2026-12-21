// Replacement for the engine 'transformCoreVS' chunk. See the GLSL version.
export default /* wgsl */`

    attribute vertex_position: vec4f;

    uniform matrix_viewProjection: mat4x4f;
    uniform matrix_model: mat4x4f;

    #include "vatCoreVS"

    // the three rows of the affine world transform of this instance - the fourth is implicitly
    // (0, 0, 0, 1), so it is not stored
    attribute vatRow0: vec4f;
    attribute vatRow1: vec4f;
    attribute vatRow2: vec4f;

    fn getModelMatrix() -> mat4x4f {
        return uniform.matrix_model * mat4x4f(
            vec4f(vatRow0.x, vatRow1.x, vatRow2.x, 0.0),
            vec4f(vatRow0.y, vatRow1.y, vatRow2.y, 0.0),
            vec4f(vatRow0.z, vatRow1.z, vatRow2.z, 0.0),
            vec4f(vatRow0.w, vatRow1.w, vatRow2.w, 1.0)
        );
    }

    fn getLocalPosition(vertexPosition: vec3f) -> vec3f {
        return vatPosition();
    }
`;
