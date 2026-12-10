export default /* glsl */`

#ifndef DITHER_NONE
    // note: opacityDitherPS pulls in bayerPS itself for the Bayer modes - including it here as
    // well would redeclare its functions, as the preprocessor does not deduplicate includes
    #include "opacityDitherPS"
    varying float id;
#endif

#if defined(SHADOW_PASS) || defined(PICK_PASS) || defined(PREPASS_PASS)
    uniform float alphaClip;
#endif

#ifdef PREPASS_PASS
    varying float vLinearDepth;
    #include "floatAsUintPS"
#endif

// the prepass declares this varying above, and the two passes are never generated as one
#if defined(SCENE_TEXTURE_DEPTH) && !defined(PREPASS_PASS)
    varying float vLinearDepth;
#endif

#include "sceneTexturesPS"

#if !defined(SHADOW_PASS) && !defined(PICK_PASS) && !defined(PREPASS_PASS)
    uniform float alphaClipForward;
#endif

varying mediump vec2 gaussianUV;
// gaussianColor, id and vLinearDepth are constant across each splat, but deliberately not flat:
// flat varyings cost 20-60% GPU time on Apple GPUs before Apple9 (M1, M2, A14-A16), and gain at
// most a few percent elsewhere. See https://github.com/playcanvas/engine/issues/10085
varying mediump vec4 gaussianColor;

#if defined(GSPLAT_UNIFIED_ID) && defined(PICK_PASS)
    flat varying uint vPickId;
#endif

#ifdef PICK_PASS
    #include "pickPS"
#endif

#ifdef SHADOW_PASS
    // a splat faces the shadow camera, so its depth has no slope, and its alpha clip returns early,
    // which makes the control flow non-uniform for the derivatives the slope would need
    #define SHADOW_CASTER_NO_SLOPE_BIAS
    #include "shadowCasterPS"
#endif

#ifdef GSPLAT_USER_VARYINGS
    #include "gsplatUserVaryingsPS"
#endif
#include "gsplatModifyPS"

const float EXP4 = exp(-4.0);
const float INV_EXP4 = 1.0 / (1.0 - EXP4);

float normExp(float x) {
    return (exp(x * -4.0) - EXP4) * INV_EXP4;
}

void main(void) {
    mediump float A = dot(gaussianUV, gaussianUV);

    // over-unity opacity (see gsplatHelpersVS): an alpha above 1 is 1 + the core radius, drawn with peak
    // alpha 1 as the plain gaussian's falloff stretched from the core to the quad edge. Overdraw mode
    // passes a scaled opacity instead, so it keeps the plain profile.
    mediump float peak = gaussianColor.a;
    #ifndef GSPLAT_OVERDRAW
        if (peak > 1.0) {
            float core = peak - 1.0;
            float c = max(0.0, sqrt(A) - core) / (1.0 - core);
            A = c * c;
            peak = 1.0;
        }
    #endif

    if (A > 1.0) {
        discard;
    }

    mediump float alpha = normExp(A) * peak;

    #if defined(SHADOW_PASS) || defined(PICK_PASS) || defined(PREPASS_PASS)
        if (alpha < alphaClip) {
            discard;
        }
    #endif

    #ifdef PICK_PASS

        #ifdef GSPLAT_UNIFIED_ID
            // Use component ID from work buffer (passed via varying)
            pcFragColor0 = encodePickOutput(vPickId);
        #else
            // Use standard meshInstanceId path
            pcFragColor0 = getPickOutput();
        #endif
        #ifdef DEPTH_PICK_PASS
            pcFragColor1 = getPickDepth();
        #endif

    #elif SHADOW_PASS

        // output data for the shadow type being rendered
        gl_FragColor = getShadowOutput();

    #elif PREPASS_PASS

        gl_FragColor = float2vec4(vLinearDepth);

    #else
        if (alpha < alphaClipForward) {
            discard;
        }

        vec4 fragColor = vec4(gaussianColor.xyz, alpha);
        modifySplatColor(gaussianUV, fragColor);

        // Dither the alpha the modifier produced, not the raw gaussian alpha, so a user
        // gsplatModifyPS chunk still controls coverage. This also keeps the dither's discards
        // after the chunk, which may use derivatives. Matches the WGSL chunk.
        #ifndef DITHER_NONE
            opacityDither(fragColor.a, id * 0.013);
        #endif

        gl_FragColor = vec4(fragColor.xyz * fragColor.a, fragColor.a);

        // The same premultiplied blending which composites the color accumulates the scene depth, so
        // the splats gain a depth without being rendered a second time. Dithered splats render as
        // opaque, and the fragments which survive the dither have full coverage.
        // Guarded by the define the write function tests internally, as vLinearDepth is only generated
        // when the depth is written.
        #ifdef SCENE_TEXTURE_DEPTH
            #ifdef DITHER_NONE
                writeSceneTextureDepth(vLinearDepth, fragColor.a);
            #else
                writeSceneTextureDepth(vLinearDepth, 1.0);
            #endif
        #endif
    #endif
}
`;
