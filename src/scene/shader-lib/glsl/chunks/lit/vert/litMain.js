// main shader of the lit vertex shader
export default /* glsl */`

#include "varyingsVS"

#include  "litUserDeclarationVS"

#ifdef VERTEX_COLOR
    attribute vec4 vertex_color;
#endif

#ifdef NINESLICED

    varying vec2 vMask;
    varying vec2 vTiledUv;

    uniform mediump vec4 innerOffset;
    uniform mediump vec2 outerScale;
    uniform mediump vec4 atlasRect;

#endif

vec3 dPositionW;
mat4 dModelMatrix;

#include "transformCoreVS"

#ifdef UV0
    attribute vec2 vertex_texCoord0;
    #include "uv0VS"
#endif

#ifdef UV1
    attribute vec2 vertex_texCoord1;
    #include "uv1VS"
#endif

// expand attributes for additional uv sets (UV2 and up)
#include "uvSetAttributeVS, UV_SET_COUNT"

#ifdef LINEAR_DEPTH
    #ifndef VIEWMATRIX
    #define VIEWMATRIX
        uniform mat4 matrix_view;
    #endif
#endif

#include "transformVS"

#ifdef NORMALS
    #include "normalCoreVS"
    #include "normalVS"
#endif

#ifdef TANGENTS
    attribute vec4 vertex_tangent;
#endif

// expand uniforms for uv transforms
#include "uvTransformUniformsPS, UV_TRANSFORMS_COUNT"

#ifdef MSDF
    #include "msdfVS"
#endif

#include  "litUserCodeVS"

#ifdef VERTEX_COLOR
    // the exact sRGB transfer, as decodePS decodes colors in the fragment shader
    vec3 decodeGamma(vec3 raw) {
        return mix(pow(raw * 0.9478672986 + 0.0521327014, vec3(2.4)), raw * 0.0773993808, lessThanEqual(raw, vec3(0.04045)));
    }
    vec4 gammaCorrectInput(vec4 color) {
        return vec4(decodeGamma(color.xyz), color.w);
    }
#endif

void main(void) {

    #include "litUserMainStartVS"

    // default point size to 1 in case the shader is used with points
    gl_PointSize = 1.0;

    gl_Position = getPosition();
    vPositionW = getWorldPosition();

    #ifdef NORMALS
        vNormalW = getNormal();
    #endif

    #ifdef TANGENTS
        // the tangent is a direction along the surface, and so it is transformed by the model matrix,
        // not the normal matrix, which would tilt it off the surface under a non-uniform scale. A model
        // matrix which mirrors the mesh also flips the handedness of the tangent frame.
        mat3 tangentMatrix = mat3(dModelMatrix);
        vTangentW = normalize(tangentMatrix * vertex_tangent.xyz);
        float tangentSign = determinant(tangentMatrix) < 0.0 ? -vertex_tangent.w : vertex_tangent.w;
        vBinormalW = cross(vNormalW, vTangentW) * tangentSign;
    #elif defined(GGX_SPECULAR)
        vObjectSpaceUpW = normalize(dNormalMatrix * vec3(0, 1, 0));
    #endif

    #ifdef UV0
        vec2 uv0 = getUv0();
        #ifdef UV0_UNMODIFIED
            vUv0 = uv0;
        #endif
    #endif

    #ifdef UV1
        vec2 uv1 = getUv1();
        #ifdef UV1_UNMODIFIED
            vUv1 = uv1;
        #endif
    #endif

    // expand code for additional uv sets (UV2 and up)
    #include "uvSetVS, UV_SET_COUNT"
    #include "uvSetVaryingVS, UV_VARYING_SET_COUNT"

    // expand code for uv transforms
    #include "uvTransformVS, UV_TRANSFORMS_COUNT"

    #ifdef VERTEX_COLOR
        #ifdef STD_VERTEX_COLOR_GAMMA
            vVertexColor = gammaCorrectInput(vertex_color);
        #else
            vVertexColor = vertex_color;
        #endif
    #endif

    #ifdef LINEAR_DEPTH
        // linear depth from the worldPosition, see getLinearDepth
        vLinearDepth = -(matrix_view * vec4(vPositionW, 1.0)).z;
    #endif

    #ifdef LIT_DYNAMIC_REFRACTION
        // the scale of the model matrix, which scales the thickness of the refraction
        vModelScale = vec3(length(dModelMatrix[0].xyz), length(dModelMatrix[1].xyz), length(dModelMatrix[2].xyz));
    #endif

    #ifdef LIT_DITHER_ID
        // per-mesh offset of the dither pattern, hashed from the position of the model matrix
        vDitherId = 64.0 * fract(sin(dot(dModelMatrix[3].xyz, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    #endif

    #ifdef MSDF
        unpackMsdfParams();
    #endif

    #include "litUserMainEndVS"
}
`;
