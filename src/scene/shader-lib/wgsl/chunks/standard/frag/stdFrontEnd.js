// includes and functionality of the front end shader, generates the input to the lit shader.
export default /* wgsl */`

    // parallax - included before opacity, as it generates the uv offset applied to all other maps
    #if defined(FORWARD_PASS) && defined(STD_HEIGHT_MAP)
        #include "parallaxPS"
    #endif

    // all passes handle opacity
    #if LIT_BLEND_TYPE != NONE || defined(LIT_ALPHA_TEST) || defined(LIT_ALPHA_TO_COVERAGE) || STD_OPACITY_DITHER != NONE
        #include "opacityPS"

        #if defined(LIT_ALPHA_TEST)
            #include "alphaTestPS"
        #endif

        // dithering
        #if STD_OPACITY_DITHER != NONE
            #include "opacityDitherPS"
        #endif
    #endif

    #ifdef FORWARD_PASS // ----------------

        // diffuse
        #include  "diffusePS"

        // diffuse transmission
        #ifdef LIT_DIFFUSE_TRANSMISSION
            #include "diffuseTransmissionPS"
            #include "diffuseTransmissionColorPS"
        #endif

        // normal
        #ifdef LIT_NEEDS_NORMAL
            #include "normalMapPS"
        #endif

        // refraction
        #ifdef LIT_REFRACTION
            #include "transmissionPS"
            #include "thicknessPS"

            // ior, unless it is included by the metalness path below
            #ifndef LIT_METALNESS
                #include "iorPS"
            #endif
        #endif

        // iridescence
        #ifdef LIT_IRIDESCENCE
            #include "iridescencePS"
            #include "iridescenceThicknessPS"
        #endif

        // specularity & roughness (also needed by refraction, which uses specularity and roughness)
        #if defined(LIT_SPECULAR_OR_REFLECTION) || defined(LIT_REFRACTION)

            // sheen
            #ifdef LIT_SHEEN
                #include "sheenPS"
                #include "sheenRoughnessPS"
            #endif

            // metalness
            #ifdef LIT_METALNESS
                #include "metalnessPS"
                #include "iorPS"
            #endif

            // specularity factor
            #ifdef LIT_SPECULARITY_FACTOR
                #include "specularityFactorPS"
            #endif

            // specular color
            #ifdef STD_SPECULAR_COLOR
                #include "specularPS"
            #else
                fn getSpecularity() { 
                    dSpecularity = vec3f(1.0, 1.0, 1.0);
                }
            #endif

            // roughness
            #include "roughnessPS"
        #endif

        // ao
        #ifdef STD_AO
            #include "aoPS"
        #endif

        // emission
        #include "emissivePS"

        // clearcoat
        #ifdef LIT_CLEARCOAT
            #include "clearCoatPS"
            #include "clearCoatRoughnessPS"
            #include "clearCoatNormalPS"
        #endif

        // anisotropy
        #if defined(LIT_SPECULAR) && defined(LIT_LIGHTING) && defined(LIT_GGX_SPECULAR)
            #include "anisotropyPS"
        #endif

        // lightmap
        #if defined(STD_LIGHTMAP) || defined(STD_LIGHT_VERTEX_COLOR)
            #include "lightmapPS"
        #endif
    #endif

    fn evaluateFrontend() {

        // parallax - must run first, as it generates the uv offset used to sample all other maps
        #if defined(FORWARD_PASS) && defined(STD_HEIGHT_MAP)
            getParallax();
        #endif

        // all passes handle opacity
        #if LIT_BLEND_TYPE != NONE || defined(LIT_ALPHA_TEST) || defined(LIT_ALPHA_TO_COVERAGE) || STD_OPACITY_DITHER != NONE
            getOpacity();

            #if defined(LIT_ALPHA_TEST)
                alphaTest(dAlpha);
            #endif

            #if STD_OPACITY_DITHER != NONE
                #ifdef LIT_DITHER_ID
                    opacityDither(dAlpha * uniform.material_alphaDitherScale, vDitherId);
                #else
                    opacityDither(dAlpha * uniform.material_alphaDitherScale, 0.0);
                #endif
            #endif

            litArgs_opacity = dAlpha;
        #endif

        #ifdef FORWARD_PASS // ----------------

            // diffuse
            getAlbedo();
            litArgs_albedo = dAlbedo;

            // ambient
            litArgs_ambient = uniform.material_ambient;

            // diffuse transmission
            #ifdef LIT_DIFFUSE_TRANSMISSION
                getDiffuseTransmission();
                getDiffuseTransmissionColor();
                litArgs_diffuseTransmission_intensity = dDiffuseTransmission;
                litArgs_diffuseTransmission_color = dDiffuseTransmissionColor;
            #endif

            // normal
            #ifdef LIT_NEEDS_NORMAL
                getNormal();
                litArgs_worldNormal = dNormalW;
            #endif

            // refraction
            #ifdef LIT_REFRACTION
                getRefraction();
                litArgs_transmission = dTransmission;

                getThickness();
                litArgs_thickness = dThickness;

                // ior, unless it is handled by the metalness path below
                #ifndef LIT_METALNESS
                    getIor();
                    litArgs_ior = dIor;
                #endif

                #ifdef LIT_DISPERSION
                    litArgs_dispersion = uniform.material_dispersion;
                #endif
            #endif

            // iridescence
            #ifdef LIT_IRIDESCENCE
                getIridescence();
                getIridescenceThickness();
                litArgs_iridescence_intensity = dIridescence;
                litArgs_iridescence_thickness = dIridescenceThickness;
            #endif

            // specularity & roughness (also needed by refraction, which uses specularity and roughness)
            #if defined(LIT_SPECULAR_OR_REFLECTION) || defined(LIT_REFRACTION)

                // sheen
                #ifdef LIT_SHEEN
                    getSheen();
                    litArgs_sheen_specularity = sSpecularity;
                    getSheenRoughness();
                    litArgs_sheen_roughness = sRoughness;
                #endif

                // metalness
                #ifdef LIT_METALNESS
                    getMetalness();
                    litArgs_metalness = dMetalness;
                    getIor();
                    litArgs_ior = dIor;
                #endif

                // specularity factor
                #ifdef LIT_SPECULARITY_FACTOR
                    getSpecularityFactor();
                    litArgs_specularityFactor = dSpecularityFactor;
                #endif

                // roughness
                getRoughness();
                getSpecularity();
                litArgs_specularity = dSpecularity;
                litArgs_roughness = dRoughness;
            #endif

            // ao
            #ifdef STD_AO
                getAO();
                litArgs_ao = dAo;
            #endif

            // emission
            getEmission();
            litArgs_emission = dEmission;

            // clearcoat
            #ifdef LIT_CLEARCOAT
                getClearCoat();
                getClearCoatRoughness();
                getClearCoatNormal();
                litArgs_clearcoat_specularity = ccSpecularity;
                litArgs_clearcoat_roughness = ccRoughness;
                litArgs_clearcoat_worldNormal = ccNormalW;
            #endif

            // anisotropy
            #if defined(LIT_SPECULAR) && defined(LIT_LIGHTING) && defined(LIT_GGX_SPECULAR)
                getAnisotropy();
            #endif

            // lightmap
            #if defined(STD_LIGHTMAP) || defined(STD_LIGHT_VERTEX_COLOR)
                getLightMap();
                litArgs_lightmap = dLightmap;

                #ifdef STD_LIGHTMAP_DIR
                    litArgs_lightmapDir = dLightmapDir;
                #endif
            #endif
        #endif
    }
`;
