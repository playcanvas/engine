export default /* glsl */`

#ifndef _ENVATLASSAMPLE_INCLUDED_
#define _ENVATLASSAMPLE_INCLUDED_

// Sampling of an environment lighting atlas, shared by every shader reading one. Each function takes
// the atlas, and a world direction, which they convert to the orientation of the atlas. The atlas
// has no mipmaps, its levels being regions of the texture, so it is sampled at level 0, which also
// allows sampling it in non-uniform control flow. The values are decoded by {envAtlasDecode}, which
// the shader defines for the encoding of the atlas, and are returned before any processing of the
// environment, such as its intensity. Needs the functions of sphericalPS.

#include "envAtlasPS"

// the mip level of the sharp reflection, given equirect coords in texels of the atlas
float envAtlasShinyMipLevel(vec2 uv, float bias) {
    vec2 dx = dFdx(uv);
    vec2 dy = dFdy(uv);

    // calculate second dF at 180 degrees
    vec2 uv2 = vec2(fract(uv.x + 0.5), uv.y);
    vec2 dx2 = dFdx(uv2);
    vec2 dy2 = dFdy(uv2);

    // calculate min of both sets of dF to handle discontinuity at the azim edge
    float maxd = min(max(dot(dx, dx), dot(dy, dy)), max(dot(dx2, dx2), dot(dy2, dy2)));

    return clamp(0.5 * log2(maxd) - 1.0 + bias, 0.0, 5.0);
}

// the ambient light in the normalized direction dir
vec3 envAtlasAmbient(sampler2D atlas, vec3 dir) {
    vec2 uv = mapUv(toSphericalUv(dir * vec3(-1.0, 1.0, 1.0)), vec4(128.0, 256.0 + 128.0, 64.0, 32.0) / atlasLayoutSize);
    return {envAtlasDecode}(texture2DLod(atlas, uv, 0.0));
}

// the radiance at one blurred level, from 0 to 5, in the normalized direction dir: one fetch
vec3 envAtlasLevel(sampler2D atlas, vec3 dir, float level) {
    vec2 uv = toSphericalUv(dir * vec3(-1.0, 1.0, 1.0));
    return {envAtlasDecode}(texture2DLod(atlas, mapRoughnessUv(uv, level), 0.0));
}

// the radiance blended between the two blurred levels around level, from 0 to 5, in the direction
// dir: two fetches
vec3 envAtlasBlur(sampler2D atlas, vec3 dir, float level) {
    vec2 uv = toSphericalUv(dir * vec3(-1.0, 1.0, 1.0));
    float ilevel = floor(level);
    vec3 a = {envAtlasDecode}(texture2DLod(atlas, mapRoughnessUv(uv, ilevel), 0.0));
    vec3 b = {envAtlasDecode}(texture2DLod(atlas, mapRoughnessUv(uv, ilevel + 1.0), 0.0));
    return mix(a, b, level - ilevel);
}

// the reflection at the given roughness in the direction dir, from the atlas alone: below the first
// blurred level, it blends the sharp levels, selecting their mip from the screen-space derivatives
// biased by bias. Two fetches for a rough surface, three for a glossy one
vec3 envAtlasReflection(sampler2D atlas, vec3 dir, float roughness, float bias) {
    vec2 uv = toSphericalUv(dir * vec3(-1.0, 1.0, 1.0));

    float level = clamp(roughness, 0.0, 1.0) * 5.0;
    float ilevel = floor(level);

    // the derivatives are taken before the branch, in the texels of the atlas, so that each
    // resolution selects its own level
    float level2 = envAtlasShinyMipLevel(uv * float(textureSize(atlas, 0).x), bias);

    vec3 linear0;
    if (ilevel == 0.0) {
        // the sharp levels, blended between the two around the mip level
        float ilevel2 = floor(level2);
        vec3 linearA = {envAtlasDecode}(texture2DLod(atlas, mapShinyUv(uv, ilevel2), 0.0));
        vec3 linearB = {envAtlasDecode}(texture2DLod(atlas, mapShinyUv(uv, ilevel2 + 1.0), 0.0));
        linear0 = mix(linearA, linearB, level2 - ilevel2);
    } else {
        linear0 = {envAtlasDecode}(texture2DLod(atlas, mapRoughnessUv(uv, ilevel), 0.0));
    }
    vec3 linear1 = {envAtlasDecode}(texture2DLod(atlas, mapRoughnessUv(uv, ilevel + 1.0), 0.0));

    return mix(linear0, linear1, level - ilevel);
}

#endif
`;
