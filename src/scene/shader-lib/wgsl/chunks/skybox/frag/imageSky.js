export default /* wgsl */`

// The sky of an ImageSky: a sharp cubemap, environment lighting, or both, named with the {SKY}
// prefix. Without blur the cubemap is sampled once, and without a cubemap level 0 of the
// environment lighting. With blur, one level of the environment lighting is sampled, or two
// adjacent levels blended between them. The values are decoded by {skyCubemapDecode} and
// {envAtlasDecode}, defined for the encodings of the textures.

#include "decodePS"

#ifdef IMAGESKY_CUBEMAP
    var {SKY}_skybox: texture_cube<f32>;
    var {SKY}_skyboxSampler: sampler;
#endif

#ifdef IMAGESKY_ENVATLAS
    #include "sphericalPS"
    #include "envAtlasSamplePS"
    var {SKY}_envAtlas: texture_2d<f32>;
    var {SKY}_envAtlasSampler: sampler;
#endif

fn skyRadiance(dir: vec3f, blur: f32) -> vec3f {

    #ifdef IMAGESKY_ENVATLAS

        let level: f32 = clamp(blur, 0.0, 1.0) * 5.0;

        #ifdef IMAGESKY_CUBEMAP
            // the sharp cubemap only without blur, as any blur displays the env atlas
            if (blur == 0.0) {
                return {skyCubemapDecode}(textureSample({SKY}_skybox, {SKY}_skyboxSampler, dir * vec3f(-1.0, 1.0, 1.0)));
            }
        #endif

        // a level within 0.001 of a whole one is sampled on it, so values such as 2 / 5 land exactly
        let ilevel: f32 = floor(level + 0.001);
        if (level - ilevel < 0.001) {
            return envAtlasLevel({SKY}_envAtlas, {SKY}_envAtlasSampler, normalize(dir), ilevel);
        }
        return envAtlasBlur({SKY}_envAtlas, {SKY}_envAtlasSampler, normalize(dir), level);

    #else

        return {skyCubemapDecode}(textureSample({SKY}_skybox, {SKY}_skyboxSampler, dir * vec3f(-1.0, 1.0, 1.0)));

    #endif
}

// the lighting, from the environment lighting, the only part of the sky that lights
#if defined(SKY_LIGHTING) && defined(IMAGESKY_ENVATLAS)

    fn skyAmbient(normal: vec3f, worldPos: vec3f) -> vec3f {
        return envAtlasAmbient({SKY}_envAtlas, {SKY}_envAtlasSampler, normal);
    }

    fn skyReflection(dir: vec3f, roughness: f32, worldPos: vec3f) -> vec3f {

        #ifdef IMAGESKY_CUBEMAP

            // the sharp reflection from the cubemap, blended into the blurred levels of the atlas
            let level: f32 = clamp(roughness, 0.0, 1.0) * 5.0;
            let sharp: vec3f = {skyCubemapDecode}(textureSample({SKY}_skybox, {SKY}_skyboxSampler, dir * vec3f(-1.0, 1.0, 1.0)));
            let rough: vec3f = envAtlasBlur({SKY}_envAtlas, {SKY}_envAtlasSampler, dir, level);
            return mix(sharp, rough, min(level, 1.0));

        #else

            // the sharp levels of the atlas, at the mip of the screen-space derivatives, biased by
            // the texture bias of the view
            return envAtlasReflection({SKY}_envAtlas, {SKY}_envAtlasSampler, dir, roughness, uniform.textureBias);

        #endif
    }

#endif
`;
