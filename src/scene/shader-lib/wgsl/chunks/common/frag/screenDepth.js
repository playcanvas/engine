export default /* wgsl */`
// the chunk can be included more than once - by the composition and the effects it composes
#ifndef _SCREENDEPTH_INCLUDED_
#define _SCREENDEPTH_INCLUDED_

var uSceneDepthMap: texture_2d<uff>;

#ifndef SCREENSIZE
    #define SCREENSIZE
    uniform screen_size: vec4f;
#endif

#ifndef VIEWMATRIX
    #define VIEWMATRIX
    uniform matrix_view: mat4x4f;
#endif

#ifndef LINEARIZE_DEPTH
    #define LINEARIZE_DEPTH

    #ifndef CAMERAPLANES
        #define CAMERAPLANES
        uniform camera_params: vec4f; // x: 1 / camera_far,      y: camera_far,     z: camera_near,        w: is_ortho
    #endif

    fn linearizeDepth(z: f32) -> f32 {
        if (uniform.camera_params.w == 0.0) { // Perspective
            return (uniform.camera_params.z * uniform.camera_params.y) / (uniform.camera_params.y + z * (uniform.camera_params.z - uniform.camera_params.y));
        } else {
            return uniform.camera_params.z + z * (uniform.camera_params.y - uniform.camera_params.z);
        }
    }
#endif

fn delinearizeDepth(linearDepth: f32) -> f32 {
    if (uniform.camera_params.w == 0.0) {
        return (uniform.camera_params.y * (uniform.camera_params.z - linearDepth)) / (linearDepth * (uniform.camera_params.z - uniform.camera_params.y));
    } else {
        return (linearDepth - uniform.camera_params.z) / (uniform.camera_params.y - uniform.camera_params.z);
    }
}

// Retrieves rendered linear camera depth by UV
//
// Note that there is no SCENE_DEPTHMAP_PACKED decode here, unlike in the GLSL chunk. WebGPU can
// always render to float textures, so no producer of the scene depth map falls back to packing the
// depth into RGBA8 on this backend. RenderPassPrepass asserts this.
fn getLinearScreenDepth(uv: vec2f) -> f32 {
    let textureSize = textureDimensions(uSceneDepthMap, 0);
    let texel: vec2i = vec2i(uv * vec2f(textureSize));

    #ifdef SCENE_DEPTHMAP_LINEAR
        #ifdef SCENE_DEPTHMAP_RECIPROCAL

            // a coverage weighted average of the reciprocals of the depths, inverted back into a
            // depth. Zero is a pixel nothing was rendered to, which reads as the far clip, and so
            // does the white texture bound in place of the depth where it is not available, such
            // as for the materials of the scene pass rendering it. The depth is stored in a single
            // channel, and so reads no green, which tells that texture apart.
            let value: vec4f = textureLoad(uSceneDepthMap, texel, 0);
            let recip: f32 = select(0.0, value.r, value.g == 0.0);
            return select(uniform.camera_params.y, 1.0 / recip, recip > 0.0);
        #else
            return textureLoad(uSceneDepthMap, texel, 0).r;
        #endif
    #else
        return linearizeDepth(textureLoad(uSceneDepthMap, texel, 0).r);
    #endif
}

#ifndef VERTEXSHADER
    // Retrieves rendered linear camera depth under the current pixel
    fn getLinearScreenDepthFrag() -> f32 {
        let uv: vec2f = pcPosition.xy * uniform.screen_size.zw;
        return getLinearScreenDepth(uv);
    }
#endif

// Generates linear camera depth for the given world position
fn getLinearDepth(pos: vec3f) -> f32 {
    return -(uniform.matrix_view * vec4f(pos, 1.0)).z;
}

#endif
`;
