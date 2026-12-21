export default /* wgsl */`

// The sky of an ImageSky: a sharp cubemap, environment lighting, or both. Without blur the cubemap
// is sampled once, and without a cubemap level 0 of the environment lighting. With blur, one level
// of the environment lighting is sampled, or two adjacent levels blended between them. The values
// are decoded by {skyCubemapDecode} and {envAtlasDecode}, defined for the encodings of the textures.

#ifdef IMAGESKY_CUBEMAP
    var sky_cubemap: texture_cube<f32>;
    var sky_cubemap_sampler: sampler;
#endif

#ifdef IMAGESKY_ENVLIGHTING
    #include "sphericalPS"
    #include "envAtlasSamplePS"
    var sky_envLighting: texture_2d<f32>;
    var sky_envLighting_sampler: sampler;
#endif

fn skyRadiance(dir: vec3f, blur: f32) -> vec3f {

    #ifdef IMAGESKY_ENVLIGHTING

        let level: f32 = clamp(blur, 0.0, 1.0) * 5.0;

        #ifdef IMAGESKY_CUBEMAP
            // the sharp cubemap only without blur, as any blur displays the env atlas
            if (blur == 0.0) {
                return {skyCubemapDecode}(textureSample(sky_cubemap, sky_cubemap_sampler, dir * vec3f(-1.0, 1.0, 1.0)));
            }
        #endif

        // a level within 0.001 of a whole one is sampled on it, so values such as 2 / 5 land exactly
        let ilevel: f32 = floor(level + 0.001);
        if (level - ilevel < 0.001) {
            return envAtlasLevel(sky_envLighting, sky_envLighting_sampler, normalize(dir), ilevel);
        }
        return envAtlasBlur(sky_envLighting, sky_envLighting_sampler, normalize(dir), level);

    #else

        return {skyCubemapDecode}(textureSample(sky_cubemap, sky_cubemap_sampler, dir * vec3f(-1.0, 1.0, 1.0)));

    #endif
}
`;
