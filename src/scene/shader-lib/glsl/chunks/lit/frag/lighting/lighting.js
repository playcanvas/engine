// functionality includes for lighting / shadowing code.
export default /* glsl */`

#ifdef LIT_CLUSTERED_LIGHTS
    // all this functionality that needs to be included for clustered lighting
    #define LIT_CODE_FALLOFF_LINEAR
    #define LIT_CODE_FALLOFF_SQUARED
    #define LIT_CODE_LIGHTS_POINT
    #define LIT_CODE_LIGHTS_SPOT
#endif

#ifdef LIT_LIGHTING
    #include "lightDiffuseLambertPS"

    // area lights
    #if defined(AREA_LIGHTS) || defined(LIT_CLUSTERED_AREA_LIGHTS)
        #include "ltcPS"
    #endif
#endif

#ifdef SHADOW_DIRECTIONAL
    #include "shadowCascadesPS"
#endif

#if defined(SHADOW_KIND_PCF1)
    #include "shadowPCF1PS"
#endif

#if defined(SHADOW_KIND_PCF3)
    #include "shadowPCF3PS"
#endif

#if defined(SHADOW_KIND_PCF5)
    #include "shadowPCF5PS"
#endif

// PCF Vogel of directional lights
#if defined(SHADOW_KIND_PCF_VOGEL)
    #include "shadowPCFVogelPS"
#endif

// PCSS of local lights
#if defined(SHADOW_KIND_PCSS_LOCAL)
    #include "linearizeDepthPS"
    #include "shadowPCSSPS"
#endif

// PCSS of directional lights
#if defined(SHADOW_KIND_PCSS_DIRECTIONAL)
    #include "shadowSoftPS"
#endif

#if defined(SHADOW_KIND_VSM)
    #include "shadowEVSMExponentPS"
    #include "shadowEVSMPS"
#endif

#ifdef LIT_CODE_FALLOFF_LINEAR
    #include "falloffLinearPS"
#endif

#ifdef LIT_CODE_FALLOFF_SQUARED
    #include "falloffInvSquaredPS"
#endif

#ifdef LIT_CODE_LIGHTS_POINT
    #include "lightDirPointPS"
#endif

#ifdef LIT_CODE_LIGHTS_SPOT
    #include "spotPS"
#endif

#ifdef LIT_CODE_COOKIE
    #include "cookiePS"
#endif

// clustered lighting
#ifdef LIT_CLUSTERED_LIGHTS
    #include "clusteredLightPS"
#endif

#ifdef LIGHT_COUNT > 0
    // LOOP - generate shadow evaluation functions for all non-clustered lights
    #include "lightFunctionShadowPS, LIGHT_COUNT"

    // LOOP - generate light evaluation functions for all non-clustered lights
    #include "lightFunctionLightPS, LIGHT_COUNT"
#endif
`;
