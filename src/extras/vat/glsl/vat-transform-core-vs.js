// Replacement for the engine 'transformCoreVS' chunk. It sources the vertex position from the VAT
// texture instead of the vertex buffer, and builds the model matrix from the per instance transform.
// Skinning and morphing are not handled, as the VAT replaces them, and the character is always
// rendered with instancing.
export default /* glsl */`

    attribute vec4 vertex_position;

    uniform mat4 matrix_viewProjection;
    uniform mat4 matrix_model;

    #include "vatCoreVS"

    // the three rows of the affine world transform of this instance - the fourth is implicitly
    // (0, 0, 0, 1), so it is not stored
    attribute vec4 vatRow0;
    attribute vec4 vatRow1;
    attribute vec4 vatRow2;

    mat4 getModelMatrix() {
        return matrix_model * mat4(
            vec4(vatRow0.x, vatRow1.x, vatRow2.x, 0.0),
            vec4(vatRow0.y, vatRow1.y, vatRow2.y, 0.0),
            vec4(vatRow0.z, vatRow1.z, vatRow2.z, 0.0),
            vec4(vatRow0.w, vatRow1.w, vatRow2.w, 1.0)
        );
    }

    vec3 getLocalPosition(vec3 vertexPosition) {
        return vatPosition();
    }
`;
