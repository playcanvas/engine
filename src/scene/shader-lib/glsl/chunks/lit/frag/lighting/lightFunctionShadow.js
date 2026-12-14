// functions used to evaluate the light shadow
export default /* glsl */`

// shadow casting functionality
#ifdef LIGHT{i}CASTSHADOW

    // Omni shadow coordinate function - uses light direction for cubemap sampling
    #ifdef LIGHT{i}_SHADOW_SAMPLE_POINT
        vec3 getShadowSampleCoordOmni{i}(vec4 shadowParams, vec3 worldPosition, vec3 lightPos, inout vec3 lightDir, vec3 lightDirNorm, vec3 normal) {
            // the normal bias is the world size of the bias at a unit distance, and a texel
            // grows with the distance along the axis of the cube face
            vec3 absDir = abs(lightDir);
            float faceDistance = max(max(absDir.x, absDir.y), absDir.z);
            vec3 surfacePosition = worldPosition + normal * shadowParams.y * faceDistance;
            lightDir = surfacePosition - lightPos;
            return lightDir;
        }
    #endif

    // Directional/Spot shadow coordinate function - uses shadow matrix transformation
    #ifndef LIGHT{i}_SHADOW_SAMPLE_POINT
        vec3 getShadowSampleCoord{i}(mat4 shadowTransform, vec4 shadowParams, vec3 worldPosition, vec3 lightPos, inout vec3 lightDir, vec3 lightDirNorm, vec3 normal) {

            vec3 surfacePosition = worldPosition;

            #ifdef LIGHT{i}_SHADOW_SAMPLE_ORTHO
                // the normal bias is in texels, scaled by the world size of a texel of the
                // cascade, derived from the scale of its shadow matrix
                vec3 texelsPerUnit = vec3(shadowTransform[0][0], shadowTransform[1][0], shadowTransform[2][0]) * shadowParams.x;
                surfacePosition += normal * (shadowParams.y / length(texelsPerUnit));
            #else
                // the normal bias is the world size of the bias at a unit distance, and a texel
                // grows with the distance along the axis of the light, the w of the projection
                vec4 shadowRowW = vec4(shadowTransform[0][3], shadowTransform[1][3], shadowTransform[2][3], shadowTransform[3][3]);
                surfacePosition += normal * (shadowParams.y * dot(shadowRowW, vec4(worldPosition, 1.0)));
                lightDir = surfacePosition - lightPos;
            #endif

            vec4 positionInShadowSpace = shadowTransform * vec4(surfacePosition, 1.0);
            #ifdef LIGHT{i}_SHADOW_SAMPLE_ORTHO
                #if LIGHT{i}SHADOWTYPE == VSM_16F || LIGHT{i}SHADOWTYPE == VSM_32F
                    positionInShadowSpace.z = saturate(positionInShadowSpace.z) - 0.0001;
                #elif LIGHT{i}SHADOWTYPE != PCSS_32F
                    // receivers beyond the far plane are not shadowed: keep their depth below the
                    // depth the shadow map is cleared to. PCSS needs the depth of the receivers
                    // beyond the far plane, and clamps the depth itself where it samples
                    positionInShadowSpace.z = min(positionInShadowSpace.z, 0.99999);
                #endif
            #else
                #ifdef LIGHT{i}_SHADOW_SAMPLE_SOURCE_ZBUFFER
                    positionInShadowSpace.xyz /= positionInShadowSpace.w;
                #else
                    positionInShadowSpace.xy /= positionInShadowSpace.w;
                    positionInShadowSpace.z = length(lightDir) * shadowParams.w;
                #endif
            #endif

            return positionInShadowSpace.xyz;
        }
    #endif

    // shadow evaluation function
    float getShadow{i}(vec3 lightDirW) {

        #if LIGHT{i}TYPE == DIRECTIONAL
            // Beyond the shadow distance, skip cascade selection and shadow-map sampling.
            if (dViewDepth > light{i}_shadowCascadeDistances.w) {
                return 1.0;
            }
        #endif

        // The normal offset moves the sample off the surface, towards the light. A surface with
        // diffuse transmission is also lit from behind, so the side facing the light is used
        #ifdef LIT_DIFFUSE_TRANSMISSION
            vec3 shadowNormal = faceforward(dVertexNormalW, dLightDirNormW, dVertexNormalW);
        #else
            vec3 shadowNormal = dVertexNormalW;
        #endif

        // directional shadow cascades
        #if LIGHT{i}TYPE == OMNI

            // omni shadows use cubemap and sample by direction
            vec3 shadowCoord = getShadowSampleCoordOmni{i}(light{i}_shadowParams, litArgs_worldPosition, light{i}_position, lightDirW, dLightDirNormW, shadowNormal);

        #else

            // directional and spot shadows use shadow matrix transformation
            #ifdef LIGHT{i}_SHADOW_CASCADES
                int cascadeIndex = getShadowCascadeIndex(light{i}_shadowCascadeDistances, light{i}_shadowCascadeCount);
                #ifdef LIGHT{i}_SHADOW_CASCADE_BLEND
                    cascadeIndex = ditherShadowCascadeIndex(cascadeIndex, light{i}_shadowCascadeDistances, light{i}_shadowCascadeCount, light{i}_shadowCascadeBlend);
                #endif
                mat4 shadowMatrix = light{i}_shadowMatrixPalette[cascadeIndex];
            #else
                mat4 shadowMatrix = light{i}_shadowMatrix;
            #endif

            #if LIGHT{i}TYPE == DIRECTIONAL
                vec3 shadowCoord = getShadowSampleCoord{i}(shadowMatrix, light{i}_shadowParams, litArgs_worldPosition, vec3(0.0), lightDirW, dLightDirNormW, shadowNormal);
            #else
                vec3 shadowCoord = getShadowSampleCoord{i}(shadowMatrix, light{i}_shadowParams, litArgs_worldPosition, light{i}_position, lightDirW, dLightDirNormW, shadowNormal);
            #endif

        #endif

        // ----- sample the shadow -----

        #if LIGHT{i}TYPE == DIRECTIONAL // ----- directional light -----

            #if LIGHT{i}SHADOWTYPE == VSM_16F
                return getShadowVSM16(SHADOWMAP_PASS(light{i}_shadowMap), shadowCoord, light{i}_shadowParams, light{i}_shadowVsmBias, VSM_EXPONENT_16F);
            #endif

            #if LIGHT{i}SHADOWTYPE == VSM_32F
                return getShadowVSM32(SHADOWMAP_PASS(light{i}_shadowMap), shadowCoord, light{i}_shadowParams, light{i}_shadowVsmBias, VSM_EXPONENT_32F);
            #endif

            #if LIGHT{i}SHADOWTYPE == PCSS_32F

                // the softness of directional PCSS is set by the penumbra size in softShadowParams,
                // for punctual and area shapes alike

                // Use the camera fitting stored with the cascade this fragment samples.
                vec4 pcssCameraParams = light{i}_cameraParams;
                #ifdef LIGHT{i}_SHADOW_CASCADES
                    pcssCameraParams = light{i}_shadowCascadeParams[cascadeIndex];
                #endif
                return getShadowPCSS(SHADOWMAP_PASS(light{i}_shadowMap), shadowCoord, light{i}_shadowParams, pcssCameraParams, light{i}_softShadowParams, lightDirW);

            #endif

            #if LIGHT{i}SHADOWTYPE == PCF1_16F || LIGHT{i}SHADOWTYPE == PCF1_32F
                return getShadowPCF1x1(SHADOWMAP_PASS(light{i}_shadowMap), shadowCoord, light{i}_shadowParams);
            #endif

            #if LIGHT{i}SHADOWTYPE == PCF3_16F || LIGHT{i}SHADOWTYPE == PCF3_32F
                return getShadowPCF3x3(SHADOWMAP_PASS(light{i}_shadowMap), shadowCoord, light{i}_shadowParams);
            #endif

            #if LIGHT{i}SHADOWTYPE == PCF5_16F || LIGHT{i}SHADOWTYPE == PCF5_32F
                return getShadowPCF5x5(SHADOWMAP_PASS(light{i}_shadowMap), shadowCoord, light{i}_shadowParams);
            #endif

            #if LIGHT{i}SHADOWTYPE == PCF_VOGEL_16F || LIGHT{i}SHADOWTYPE == PCF_VOGEL_32F
                return getShadowPCFVogel(SHADOWMAP_PASS(light{i}_shadowMap), shadowCoord, light{i}_shadowParams, light{i}_shadowFilterParams);
            #endif

        #endif


        #if LIGHT{i}TYPE == SPOT // ----- spot light -----

            #if LIGHT{i}SHADOWTYPE == VSM_16F
                return getShadowSpotVSM16(SHADOWMAP_PASS(light{i}_shadowMap), shadowCoord, light{i}_shadowParams, light{i}_shadowVsmBias, VSM_EXPONENT_16F, lightDirW);
            #endif

            #if LIGHT{i}SHADOWTYPE == VSM_32F
                return getShadowSpotVSM32(SHADOWMAP_PASS(light{i}_shadowMap), shadowCoord, light{i}_shadowParams, light{i}_shadowVsmBias, VSM_EXPONENT_32F, lightDirW);
            #endif

            #if LIGHT{i}SHADOWTYPE == PCSS_32F

                #if LIGHT{i}SHAPE != PUNCTUAL
                    vec2 shadowSearchArea = vec2(length(light{i}_halfWidth), length(light{i}_halfHeight)) * light{i}_shadowSearchArea;
                #else
                    vec2 shadowSearchArea = vec2(light{i}_shadowSearchArea);
                #endif

                return getShadowSpotPCSS(SHADOWMAP_PASS(light{i}_shadowMap), shadowCoord, light{i}_shadowParams, light{i}_cameraParams, shadowSearchArea, lightDirW);

            #endif

            #if LIGHT{i}SHADOWTYPE == PCF1_16F || LIGHT{i}SHADOWTYPE == PCF1_32F
                return getShadowSpotPCF1x1(SHADOWMAP_PASS(light{i}_shadowMap), shadowCoord, light{i}_shadowParams);
            #endif

            #if LIGHT{i}SHADOWTYPE == PCF3_16F || LIGHT{i}SHADOWTYPE == PCF3_32F
                return getShadowSpotPCF3x3(SHADOWMAP_PASS(light{i}_shadowMap), shadowCoord, light{i}_shadowParams);
            #endif

            #if LIGHT{i}SHADOWTYPE == PCF5_16F || LIGHT{i}SHADOWTYPE == PCF5_32F
                return getShadowSpotPCF5x5(SHADOWMAP_PASS(light{i}_shadowMap), shadowCoord, light{i}_shadowParams);
            #endif

        #endif


        #if LIGHT{i}TYPE == OMNI // ----- omni light -----

            #if LIGHT{i}SHADOWTYPE == PCSS_32F

                #if LIGHT{i}SHAPE != PUNCTUAL
                    vec2 shadowSearchArea = vec2(length(light{i}_halfWidth), length(light{i}_halfHeight)) * light{i}_shadowSearchArea;
                #else
                    vec2 shadowSearchArea = vec2(light{i}_shadowSearchArea);
                #endif

                return getShadowOmniPCSS(SHADOWMAP_PASS(light{i}_shadowMap), shadowCoord, light{i}_shadowParams, light{i}_cameraParams, shadowSearchArea, lightDirW);

            #endif

            #if LIGHT{i}SHADOWTYPE == PCF1_16F || LIGHT{i}SHADOWTYPE == PCF1_32F
                return getShadowOmniPCF1x1(SHADOWMAP_PASS(light{i}_shadowMap), shadowCoord, light{i}_shadowParams, lightDirW);
            #endif

            #if LIGHT{i}SHADOWTYPE == PCF3_16F || LIGHT{i}SHADOWTYPE == PCF3_32F
                return getShadowOmniPCF3x3(SHADOWMAP_PASS(light{i}_shadowMap), shadowCoord, light{i}_shadowParams, lightDirW);
            #endif

        #endif
    }
#endif
`;
