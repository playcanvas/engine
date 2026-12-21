export default /* glsl */`

// The sky of an ImageSky: a sharp cubemap, environment lighting, or both. Without blur the cubemap
// is sampled once, and without a cubemap level 0 of the environment lighting. With blur, one level
// of the environment lighting is sampled, or two adjacent levels blended between them. The values
// are decoded by {skyCubemapDecode} and {envAtlasDecode}, defined for the encodings of the textures.

#ifdef IMAGESKY_CUBEMAP
    uniform samplerCube sky_cubemap;
#endif

#ifdef IMAGESKY_ENVLIGHTING
    #include "sphericalPS"
    #include "envAtlasSamplePS"
    uniform sampler2D sky_envLighting;
#endif

vec3 skyRadiance(vec3 dir, float blur) {

    #ifdef IMAGESKY_ENVLIGHTING

        float level = clamp(blur, 0.0, 1.0) * 5.0;

        #ifdef IMAGESKY_CUBEMAP
            // the sharp cubemap only without blur, as any blur displays the env atlas
            if (blur == 0.0) {
                return {skyCubemapDecode}(textureCube(sky_cubemap, dir * vec3(-1.0, 1.0, 1.0)));
            }
        #endif

        // a level within 0.001 of a whole one is sampled on it, so values such as 2 / 5 land exactly
        float ilevel = floor(level + 0.001);
        if (level - ilevel < 0.001) {
            return envAtlasLevel(sky_envLighting, normalize(dir), ilevel);
        }
        return envAtlasBlur(sky_envLighting, normalize(dir), level);

    #else

        return {skyCubemapDecode}(textureCube(sky_cubemap, dir * vec3(-1.0, 1.0, 1.0)));

    #endif
}
`;
