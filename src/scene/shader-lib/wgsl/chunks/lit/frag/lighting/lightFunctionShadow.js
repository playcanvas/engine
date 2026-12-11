// functions used to evaluate the light shadow
export default /* wgsl */`

// shadow casting functionality
#ifdef LIGHT{i}CASTSHADOW

    // Omni shadow coordinate function - uses light direction for cubemap sampling
    #ifdef LIGHT{i}_SHADOW_SAMPLE_POINT
        fn getShadowSampleCoordOmni{i}(shadowParams: vec4f, worldPosition: vec3f, lightPos: vec3f, lightDir: ptr<function, vec3f>, lightDirNorm: vec3f, normal: vec3f) -> vec3f {
            // the normal bias is the world size of the bias at a unit distance, and a texel
            // grows with the distance along the axis of the cube face
            let absDir: vec3f = abs(*lightDir);
            let faceDistance: f32 = max(max(absDir.x, absDir.y), absDir.z);
            let surfacePosition: vec3f = worldPosition + normal * shadowParams.y * faceDistance;
            *lightDir = surfacePosition - lightPos;
            return *lightDir;
        }
    #endif

    // Directional/Spot shadow coordinate function - uses shadow matrix transformation
    #ifndef LIGHT{i}_SHADOW_SAMPLE_POINT
        fn getShadowSampleCoord{i}(shadowTransform: mat4x4f, shadowParams: vec4f, worldPosition: vec3f, lightPos: vec3f, lightDir: ptr<function, vec3f>, lightDirNorm: vec3f, normal: vec3f) -> vec3f {

            var surfacePosition = worldPosition;

            #ifdef LIGHT{i}_SHADOW_SAMPLE_ORTHO
                // the normal bias is in texels, scaled by the world size of a texel of the
                // cascade, derived from the scale of its shadow matrix
                let texelsPerUnit: vec3f = vec3f(shadowTransform[0][0], shadowTransform[1][0], shadowTransform[2][0]) * shadowParams.x;
                surfacePosition = surfacePosition + normal * (shadowParams.y / length(texelsPerUnit));
            #else
                // the normal bias is the world size of the bias at a unit distance, and a texel
                // grows with the distance along the axis of the light, the w of the projection
                let shadowRowW: vec4f = vec4f(shadowTransform[0][3], shadowTransform[1][3], shadowTransform[2][3], shadowTransform[3][3]);
                surfacePosition = surfacePosition + normal * (shadowParams.y * dot(shadowRowW, vec4f(worldPosition, 1.0)));
                *lightDir = surfacePosition - lightPos;
            #endif

            var positionInShadowSpace: vec4f = shadowTransform * vec4f(surfacePosition, 1.0);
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
                    positionInShadowSpace.xyz = positionInShadowSpace.xyz / positionInShadowSpace.w;
                #else
                    positionInShadowSpace.xy = positionInShadowSpace.xy / positionInShadowSpace.w;
                    positionInShadowSpace.z = length(*lightDir) * shadowParams.w;
                #endif
            #endif

            return positionInShadowSpace.xyz;
        }
    #endif

    // shadow evaluation function
    fn getShadow{i}(lightDirW_in: vec3f) -> f32 {

        #if LIGHT{i}TYPE == DIRECTIONAL
            // Beyond the shadow distance, skip cascade selection and shadow-map sampling.
            if (dViewDepth > uniform.light{i}_shadowCascadeDistances.w) {
                return 1.0;
            }
        #endif

        var lightDirArg = lightDirW_in;

        // The normal offset moves the sample off the surface, towards the light. A surface with
        // diffuse transmission is also lit from behind, so the side facing the light is used
        #ifdef LIT_DIFFUSE_TRANSMISSION
            let shadowNormal: vec3f = faceForward(dVertexNormalW, dLightDirNormW, dVertexNormalW);
        #else
            let shadowNormal: vec3f = dVertexNormalW;
        #endif

        #if LIGHT{i}TYPE == OMNI

            // omni shadows use cubemap and sample by direction
            var shadowCoord: vec3f = getShadowSampleCoordOmni{i}(uniform.light{i}_shadowParams, litArgs_worldPosition, uniform.light{i}_position, &lightDirArg, dLightDirNormW, shadowNormal);

        #else

            // directional and spot shadows use shadow matrix transformation
            #ifdef LIGHT{i}_SHADOW_CASCADES
                var cascadeIndex: i32 = getShadowCascadeIndex(uniform.light{i}_shadowCascadeDistances, uniform.light{i}_shadowCascadeCount);
                #ifdef LIGHT{i}_SHADOW_CASCADE_BLEND
                    cascadeIndex = ditherShadowCascadeIndex(cascadeIndex, uniform.light{i}_shadowCascadeDistances, uniform.light{i}_shadowCascadeCount, uniform.light{i}_shadowCascadeBlend);
                #endif
                var shadowMatrix: mat4x4f = uniform.light{i}_shadowMatrixPalette[cascadeIndex];
            #else
                var shadowMatrix: mat4x4f = uniform.light{i}_shadowMatrix;
            #endif

            #if LIGHT{i}TYPE == DIRECTIONAL
                var shadowCoord: vec3f = getShadowSampleCoord{i}(shadowMatrix, uniform.light{i}_shadowParams, litArgs_worldPosition, vec3f(0.0), &lightDirArg, dLightDirNormW, shadowNormal);
            #else
                var shadowCoord: vec3f = getShadowSampleCoord{i}(shadowMatrix, uniform.light{i}_shadowParams, litArgs_worldPosition, uniform.light{i}_position, &lightDirArg, dLightDirNormW, shadowNormal);
            #endif

        #endif

        // ----- sample the shadow -----

        #if LIGHT{i}TYPE == DIRECTIONAL // ----- directional light -----

            #if LIGHT{i}SHADOWTYPE == VSM_16F
                return getShadowVSM16(light{i}_shadowMap, light{i}_shadowMapSampler, shadowCoord, uniform.light{i}_shadowParams, uniform.light{i}_shadowVsmBias, VSM_EXPONENT_16F);
            #endif

            #if LIGHT{i}SHADOWTYPE == VSM_32F
                return getShadowVSM32(light{i}_shadowMap, light{i}_shadowMapSampler, shadowCoord, uniform.light{i}_shadowParams, uniform.light{i}_shadowVsmBias, VSM_EXPONENT_32F);
            #endif

            #if LIGHT{i}SHADOWTYPE == PCSS_32F

                // the softness of directional PCSS is set by the penumbra size in softShadowParams,
                // for punctual and area shapes alike

                // Use the camera fitting stored with the cascade this fragment samples.
                var pcssCameraParams: vec4f = uniform.light{i}_cameraParams;
                #ifdef LIGHT{i}_SHADOW_CASCADES
                    var cascadeParams: mat4x4f = uniform.light{i}_shadowCascadeParams;
                    pcssCameraParams = cascadeParams[cascadeIndex];
                #endif
                return getShadowPCSS(light{i}_shadowMap, light{i}_shadowMapSampler, shadowCoord, uniform.light{i}_shadowParams, pcssCameraParams, uniform.light{i}_softShadowParams, lightDirArg);

            #endif

            #if LIGHT{i}SHADOWTYPE == PCF1_16F || LIGHT{i}SHADOWTYPE == PCF1_32F
                return getShadowPCF1x1(light{i}_shadowMap, light{i}_shadowMapSampler, shadowCoord, uniform.light{i}_shadowParams);
            #endif

            #if LIGHT{i}SHADOWTYPE == PCF3_16F || LIGHT{i}SHADOWTYPE == PCF3_32F
                return getShadowPCF3x3(light{i}_shadowMap, light{i}_shadowMapSampler, shadowCoord, uniform.light{i}_shadowParams);
            #endif

            #if LIGHT{i}SHADOWTYPE == PCF5_16F || LIGHT{i}SHADOWTYPE == PCF5_32F
                return getShadowPCF5x5(light{i}_shadowMap, light{i}_shadowMapSampler, shadowCoord, uniform.light{i}_shadowParams);
            #endif

            #if LIGHT{i}SHADOWTYPE == PCF_VOGEL_16F || LIGHT{i}SHADOWTYPE == PCF_VOGEL_32F
                return getShadowPCFVogel(light{i}_shadowMap, light{i}_shadowMapSampler, shadowCoord, uniform.light{i}_shadowParams, uniform.light{i}_shadowFilterParams);
            #endif

        #endif


        #if LIGHT{i}TYPE == SPOT // ----- spot light -----

            #if LIGHT{i}SHADOWTYPE == VSM_16F
                return getShadowSpotVSM16(light{i}_shadowMap, light{i}_shadowMapSampler, shadowCoord, uniform.light{i}_shadowParams, uniform.light{i}_shadowVsmBias, VSM_EXPONENT_16F, lightDirArg);
            #endif

            #if LIGHT{i}SHADOWTYPE == VSM_32F
                return getShadowSpotVSM32(light{i}_shadowMap, light{i}_shadowMapSampler, shadowCoord, uniform.light{i}_shadowParams, uniform.light{i}_shadowVsmBias, VSM_EXPONENT_32F, lightDirArg);
            #endif

            #if LIGHT{i}SHADOWTYPE == PCSS_32F

                #if LIGHT{i}SHAPE != PUNCTUAL
                    var shadowSearchArea: vec2f = vec2f(length(uniform.light{i}_halfWidth), length(uniform.light{i}_halfHeight)) * uniform.light{i}_shadowSearchArea;
                #else
                    var shadowSearchArea: vec2f = vec2f(uniform.light{i}_shadowSearchArea);
                #endif
                return getShadowSpotPCSS(light{i}_shadowMap, light{i}_shadowMapSampler, shadowCoord, uniform.light{i}_shadowParams, uniform.light{i}_cameraParams, shadowSearchArea, lightDirArg);

            #endif

            #if LIGHT{i}SHADOWTYPE == PCF1_16F || LIGHT{i}SHADOWTYPE == PCF1_32F
                return getShadowSpotPCF1x1(light{i}_shadowMap, light{i}_shadowMapSampler, shadowCoord, uniform.light{i}_shadowParams);
            #endif

            #if LIGHT{i}SHADOWTYPE == PCF3_16F || LIGHT{i}SHADOWTYPE == PCF3_32F
                return getShadowSpotPCF3x3(light{i}_shadowMap, light{i}_shadowMapSampler, shadowCoord, uniform.light{i}_shadowParams);
            #endif

            #if LIGHT{i}SHADOWTYPE == PCF5_16F || LIGHT{i}SHADOWTYPE == PCF5_32F
                return getShadowSpotPCF5x5(light{i}_shadowMap, light{i}_shadowMapSampler, shadowCoord, uniform.light{i}_shadowParams);
            #endif

        #endif


        #if LIGHT{i}TYPE == OMNI // ----- omni light -----

            #if LIGHT{i}SHADOWTYPE == PCSS_32F

                 var shadowSearchArea: vec2f; // Use var because assigned in if/else
                 #if LIGHT{i}SHAPE != PUNCTUAL
                    var shadowSearchArea: vec2f = vec2f(length(uniform.light{i}_halfWidth), length(uniform.light{i}_halfHeight)) * uniform.light{i}_shadowSearchArea;
                #else
                    var shadowSearchArea: vec2f = vec2f(uniform.light{i}_shadowSearchArea);
                #endif

                return getShadowOmniPCSS(light{i}_shadowMap, light{i}_shadowMapSampler, shadowCoord, uniform.light{i}_shadowParams, uniform.light{i}_cameraParams, shadowSearchArea, lightDirArg);

            #endif

            #if LIGHT{i}SHADOWTYPE == PCF1_16F || LIGHT{i}SHADOWTYPE == PCF1_32F
                return getShadowOmniPCF1x1(light{i}_shadowMap, light{i}_shadowMapSampler, shadowCoord, uniform.light{i}_shadowParams, lightDirArg);
            #endif

            #if LIGHT{i}SHADOWTYPE == PCF3_16F || LIGHT{i}SHADOWTYPE == PCF3_32F
                return getShadowOmniPCF3x3(light{i}_shadowMap, light{i}_shadowMapSampler, shadowCoord, uniform.light{i}_shadowParams, lightDirArg);
            #endif

        #endif
    }

#endif
`;
