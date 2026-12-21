export default /* wgsl */`
    // Attribute
    attribute aPosition : vec4f;

    uniform matrix_view : mat4x4f;
    uniform matrix_projectionSkybox : mat4x4f;
    uniform cubeMapRotationMatrix : mat3x3f;

    varying vViewDir : vec3f;

    #ifdef SKY_FISHEYE
        varying vClipXYW : vec3f;
        uniform projectionFlipY : f32;
    #endif

    #if defined(PREPASS_PASS) || (defined(SCENE_TEXTURE_DEPTH) && defined(SKYMESH))
        // Depth-based effects can use either the prepass or the scene pass depth output.
        varying vLinearDepth: f32;
    #endif

    #ifdef SKYMESH
        uniform matrix_model : mat4x4f;
        varying vWorldPos : vec3f;
    #endif

    @vertex
    fn vertexMain(input : VertexInput) -> VertexOutput {

        var output : VertexOutput;
        var view : mat4x4f = uniform.matrix_view;

        #ifdef SKYMESH

            var worldPos : vec4f = uniform.matrix_model * input.aPosition;
            output.vWorldPos = worldPos.xyz;
            output.position = uniform.matrix_projectionSkybox * (view * worldPos);

            #if defined(PREPASS_PASS) || defined(SCENE_TEXTURE_DEPTH)
                // linear depth from the worldPosition, see getLinearDepth
                output.vLinearDepth = -(uniform.matrix_view * vec4f(worldPos.xyz, 1.0)).z;
            #endif

        #else

            // a triangle covering the screen, its positions in clip space. The direction of each
            // corner is rebuilt from the sky projection, which includes its off-center terms, the
            // jitter and the flip of the target, on the plane z = -1 of the view:
            // x = (ndc.x + P[2][0]) / P[0][0]
            output.position = vec4f(input.aPosition.xy, 0.0, 1.0);
            let proj : mat4x4f = uniform.matrix_projectionSkybox;
            let viewDir : vec3f = vec3f(
                (input.aPosition.x + proj[2][0]) / proj[0][0],
                (input.aPosition.y + proj[2][1]) / proj[1][1],
                -1.0
            );

            // into the world with the transpose of the rotation of the view, then into the sky
            let viewRotation : mat3x3f = mat3x3f(view[0].xyz, view[1].xyz, view[2].xyz);
            output.vViewDir = (viewDir * viewRotation) * uniform.cubeMapRotationMatrix;

            #ifdef SKY_FISHEYE
                // the fragment shader rebuilds the direction from the clip position before the flip
                // of the target, as the fisheye projection of the camera has none
                output.vClipXYW = vec3f(input.aPosition.x, input.aPosition.y * uniform.projectionFlipY, 1.0);
            #endif

            #ifdef PREPASS_PASS
                // for infinite skybox, use negative position.w to get positive linear depth
                output.vLinearDepth = -output.position.w;
            #endif
        #endif

        // Force skybox to far Z, regardless of the clip planes on the camera
        // Subtract a tiny fudge factor to ensure floating point errors don't
        // still push pixels beyond far Z. See:
        // https://community.khronos.org/t/skybox-problem/61857
        // With reverse-z the far Z is zero, which needs no fudge factor.

        #ifdef REVERSE_Z
            output.position.z = 0.0;
        #else
            output.position.z = output.position.w - 1.0e-7;
        #endif

        return output;
    }
`;
