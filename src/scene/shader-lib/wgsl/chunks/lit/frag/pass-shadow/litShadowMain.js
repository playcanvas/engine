// main shader entry point for the lit material for shadow rendering
export default /* wgsl */`

#if LIGHT_TYPE != DIRECTIONAL
    uniform view_position: vec3f;
    uniform light_radius: f32;
#endif

#if SHADOW_TYPE == PCSS_32F
    #include "linearizeDepthPS"
#endif

#if SHADOW_TYPE == VSM_16F || SHADOW_TYPE == VSM_32F
    #include "shadowEVSMExponentPS"
#endif

// The shadows writing their own depth - PCSS and the distance of omni lights - apply the depth
// bias here, as the hardware depth bias does not apply to them. VSM shadows use the VSM bias.
#if SHADOW_TYPE == PCSS_32F
    #define SHADOW_SHADER_DEPTH_BIAS
#endif
#ifndef PERSPECTIVE_DEPTH
    #if SHADOW_TYPE != VSM_16F && SHADOW_TYPE != VSM_32F
        #define SHADOW_SHADER_DEPTH_BIAS
    #endif
#endif

#ifdef SHADOW_SHADER_DEPTH_BIAS
    // slope-scaled (x) and constant (y) depth bias
    uniform shadow_depthBias: vec2f;
#endif

@fragment
fn fragmentMain(input: FragmentInput) -> FragmentOutput {

    #ifdef CLIP_PLANES
        applyClipPlanes(vPositionW);
    #endif

    #include "litUserMainStartPS"

    var output: FragmentOutput;

    evaluateFrontend();

    // using non-standard depth, i.e gl_FragCoord.z
    #ifdef PERSPECTIVE_DEPTH
        var depth: f32 = input.position.z;

        #if SHADOW_TYPE == PCSS_32F
            // spot/omni shadows currently use linear depth.
            // TODO: use perspective depth for spot/omni the same way as directional
            #if LIGHT_TYPE != DIRECTIONAL
                depth = linearizeDepthWithParams(depth, uniform.camera_params);
            #endif
        #endif

    #else
        var depth: f32 = distance(uniform.view_position, input.vPositionW) / uniform.light_radius;
        #define MODIFIED_DEPTH
    #endif

    #ifdef SHADOW_SHADER_DEPTH_BIAS
        // the slope of the depth is its change over a texel of the shadow map
        let depthSlope: f32 = max(abs(dpdx(depth)), abs(dpdy(depth)));
        depth = depth + depthSlope * uniform.shadow_depthBias.x + uniform.shadow_depthBias.y;
    #endif

    #ifdef MODIFIED_DEPTH
        depth = min(depth, 0.99999);
    #endif

    #if SHADOW_TYPE == VSM_16F || SHADOW_TYPE == VSM_32F

        // Rasterization of degenerate triangles, which animated meshes can generate, can supply
        // depth outside of the [0, 1] range or even NaN. The exponential warp below turns those
        // into huge values, which the VSM blur then spreads over a large area, generating visible
        // artifacts. Note that the depth range is not clipped for other shadow types, as they
        // either store the depth using the depth buffer, which clamps it, or the error is limited
        // to the individual texels and so is not noticeable.
        if (!(depth >= 0.0 && depth <= 1.0)) {
            discard;
        }

        #if SHADOW_TYPE == VSM_32F
            var exponent: f32 = VSM_EXPONENT_32F;
        #else
            var exponent: f32 = VSM_EXPONENT_16F;
        #endif

        var depth_vsm = 2.0 * depth - 1.0;
        depth_vsm = exp(exponent * depth_vsm);
        output.color = vec4f(depth_vsm, depth_vsm * depth_vsm, 1.0, 1.0);
    #else
        #if SHADOW_TYPE == PCSS_32F
            output.color = vec4f(depth, 0.0, 0.0, 1.0);
        #else
            #ifdef MODIFIED_DEPTH
                // If we end up using modified depth, it needs to be explicitly written to gl_FragDepth
                output.fragDepth = depth;
            #endif

            // just the simplest code, color is not written anyway
            output.color = vec4f(1.0);
        #endif
    #endif

    #include "litUserMainEndPS"
    
    return output;
}
`;
