// functions used to evaluate the light
export default /* glsl */`
#if defined(LIGHT{i})

void evaluateLight{i}(
    #if defined(LIT_IRIDESCENCE)
        vec3 iridescenceFresnel
    #endif
) {

    // light color
    vec3 lightColor = light{i}_color;

    // early return if the light color is black, which makes a light at intensity 0 nearly free.
    // The color is a uniform, so the whole draw takes the same branch. A shadow catcher still
    // needs the shadow of a black directional light, but not of an omni or spot light. The
    // attenuation is zeroed as the lightmapper reads it after the light is evaluated
    #if LIGHT{i}TYPE != DIRECTIONAL || !defined(LIT_SHADOW_CATCHER)
        if (all(equal(lightColor, vec3(0.0)))) {
            dAtten = 0.0;
            return;
        }
    #endif

    #if LIGHT{i}TYPE == DIRECTIONAL // directional light

        dLightDirNormW = light{i}_direction;
        dAtten = 1.0;

    #else // omni or spot light
        
        vec3 lightDirW = evalOmniLight(light{i}_position);
        dLightDirNormW = normalize(lightDirW);

        // cookie attenuation
        #if defined(LIGHT{i}COOKIE)

            #if LIGHT{i}TYPE == SPOT
                #ifdef LIGHT{i}COOKIE_FALLOFF
                    #ifdef LIGHT{i}COOKIE_TRANSFORM
                        vec3 cookieAttenuation = getCookie2DXform(light{i}_cookie, light{i}_shadowMatrix, light{i}_cookieIntensity, light{i}_cookieMatrix, light{i}_cookieOffset).{LIGHT{i}COOKIE_CHANNEL};
                    #else
                        vec3 cookieAttenuation = getCookie2D(light{i}_cookie, light{i}_shadowMatrix, light{i}_cookieIntensity).{LIGHT{i}COOKIE_CHANNEL};
                    #endif
                #else
                    #ifdef LIGHT{i}COOKIE_TRANSFORM
                        vec3 cookieAttenuation = getCookie2DClipXform(light{i}_cookie, light{i}_shadowMatrix, light{i}_cookieIntensity, light{i}_cookieMatrix, light{i}_cookieOffset).{LIGHT{i}COOKIE_CHANNEL};
                    #else
                        vec3 cookieAttenuation = getCookie2DClip(light{i}_cookie, light{i}_shadowMatrix, light{i}_cookieIntensity).{LIGHT{i}COOKIE_CHANNEL};
                    #endif
                #endif
            #endif

            #if LIGHT{i}TYPE == OMNI
                vec3 cookieAttenuation = getCookieCube(light{i}_cookie, light{i}_shadowMatrix, light{i}_cookieIntensity).{LIGHT{i}COOKIE_CHANNEL};
            #endif

            // multiply light color by the cookie attenuation
            lightColor *= cookieAttenuation;

        #endif

        // distance falloff
        #if LIGHT{i}SHAPE == PUNCTUAL
            #if LIGHT{i}FALLOFF == LINEAR
                dAtten = getFalloffLinear(light{i}_radius, lightDirW);
            #else
                dAtten = getFalloffInvSquared(light{i}_radius, lightDirW);
            #endif
        #else
            // non punctual lights only gets the range window here
            dAtten = getFalloffWindow(light{i}_radius, lightDirW);
        #endif

        // spot light angle falloff
        #if LIGHT{i}TYPE == SPOT
            #if !defined(LIGHT{i}COOKIE) || defined(LIGHT{i}COOKIE_FALLOFF)
                dAtten *= getSpotEffect(light{i}_direction, light{i}_innerConeAngle, light{i}_outerConeAngle, dLightDirNormW);
            #endif
        #endif
    #endif

    if (dAtten < 0.00001) {
        return;
    }

    // evaluate area light values
    #if LIGHT{i}SHAPE != PUNCTUAL
        #if LIGHT{i}SHAPE == RECT
            calcRectLightValues(light{i}_position, light{i}_halfWidth, light{i}_halfHeight);
        #elif LIGHT{i}SHAPE == DISK
            calcDiskLightValues(light{i}_position, light{i}_halfWidth, light{i}_halfHeight);
        #elif LIGHT{i}SHAPE == SPHERE
            calcSphereLightValues(light{i}_position, light{i}_halfWidth, light{i}_halfHeight);
        #endif
    #endif

    // diffuse transmission - the light arriving at the back of the surface, which is the diffuse
    // lighting of the flipped normal. It is evaluated before the diffuse lighting of a punctual
    // light multiplies into its attenuation
    #ifdef LIT_DIFFUSE_TRANSMISSION
        #if LIGHT{i}SHAPE == PUNCTUAL
            float attenTransmission = dAtten * getLightDiffuse(-litArgs_worldNormal, vec3(0.0), dLightDirNormW);
        #elif LIGHT{i}TYPE == DIRECTIONAL
            float attenTransmission = dAtten * getLightDiffuse(-litArgs_worldNormal, dViewDirW, dLightDirNormW);
        #elif LIGHT{i}SHAPE == RECT
            float attenTransmission = dAtten * getRectLightDiffuse(-litArgs_worldNormal, dViewDirW, lightDirW, dLightDirNormW) * 16.0;
        #elif LIGHT{i}SHAPE == DISK
            float attenTransmission = dAtten * getDiskLightDiffuse(-litArgs_worldNormal, dViewDirW, lightDirW, dLightDirNormW) * 16.0;
        #elif LIGHT{i}SHAPE == SPHERE
            float attenTransmission = dAtten * getSphereLightDiffuse(-litArgs_worldNormal, dViewDirW, lightDirW, dLightDirNormW) * 16.0;
        #endif
    #endif

    // diffuse lighting - LTC lights do not mix diffuse lighting into attenuation that affects specular
    #if LIGHT{i}SHAPE != PUNCTUAL

        // attenDiffuse - separate diffuse attenuation for non-punctual light sources

        #if LIGHT{i}TYPE == DIRECTIONAL
            // NB: A better approximation perhaps using wrap lighting could be implemented here
            float attenDiffuse = getLightDiffuse(litArgs_worldNormal, dViewDirW, dLightDirNormW);
        #else
            // 16.0 is a constant that is in getFalloffInvSquared()
            #if LIGHT{i}SHAPE == RECT
                float attenDiffuse = getRectLightDiffuse(litArgs_worldNormal, dViewDirW, lightDirW, dLightDirNormW) * 16.0;
            #elif LIGHT{i}SHAPE == DISK
                float attenDiffuse = getDiskLightDiffuse(litArgs_worldNormal, dViewDirW, lightDirW, dLightDirNormW) * 16.0;
            #elif LIGHT{i}SHAPE == SPHERE
                float attenDiffuse = getSphereLightDiffuse(litArgs_worldNormal, dViewDirW, lightDirW, dLightDirNormW) * 16.0;
            #endif
        #endif
    #else
        // one parameter is unused for punctual lights
        dAtten *= getLightDiffuse(litArgs_worldNormal, vec3(0.0), dLightDirNormW);
    #endif

    // early return for a punctual light that does not reach the surface, such as a surface facing
    // away from it, which skips the shadow lookup and the specular below: the zero attenuation
    // would multiply them all. The test is exact, unlike the threshold above, so the output does
    // not change. The diffuse transmission still lights the back of the surface, and a shadow
    // catcher still needs the shadow of a directional light
    #if LIGHT{i}SHAPE == PUNCTUAL && !defined(LIT_DIFFUSE_TRANSMISSION)
        #if LIGHT{i}TYPE != DIRECTIONAL || !defined(LIT_SHADOW_CATCHER)
            if (dAtten == 0.0) {
                return;
            }
        #endif
    #endif

    // apply the shadow attenuation
    #ifdef LIGHT{i}CASTSHADOW

        #if LIGHT{i}TYPE == DIRECTIONAL
            float shadow = getShadow{i}(vec3(0.0));
        #else
            float shadow = getShadow{i}(lightDirW);
        #endif

        #ifdef LIGHT{i}_SHADOW_CASCADE_BLEND
            // Fade to fully lit at the shadow distance without sampling another cascade.
            float shadowDistance = light{i}_shadowCascadeDistances.w;
            float shadowFade = smoothstep(light{i}_shadowCascadeBlend * shadowDistance, shadowDistance, dViewDepth);
            shadow = mix(shadow, 1.0, shadowFade);
        #endif

        // Apply shadow intensity to the shadow value
        shadow = mix(1.0, shadow, light{i}_shadowIntensity);

        dAtten *= shadow;

        #ifdef LIT_DIFFUSE_TRANSMISSION
            attenTransmission *= shadow;
        #endif

        #if defined(LIT_SHADOW_CATCHER) && LIGHT{i}TYPE == DIRECTIONAL
            // accumulate shadows for directional lights
            dShadowCatcher *= shadow;
        #endif            

    #endif

    // Relief self shadowing, which is a property of the surface rather than of the light, so it
    // applies whether or not the light casts a shadow map. Directional lights only for now: they are
    // never clustered, so a pixel sees at most a handful of them and the cost stays bounded.
    #if defined(STD_PARALLAX_SELF_SHADOW) && LIGHT{i}TYPE == DIRECTIONAL
        dAtten *= getParallaxSelfShadow(dLightDirNormW);
    #endif

    #if LIGHT{i}SHAPE != PUNCTUAL
        // area light - they do not mix diffuse lighting into specular attenuation
        #ifdef LIT_SPECULAR
            dDiffuseLight += ((attenDiffuse * dAtten) * lightColor) * (1.0 - dLTCSpecFres);
            #ifdef LIT_DIFFUSE_TRANSMISSION
                dDiffuseTransmissionLight += (attenTransmission * lightColor) * (1.0 - dLTCSpecFres);
            #endif
        #else
            dDiffuseLight += (attenDiffuse * dAtten) * lightColor;
            #ifdef LIT_DIFFUSE_TRANSMISSION
                dDiffuseTransmissionLight += attenTransmission * lightColor;
            #endif
        #endif                        
    #else
        // punctual light
        #if defined(AREA_LIGHTS) && defined(LIT_SPECULAR)
            dDiffuseLight += (dAtten * lightColor) * (1.0 - litArgs_specularity);
            #ifdef LIT_DIFFUSE_TRANSMISSION
                dDiffuseTransmissionLight += (attenTransmission * lightColor) * (1.0 - litArgs_specularity);
            #endif
        #else
            dDiffuseLight += dAtten * lightColor;
            #ifdef LIT_DIFFUSE_TRANSMISSION
                dDiffuseTransmissionLight += attenTransmission * lightColor;
            #endif
        #endif
    #endif

    // specular lighting
    #ifdef LIGHT{i}AFFECT_SPECULARITY

        #if LIGHT{i}SHAPE != PUNCTUAL // area light

            #ifdef LIT_CLEARCOAT
                // with the LTC matrix of the clear coat gloss (ccLTCUV)
                #if LIGHT{i}SHAPE == RECT
                    ccSpecularLight += ccLTCSpecFres * getRectLightSpecularCC(litArgs_clearcoat_worldNormal, dViewDirW) * dAtten * lightColor;
                #elif LIGHT{i}SHAPE == DISK
                    ccSpecularLight += ccLTCSpecFres * getDiskLightSpecularCC(litArgs_clearcoat_worldNormal, dViewDirW) * dAtten * lightColor;
                #elif LIGHT{i}SHAPE == SPHERE
                    ccSpecularLight += ccLTCSpecFres * getSphereLightSpecularCC(litArgs_clearcoat_worldNormal, dViewDirW) * dAtten * lightColor;
                #endif
            #endif

            #ifdef LIT_SPECULAR
                #if LIGHT{i}SHAPE == RECT
                    dSpecularLight += dLTCSpecFres * getRectLightSpecular(litArgs_worldNormal, dViewDirW) * dAtten * lightColor;
                #elif LIGHT{i}SHAPE == DISK
                    dSpecularLight += dLTCSpecFres * getDiskLightSpecular(litArgs_worldNormal, dViewDirW) * dAtten * lightColor;
                #elif LIGHT{i}SHAPE == SPHERE
                    dSpecularLight += dLTCSpecFres * getSphereLightSpecular(litArgs_worldNormal, dViewDirW) * dAtten * lightColor;
                #endif
            #endif

        #else // punctual light

            // is fresnel needed
            #if LIGHT{i}TYPE == DIRECTIONAL && LIT_FRESNEL_MODEL != NONE
                #define LIGHT{i}FRESNEL
            #endif

            #ifdef LIT_SPECULAR
                vec3 halfDirW = normalize(-dLightDirNormW + dViewDirW);
            #endif

            // if LTC lights are present, specular must be accumulated with specularity (specularity is pre multiplied by punctual light fresnel)
            #ifdef LIT_CLEARCOAT
                vec3 lightspecularCC = getLightSpecular(halfDirW, ccReflDirW, litArgs_clearcoat_worldNormal, dViewDirW, dLightDirNormW, litArgs_clearcoat_gloss, dTBN) * dAtten * lightColor;
                #ifdef LIGHT{i}FRESNEL
                    lightspecularCC *= getFresnelCC(dot(dViewDirW, halfDirW));
                #endif
                ccSpecularLight += lightspecularCC;
            #endif

            #ifdef LIT_SHEEN
                sSpecularLight += getLightSpecularSheen(halfDirW, litArgs_worldNormal, dViewDirW, dLightDirNormW, litArgs_sheen_gloss) * dAtten * lightColor;
            #endif

            #ifdef LIT_SPECULAR

                vec3 lightSpecular = getLightSpecular(halfDirW, dReflDirW, litArgs_worldNormal, dViewDirW, dLightDirNormW, litArgs_gloss, dTBN) * dAtten * lightColor;
                #ifdef LIGHT{i}FRESNEL

                    #if defined(LIT_IRIDESCENCE)
                        lightSpecular *= getFresnel(dot(dViewDirW, halfDirW), litArgs_gloss, litArgs_specularity, iridescenceFresnel, litArgs_iridescence_intensity);
                    #else
                        lightSpecular *= getFresnel(dot(dViewDirW, halfDirW), litArgs_gloss, litArgs_specularity);
                    #endif

                #else
                    lightSpecular *= litArgs_specularity;
                #endif
                
                dSpecularLight += lightSpecular;
            #endif
        #endif
    #endif
}
#endif
`;
