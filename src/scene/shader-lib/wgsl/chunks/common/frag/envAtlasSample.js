export default /* wgsl */`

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
fn envAtlasShinyMipLevel(uv: vec2f, bias: f32) -> f32 {
    let dx: vec2f = dpdx(uv);
    let dy: vec2f = dpdy(uv);

    // calculate second dF at 180 degrees
    let uv2: vec2f = vec2f(fract(uv.x + 0.5), uv.y);
    let dx2: vec2f = dpdx(uv2);
    let dy2: vec2f = dpdy(uv2);

    // calculate min of both sets of dF to handle discontinuity at the azim edge
    let maxd: f32 = min(max(dot(dx, dx), dot(dy, dy)), max(dot(dx2, dx2), dot(dy2, dy2)));

    return clamp(0.5 * log2(maxd) - 1.0 + bias, 0.0, 5.0);
}

// the ambient light in the normalized direction dir
fn envAtlasAmbient(atlas: texture_2d<f32>, atlasSampler: sampler, dir: vec3f) -> vec3f {
    let uv: vec2f = mapUv(toSphericalUv(dir * vec3f(-1.0, 1.0, 1.0)), vec4f(128.0, 256.0 + 128.0, 64.0, 32.0) / atlasLayoutSize);
    return {envAtlasDecode}(textureSampleLevel(atlas, atlasSampler, uv, 0.0));
}

// the radiance at one blurred level, from 0 to 5, in the normalized direction dir: one fetch
fn envAtlasLevel(atlas: texture_2d<f32>, atlasSampler: sampler, dir: vec3f, level: f32) -> vec3f {
    let uv: vec2f = toSphericalUv(dir * vec3f(-1.0, 1.0, 1.0));
    return {envAtlasDecode}(textureSampleLevel(atlas, atlasSampler, mapRoughnessUv(uv, level), 0.0));
}

// the radiance blended between the two blurred levels around level, from 0 to 5, in the direction
// dir: two fetches
fn envAtlasBlur(atlas: texture_2d<f32>, atlasSampler: sampler, dir: vec3f, level: f32) -> vec3f {
    let uv: vec2f = toSphericalUv(dir * vec3f(-1.0, 1.0, 1.0));
    let ilevel: f32 = floor(level);
    let a: vec3f = {envAtlasDecode}(textureSampleLevel(atlas, atlasSampler, mapRoughnessUv(uv, ilevel), 0.0));
    let b: vec3f = {envAtlasDecode}(textureSampleLevel(atlas, atlasSampler, mapRoughnessUv(uv, ilevel + 1.0), 0.0));
    return mix(a, b, level - ilevel);
}

// the reflection at the given roughness in the direction dir, from the atlas alone: below the first
// blurred level, it blends the sharp levels, selecting their mip from the screen-space derivatives
// biased by bias. Two fetches for a rough surface, three for a glossy one
fn envAtlasReflection(atlas: texture_2d<f32>, atlasSampler: sampler, dir: vec3f, roughness: f32, bias: f32) -> vec3f {
    let uv: vec2f = toSphericalUv(dir * vec3f(-1.0, 1.0, 1.0));

    let level: f32 = saturate(roughness) * 5.0;
    let ilevel: f32 = floor(level);

    // the derivatives are taken before the branch, in the texels of the atlas, so that each
    // resolution selects its own level
    let level2: f32 = envAtlasShinyMipLevel(uv * f32(textureDimensions(atlas).x), bias);

    var linear0: vec3f;
    if (ilevel == 0.0) {
        // the sharp levels, blended between the two around the mip level
        let ilevel2: f32 = floor(level2);
        let linearA: vec3f = {envAtlasDecode}(textureSampleLevel(atlas, atlasSampler, mapShinyUv(uv, ilevel2), 0.0));
        let linearB: vec3f = {envAtlasDecode}(textureSampleLevel(atlas, atlasSampler, mapShinyUv(uv, ilevel2 + 1.0), 0.0));
        linear0 = mix(linearA, linearB, level2 - ilevel2);
    } else {
        linear0 = {envAtlasDecode}(textureSampleLevel(atlas, atlasSampler, mapRoughnessUv(uv, ilevel), 0.0));
    }
    let linear1: vec3f = {envAtlasDecode}(textureSampleLevel(atlas, atlasSampler, mapRoughnessUv(uv, ilevel + 1.0), 0.0));

    return mix(linear0, linear1, level - ilevel);
}

#endif
`;
