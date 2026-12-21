export default /* glsl */`
attribute vec4 aPosition;

uniform mat4 matrix_view;
uniform mat4 matrix_projectionSkybox;
uniform mat3 cubeMapRotationMatrix;

varying vec3 vViewDir;

#ifdef SKY_FISHEYE
    varying vec3 vClipXYW;
    uniform float projectionFlipY;
#endif

#if defined(PREPASS_PASS) || (defined(SCENE_TEXTURE_DEPTH) && defined(SKYMESH))
    // Depth-based effects can use either the prepass or the scene pass depth output.
    varying float vLinearDepth;
#endif

#ifdef SKYMESH
    uniform mat4 matrix_model;
    varying vec3 vWorldPos;
#endif

void main(void) {

    mat4 view = matrix_view;

    #ifdef SKYMESH

        vec4 worldPos = matrix_model * aPosition;
        vWorldPos = worldPos.xyz;
        gl_Position = matrix_projectionSkybox * (view * worldPos);

        #if defined(PREPASS_PASS) || defined(SCENE_TEXTURE_DEPTH)
            // linear depth from the worldPosition, see getLinearDepth
            vLinearDepth = -(matrix_view * vec4(vWorldPos, 1.0)).z;
        #endif

    #else

        // a triangle covering the screen, its positions in clip space. The direction of each corner
        // is rebuilt from the sky projection, which includes its off-center terms, the jitter and
        // the flip of the target, on the plane z = -1 of the view: x = (ndc.x + P[2][0]) / P[0][0]
        gl_Position = vec4(aPosition.xy, 0.0, 1.0);
        vec3 viewDir = vec3(
            (aPosition.x + matrix_projectionSkybox[2][0]) / matrix_projectionSkybox[0][0],
            (aPosition.y + matrix_projectionSkybox[2][1]) / matrix_projectionSkybox[1][1],
            -1.0
        );

        // into the world with the transpose of the rotation of the view, then into the sky
        vViewDir = (viewDir * mat3(view)) * cubeMapRotationMatrix;

        #ifdef SKY_FISHEYE
            // the fragment shader rebuilds the direction from the clip position before the flip of
            // the target, as the fisheye projection of the camera has none
            vClipXYW = vec3(aPosition.x, aPosition.y * projectionFlipY, 1.0);
        #endif

        #ifdef PREPASS_PASS
            // for infinite skybox, use negative gl_Position.w to get positive linear depth
            vLinearDepth = -gl_Position.w;
        #endif
    #endif

    // Force skybox to far Z, regardless of the clip planes on the camera
    // Subtract a tiny fudge factor to ensure floating point errors don't
    // still push pixels beyond far Z. See:
    // https://community.khronos.org/t/skybox-problem/61857
    // With reverse-z the far Z is zero, which needs no fudge factor.

    #ifdef REVERSE_Z
        gl_Position.z = 0.0;
    #else
        gl_Position.z = gl_Position.w - 1.0e-7;
    #endif
}
`;
