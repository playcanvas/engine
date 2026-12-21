// Replacement for the engine 'normalCoreVS' chunk, sourcing the vertex normal from the VAT texture.
// This is included after 'transformCoreVS' and so relies on the functions it declares.
export default /* glsl */`

    attribute vec3 vertex_normal;

    vec3 getLocalNormal(vec3 vertexNormal) {
        return vatNormal();
    }

    // the upper 3x3 of the instanced model matrix, exact for the uniform scale of a character
    mat3 getNormalMatrix(mat4 modelMatrix) {
        return mat3(modelMatrix[0].xyz, modelMatrix[1].xyz, modelMatrix[2].xyz);
    }
`;
