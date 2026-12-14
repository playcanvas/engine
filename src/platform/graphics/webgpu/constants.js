import {
    PIXELFORMAT_A8, PIXELFORMAT_L8, PIXELFORMAT_LA8, PIXELFORMAT_RGB565, PIXELFORMAT_RGBA5551, PIXELFORMAT_RGBA4,
    PIXELFORMAT_RGB8, PIXELFORMAT_RGBA8, PIXELFORMAT_DXT1, PIXELFORMAT_DXT3, PIXELFORMAT_DXT5,
    PIXELFORMAT_RGB16F, PIXELFORMAT_RGBA16F, PIXELFORMAT_RGB32F, PIXELFORMAT_RGBA32F, PIXELFORMAT_R32F, PIXELFORMAT_DEPTH,
    PIXELFORMAT_DEPTHSTENCIL, PIXELFORMAT_RG11B10F, PIXELFORMAT_SRGB8, PIXELFORMAT_SRGBA8, PIXELFORMAT_ETC1,
    PIXELFORMAT_ETC2_RGB, PIXELFORMAT_ETC2_RGBA, PIXELFORMAT_PVRTC_2BPP_RGB_1, PIXELFORMAT_PVRTC_2BPP_RGBA_1,
    PIXELFORMAT_PVRTC_4BPP_RGB_1, PIXELFORMAT_PVRTC_4BPP_RGBA_1, PIXELFORMAT_ASTC_4x4, PIXELFORMAT_ATC_RGB,
    PIXELFORMAT_ATC_RGBA, PIXELFORMAT_BGRA8, PIXELFORMAT_R8I, PIXELFORMAT_R8U, PIXELFORMAT_R16I, PIXELFORMAT_R16U,
    PIXELFORMAT_R32I, PIXELFORMAT_R32U, PIXELFORMAT_RG16I, PIXELFORMAT_RG16U, PIXELFORMAT_RG32I, PIXELFORMAT_RG32U,
    PIXELFORMAT_RG8I, PIXELFORMAT_RG8U, PIXELFORMAT_RGBA16I, PIXELFORMAT_RGBA16U, PIXELFORMAT_RGBA32I, PIXELFORMAT_RGBA32U,
    PIXELFORMAT_RGBA8I, PIXELFORMAT_RGBA8U, PIXELFORMAT_R16F, PIXELFORMAT_RG16F, PIXELFORMAT_R8, PIXELFORMAT_RG8,
    PIXELFORMAT_DXT1_SRGB, PIXELFORMAT_DXT3_SRGBA, PIXELFORMAT_DXT5_SRGBA,
    PIXELFORMAT_ETC2_SRGB, PIXELFORMAT_ETC2_SRGBA, PIXELFORMAT_SBGRA8,
    PIXELFORMAT_BC6F, PIXELFORMAT_BC6UF, PIXELFORMAT_BC7, PIXELFORMAT_BC7_SRGBA,
    PIXELFORMAT_ASTC_4x4_SRGB,
    PIXELFORMAT_DEPTH16,
    PIXELFORMAT_RG32F,
    PIXELFORMAT_RGB9E5, PIXELFORMAT_RG8S, PIXELFORMAT_RGBA8S, PIXELFORMAT_RGB10A2, PIXELFORMAT_RGB10A2U
} from '../constants.js';

// map of PIXELFORMAT_*** to GPUTextureFormat
export const gpuTextureFormats = [];
gpuTextureFormats[PIXELFORMAT_A8] = '';
gpuTextureFormats[PIXELFORMAT_L8] = '';
gpuTextureFormats[PIXELFORMAT_LA8] = '';
gpuTextureFormats[PIXELFORMAT_R8] = 'r8unorm';
gpuTextureFormats[PIXELFORMAT_RG8] = 'rg8unorm';
gpuTextureFormats[PIXELFORMAT_RGB565] = '';
gpuTextureFormats[PIXELFORMAT_RGBA5551] = '';
gpuTextureFormats[PIXELFORMAT_RGBA4] = '';
gpuTextureFormats[PIXELFORMAT_RGB8] = 'rgba8unorm';
gpuTextureFormats[PIXELFORMAT_RGBA8] = 'rgba8unorm';
gpuTextureFormats[PIXELFORMAT_DXT1] = 'bc1-rgba-unorm';
gpuTextureFormats[PIXELFORMAT_DXT3] = 'bc2-rgba-unorm';
gpuTextureFormats[PIXELFORMAT_DXT5] = 'bc3-rgba-unorm';
gpuTextureFormats[PIXELFORMAT_RGB16F] = '';
gpuTextureFormats[PIXELFORMAT_RGBA16F] = 'rgba16float';
gpuTextureFormats[PIXELFORMAT_R16F] = 'r16float';
gpuTextureFormats[PIXELFORMAT_RG16F] = 'rg16float';
gpuTextureFormats[PIXELFORMAT_RGB32F] = '';
gpuTextureFormats[PIXELFORMAT_RGBA32F] = 'rgba32float';
gpuTextureFormats[PIXELFORMAT_R32F] = 'r32float';
gpuTextureFormats[PIXELFORMAT_RG32F] = 'rg32float';
gpuTextureFormats[PIXELFORMAT_DEPTH] = 'depth32float';
gpuTextureFormats[PIXELFORMAT_DEPTH16] = 'depth16unorm';
gpuTextureFormats[PIXELFORMAT_DEPTHSTENCIL] = 'depth24plus-stencil8';
gpuTextureFormats[PIXELFORMAT_RG11B10F] = 'rg11b10ufloat';
gpuTextureFormats[PIXELFORMAT_SRGB8] = '';
gpuTextureFormats[PIXELFORMAT_SRGBA8] = 'rgba8unorm-srgb';
gpuTextureFormats[PIXELFORMAT_ETC1] = '';
gpuTextureFormats[PIXELFORMAT_ETC2_RGB] = 'etc2-rgb8unorm';
gpuTextureFormats[PIXELFORMAT_ETC2_RGBA] = 'etc2-rgba8unorm';
gpuTextureFormats[PIXELFORMAT_PVRTC_2BPP_RGB_1] = '';
gpuTextureFormats[PIXELFORMAT_PVRTC_2BPP_RGBA_1] = '';
gpuTextureFormats[PIXELFORMAT_PVRTC_4BPP_RGB_1] = '';
gpuTextureFormats[PIXELFORMAT_PVRTC_4BPP_RGBA_1] = '';
gpuTextureFormats[PIXELFORMAT_ASTC_4x4] = 'astc-4x4-unorm';
gpuTextureFormats[PIXELFORMAT_ATC_RGB] = '';
gpuTextureFormats[PIXELFORMAT_ATC_RGBA] = '';
gpuTextureFormats[PIXELFORMAT_BGRA8] = 'bgra8unorm';
gpuTextureFormats[PIXELFORMAT_SBGRA8] = 'bgra8unorm-srgb';
gpuTextureFormats[PIXELFORMAT_R8I] = 'r8sint';
gpuTextureFormats[PIXELFORMAT_R8U] = 'r8uint';
gpuTextureFormats[PIXELFORMAT_R16I] = 'r16sint';
gpuTextureFormats[PIXELFORMAT_R16U] = 'r16uint';
gpuTextureFormats[PIXELFORMAT_R32I] = 'r32sint';
gpuTextureFormats[PIXELFORMAT_R32U] = 'r32uint';
gpuTextureFormats[PIXELFORMAT_RG8I] = 'rg8sint';
gpuTextureFormats[PIXELFORMAT_RG8U] = 'rg8uint';
gpuTextureFormats[PIXELFORMAT_RG16I] = 'rg16sint';
gpuTextureFormats[PIXELFORMAT_RG16U] = 'rg16uint';
gpuTextureFormats[PIXELFORMAT_RG32I] = 'rg32sint';
gpuTextureFormats[PIXELFORMAT_RG32U] = 'rg32uint';
gpuTextureFormats[PIXELFORMAT_RGBA8I] = 'rgba8sint';
gpuTextureFormats[PIXELFORMAT_RGBA8U] = 'rgba8uint';
gpuTextureFormats[PIXELFORMAT_RGBA16I] = 'rgba16sint';
gpuTextureFormats[PIXELFORMAT_RGBA16U] = 'rgba16uint';
gpuTextureFormats[PIXELFORMAT_RGBA32I] = 'rgba32sint';
gpuTextureFormats[PIXELFORMAT_RGBA32U] = 'rgba32uint';
gpuTextureFormats[PIXELFORMAT_BC6F] = 'bc6h-rgb-float';
gpuTextureFormats[PIXELFORMAT_BC6UF] = 'bc6h-rgb-ufloat';
gpuTextureFormats[PIXELFORMAT_BC7] = 'bc7-rgba-unorm';
gpuTextureFormats[PIXELFORMAT_RGB9E5] = 'rgb9e5ufloat';
gpuTextureFormats[PIXELFORMAT_RG8S] = 'rg8snorm';
gpuTextureFormats[PIXELFORMAT_RGBA8S] = 'rgba8snorm';
gpuTextureFormats[PIXELFORMAT_RGB10A2] = 'rgb10a2unorm';
gpuTextureFormats[PIXELFORMAT_RGB10A2U] = 'rgb10a2uint';

// compressed sRGB formats ----
gpuTextureFormats[PIXELFORMAT_DXT1_SRGB] = 'bc1-rgba-unorm-srgb';
gpuTextureFormats[PIXELFORMAT_DXT3_SRGBA] = 'bc2-rgba-unorm-srgb';
gpuTextureFormats[PIXELFORMAT_DXT5_SRGBA] = 'bc3-rgba-unorm-srgb';
gpuTextureFormats[PIXELFORMAT_ETC2_SRGB] = 'etc2-rgb8unorm-srgb';
gpuTextureFormats[PIXELFORMAT_ETC2_SRGBA] = 'etc2-rgba8unorm-srgb';
gpuTextureFormats[PIXELFORMAT_BC7_SRGBA] = 'bc7-rgba-unorm-srgb';
gpuTextureFormats[PIXELFORMAT_ASTC_4x4_SRGB] = 'astc-4x4-unorm-srgb';

// Uniform types in WGSL
export const uniformTypeToNameWGSL = [
    // Uniforms
    ['bool'],                          // UNIFORMTYPE_BOOL
    ['i32'],                           // UNIFORMTYPE_INT
    ['f32'],                           // UNIFORMTYPE_FLOAT
    ['vec2f', 'vec2<f32>'],            // UNIFORMTYPE_VEC2
    ['vec3f', 'vec3<f32>'],            // UNIFORMTYPE_VEC3
    ['vec4f', 'vec4<f32>'],            // UNIFORMTYPE_VEC4
    ['vec2i', 'vec2<i32>'],            // UNIFORMTYPE_IVEC2
    ['vec3i', 'vec3<i32>'],            // UNIFORMTYPE_IVEC3
    ['vec4i', 'vec4<i32>'],            // UNIFORMTYPE_IVEC4
    ['vec2<bool>'],                    // UNIFORMTYPE_BVEC2
    ['vec3<bool>'],                    // UNIFORMTYPE_BVEC3
    ['vec4<bool>'],                    // UNIFORMTYPE_BVEC4
    ['mat2x2f', 'mat2x2<f32>'],        // UNIFORMTYPE_MAT2
    ['mat3x3f', 'mat3x3<f32>'],        // UNIFORMTYPE_MAT3
    ['mat4x4f', 'mat4x4<f32>'],        // UNIFORMTYPE_MAT4
    ['texture_2d<f32>'],               // UNIFORMTYPE_TEXTURE2D
    ['texture_cube<f32>'],             // UNIFORMTYPE_TEXTURECUBE
    ['array<f32>'],                    // UNIFORMTYPE_FLOATARRAY
    ['texture_depth_2d'],              // UNIFORMTYPE_TEXTURE2D_SHADOW
    ['texture_depth_cube'],            // UNIFORMTYPE_TEXTURECUBE_SHADOW
    ['texture_3d<f32>'],               // UNIFORMTYPE_TEXTURE3D
    ['array<vec2<f32>>'],              // UNIFORMTYPE_VEC2ARRAY
    ['array<vec3<f32>>'],              // UNIFORMTYPE_VEC3ARRAY
    ['array<vec4<f32>>'],              // UNIFORMTYPE_VEC4ARRAY
    ['array<mat4x4<f32>>'],            // UNIFORMTYPE_MAT4ARRAY
    ['texture_2d_array<f32>'],         // UNIFORMTYPE_TEXTURE2D_ARRAY

    // Unsigned integer uniforms
    ['u32'],                           // UNIFORMTYPE_UINT
    ['vec2u', 'vec2<u32>'],            // UNIFORMTYPE_UVEC2
    ['vec3u', 'vec3<u32>'],            // UNIFORMTYPE_UVEC3
    ['vec4u', 'vec4<u32>'],            // UNIFORMTYPE_UVEC4

    // Integer array uniforms
    ['array<i32>'],                        // UNIFORMTYPE_INTARRAY
    ['array<u32>'],                        // UNIFORMTYPE_UINTARRAY
    ['array<bool>'],                       // UNIFORMTYPE_BOOLARRAY
    ['array<vec2i>', 'array<vec2<i32>>'],  // UNIFORMTYPE_IVEC2ARRAY
    ['array<vec2u>', 'array<vec2<u32>>'],  // UNIFORMTYPE_UVEC2ARRAY
    ['array<vec2b>', 'array<vec2<bool>>'], // UNIFORMTYPE_BVEC2ARRAY
    ['array<vec3i>', 'array<vec3<i32>>'],  // UNIFORMTYPE_IVEC3ARRAY
    ['array<vec3u>', 'array<vec3<u32>>'],  // UNIFORMTYPE_UVEC3ARRAY
    ['array<vec3b>', 'array<vec3<bool>>'], // UNIFORMTYPE_BVEC3ARRAY
    ['array<vec4i>', 'array<vec4<i32>>'],  // UNIFORMTYPE_IVEC4ARRAY
    ['array<vec4u>', 'array<vec4<u32>>'],  // UNIFORMTYPE_UVEC4ARRAY
    ['array<vec4b>', 'array<vec4<bool>>'], // UNIFORMTYPE_BVEC4ARRAY

    // Integer texture types
    ['texture_2d<i32>'],                   // UNIFORMTYPE_ITEXTURE2D
    ['texture_2d<u32>'],                   // UNIFORMTYPE_UTEXTURE2D
    ['texture_cube<i32>'],                 // UNIFORMTYPE_ITEXTURECUBE
    ['texture_cube<u32>'],                 // UNIFORMTYPE_UTEXTURECUBE
    ['texture_3d<i32>'],                   // UNIFORMTYPE_ITEXTURE3D
    ['texture_3d<u32>'],                   // UNIFORMTYPE_UTEXTURE3D
    ['texture_2d_array<i32>'],             // UNIFORMTYPE_ITEXTURE2D_ARRAY
    ['texture_2d_array<u32>']              // UNIFORMTYPE_UTEXTURE2D_ARRAY
];

// map version of uniformTypeToNameMapWGSL, allowing type name lookup by type name
export const uniformTypeToNameMapWGSL = new Map();
uniformTypeToNameWGSL.forEach((names, index) => {
    names.forEach(name => uniformTypeToNameMapWGSL.set(name, index));
});
