// Shadow pass support for custom shaders (for example ShaderMaterial). Include this chunk when
// SHADOW_PASS is defined, and write its result to the output color:
//     output.color = getShadowOutput();
//
// Supported are all shadow types for directional lights, and PCF shadows for spot lights. Omni
// lights and VSM shadows for spot lights are not supported, as those require distance based depth.
//
// PCSS shadows apply the depth bias of the light here, as the hardware depth bias does not apply
// to the depth they store. Its slope-scaled part uses screen-space derivatives, so call
// getShadowOutput from uniform control flow - for example not after an early return - or define
// SHADOW_CASTER_NO_SLOPE_BIAS before including this chunk when the depth has no slope.
export default /* wgsl */`

#if SHADOW_TYPE == VSM_16F || SHADOW_TYPE == VSM_32F
    #include "shadowEVSMExponentPS"
#endif

#if SHADOW_TYPE == PCSS_32F
    // slope-scaled (x) and constant (y) depth bias
    uniform shadow_depthBias: vec2f;
#endif

fn getShadowOutput() -> vec4f {

    // rasterized depth
    var depth: f32 = pcPosition.z;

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

        // exponential warp of the depth, stored with its square
        #if SHADOW_TYPE == VSM_32F
            let exponent: f32 = VSM_EXPONENT_32F;
        #else
            let exponent: f32 = VSM_EXPONENT_16F;
        #endif
        depth = 2.0 * depth - 1.0;
        depth = exp(exponent * depth);
        return vec4f(depth, depth * depth, 1.0, 1.0);

    #elif SHADOW_TYPE == PCSS_32F

        // depth bias - the slope of the depth is its change over a texel of the shadow map
        #ifndef SHADOW_CASTER_NO_SLOPE_BIAS
            let depthSlope: f32 = max(abs(dpdx(depth)), abs(dpdy(depth)));
            depth = depth + depthSlope * uniform.shadow_depthBias.x;
        #endif
        depth = depth + uniform.shadow_depthBias.y;

        // depth is stored in R32F texture
        return vec4f(depth, 0.0, 0.0, 1.0);

    #else

        // depth is stored in the depth buffer by the rasterizer, color is not used
        return vec4f(1.0);

    #endif
}
`;
