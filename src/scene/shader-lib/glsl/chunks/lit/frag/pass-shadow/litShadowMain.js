// main shader entry point for the lit material for shadow rendering
export default /* glsl */`

#if LIGHT_TYPE != DIRECTIONAL
    uniform vec3 view_position;
    uniform float light_radius;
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
    uniform vec2 shadow_depthBias;
#endif

void main(void) {

    #ifdef CLIP_PLANES
        applyClipPlanes(vPositionW);
    #endif

    #include "litUserMainStartPS"

    evaluateFrontend();

    // using non-standard depth, i.e gl_FragCoord.z
    #ifdef PERSPECTIVE_DEPTH
        float depth = gl_FragCoord.z;

        #if SHADOW_TYPE == PCSS_32F
            // spot/omni shadows currently use linear depth.
            // TODO: use perspective depth for spot/omni the same way as directional
            #if LIGHT_TYPE != DIRECTIONAL
                depth = linearizeDepthWithParams(depth, camera_params);
            #endif
        #endif

    #else
        float depth = distance(view_position, vPositionW) / light_radius;
        #define MODIFIED_DEPTH
    #endif

    #ifdef SHADOW_SHADER_DEPTH_BIAS
        // the slope of the depth is its change over a texel of the shadow map
        float depthSlope = max(abs(dFdx(depth)), abs(dFdy(depth)));
        depth += depthSlope * shadow_depthBias.x + shadow_depthBias.y;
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
        if (!(depth >= 0.0 && depth <= 1.0)) discard;

        #if SHADOW_TYPE == VSM_32F
            float exponent = VSM_EXPONENT_32F;
        #else
            float exponent = VSM_EXPONENT_16F;
        #endif
        depth = 2.0 * depth - 1.0;
        depth =  exp(exponent * depth);
        gl_FragColor = vec4(depth, depth*depth, 1.0, 1.0);
    #else
        #if SHADOW_TYPE == PCSS_32F
            // store depth into R32
            gl_FragColor.r = depth;
        #else
            #ifdef MODIFIED_DEPTH
                // If we end up using modified depth, it needs to be explicitly written to gl_FragDepth
                gl_FragDepth = depth;
            #endif

            // just the simplest code, color is not written anyway
            gl_FragColor = vec4(1.0);
        #endif
    #endif

    #include "litUserMainEndPS"
}
`;
