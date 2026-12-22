export default /* glsl */`

// The sky of an ImageSky: a sharp cubemap, environment lighting, or both, named with the {SKY}
// prefix. Without blur the cubemap is sampled once, and without a cubemap level 0 of the
// environment lighting. With blur, one level of the environment lighting is sampled, or two
// adjacent levels blended between them. The values are decoded by {skyCubemapDecode} and
// {envAtlasDecode}, defined for the encodings of the textures.

#include "decodePS"

#ifdef IMAGESKY_CUBEMAP
    uniform samplerCube {SKY}_skybox;
#endif

#ifdef IMAGESKY_ENVATLAS
    #include "sphericalPS"
    #include "envAtlasSamplePS"
    uniform sampler2D {SKY}_envAtlas;
#endif

vec3 skyRadiance(vec3 dir, float blur) {

    #ifdef IMAGESKY_ENVATLAS

        float level = clamp(blur, 0.0, 1.0) * 5.0;

        #ifdef IMAGESKY_CUBEMAP
            // the sharp cubemap only without blur, as any blur displays the env atlas
            if (blur == 0.0) {
                return {skyCubemapDecode}(textureCube({SKY}_skybox, dir * vec3(-1.0, 1.0, 1.0)));
            }
        #endif

        // a level within 0.001 of a whole one is sampled on it, so values such as 2 / 5 land exactly
        float ilevel = floor(level + 0.001);
        if (level - ilevel < 0.001) {
            return envAtlasLevel({SKY}_envAtlas, normalize(dir), ilevel);
        }
        return envAtlasBlur({SKY}_envAtlas, normalize(dir), level);

    #else

        return {skyCubemapDecode}(textureCube({SKY}_skybox, dir * vec3(-1.0, 1.0, 1.0)));

    #endif
}

// the lighting, from the environment lighting, the only part of the sky that lights
#if defined(SKY_LIGHTING) && defined(IMAGESKY_ENVATLAS)

    vec3 skyAmbient(vec3 normal, vec3 worldPos) {
        return envAtlasAmbient({SKY}_envAtlas, normal);
    }

    vec3 skyReflection(vec3 dir, float roughness, vec3 worldPos) {

        #ifdef IMAGESKY_CUBEMAP

            // the sharp reflection from the cubemap, blended into the blurred levels of the atlas
            float level = clamp(roughness, 0.0, 1.0) * 5.0;
            vec3 sharp = {skyCubemapDecode}(textureCube({SKY}_skybox, dir * vec3(-1.0, 1.0, 1.0)));
            vec3 rough = envAtlasBlur({SKY}_envAtlas, dir, level);
            return mix(sharp, rough, min(level, 1.0));

        #else

            // the sharp levels of the atlas, at the mip of the screen-space derivatives, biased by
            // the texture bias of the view
            return envAtlasReflection({SKY}_envAtlas, dir, roughness, textureBias);

        #endif
    }

#endif
`;
